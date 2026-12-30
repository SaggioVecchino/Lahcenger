import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  API_CHECK_TOKEN,
  API_LOGIN,
  API_LOGOUT,
  LOCAL_STORAGE_NAME,
} from "../services/constants";
import {
  extractTokenFromSession,
  extractUserFromSession,
} from "../services/utils";

const AuthContext = createContext(null);

async function parseJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(extractTokenFromSession);
  const [user, setUser] = useState(extractUserFromSession);

  const syncFromSession = useCallback(() => {
    setToken(extractTokenFromSession());
    setUser(extractUserFromSession());
  }, []);

  const clearSession = useCallback(() => {
    localStorage.removeItem(LOCAL_STORAGE_NAME);
    setToken("");
    setUser(null);
  }, []);

  // Keep tabs in sync: logging in or out in another tab updates this one.
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === null || event.key === LOCAL_STORAGE_NAME) {
        syncFromSession();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [syncFromSession]);

  // Validate a stored token once at startup.
  useEffect(() => {
    const storedToken = extractTokenFromSession();
    if (!storedToken) return undefined;
    let cancelled = false;
    fetch(API_CHECK_TOKEN, {
      headers: { Authorization: `Bearer ${storedToken}` },
    })
      .then((res) => {
        if (!cancelled && res.status === 401) clearSession();
      })
      .catch(() => {
        // Network failure: keep the session, the user can retry.
      });
    return () => {
      cancelled = true;
    };
  }, [clearSession]);

  const setSessionInfos = useCallback(({ token: newToken, id, username }) => {
    if (!newToken) return;
    localStorage.setItem(
      LOCAL_STORAGE_NAME,
      JSON.stringify({ token: newToken, id, username })
    );
    setToken(newToken);
    setUser({ id, username });
  }, []);

  const login = useCallback(
    async (username, password) => {
      let res;
      try {
        res = await fetch(API_LOGIN, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, password }),
        });
      } catch (err) {
        // Usually the backend is down, or CORS_ORIGINS does not include this
        // page's origin (the browser reports both as a failed fetch).
        console.error("Login request failed:", err);
        return {
          success: false,
          message:
            "Cannot reach the server. Check that the backend is running and that CORS_ORIGINS allows this page's origin.",
        };
      }
      const data = await parseJson(res);
      if (!res.ok || !data?.token) {
        return {
          success: false,
          message: data?.message || "Login failed",
        };
      }
      setSessionInfos({
        token: data.token,
        id: data.user_id,
        username: data.username || username,
      });
      return { success: true, message: null };
    },
    [setSessionInfos]
  );

  /**
   * Authenticated fetch. Returns the parsed JSON body on success and throws an
   * Error with a user-safe message on network/HTTP errors. A 401 clears the
   * session (expired or revoked token).
   */
  const apiFetch = useCallback(
    async (url, opts = {}) => {
      const currentToken = extractTokenFromSession();
      if (!currentToken) {
        clearSession();
        throw new Error("You are not logged in.");
      }
      const headers = {
        ...(opts.headers || {}),
        Authorization: `Bearer ${currentToken}`,
      };
      const hasBody = opts.body !== undefined && opts.body !== null;
      if (
        hasBody &&
        headers["Content-Type"] === undefined &&
        !(opts.body instanceof FormData)
      ) {
        headers["Content-Type"] = "application/json";
      }
      let res;
      try {
        res = await fetch(url, { ...opts, headers });
      } catch (err) {
        if (err?.name === "AbortError") throw err;
        throw new Error(
          "Network error. Please check your connection and try again."
        );
      }
      const data = await parseJson(res);
      if (res.status === 401) {
        clearSession();
        throw new Error(data?.message || "Your session has expired. Please log in again.");
      }
      if (!res.ok) {
        throw new Error(data?.message || `Request failed (${res.status})`);
      }
      return data;
    },
    [clearSession]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch(API_LOGOUT, { method: "POST" });
    } catch {
      // The token may already be invalid; clearing the local session is enough.
    }
    clearSession();
  }, [apiFetch, clearSession]);

  return (
    <AuthContext.Provider
      value={{ token, user, login, logout, apiFetch, clearSession }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return context;
};
