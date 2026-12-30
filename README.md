# 💬 Messaging App

A real-time, full-stack chat app — React on the front, Flask + Socket.IO on the back. Add friends, send messages and images, and watch those little "read" ticks light up. ✨

---

## 🚀 Features

- 🔐 **JWT auth** — signup, login, logout with token revocation (by `jti`)
- 👥 **Friend system** — typo-tolerant, relevance-ranked user search, plus send / accept / reject / cancel requests
- ⚡ **Real-time messaging** — powered by Socket.IO, no refresh needed
- ✅ **Message status** — `sent` → `received` → `read` on every message
- ✍️ **Typing indicators** — see when your friend is writing
- 🖼️ **Image sharing** — send pictures right in the chat (png / jpg / gif / webp, max 5 MB)
- 🔔 **Live notifications** — sound alert for new messages when the tab is in the background
- 🔁 **Auto-reconnect & catch-up** — reconnects indefinitely with backoff, retries on network/tab return, and recovers/notifies messages sent while offline
- 📱 **Multi-device** — same account, multiple sessions, all in sync
- 🛡️ **Hardened by default** — fail-fast secret, CORS allow-list, signed image URLs, upload validation, rate limiting
- 🐳 **Docker-ready** — dev compose runs `npm start` with live reload; production compose uses gunicorn + nginx

---

## 🧰 Tech Stack

| Layer | What's inside |
|---|---|
| 🎨 Frontend | React 19, React Router 7, Socket.IO Client |
| 🐍 Backend | Flask 3, Flask-SocketIO (threading mode), Flask-SQLAlchemy, Flask-Migrate |
| 🗄️ Database | SQLite (via SQLAlchemy) |
| 🔑 Security | PyJWT, bcrypt, itsdangerous (signed upload URLs) |
| 📦 Deploy | Docker Compose, Gunicorn, nginx |

---

## 📁 Project Structure

```
messaging_app/
├── 🐳 docker-compose.yml          # development (hot-reloading frontend)
├── 🐳 docker-compose.prod.yml     # production (gunicorn + nginx)
├── 📝 .example.env
├── 🐍 backend/
│   ├── app.py            # app factory, gunicorn entrypoint (`app:app`)
│   ├── config.py         # env-driven config + SECRET_KEY validation
│   ├── extensions.py     # db, migrate, socketio
│   ├── models.py         # User, RevokedToken, FriendRequest, Friendship, Message
│   ├── security.py       # bcrypt, JWT, auth decorators, signed upload URLs
│   ├── utils.py          # validation, image inspection, rate limiter
│   ├── sockets.py        # Socket.IO event handlers
│   ├── push.py           # Android notifications through Firebase
│   ├── presence.py       # online/offline tracking for friends
│   ├── routes/           # auth.py, friends.py, messages.py blueprints
│   ├── tests/            # pytest suite
│   ├── Dockerfile
│   ├── requirements.txt
│   └── requirements-dev.txt
├── 📱 mobile/                    # Android app (WebView), see mobile/README.md
└── ⚛️ frontend/
    ├── Dockerfile
    ├── nginx.conf
    ├── package.json
    ├── public/
    └── src/
        ├── components/   # Chats, ChatWindow, Message, FriendSearch, Requests...
        ├── contexts/     # AuthContext, SocketContext
        ├── hooks/        # useCurrentlyWriting, useNotification, useClickOutside
        ├── pages/        # Login, Signup, Dashboard
        ├── services/     # constants & utils
        └── styles/
```

---

## ⚙️ Setup

### 1️⃣ Environment

Copy the example file and fill it in:

```bash
cp .example.env .env
```

Generate a strong secret (required — the app refuses to start without one) and put it in `.env` as `SECRET_KEY=...`:

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

The backend automatically loads the project-root `.env` on startup (existing environment variables take precedence). Docker Compose reads the same file for variable interpolation.

