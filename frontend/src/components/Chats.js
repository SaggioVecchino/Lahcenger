import { useCallback, useEffect, useRef } from "react";
import ChatWindow from "./ChatWindow";
import PresenceDot from "./PresenceDot";
import { useAuth } from "../contexts/AuthContext";
import useNotification from "../hooks/useNotification";
import { useSocket } from "../contexts/SocketContext";
import { API_MESSAGES_MISSED } from "../services/constants";

const MAX_SEEN_IDS = 500;
const MISSED_POLL_MS = 30000;

export default function Chats({
  friends,
  selectedFriends,
  openFriendChat,
  closeFriendChat,
}) {
  const { user, apiFetch } = useAuth();
  const { socket, serverTime } = useSocket();
  const { checkConditionAndNotify } = useNotification();
  const userId = user?.id;

  const friendsRef = useRef(friends);
  useEffect(() => {
    friendsRef.current = friends;
  }, [friends]);
  const openFriendChatRef = useRef(openFriendChat);
  useEffect(() => {
    openFriendChatRef.current = openFriendChat;
  }, [openFriendChat]);
  const notifyRef = useRef(checkConditionAndNotify);
  useEffect(() => {
    notifyRef.current = checkConditionAndNotify;
  }, [checkConditionAndNotify]);

  const lastSeenAtRef = useRef(null);
  const resumeSinceRef = useRef(null);
  const needsResumeRef = useRef(false);
  const seenIncomingIdsRef = useRef(new Set());
  const syncingRef = useRef(false);
  const hasConnectedRef = useRef(false);

  const rememberIncomingId = useCallback((id) => {
    const seen = seenIncomingIdsRef.current;
    seen.add(id);
    if (seen.size > MAX_SEEN_IDS) {
      const oldest = seen.values().next().value;
      if (oldest !== undefined) seen.delete(oldest);
    }
  }, []);

  const openChatForMessage = useCallback((message) => {
    if (!message?.sender_id) return;
    const sender = friendsRef.current.find(
      (friend) => friend.id === message.sender_id
    );
    if (sender) {
      openFriendChatRef.current(sender);
    } else if (message.sender_username) {
      openFriendChatRef.current({
        id: message.sender_id,
        username: message.sender_username,
      });
    }
  }, []);

  // Fetch incoming messages created after the last one we saw. Runs after a
  // reconnect, when the tab regains focus, and periodically as a fallback in
  // case the socket dies silently.
  const syncMissedMessages = useCallback(async () => {
    if (!userId || syncingRef.current) return;
    const since = needsResumeRef.current
      ? resumeSinceRef.current
      : lastSeenAtRef.current;
    if (!since) return;
    syncingRef.current = true;
    try {
      const missed = await apiFetch(
        `${API_MESSAGES_MISSED}?since=${encodeURIComponent(since)}`
      );
      const list = Array.isArray(missed) ? missed : [];
      let newest = since;
      const fresh = [];
      for (const message of list) {
        if (!message?.id) continue;
        if (message.created_at && message.created_at > newest) {
          newest = message.created_at;
        }
        if (message.recipient_id !== userId) continue;
        if (seenIncomingIdsRef.current.has(message.id)) continue;
        rememberIncomingId(message.id);
        fresh.push(message);
      }
      if (!lastSeenAtRef.current || newest > lastSeenAtRef.current) {
        lastSeenAtRef.current = newest;
      }
      needsResumeRef.current = false;
      resumeSinceRef.current = null;
      if (fresh.length > 0) {
        notifyRef.current();
        fresh.forEach(openChatForMessage);
      }
    } catch {
      // Best-effort; the next reconnect/focus/poll retries with the same since.
    } finally {
      syncingRef.current = false;
    }
  }, [apiFetch, userId, openChatForMessage, rememberIncomingId]);

  // The first server_time sets our baseline. A later change means we
  // reconnected, so recover anything sent while the socket was down.
  useEffect(() => {
    if (!serverTime) return;
    if (!hasConnectedRef.current) {
      hasConnectedRef.current = true;
      lastSeenAtRef.current = serverTime;
      needsResumeRef.current = false;
      resumeSinceRef.current = null;
      return;
    }
    syncMissedMessages();
  }, [serverTime, syncMissedMessages]);

  useEffect(() => {
    if (!socket || !userId) return undefined;

    const onDisconnect = (reason) => {
      if (reason === "io client disconnect") return;
      // Snapshot before live messages after reconnect can advance the mark.
      if (!needsResumeRef.current && lastSeenAtRef.current) {
        resumeSinceRef.current = lastSeenAtRef.current;
        needsResumeRef.current = true;
      }
    };

    const onNewMessage = (payload) => {
      const { id, sender_id, recipient_id, sender_username, created_at } =
        payload || {};
      if (!id) return;
      if (
        created_at &&
        (!lastSeenAtRef.current || created_at > lastSeenAtRef.current)
      ) {
        lastSeenAtRef.current = created_at;
      }
      if (userId === sender_id) {
        // Echo of a message I sent (possibly from another device/tab).
        const otherUser = friendsRef.current.find(
          (friend) => friend.id === recipient_id
        );
        if (otherUser) openFriendChatRef.current(otherUser);
      } else if (userId === recipient_id) {
        if (seenIncomingIdsRef.current.has(id)) return;
        rememberIncomingId(id);
        notifyRef.current();
        openChatForMessage({ sender_id, sender_username });
      }
    };

    const onCatchUpCheck = () => {
      if (document.visibilityState === "hidden") return;
      if (socket.connected) syncMissedMessages();
    };

    socket.on("disconnect", onDisconnect);
    socket.on("new_message", onNewMessage);
    window.addEventListener("online", onCatchUpCheck);
    document.addEventListener("visibilitychange", onCatchUpCheck);
    window.addEventListener("focus", onCatchUpCheck);
    const pollId = setInterval(() => {
      if (socket.connected) syncMissedMessages();
    }, MISSED_POLL_MS);

    return () => {
      socket.off("disconnect", onDisconnect);
      socket.off("new_message", onNewMessage);
      window.removeEventListener("online", onCatchUpCheck);
      document.removeEventListener("visibilitychange", onCatchUpCheck);
      window.removeEventListener("focus", onCatchUpCheck);
      clearInterval(pollId);
    };
  }, [
    socket,
    userId,
    syncMissedMessages,
    rememberIncomingId,
    openChatForMessage,
  ]);

  return (
    <>
      {friends.length > 0 && (
        <section className="chats-section">
          <h3>Chat with friends:</h3>
          <ul className="chats-friends-list">
            {friends.map((f) => (
              <li key={f.id}>
                <PresenceDot userId={f.id} />
                <span className="chat-friend-name">{f.username}</span>
                {!selectedFriends.some((friend) => friend.id === f.id) && (
                  <button
                    type="button"
                    className="open-chat"
                    onClick={() => openFriendChat(f)}
                    aria-label={`Open chat with ${f.username}`}
                  >
                    💬
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {selectedFriends.map((friend) => (
        <ChatWindow
          key={friend.id}
          friend_recipient={friend}
          closeChat={closeFriendChat}
        />
      ))}
    </>
  );
}
