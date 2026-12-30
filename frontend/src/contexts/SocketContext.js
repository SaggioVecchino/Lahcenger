import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import io from "socket.io-client";
import { useAuth } from "./AuthContext";
import { BACKEND_URI } from "../services/constants";

const SocketContext = createContext(null);
const NOBODY_ONLINE = new Set();

const AUTH_ERROR_MESSAGES = new Set([
  "not authenticated",
  "token expired",
  "invalid token",
  "token revoked",
  "user not found",
]);

// Keep retrying forever with capped exponential backoff. A shorter connect
// timeout than Socket.IO's 20s default means a dead network is noticed faster.
const RECONNECT_OPTIONS = {
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 15000,
  randomizationFactor: 0.5,
  timeout: 10000,
};

export const SocketProvider = ({ children }) => {
  const [socket, setSocket] = useState(null);
  const [socketError, setSocketError] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState("disconnected");
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [serverTime, setServerTime] = useState(null);
  const [onlineUserIds, setOnlineUserIds] = useState(NOBODY_ONLINE);
  const { user, token, clearSession } = useAuth();
  const userId = user?.id;

  useEffect(() => {
    if (!userId || !token) {
      setSocket(null);
      setSocketError(null);
      setConnectionStatus("disconnected");
      setReconnectAttempt(0);
      setServerTime(null);
      return undefined;
    }

    let disposed = false;
    let manualAttempt = 0;
    let retryTimer = null;

    setConnectionStatus("connecting");
    setSocketError(null);
    setReconnectAttempt(0);
    setServerTime(null);

    // Send the JWT in the Socket.IO handshake payload (not the URL) so it never
    // ends up in proxy/access logs.
    const newSocket = io(BACKEND_URI, {
      auth: { token },
      ...RECONNECT_OPTIONS,
    });

    const clearRetryTimer = () => {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
    };

    // Socket.IO reconnects by itself after transport errors, but it does not
    // reconnect after a server-side disconnect or some handshake failures.
    // This timer covers those cases so the app never gives up retrying.
    const scheduleManualRetry = () => {
      if (disposed || retryTimer || newSocket.connected) return;
      const delay = Math.min(1000 * 2 ** Math.min(manualAttempt, 4), 15000);
      manualAttempt += 1;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (!disposed && !newSocket.connected) {
          newSocket.connect();
        }
      }, delay);
    };

    const forceReconnect = () => {
      if (disposed || newSocket.connected) return;
      clearRetryTimer();
      newSocket.connect();
    };

    const onConnect = () => {
      manualAttempt = 0;
      clearRetryTimer();
      setReconnectAttempt(0);
      setConnectionStatus("connected");
      setSocketError(null);
    };

    const onConnected = (payload) => {
      if (payload?.server_time) setServerTime(payload.server_time);
    };

    // The server sends the full list on every (re)connect, then changes.
    const onPresenceState = (payload) => {
      setOnlineUserIds(new Set(payload?.online_user_ids || []));
    };

    const onPresenceChanged = (payload) => {
      const { user_id, online } = payload || {};
      if (!user_id) return;
      setOnlineUserIds((prev) => {
        if (prev.has(user_id) === Boolean(online)) return prev;
        const next = new Set(prev);
        if (online) next.add(user_id);
        else next.delete(user_id);
        return next;
      });
    };

    const onDisconnect = (reason) => {
      // Without a connection we cannot know who is online.
      setOnlineUserIds(NOBODY_ONLINE);
      if (disposed || reason === "io client disconnect") return;
      setConnectionStatus("reconnecting");
      setSocketError("Connection lost. Reconnecting...");
      if (reason === "io server disconnect" || !newSocket.active) {
        scheduleManualRetry();
      }
    };

    const expireSession = () => {
      setConnectionStatus("auth_error");
      setSocketError("Your session has expired. Please log in again.");
      clearSession();
    };

    const onConnectError = (error) => {
      if (disposed) return;
      const message = String(error?.message || "Connection error");
      if (AUTH_ERROR_MESSAGES.has(message.toLowerCase())) {
        expireSession();
        return;
      }
      setConnectionStatus("reconnecting");
      setSocketError("Cannot reach the server. Reconnecting...");
      if (!newSocket.active) scheduleManualRetry();
    };

    const onServerError = (payload) => {
      if (disposed) return;
      const message = String(payload?.message || "").toLowerCase();
      if (AUTH_ERROR_MESSAGES.has(message)) {
        expireSession();
      }
    };

    const onReconnectAttempt = (attempt) => {
      if (disposed) return;
      setConnectionStatus("reconnecting");
      setReconnectAttempt(typeof attempt === "number" ? attempt : 0);
      setSocketError("Connection lost. Reconnecting...");
    };

    const onReconnectError = () => {
      if (disposed) return;
      setConnectionStatus("reconnecting");
      setSocketError("Cannot reach the server. Reconnecting...");
    };

    const onReconnectFailed = () => {
      if (disposed) return;
      setConnectionStatus("reconnecting");
      scheduleManualRetry();
    };

    // Waking a laptop / returning to the tab / regaining network should retry
    // immediately instead of waiting for the next backoff timer.
    const onBrowserOnline = () => forceReconnect();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") forceReconnect();
    };
    const onWindowFocus = () => forceReconnect();

    newSocket.on("connect", onConnect);
    newSocket.on("connected", onConnected);
    newSocket.on("presence_state", onPresenceState);
    newSocket.on("presence_changed", onPresenceChanged);
    newSocket.on("disconnect", onDisconnect);
    newSocket.on("connect_error", onConnectError);
    newSocket.on("error", onServerError);
    newSocket.io.on("reconnect_attempt", onReconnectAttempt);
    newSocket.io.on("reconnect_error", onReconnectError);
    newSocket.io.on("reconnect_failed", onReconnectFailed);
    window.addEventListener("online", onBrowserOnline);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onWindowFocus);

    setSocket(newSocket);

    return () => {
      disposed = true;
      clearRetryTimer();
      newSocket.off("connect", onConnect);
      newSocket.off("connected", onConnected);
      newSocket.off("presence_state", onPresenceState);
      newSocket.off("presence_changed", onPresenceChanged);
      newSocket.off("disconnect", onDisconnect);
      newSocket.off("connect_error", onConnectError);
      newSocket.off("error", onServerError);
      newSocket.io.off("reconnect_attempt", onReconnectAttempt);
      newSocket.io.off("reconnect_error", onReconnectError);
      newSocket.io.off("reconnect_failed", onReconnectFailed);
      window.removeEventListener("online", onBrowserOnline);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onWindowFocus);
      newSocket.disconnect();
      setSocket(null);
      setOnlineUserIds(NOBODY_ONLINE);
    };
  }, [userId, token, clearSession]);

  const retryConnection = useCallback(() => {
    if (socket && !socket.connected) {
      socket.connect();
    }
  }, [socket]);

  return (
    <SocketContext.Provider
      value={{
        socket,
        socketError,
        connectionStatus,
        reconnectAttempt,
        serverTime,
        onlineUserIds,
        retryConnection,
      }}
    >
      {children}
    </SocketContext.Provider>
  );
};

export const useSocket = () => {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error("useSocket must be used inside a SocketProvider");
  }
  return context;
};
