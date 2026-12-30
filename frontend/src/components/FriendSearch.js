import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import useClickOutside from "../hooks/useClickOutside";
import { ResultPersonSearch } from "./ResultPersonSearch";
import {
  API_USERS_SEARCH,
  SEARCH_CACHE_TTL_MS,
  SEARCH_DEBOUNCE_MS,
} from "../services/constants";

export default function FriendSearch({
  alreadyRequested,
  alreadyReceivedRequests,
  alreadyFriends,
  addFriend,
  cancelRequest,
  acceptRequest,
  rejectRequest,
}) {
  const { apiFetch } = useAuth();
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState(null);
  const [error, setError] = useState(null);
  const [keepFocus, setKeepFocus] = useState(false);
  const requestIdRef = useRef(0);
  const debounceTimerRef = useRef(null);
  const abortControllerRef = useRef(null);
  const inFlightQueryRef = useRef(null);
  const cacheRef = useRef(new Map());

  const clearDebounceTimer = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const abortInFlight = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    inFlightQueryRef.current = null;
  }, []);

  const clearSearchResults = useCallback(() => {
    abortInFlight();
    setResults(null);
    setQuery("");
    setError(null);
    setKeepFocus(false);
  }, [abortInFlight]);

  const containerRef = useClickOutside(clearSearchResults, keepFocus);

  const searchForFriend = useCallback(
    async (rawQuery) => {
      const q = rawQuery.trim();
      if (!q) return;
      const cacheKey = q.toLowerCase();
      const cached = cacheRef.current.get(cacheKey);
      if (cached && Date.now() - cached.at < SEARCH_CACHE_TTL_MS) {
        abortInFlight();
        requestIdRef.current += 1;
        setLoading(false);
        setError(null);
        setResults(cached.results);
        return;
      }
      if (inFlightQueryRef.current === cacheKey) return;

      abortInFlight();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      inFlightQueryRef.current = cacheKey;
      const requestId = ++requestIdRef.current;
      setLoading(true);
      setError(null);
      try {
        const res = await apiFetch(
          `${API_USERS_SEARCH}${new URLSearchParams({ q }).toString()}`,
          { signal: controller.signal }
        );
        if (requestId !== requestIdRef.current) return;
        const normalized = Array.isArray(res) ? res : [];
        const storedAt = Date.now();
        for (const [key, entry] of cacheRef.current) {
          if (storedAt - entry.at >= SEARCH_CACHE_TTL_MS) {
            cacheRef.current.delete(key);
          }
        }
        cacheRef.current.set(cacheKey, { results: normalized, at: storedAt });
        setResults(normalized);
      } catch (err) {
        if (err?.name === "AbortError") return;
        if (requestId !== requestIdRef.current) return;
        setError(err.message || "Search failed");
        setResults(null);
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          if (inFlightQueryRef.current === cacheKey) {
            inFlightQueryRef.current = null;
          }
          if (requestId === requestIdRef.current) setLoading(false);
        }
      }
    },
    [apiFetch, abortInFlight]
  );

  // Search automatically once the user pauses typing. Query changes cancel
  // pending timers and abort any in-flight request so stale results never
  // overwrite newer input. Pressing Enter still triggers an immediate search.
  useEffect(() => {
    clearDebounceTimer();
    abortInFlight();
    requestIdRef.current += 1;
    setLoading(false);

    const q = query.trim();
    if (!q) {
      setResults(null);
      setError(null);
      return undefined;
    }

    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      searchForFriend(query);
    }, SEARCH_DEBOUNCE_MS);

    return clearDebounceTimer;
  }, [
    query,
    searchForFriend,
    clearDebounceTimer,
    abortInFlight,
  ]);

  useEffect(
    () => () => {
      abortInFlight();
      requestIdRef.current += 1;
    },
    [abortInFlight]
  );

  const helperRender = (other_user) => {
    if (alreadyFriends.some((friend) => friend.id === other_user.id)) {
      return <ResultPersonSearch user={other_user} isFriend={true} />;
    }
    const sentRequest = alreadyRequested.find(
      (req) => req.to_user_id === other_user.id
    );
    if (sentRequest) {
      return (
        <ResultPersonSearch
          user={other_user}
          sentRequest={sentRequest}
          cancelRequest={cancelRequest}
        />
      );
    }
    const receivedRequest = alreadyReceivedRequests.find(
      (req) => req.from_user_id === other_user.id
    );
    if (receivedRequest) {
      return (
        <ResultPersonSearch
          user={other_user}
          receivedRequest={receivedRequest}
          acceptRequest={acceptRequest}
          rejectRequest={rejectRequest}
        />
      );
    }
    return <ResultPersonSearch user={other_user} addFriend={addFriend} />;
  };

  const showPanel = loading || error !== null || results !== null;

  return (
    <div ref={containerRef}>
      <form
        className="form-search"
        onSubmit={async (e) => {
          e.preventDefault();
          clearDebounceTimer();
          await searchForFriend(query);
        }}
      >
        <input
          type="search"
          id="s"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setKeepFocus(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") clearSearchResults();
          }}
          placeholder="Friend username"
          aria-label="Search users by username"
          className={keepFocus ? "forced-focus" : undefined}
        />
      </form>

      <div className="results-search">
        {showPanel && (
          <div>
            {loading && <>Please wait...</>}
            {!loading && error !== null && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}
            {!loading && error === null && results !== null && (
              <div className="search-results-content">
                <div className="search-results-toolbar">
                  <span className="search-results-title">Search results</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={clearSearchResults}
                  >
                    Clear results
                  </button>
                </div>
                {results.length === 0 ? (
                  <div className="search-results-empty">
                    No results found
                  </div>
                ) : (
                  results.map((other_user) => (
                    <div key={other_user.id} className="search-result-item">
                      {helperRender(other_user)}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
