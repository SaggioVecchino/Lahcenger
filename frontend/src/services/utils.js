import { BACKEND_URI, LOCAL_STORAGE_NAME } from "./constants";

const readSession = () => {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_NAME);
    const data = raw ? JSON.parse(raw) : null;
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
};

export const extractUserFromSession = () => {
  const data = readSession();
  if (data?.id != null && data?.username != null) {
    return { id: data.id, username: data.username };
  }
  return null;
};

export const extractTokenFromSession = () => {
  const data = readSession();
  if (typeof data?.token !== "string" || data.token === "") return "";
  return data.token;
};

export const isPasswordAcceptable = (password) => {
  if (typeof password !== "string" || password.length < 8) {
    return false;
  }
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  return hasLetter && hasDigit;
};

/**
 * Backend returns server-relative asset paths (e.g. "/uploads/x.png?token=...").
 * Resolve them against the backend origin so they work when the frontend is
 * served from a different origin.
 */
export const resolveMediaUrl = (url) => {
  if (!url) return null;
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  return `${BACKEND_URI}${url.startsWith("/") ? "" : "/"}${url}`;
};

const PASSWORD_STRENGTH_LABELS = [
  "",
  "Very weak",
  "Weak",
  "Fair",
  "Good",
  "Strong",
];

/**
 * Score a password from 0 to 5: length >= 8, lowercase, uppercase, number and
 * symbol. Each met criterion fills one segment of the signup strength meter.
 */
export const getPasswordStrength = (password) => {
  const value = typeof password === "string" ? password : "";
  if (!value) {
    return { score: 0, maxScore: 5, level: 0, label: "" };
  }
  const checks = [
    value.length >= 8,
    /[a-z]/.test(value),
    /[A-Z]/.test(value),
    /\d/.test(value),
    /[^A-Za-z0-9\s]/.test(value),
  ];
  const score = checks.filter(Boolean).length;
  return {
    score,
    maxScore: checks.length,
    level: score,
    label: PASSWORD_STRENGTH_LABELS[score],
  };
};

/**
 * Find the first incoming message from `friendId` that this user has not read
 * yet. Delivery status ("sent"/"received") is still unread; only "read" counts
 * as seen.
 */
export const findFirstUnreadMessageId = (messages, userId, friendId) => {
  if (!Array.isArray(messages) || !userId || !friendId) return null;
  const firstUnread = messages.find(
    (message) =>
      message?.sender_id === friendId &&
      message?.recipient_id === userId &&
      message?.status !== "read"
  );
  return firstUnread?.id ?? null;
};
