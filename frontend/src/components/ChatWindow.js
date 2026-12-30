import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../contexts/AuthContext";
import { API_MESSAGES_HISTORY } from "../services/constants";
import Message from "./Message";
import ImageLightbox from "./ImageLightbox";
import "../styles/chat.css";
import sendIconButton from "../assets/sendIcon.png";
import useCurrentlyWriting from "../hooks/useCurrentlyWriting";
import { useSocket } from "../contexts/SocketContext";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
];

const mergeMessages = (history, existing) => {
  const byId = new Map();
  [...history, ...existing].forEach((message) => {
    if (message?.id) byId.set(message.id, message);
  });
  return Array.from(byId.values()).sort((a, b) => {
    if (a.created_at === b.created_at) return 0;
    return a.created_at < b.created_at ? -1 : 1;
  });
};

export default function ChatWindow({ friend_recipient, closeChat }) {
  const { apiFetch, user } = useAuth();
  const { socket, serverTime } = useSocket();
  const [msgContent, setMsgContent] = useState("");
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [attachment, setAttachment] = useState(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const messageInput = useRef(null);
  const conversation = useRef(null);
  const fileInput = useRef(null);
  const { heIsWriting } = useCurrentlyWriting(
    messageInput,
    socket,
    user,
    friend_recipient.id
  );

  const closeAttachmentPreview = useCallback(() => setPreviewOpen(false), []);

  useEffect(() => {
    messageInput.current?.focus();
  }, []);

  // Load conversation history; merge with anything that arrived over the
  // socket while the request was in flight.
  useEffect(() => {
    let ignore = false;
    setLoading(true);
    setError(null);
    apiFetch(`${API_MESSAGES_HISTORY}/${friend_recipient.id}`)
      .then((msgs) => {
        if (ignore) return;
        setMessages((prev) =>
          mergeMessages(Array.isArray(msgs) ? msgs : [], prev)
        );
      })
      .catch((err) => {
        if (ignore) return;
        setError(err.message || "Could not load messages.");
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [apiFetch, friend_recipient.id]);

  // After a reconnect, merge any messages that were sent while offline.
  const lastServerTimeRef = useRef(null);
  useEffect(() => {
    if (!serverTime) return undefined;
    const isFirst = lastServerTimeRef.current === null;
    lastServerTimeRef.current = serverTime;
    if (isFirst) return undefined;
    let ignore = false;
    apiFetch(`${API_MESSAGES_HISTORY}/${friend_recipient.id}`)
      .then((msgs) => {
        if (ignore) return;
        setMessages((prev) =>
          mergeMessages(Array.isArray(msgs) ? msgs : [], prev)
        );
      })
      .catch(() => {
        // Silent: initial load and live socket events still work.
      });
    return () => {
      ignore = true;
    };
  }, [serverTime, apiFetch, friend_recipient.id]);

  // Incoming and outgoing messages for this conversation.
  useEffect(() => {
    if (!socket) return undefined;
    const onNewMessage = (payload) => {
      if (!payload?.id) return;
      if (
        payload.sender_id !== friend_recipient.id &&
        payload.recipient_id !== friend_recipient.id
      ) {
        return;
      }
      setMessages((prev) =>
        prev.some((m) => m.id === payload.id) ? prev : [...prev, payload]
      );
    };
    socket.on("new_message", onNewMessage);
    return () => socket.off("new_message", onNewMessage);
  }, [socket, friend_recipient.id]);

  // Delivery/read receipts update every one of my messages up to the
  // acknowledged message (the server stores them cumulatively).
  useEffect(() => {
    if (!socket || !user?.id) return undefined;
    const myId = user.id;

    const applyStatus = (payload, fromStatuses, toStatus) => {
      if (!payload) return;
      const { message_id, created_at } = payload;
      setMessages((prev) =>
        prev.map((m) => {
          if (m.sender_id !== myId || !fromStatuses.includes(m.status)) {
            return m;
          }
          const affected = created_at
            ? m.created_at <= created_at
            : m.id === message_id;
          return affected ? { ...m, status: toStatus } : m;
        })
      );
    };

    const onReceived = (payload) =>
      applyStatus(payload, ["sent"], "received");
    const onRead = (payload) =>
      applyStatus(payload, ["sent", "received"], "read");

    socket.on("he_received_message", onReceived);
    socket.on("he_read_message", onRead);
    return () => {
      socket.off("he_received_message", onReceived);
      socket.off("he_read_message", onRead);
    };
  }, [socket, user?.id]);

  // Surface server-side send errors for this conversation.
  useEffect(() => {
    if (!socket) return undefined;
    const onError = (payload) => {
      if (
        payload?.recipient_id &&
        payload.recipient_id !== friend_recipient.id
      ) {
        return;
      }
      setError(payload?.message || "Something went wrong.");
    };
    socket.on("error", onError);
    return () => socket.off("error", onError);
  }, [socket, friend_recipient.id]);

  useEffect(() => {
    const element = conversation.current;
    if (element) {
      element.scrollTop = element.scrollHeight;
    }
  }, [messages, heIsWriting]);

  const sendMessage = useCallback(() => {
    if (!socket || !friend_recipient) return;
    const content = msgContent.trim();
    if (!content && !attachment) return;
    if (!socket.connected) {
      setError("Not connected. Please wait a moment and try again.");
      return;
    }
    const payload = { recipient_id: friend_recipient.id };
    if (content) payload.content = content;
    if (attachment) {
      payload.image_b64 = attachment.dataUrl;
      payload.filename = attachment.name;
    }
    socket.emit("send_message", payload);
    setMsgContent("");
    setAttachment(null);
    setPreviewOpen(false);
    setError(null);
    if (fileInput.current) fileInput.current.value = "";
  }, [attachment, friend_recipient, msgContent, socket]);

  const onSubmit = (e) => {
    e.preventDefault();
    sendMessage();
  };

  const onKeyDown = (e) => {
    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.nativeEvent.isComposing
    ) {
      e.preventDefault();
      sendMessage();
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setError("Unsupported image type (png, jpg, gif or webp only).");
      e.target.value = "";
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError("Image is too large (max 5 MB).");
      e.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAttachment({ name: file.name, dataUrl: reader.result });
      setPreviewOpen(false);
      setError(null);
    };
    reader.onerror = () => setError("Could not read the selected image.");
    reader.readAsDataURL(file);
  };

  const removeAttachment = () => {
    setAttachment(null);
    setPreviewOpen(false);
    if (fileInput.current) fileInput.current.value = "";
  };

  return (
    <div className="chat-window-container">
      <div className="chat-window">
        <header>
          <div>
            {friend_recipient.username} {heIsWriting ? "is writing..." : null}
          </div>
          <div>
            <button
              type="button"
              className="btn btn-light btn-sm"
              onClick={() => closeChat(friend_recipient)}
            >
              Close this chat
            </button>
          </div>
        </header>
        <div className="conversation" ref={conversation} aria-live="polite">
          {loading && <div className="chat-info">Loading messages...</div>}
          {!loading && messages.length === 0 && (
            <div className="chat-info">No messages yet. Say hi!</div>
          )}
          {messages.map((message, index) => (
            <Message
              key={message.id}
              message={message}
              userId={user?.id}
              isLastMessage={index === messages.length - 1}
              messageArea={messageInput}
              socket={socket}
            />
          ))}
          {heIsWriting && (
            <div className="me-receiver-container">
              <div className="me-receiver is-writing">
                {friend_recipient.username} is writing...
              </div>
            </div>
          )}
        </div>
        {error && (
          <div className="form-error chat-error" role="alert">
            {error}
          </div>
        )}
        <div className="chat-input-container">
          <form onSubmit={onSubmit}>
            {attachment && previewOpen && (
              <ImageLightbox
                src={attachment.dataUrl}
                alt="Attachment preview enlarged"
                onClose={closeAttachmentPreview}
              />
            )}
            {attachment && (
              <div className="attachment-preview">
                <button
                  type="button"
                  className="attachment-preview-image-button"
                  onClick={() => setPreviewOpen(true)}
                  aria-label="View attachment full size"
                >
                  <img src={attachment.dataUrl} alt="Attachment preview" />
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={removeAttachment}
                >
                  Remove image
                </button>
              </div>
            )}
            <textarea
              ref={messageInput}
              rows={3}
              className="chat-input"
              value={msgContent}
              onChange={(e) => setMsgContent(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Type message"
              aria-label={`Message ${friend_recipient.username}`}
            />
            <div className="chat-input-actions">
              <label className="attach-button" title="Attach an image">
                <span aria-hidden="true">📎</span>
                <input
                  ref={fileInput}
                  type="file"
                  accept={ALLOWED_IMAGE_TYPES.join(",")}
                  onChange={handleFileChange}
                  aria-label="Attach an image"
                  hidden
                />
              </label>
              <button
                type="submit"
                className="send-button"
                aria-label="Send message"
                disabled={!msgContent.trim() && !attachment}
              >
                <img src={sendIconButton} alt="" />
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
