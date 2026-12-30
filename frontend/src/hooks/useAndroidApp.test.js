import { act, renderHook } from "@testing-library/react";
import useAndroidApp from "./useAndroidApp";
import { API_PUSH_REGISTER } from "../services/constants";

const friends = [{ id: "bob", username: "bob" }];
const appEvent = () =>
  act(() => {
    window.dispatchEvent(new Event("lahcenger-app"));
  });

afterEach(() => {
  delete window.LahcengerApp;
});

test("does nothing in a normal browser", () => {
  const apiFetch = jest.fn();
  renderHook(() =>
    useAndroidApp({ userId: "me", apiFetch, friends, openFriendChat: jest.fn() })
  );
  expect(apiFetch).not.toHaveBeenCalled();
});

test("registers the phone once its id is known", () => {
  const apiFetch = jest.fn(() => Promise.resolve({}));
  let id = "";
  window.LahcengerApp = {
    getRegistrationId: () => id,
    takeChatToOpen: () => "",
  };
  const openFriendChat = jest.fn();
  renderHook(() =>
    useAndroidApp({ userId: "me", apiFetch, friends, openFriendChat })
  );
  expect(apiFetch).not.toHaveBeenCalled();

  id = "phone-id-123";
  appEvent();
  appEvent();
  expect(apiFetch).toHaveBeenCalledTimes(1);
  expect(apiFetch).toHaveBeenCalledWith(API_PUSH_REGISTER, {
    method: "POST",
    body: JSON.stringify({ registration_id: "phone-id-123" }),
  });
  expect(openFriendChat).not.toHaveBeenCalled();
});

test("opens the chat of the tapped notification", () => {
  const chats = ["bob", "", "stranger"];
  window.LahcengerApp = {
    getRegistrationId: () => "",
    takeChatToOpen: () => chats.shift(),
  };
  const openFriendChat = jest.fn();
  renderHook(() =>
    useAndroidApp({ userId: "me", apiFetch: jest.fn(), friends, openFriendChat })
  );
  expect(openFriendChat).toHaveBeenCalledWith(friends[0]);
  appEvent();
  appEvent();
  expect(openFriendChat).toHaveBeenCalledTimes(1);
});
