import { BACKEND_URI, LOCAL_STORAGE_NAME } from "./constants";
import {
  extractTokenFromSession,
  extractUserFromSession,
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
