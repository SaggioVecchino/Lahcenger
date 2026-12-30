import { useEffect } from "react";
import MessageStatus from "./MessageStatus";
import { resolveMediaUrl } from "../services/utils";

export default function Message({
  message,
  userId,
  isLastMessage,
  messageArea,
  socket,
}) {
  const { id: message_id, sender_id, content, image_url, status, created_at } =
    message;
  const meSender = userId === sender_id;

  // Recipient acknowledges receipt of the newest incoming message.
  useEffect(() => {
    if (!socket || !isLastMessage || meSender || status !== "sent") return;
    socket.emit("i_received_message", { message_id });
  }, [socket, isLastMessage, meSender, status, message_id, created_at]);

  // Recipient marks the newest incoming message as read when the composer is
  // focused and the tab is visible, or as soon as the composer gets focus.
  useEffect(() => {
    if (!socket || !isLastMessage || meSender || status === "read") {
      return undefined;
    }
    const element = messageArea?.current;
    if (!element) return undefined;
    const isReading =
      document.activeElement === element &&
      document.visibilityState === "visible" &&
      document.hasFocus();
    if (isReading) {
      socket.emit("i_read_message", { message_id });
      return undefined;
    }
    const handler = () => {
      socket.emit("i_read_message", { message_id });
    };
    element.addEventListener("focus", handler);
    return () => element.removeEventListener("focus", handler);
  }, [
    socket,
    isLastMessage,
    meSender,
    status,
    message_id,
    messageArea,
    created_at,
  ]);

  return (
    <div>
      <div
        className={meSender ? "me-sender-container" : "me-receiver-container"}
      >
        {meSender && <MessageStatus status={status} />}
        <div className={meSender ? "me-sender" : "me-receiver"}>
          {content}
          {image_url && (
            <img
              src={resolveMediaUrl(image_url)}
              alt="Shared attachment"
              className="chat-image"
            />
          )}
        </div>
      </div>
    </div>
  );
}
