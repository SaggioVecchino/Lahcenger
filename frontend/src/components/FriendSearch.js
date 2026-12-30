import { useCallback, useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import useClickOutside from "../hooks/useClickOutside";
import { ResultPersonSearch } from "./ResultPersonSearch";
import { API_USERS_SEARCH } from "../services/constants";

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

  const clearSearchResults = useCallback(() => {
    setResults(null);
    setQuery("");
    setError(null);
    setKeepFocus(false);
  }, []);

  const containerRef = useClickOutside(clearSearchResults, keepFocus);

  const searchForFriend = async (rawQuery) => {
    const q = rawQuery.trim();
    if (!q || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(
        `${API_USERS_SEARCH}${new URLSearchParams({ q }).toString()}`
      );
      setResults(Array.isArray(res) ? res : []);
    } catch (err) {
      setError(err.message || "Search failed");
      setResults(null);
    } finally {
      setLoading(false);
    }
  };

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