| Variable | What it does |
|---|---|
| `SECRET_KEY` | 🔒 **Required.** JWT signing key and upload-URL signing key (min 16 chars) |
| `REACT_APP_BACKEND_URI` | Where the frontend finds the backend (e.g. `http://localhost:5000`). Read at runtime by the dev container; baked into the production build |
| `REACT_APP_SEARCH_DEBOUNCE_MS` | Delay in ms before the friend search runs after typing stops (default `1000`; Enter searches immediately). Read at runtime by the dev container; baked into the production build |
| `FRONTEND_PORT` | Host port for the frontend (compose, default `3000`) |
| `BACKEND_PORT` | Host port for the Flask API (compose, default `5000`) |
| `CORS_ORIGINS` | Comma-separated origins allowed to call the backend (default `http://localhost:3000,http://127.0.0.1:3000`) |
| `JWT_EXP_DELTA_SECONDS` | Token lifetime (optional, default 7 days) |
| `UPLOAD_URL_MAX_AGE` | Lifetime of signed image URLs in seconds (optional, default 24 h) |
| `MAX_IMAGE_BYTES` | Max decoded image size (optional, default 5 MB) |
| `FIREBASE_KEY_BASE64` | 🔒 Firebase key for Android notifications (optional, see `mobile/README.md`) |
| `MAX_MESSAGE_LENGTH` | Max message length (optional, default 5000) |

### 2️⃣ Run with Docker 🐳 (easiest)

```bash
docker compose up --build
```

Frontend → `http://localhost:3000` · Backend → `http://localhost:5000`

Compose builds a gunicorn image for the backend (with `/health` healthcheck) and a Node dev image for the frontend. The frontend container runs `npm start`, and `frontend/src` + `frontend/public` are bind-mounted from your host, so edits hot-reload in the browser without rebuilding. The SQLite DB + uploads live in the `backend_data` volume.

- Rebuild after changing `frontend/package.json` / `package-lock.json` or backend files: `docker compose up -d --build`
- Follow frontend/CRA output: `docker compose logs -f frontend`
- Use the project-root `.env` for `REACT_APP_BACKEND_URI`, `REACT_APP_SEARCH_DEBOUNCE_MS` and `CORS_ORIGINS` (the frontend container reads them from Compose environment).

**Production build** (gunicorn + nginx serving the static React bundle):

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

Rebuild this stack after any frontend/backend source or `.env` change since the static bundle and backend code are baked into the images.

### 3️⃣ Run manually 🛠️

**Backend:**

```bash
cd backend
python -m venv venv
source venv/bin/activate      # Windows: venv\Scripts\activate
pip install -r requirements.txt

python app.py                 # 👉 http://localhost:5000 (dev server, reads ../.env)
```

**Frontend:**

```bash
cd frontend
npm install
# Optional: create frontend/.env with REACT_APP_BACKEND_URI=http://localhost:5000
# and REACT_APP_SEARCH_DEBOUNCE_MS=1000 (both have defaults if unset).
# Restart `npm start` after editing it.
npm start                     # 👉 http://localhost:3000
```

### 🔧 Troubleshooting "Cannot reach the server"

1. Make sure the backend is actually running — `python app.py` exits immediately if `SECRET_KEY` is missing; check `http://localhost:5000/health`.
2. `CORS_ORIGINS` must include the exact origin shown in your browser's address bar (scheme + host + port, no trailing slash). If you open the frontend via a LAN/Tailscale IP or a different port, add that origin to `CORS_ORIGINS` in `.env` and restart the backend.
3. If the frontend is opened from another device, set `REACT_APP_BACKEND_URI` to the host's reachable address (e.g. `http://192.168.1.10:5000`) in the project-root `.env` (Docker) or `frontend/.env` (manual `npm start`), then restart the frontend container / `npm start`.

---

## 🧪 Tests

```bash
# Backend (pytest, uses a throwaway DB/uploads dir)
cd backend
pip install -r requirements-dev.txt
pytest

# Frontend (Jest + React Testing Library)
cd frontend
CI=true npm test -- --watchAll=false
```

---

## 📜 Frontend Scripts

| Command | Does what |
|---|---|
| `npm start` / `npm run dev` | 🔥 Dev server with hot reload |
| `npm run build` | 📦 Production build |
| `npm run serve` | 🌍 Serve the production build locally |
| `npm test` | 🧪 Run tests |

---

## 🔌 API Reference

All 🔒 endpoints expect `Authorization: Bearer <token>` and return JSON.

