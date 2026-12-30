import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useAuth } from "../contexts/AuthContext";
import { API_MESSAGES_HISTORY } from "../services/constants";
import { findFirstUnreadMessageId } from "../services/utils";
import Message from "./Message";
import ImageLightbox from "./ImageLightbox";
import PresenceDot from "./PresenceDot";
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

// Image messages can be taller than the conversation viewport. Align them to
// their top (caption first, then image) instead of showing only their bottom.
const getLatestMessageScrollTarget = (message) =>
  message?.image_url
    ? { type: "image", messageId: message.id }
    : { type: "bottom" };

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
  const conversationContent = useRef(null);
  const scrollSpacer = useRef(null);
  const fileInput = useRef(null);
  const { heIsWriting } = useCurrentlyWriting(
    messageInput,
    socket,
    user,
    friend_recipient.id
  );

  // Scroll anchoring. `scrollTargetRef` stays active until the user scrolls
  // away (or a newer message switches it to the bottom), so late-loading images
  // can grow without moving the first unread/image message (or the bottom edge).
  const scrollTargetRef = useRef(null);
  const expectedScrollTopRef = useRef(null);
  const initialScrollPendingRef = useRef(true);

  const applyScrollTarget = useCallback(() => {
    const container = conversation.current;
    const content = conversationContent.current;
    const target = scrollTargetRef.current;
    if (!container || !target) return;
    const spacer = scrollSpacer.current;

    if (target.messageId) {
      const messageElement = container.querySelector(
        `[data-message-id="${target.messageId}"]`
      );
      if (messageElement) {
        const containerRect = container.getBoundingClientRect();
        const messageRect = messageElement.getBoundingClientRect();
        const containerStyles = window.getComputedStyle(container);
        const paddingTop = parseFloat(containerStyles.paddingTop) || 0;
        const paddingBottom = parseFloat(containerStyles.paddingBottom) || 0;
        const desiredScrollTop = Math.max(
          0,
          container.scrollTop +
            messageRect.top -
            containerRect.top -
            container.clientTop -
            paddingTop
        );
        const isImageMessage =
          target.type === "image" ||
          Boolean(messageElement.querySelector(".chat-image"));

        // To place the top of an image message at the top of the viewport,
        // there must be enough scrollable content below it. Add a temporary
        // bottom spacer when the image (plus following messages) is shorter
        // than the conversation viewport; otherwise the browser clamps
        // scrollTop and only shows the message's bottom. Measure the content
        // itself (not container.scrollHeight, which is clamped to at least
        // clientHeight) so this also works for short conversations.
        let requiredSpacer = 0;
        if (isImageMessage && spacer && content) {
          const currentSpacer = parseFloat(spacer.style.height) || 0;
          const baseScrollHeight =
            Math.max(0, content.scrollHeight - currentSpacer) +
            paddingTop +
            paddingBottom;
          requiredSpacer = Math.max(
            0,
            Math.ceil(
              desiredScrollTop + container.clientHeight - baseScrollHeight
            )
          );
        }
        if (spacer) {
          const nextHeight = `${requiredSpacer}px`;
          if (spacer.style.height !== nextHeight) {
            spacer.style.height = nextHeight;
          }
        }
        container.scrollTop = desiredScrollTop;
        expectedScrollTopRef.current = container.scrollTop;
        return;
      }
    }

    // Text-only all-read conversations and newly arrived text messages pin to
    // the bottom.
    if (spacer && spacer.style.height !== "0px") {
      spacer.style.height = "0px";
    }
    container.scrollTop = container.scrollHeight;
    expectedScrollTopRef.current = container.scrollTop;
  }, []);

  const closeAttachmentPreview = useCallback(() => setPreviewOpen(false), []);

  useEffect(() => {
    messageInput.current?.focus();
  }, []);

  // Load conversation history; merge with anything that arrived over the
  // socket while the request was in flight.
  useEffect(() => {
    let ignore = false;
    initialScrollPendingRef.current = true;
    scrollTargetRef.current = null;
    expectedScrollTopRef.current = null;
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
      scrollTargetRef.current = getLatestMessageScrollTarget(payload);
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

  // Decide the initial position once history is rendered: top of the first
  // unread message, or bottom when everything is already read. Afterwards
  // re-apply the active target whenever messages or the typing row change.
  useLayoutEffect(() => {
    if (loading) return;
    if (initialScrollPendingRef.current) {
      initialScrollPendingRef.current = false;
      const firstUnreadId = findFirstUnreadMessageId(
        messages,
        user?.id,
        friend_recipient.id
      );
      scrollTargetRef.current = firstUnreadId
        ? { type: "unread", messageId: firstUnreadId }
        : getLatestMessageScrollTarget(messages[messages.length - 1]);
    } else if (heIsWriting) {
      scrollTargetRef.current = getLatestMessageScrollTarget(
        messages[messages.length - 1]
      );
    }
    if (scrollTargetRef.current) applyScrollTarget();
  }, [
    loading,
    messages,
    heIsWriting,
    user?.id,
    friend_recipient.id,
    applyScrollTarget,
  ]);

  // Images have no known height until they load. Re-apply the active anchor
  // whenever the content resizes or an image finishes loading so variable
  // image heights do not push the target out of place.
  useEffect(() => {
    const container = conversation.current;
    const content = conversationContent.current;
    if (!container || !content) return undefined;

    // ResizeObserver callbacks must not resize the observed element
    // synchronously, or browsers report "ResizeObserver loop completed with
    // undelivered notifications". Our scroll spacer changes the content height
    // on purpose, so defer re-alignment to the next animation frame.
    let frameId = null;
    const scheduleReapply = () => {
      if (frameId !== null) return;
      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        if (scrollTargetRef.current) applyScrollTarget();
      });
    };
    const reapplyTarget = () => {
      if (scrollTargetRef.current) applyScrollTarget();
    };

    let observer = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(scheduleReapply);
      observer.observe(content);
    }
    const onImageLoad = (event) => {
      if (event.target instanceof HTMLImageElement) reapplyTarget();
    };
    container.addEventListener("load", onImageLoad, true);

    return () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      if (observer) observer.disconnect();
      container.removeEventListener("load", onImageLoad, true);
    };
  }, [applyScrollTarget]);

  // Stop auto-anchoring as soon as the user manually scrolls away, so a
  // late image load cannot snap them back.
  useEffect(() => {
    const container = conversation.current;
    if (!container) return undefined;
    const onScroll = () => {
      if (!scrollTargetRef.current) return;
      const expected = expectedScrollTopRef.current;
      if (
        expected !== null &&
        Math.abs(container.scrollTop - expected) > 2
      ) {
        scrollTargetRef.current = null;
      }
    };
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => container.removeEventListener("scroll", onScroll);
  }, []);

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
            <PresenceDot userId={friend_recipient.id} />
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
          <div className="conversation-content" ref={conversationContent}>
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
            <div
              className="conversation-scroll-spacer"
              ref={scrollSpacer}
              aria-hidden="true"
            />
          </div>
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
