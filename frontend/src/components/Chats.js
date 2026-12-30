import { useEffect } from "react";
import ChatWindow from "./ChatWindow";
import { useAuth } from "../contexts/AuthContext";
import useNotification from "../hooks/useNotification";
import { useSocket } from "../contexts/SocketContext";

export default function Chats({
  friends,
  selectedFriends,
  openFriendChat,
  closeFriendChat,
}) {
  const { user } = useAuth();
  const { socket } = useSocket();
  const { checkConditionAndNotify } = useNotification();
  const userId = user?.id;

  useEffect(() => {
    if (!socket || !userId) return undefined;

    const handler = (payload) => {
      const { sender_id, recipient_id, sender_username } = payload || {};
      if (userId === sender_id) {
        // Echo of a message I sent (possibly from another device/tab).
        const other_user = friends.find((e) => e.id === recipient_id);
        if (!other_user) return;
        openFriendChat(other_user);
      } else if (userId === recipient_id) {
        checkConditionAndNotify();
        openFriendChat({ id: sender_id, username: sender_username });
      }
    };

    socket.on("new_message", handler);
    return () => socket.off("new_message", handler);
  }, [
    user,
    userId,
    socket,
    friends,
    openFriendChat,
    checkConditionAndNotify,
  ]);

  return (
    <>
      {friends.length > 0 && (
        <div>
          <h3>Chat with friends:</h3>
          <ul>
            {friends.map((f) => (
              <li key={f.id}>
                {f.username}{" "}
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
        </div>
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
