import { useCallback, useEffect, useRef } from "react";
import notificationSound from "../assets/notification.mp3";

export default function useNotification() {
  const audioRef = useRef(null);
  const isPlayingRef = useRef(false);

  useEffect(() => {
    const audio = new Audio(notificationSound);
    audio.preload = "auto";
    audioRef.current = audio;
    return () => {
      audio.pause();
      audioRef.current = null;
    };
  }, []);

  const checkConditionAndNotify = useCallback(async () => {
    // The Android app shows its own notification, with its own sound.
    if (window.LahcengerApp) return;
    const isActivelyViewing =
      document.visibilityState === "visible" && document.hasFocus();
    if (isActivelyViewing) return;
    const audio = audioRef.current;
    if (!audio || isPlayingRef.current) return;
    isPlayingRef.current = true;
    try {
      audio.currentTime = 0;
      await audio.play();
    } catch {
      // Browsers block autoplay until the user has interacted with the page.
    } finally {
      setTimeout(() => {
        isPlayingRef.current = false;
      }, 100);
    }
  }, []);

  return { checkConditionAndNotify };
}
