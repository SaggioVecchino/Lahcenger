const rawBackendUri = process.env?.REACT_APP_BACKEND_URI;
const fallbackBackendUri = "http://localhost:5000";

export const BACKEND_URI = (
  rawBackendUri?.trim() || fallbackBackendUri
).replace(/\/$/, "");

const DEFAULT_SEARCH_DEBOUNCE_MS = 1000;
const parsedSearchDebounceMs = Number.parseInt(
  process.env?.REACT_APP_SEARCH_DEBOUNCE_MS,
  10
);

// Delay before searching as the user types. Set REACT_APP_SEARCH_DEBOUNCE_MS
// to a non-negative number of milliseconds; invalid values fall back to 1s.
export const SEARCH_DEBOUNCE_MS =
  Number.isFinite(parsedSearchDebounceMs) && parsedSearchDebounceMs >= 0
    ? parsedSearchDebounceMs
    : DEFAULT_SEARCH_DEBOUNCE_MS;

// Reuse a successful search response for this long before requesting the same
// query from the backend again.
export const SEARCH_CACHE_TTL_MS = 10000;

export const LOCAL_STORAGE_NAME = "user_infos";
export const ACCEPT_REQUEST = "accept";
export const REJECT_REQUEST = "reject";
export const API_LOGOUT = `${BACKEND_URI}/logout`;
export const API_LOGIN = `${BACKEND_URI}/login`;
export const API_SIGNUP = `${BACKEND_URI}/signup`;
export const API_CHECK_TOKEN = `${BACKEND_URI}/check_token`;
export const API_FRIENDS_LIST = `${BACKEND_URI}/friends/list`;
export const API_FRIENDS_INCOMING_REQUESTS = `${BACKEND_URI}/friends/incoming_requests`;
export const API_FRIENDS_SENT_REQUESTS = `${BACKEND_URI}/friends/sent_requests`;
export const API_FRIENDS_SEND_REQUEST = `${BACKEND_URI}/friends/send_request`;
export const API_FRIENDS_CANCEL_REQUEST = `${BACKEND_URI}/friends/cancel_request`;
export const API_FRIENDS_RESPOND = `${BACKEND_URI}/friends/respond`;
export const API_MESSAGES_HISTORY = `${BACKEND_URI}/messages/history`;
export const API_MESSAGES_MISSED = `${BACKEND_URI}/messages/missed`;
export const API_PUSH_REGISTER = `${BACKEND_URI}/push/register`;
export const API_USERS_SEARCH = `${BACKEND_URI}/users/search?`;
