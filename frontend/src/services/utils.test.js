import { BACKEND_URI, LOCAL_STORAGE_NAME } from "./constants";
import {
  extractTokenFromSession,
  extractUserFromSession,
  findFirstUnreadMessageId,
  getPasswordStrength,
  isPasswordAcceptable,
  resolveMediaUrl,
} from "./utils";

beforeEach(() => {
  localStorage.clear();
});

test("resolveMediaUrl prefixes server-relative paths with the backend origin", () => {
  expect(resolveMediaUrl("/uploads/a.png?token=x")).toBe(
    `${BACKEND_URI}/uploads/a.png?token=x`
  );
  expect(resolveMediaUrl("https://cdn.example.com/a.png")).toBe(
    "https://cdn.example.com/a.png"
  );
  expect(resolveMediaUrl("data:image/png;base64,abc")).toBe(
    "data:image/png;base64,abc"
  );
  expect(resolveMediaUrl(null)).toBeNull();
});

test("session helpers tolerate corrupted storage", () => {
  localStorage.setItem(LOCAL_STORAGE_NAME, "{not json");
  expect(extractUserFromSession()).toBeNull();
  expect(extractTokenFromSession()).toBe("");
});

test("session helpers read stored token and user", () => {
  localStorage.setItem(
    LOCAL_STORAGE_NAME,
    JSON.stringify({ token: "t1", id: "u1", username: "alice" })
  );
  expect(extractTokenFromSession()).toBe("t1");
  expect(extractUserFromSession()).toEqual({ id: "u1", username: "alice" });
});

test("password policy requires 8+ chars with letters and digits", () => {
  expect(isPasswordAcceptable("password123")).toBe(true);
  expect(isPasswordAcceptable("short1")).toBe(false);
  expect(isPasswordAcceptable("onlyletters")).toBe(false);
  expect(isPasswordAcceptable("12345678")).toBe(false);
  expect(isPasswordAcceptable(null)).toBe(false);
});

test("getPasswordStrength fills criteria from 0 to 5", () => {
  expect(getPasswordStrength("")).toMatchObject({ score: 0, label: "" });
  expect(getPasswordStrength("abc")).toMatchObject({
    score: 1,
    label: "Very weak",
  });
  expect(getPasswordStrength("abcdefgh")).toMatchObject({ score: 2 });
  expect(getPasswordStrength("password123")).toMatchObject({
    score: 3,
    label: "Fair",
  });
  expect(getPasswordStrength("Password123")).toMatchObject({
    score: 4,
    label: "Good",
  });
  expect(getPasswordStrength("Password123!")).toMatchObject({
    score: 5,
    label: "Strong",
  });
  expect(getPasswordStrength(null)).toMatchObject({ score: 0 });
});

test("findFirstUnreadMessageId ignores read messages and my own messages", () => {
  const messages = [
    { id: "m1", sender_id: "friend", recipient_id: "me", status: "read" },
    { id: "m2", sender_id: "me", recipient_id: "friend", status: "sent" },
    { id: "m3", sender_id: "friend", recipient_id: "me", status: "received" },
    { id: "m4", sender_id: "friend", recipient_id: "me", status: "sent" },
  ];
  expect(findFirstUnreadMessageId(messages, "me", "friend")).toBe("m3");
  expect(
    findFirstUnreadMessageId(
      messages.filter((message) => message.status === "read"),
      "me",
      "friend"
    )
  ).toBeNull();
  expect(findFirstUnreadMessageId(messages, null, "friend")).toBeNull();
});