### 🔐 Auth

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/signup` | Create an account (username 3–20 chars `[A-Za-z0-9_.-]`, password 8+ with letters & digits) |
| `POST` | `/login` | Get a JWT token (+ `user_id`, `username`) |
| `POST` | `/logout` | Revoke the current token 🔒 |
| `GET` | `/check_token` | Is my token still good? 🔒 |
| `GET` | `/health` | Liveness probe |

### 👥 Users & Friends 🔒

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/users/search?q=` | Find people (literal match, max 50, excludes yourself) |
| `POST` | `/friends/send_request` | Send a friend request (`409` if already friends / pending / reverse pending) |
| `GET` | `/friends/list` | Your friends |
| `GET` | `/friends/incoming_requests` | Requests waiting on you |
| `GET` | `/friends/sent_requests` | Requests you sent |
| `POST` | `/friends/respond` | Accept or reject a pending request ✅❌ |
| `POST` | `/friends/cancel_request` | Cancel a pending sent request 🙈 |

### 💌 Messages 🔒

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/messages/history/<user_id>?limit=200&before=<ISO>` | Conversation history (friends only, max 500 per page, newest-first window returned oldest→newest) |
| `GET` | `/messages/missed?since=<ISO>` | Incoming messages created after `since` (used to catch up after reconnects) |
| `GET` | `/uploads/<filename>?token=<signed>` | Fetch a shared image (short-lived signed URL, no header needed) |

### 🔔 Push 🔒

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/push/register` | Notify this phone of new messages until logout — `{ registration_id }` (used by the Android app) |

Errors use appropriate status codes: `400` validation, `401` auth, `403` not friends, `404` missing, `409` conflict, `429` rate limited.

---

## 🛰️ Socket.IO Events

Connect with the JWT in the Socket.IO **auth payload** (not the URL):

```js
io(BACKEND_URI, { auth: { token } });
```

### 📤 Client → Server

| Event | Payload |
|---|---|
| `send_message` | `{ recipient_id, content?, image_b64?, filename? }` |
| `i_received_message` | `{ message_id }` |
| `i_read_message` | `{ message_id }` |
| `i_am_writing` | `{ recipient_id }` |
| `i_stopped_writing` | `{ recipient_id }` |

### 📥 Server → Client

| Event | Meaning |
|---|---|
| `connected` | 🤝 Handshake OK (includes `server_time` for reconnect catch-up) |
| `presence_state` | 🟢 Sent on connect — `{ online_user_ids }` (friends only) |
| `presence_changed` | 🟢 A friend came online or went offline — `{ user_id, online }` |
| `new_message` | 💬 New message (echoed to sender for multi-device sync) |
| `he_received_message` | ✅ Delivered — `{ message_id, created_at }` |
| `he_read_message` | 👀 Seen — `{ message_id, created_at }` |
| `he_is_writing` / `he_stopped_writing` | ✍️ Typing status |
| `new_request` | 🔔 New friend request |
| `request_accepted` / `request_rejected` / `request_canceled` | 📣 Request updates |
| `error` | ⚠️ Something went wrong (send errors include `recipient_id`) |

---

## 🗃️ Data Models

| Model | Holds |
|---|---|
| 👤 `User` | id, username, bcrypt password hash, created_at |
| 🚫 `RevokedToken` | jti, revoked_at — killed tokens stay dead (expired entries are pruned) |
| 📨 `FriendRequest` | from/to user, status, timestamps |
| 🤝 `Friendship` | bidirectional friend links (unique `(user_id, friend_id)`) |
| 💬 `Message` | sender, recipient, content, image_path, status |

---

## 🔐 Security Notes

- 🧂 Passwords hashed with **bcrypt**; login equalises timing for unknown users
- 📏 Password rules: min **8 characters**, letters **and** numbers (enforced server-side)
- ⏳ JWTs expire after **7 days**; logout revokes the token by `jti` — live sockets are cut off too
- 🚪 Users join private Socket.IO rooms (`user_<id>`) so events only reach the right person
- 🌐 **CORS allow-list** (`CORS_ORIGINS`) for both HTTP and Socket.IO
- 🖼️ Uploads are **validated by magic bytes** (png/jpg/gif/webp), size-capped, stored once per unique content (**SHA-256** filename) with a server-chosen extension, and served via **signed, expiring URLs** with `nosniff`
- 🚦 **Rate limits** on login, signup, search and socket messaging
- 🔐 No default secret — the app **fails fast** if `SECRET_KEY` is missing or too short

### ⚠️ Scaling notes

- Run **one backend worker** as configured: Socket.IO rooms and the rate limiter live in process memory. To scale horizontally, add a message queue (e.g. Redis) for Socket.IO and move rate limiting to a shared store.
- The JWT is stored in `localStorage` (simple, but XSS-exposed); for higher-assurance deployments prefer an httpOnly cookie.

---

Happy chatting! 🎊
