import { useEffect, useRef, useState } from "react";

export default function useCurrentlyWriting(
  watchableElement,
  socket,
  user,
  recipient_id
) {
  const timeoutIAmWriting = useRef(null);
  const timeoutHeIsWriting = useRef(null);
  const timeoutWait = useRef(null);
  const isWritingRef = useRef(false);
  const lastTimeSocketSent = useRef(0);
  const wait = useRef(false);
  const [heIsWriting, setHeIsWriting] = useState(false);

  useEffect(() => {
    const element = watchableElement.current;
    if (!user || !socket || !element) return undefined;

    const stopWriting = () => {
      clearTimeout(timeoutIAmWriting.current);
      timeoutIAmWriting.current = null;
      if (isWritingRef.current) {
        isWritingRef.current = false;
        socket.emit("i_stopped_writing", { recipient_id });
      }
    };

    const handlerHeIsWriting = (payload) => {
      if (payload.sender_id !== recipient_id) return;
      if (wait.current) return;
      setHeIsWriting(true);
      clearTimeout(timeoutHeIsWriting.current);
      timeoutHeIsWriting.current = setTimeout(() => {
        setHeIsWriting(false);
      }, 2500);
    };

    const handlerHeStoppedWriting = (payload) => {
      if (payload.sender_id !== recipient_id) return;
      setHeIsWriting(false);
      clearTimeout(timeoutHeIsWriting.current);
    };

    const handlerIAmWriting = (e) => {
      if (wait.current || e.key === "Enter") return;
      const now = Date.now();
      if (now - lastTimeSocketSent.current < 750) return;
      lastTimeSocketSent.current = now;
      isWritingRef.current = true;
      socket.emit("i_am_writing", { recipient_id });
      clearTimeout(timeoutIAmWriting.current);
      timeoutIAmWriting.current = setTimeout(stopWriting, 1000);
    };

    const handlerNewMessage = (payload) => {
      if (payload.sender_id === user.id) {
        stopWriting();
      } else if (
        payload.recipient_id === user.id &&
        payload.sender_id === recipient_id
      ) {
        wait.current = true;
        setHeIsWriting(false);
        clearTimeout(timeoutWait.current);
        timeoutWait.current = setTimeout(() => {
          wait.current = false;
        }, 1500);
      }
    };

    element.addEventListener("keyup", handlerIAmWriting);
    socket.on("he_is_writing", handlerHeIsWriting);
    socket.on("he_stopped_writing", handlerHeStoppedWriting);
    socket.on("new_message", handlerNewMessage);

    return () => {
      element.removeEventListener("keyup", handlerIAmWriting);
      socket.off("he_is_writing", handlerHeIsWriting);
      socket.off("he_stopped_writing", handlerHeStoppedWriting);
      socket.off("new_message", handlerNewMessage);
      stopWriting();
      clearTimeout(timeoutHeIsWriting.current);
      clearTimeout(timeoutWait.current);
      wait.current = false;
      setHeIsWriting(false);
    };
  }, [user, socket, watchableElement, recipient_id]);

  return { heIsWriting };
}
