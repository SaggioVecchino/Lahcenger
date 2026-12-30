import { useEffect } from "react";
import { API_PUSH_REGISTER } from "../services/constants";

// Sent by the Android app when it has news for the page.
const APP_EVENT = "lahcenger-app";

/**
 * Connects the page to the Android app (see mobile/), which provides
 * `window.LahcengerApp` when push notifications are set up. Does nothing in a
 * normal browser.
 */
export default function useAndroidApp({
  userId,
  apiFetch,
  friends,
  openFriendChat,
}) {
  // Tell the backend which phone to notify for this login.
  useEffect(() => {
    const app = window.LahcengerApp;
    if (!app || !userId) return undefined;
    let registered = null;
    const register = () => {
      const id = app.getRegistrationId();
      if (!id || id === registered) return;
      registered = id;
      apiFetch(API_PUSH_REGISTER, {
        method: "POST",
        body: JSON.stringify({ registration_id: id }),
      }).catch(() => {
        registered = null;
      });
    };
    register();
    window.addEventListener(APP_EVENT, register);
    return () => window.removeEventListener(APP_EVENT, register);
  }, [userId, apiFetch]);

  // Open the right chat after a tap on a notification.
  useEffect(() => {
    const app = window.LahcengerApp;
    if (!app || friends.length === 0) return undefined;
    const openChat = () => {
      const senderId = app.takeChatToOpen();
      const friend = friends.find((f) => f.id === senderId);
      if (friend) openFriendChat(friend);
    };
    openChat();
    window.addEventListener(APP_EVENT, openChat);
    return () => window.removeEventListener(APP_EVENT, openChat);
  }, [friends, openFriendChat]);
}
