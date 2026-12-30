import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import {
  ACCEPT_REQUEST,
  API_FRIENDS_CANCEL_REQUEST,
  API_FRIENDS_LIST,
  API_FRIENDS_RESPOND,
  API_FRIENDS_SEND_REQUEST,
  API_FRIENDS_SENT_REQUESTS,
  API_FRIENDS_INCOMING_REQUESTS,
  REJECT_REQUEST,
} from "../services/constants";
import FriendSearch from "../components/FriendSearch";
import Requests from "../components/Requests";
import Chats from "../components/Chats";
import "../styles/dashboard.css";
import { useSocket } from "../contexts/SocketContext";
import useAndroidApp from "../hooks/useAndroidApp";

const mapIncomingRequest = (e) => ({
  request_id: e.request_id,
  from_user_id: e.from_user_id,
  from_username: e.from_username,
});

const mapSentRequest = (e) => ({
  request_id: e.request_id,
  to_user_id: e.to_user_id,
  to_username: e.to_username,
});

const addFriendOnce = (prev, friend) =>
  prev.some((f) => f.id === friend.id) ? prev : [...prev, friend];

export default function Dashboard() {
  const { user, logout, apiFetch } = useAuth();
  const {
    socket,
    socketError,
    connectionStatus,
    reconnectAttempt,
    retryConnection,
  } = useSocket();
  const userId = user?.id;
  const [friends, setFriends] = useState([]);
  const [requests, setRequests] = useState([]);
  const [sentRequests, setSentRequests] = useState([]);
  const [selectedFriends, setSelectedFriends] = useState([]);
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);

  // Latest-value refs let the socket handlers stay subscribed once while
  // still reading current state (no listener churn on every state change).
  const requestsRef = useRef(requests);
  const sentRequestsRef = useRef(sentRequests);
  useEffect(() => {
    requestsRef.current = requests;
  }, [requests]);
  useEffect(() => {
    sentRequestsRef.current = sentRequests;
  }, [sentRequests]);

  // Initial load of friends and requests.
  useEffect(() => {
    if (!userId) return undefined;
    let ignore = false;
    setLoadError(null);
    Promise.allSettled([
      apiFetch(API_FRIENDS_LIST),
      apiFetch(API_FRIENDS_INCOMING_REQUESTS),
      apiFetch(API_FRIENDS_SENT_REQUESTS),
    ]).then(([friendsRes, incomingRes, sentRes]) => {
      if (ignore) return;
      const failures = [];
      if (friendsRes.status === "fulfilled") {
        const value = friendsRes.value;
        setFriends(Array.isArray(value) ? value : []);
      } else {
        failures.push("friends list");
      }
      if (incomingRes.status === "fulfilled") {
        const value = incomingRes.value;
        setRequests(Array.isArray(value) ? value.map(mapIncomingRequest) : []);
      } else {
        failures.push("incoming requests");
      }
      if (sentRes.status === "fulfilled") {
        const value = sentRes.value;
        setSentRequests(
          Array.isArray(value) ? value.map(mapSentRequest) : []
        );
      } else {
        failures.push("sent requests");
      }
      if (failures.length > 0) {
        setLoadError(`Could not load: ${failures.join(", ")}.`);
      }
    });
    return () => {
      ignore = true;
    };
  }, [userId, apiFetch, reloadKey]);

  const openFriendChat = useCallback((friend) => {
    setSelectedFriends((prev) =>
      prev.some((f) => f.id === friend.id) ? prev : [...prev, friend]
    );
  }, []);

  const closeFriendChat = useCallback((friend) => {
    setSelectedFriends((prev) => prev.filter((e) => e.id !== friend.id));
  }, []);

  useAndroidApp({ userId, apiFetch, friends, openFriendChat });

  const addFriend = useCallback(
    async (otherUser) => {
      setActionError(null);
      try {
        const res = await apiFetch(API_FRIENDS_SEND_REQUEST, {
          method: "POST",
          body: JSON.stringify({ to_user_id: otherUser.id }),
        });
        if (res?.request_id) {
          setSentRequests((prev) =>
            prev.some((r) => r.request_id === res.request_id)
              ? prev
              : [
                  ...prev,
                  {
                    request_id: res.request_id,
                    to_user_id: otherUser.id,
                    to_username: otherUser.username,
                  },
                ]
          );
        }
      } catch (err) {
        setActionError(err.message || "Could not send the friend request.");
      }
    },
    [apiFetch]
  );

  const cancelRequest = useCallback(
    async (r) => {
      setActionError(null);
      try {
        await apiFetch(API_FRIENDS_CANCEL_REQUEST, {
          method: "POST",
          body: JSON.stringify({ request_id: r.request_id }),
        });
        setSentRequests((prev) =>
          prev.filter((req) => req.request_id !== r.request_id)
        );
      } catch (err) {
        setActionError(err.message || "Could not cancel the friend request.");
      }
    },
    [apiFetch]
  );

  const respondRequest = useCallback(
    async (r, action) => {
      if (![ACCEPT_REQUEST, REJECT_REQUEST].includes(action)) {
        return;
      }
      setActionError(null);
      try {
        await apiFetch(API_FRIENDS_RESPOND, {
          method: "POST",
          body: JSON.stringify({ request_id: r.request_id, action }),
        });
        if (action === ACCEPT_REQUEST) {
          setFriends((prev) =>
            addFriendOnce(prev, {
              id: r.from_user_id,
              username: r.from_username,
            })
          );
        }
        setRequests((prev) =>
          prev.filter((req) => req.request_id !== r.request_id)
        );
      } catch (err) {
        setActionError(err.message || "Could not respond to the request.");
      }
    },
    [apiFetch]
  );

  // Friend request realtime events (subscribed once per socket/user).
  useEffect(() => {
    if (!socket || !userId) return undefined;

    const handleResponse = (action) => (payload) => {
      const { request_id, responder_id } = payload || {};
      if (!request_id) return;
      if (responder_id !== userId) {
        const req = sentRequestsRef.current.find(
          (r) => r.request_id === request_id
        );
        setSentRequests((prev) =>
          prev.filter((r) => r.request_id !== request_id)
        );
        if (action === ACCEPT_REQUEST && req) {
          setFriends((prev) =>
            addFriendOnce(prev, {
              id: req.to_user_id,
              username: req.to_username,
            })
          );
        }
      } else {
        const req = requestsRef.current.find(
          (r) => r.request_id === request_id
        );
        setRequests((prev) =>
          prev.filter((r) => r.request_id !== request_id)
        );
        if (action === ACCEPT_REQUEST && req) {
          setFriends((prev) =>
            addFriendOnce(prev, {
              id: req.from_user_id,
              username: req.from_username,
            })
          );
        }
      }
    };

    const onRequestAccepted = handleResponse(ACCEPT_REQUEST);
    const onRequestRejected = handleResponse(REJECT_REQUEST);
    const onRequestCanceled = (payload) => {
      const { request_id, canceler_id } = payload || {};
      if (!request_id) return;
      if (canceler_id !== userId) {
        setRequests((prev) =>
          prev.filter((r) => r.request_id !== request_id)
        );
      } else {
        setSentRequests((prev) =>
          prev.filter((r) => r.request_id !== request_id)
        );
      }
    };
    const onNewRequest = (payload) => {
      const {
        request_id,
        from_user_id,
        from_username,
        to_user_id,
        to_username,
      } = payload || {};
      if (!request_id) return;
      if (userId !== from_user_id) {
        setRequests((prev) =>
          prev.some((r) => r.request_id === request_id)
            ? prev
            : [...prev, { request_id, from_user_id, from_username }]
        );
      } else {
        setSentRequests((prev) =>
          prev.some((r) => r.request_id === request_id)
            ? prev
            : [...prev, { request_id, to_user_id, to_username }]
        );
      }
    };

    socket.on("request_accepted", onRequestAccepted);
    socket.on("request_rejected", onRequestRejected);
    socket.on("request_canceled", onRequestCanceled);
    socket.on("new_request", onNewRequest);
    return () => {
      socket.off("request_accepted", onRequestAccepted);
      socket.off("request_rejected", onRequestRejected);
      socket.off("request_canceled", onRequestCanceled);
      socket.off("new_request", onNewRequest);
    };
  }, [socket, userId]);

  const handleLogout = async () => {
    setLoggingOut(true);
    await logout();
  };

  if (!user) return null;

  return (
    <div>
      <header>
        <FriendSearch
          alreadyReceivedRequests={requests}
          alreadyFriends={friends}
          alreadyRequested={sentRequests}
          addFriend={addFriend}
          acceptRequest={(r) => respondRequest(r, ACCEPT_REQUEST)}
          rejectRequest={(r) => respondRequest(r, REJECT_REQUEST)}
          cancelRequest={cancelRequest}
        />
        <div className="logout-btn">
          <button
            type="button"
            className="logout-button"
            onClick={handleLogout}
            disabled={loggingOut}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span>{loggingOut ? "Logging out..." : "Log out"}</span>
          </button>
        </div>
      </header>

      {(loadError ||
        actionError ||
        socketError ||
        connectionStatus === "reconnecting") && (
        <div className="error-banner" role="alert">
          {loadError && (
            <div>
              {loadError}{" "}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setReloadKey((key) => key + 1)}
              >
                Retry
              </button>
            </div>
          )}
          {actionError && (
            <div>
              {actionError}{" "}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setActionError(null)}
              >
                Dismiss
              </button>
            </div>
          )}
          {(socketError || connectionStatus === "reconnecting") && (
            <div>
              {socketError || "Connection lost. Reconnecting..."}
              {connectionStatus === "reconnecting" && reconnectAttempt > 0
                ? ` (attempt ${reconnectAttempt})`
                : ""}{" "}
              {connectionStatus === "reconnecting" && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={retryConnection}
                >
                  Retry now
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <div className="header-container">
        <div>
          <h2>{user.username}</h2>
        </div>
      </div>
      <Requests
        sentRequests={sentRequests}
        incomingRequests={requests}
        respondRequest={respondRequest}
        cancelRequest={cancelRequest}
      />

      <Chats
        friends={friends}
        selectedFriends={selectedFriends}
        openFriendChat={openFriendChat}
        closeFriendChat={closeFriendChat}
      />
    </div>
  );
}
