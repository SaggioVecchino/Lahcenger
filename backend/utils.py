import base64
import binascii
import hashlib
import os
import re
import threading
import time
import uuid
from collections import deque
from functools import wraps

from flask import current_app, jsonify, request

from security import build_image_url

USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,20}$")

_IMAGE_SIGNATURES = (
    (b"\x89PNG\r\n\x1a\n", "png"),
    (b"\xff\xd8\xff", "jpg"),
    (b"GIF87a", "gif"),
    (b"GIF89a", "gif"),
)


def user_room(user_id: str) -> str:
    return f"user_{user_id}"


def serialize_message(message) -> dict:
    return {
        "id": message.id,
        "sender_id": message.sender_id,
        "recipient_id": message.recipient_id,
        "content": message.content,
        "image_url": build_image_url(message.image_path),
        "status": message.status,
        "created_at": message.created_at.isoformat(),
    }


# -----------------------
# Validation
# -----------------------
def is_username_acceptable(username: str) -> bool:
    return isinstance(username, str) and USERNAME_RE.fullmatch(username) is not None


def is_password_acceptable(password: str) -> bool:
    if not isinstance(password, str) or len(password) < 8:
        return False
    has_letter = any(c.isalpha() for c in password)
    has_digit = any(c.isdigit() for c in password)
    return has_letter and has_digit


def escape_like(value: str) -> str:
    """Escape LIKE wildcards so user input is matched literally."""
    return (
        value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    )


# -----------------------
# Image uploads
# -----------------------
def sniff_image_extension(data: bytes):
    for signature, extension in _IMAGE_SIGNATURES:
        if data.startswith(signature):
            return extension
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def decode_image_b64(image_b64, max_bytes: int):
    """Decode a data URL or raw base64 image into (bytes, extension).

    The file type is derived from magic bytes, never from a client-supplied
    filename. Raises ValueError with a user-safe message on any problem.
    """
    if not isinstance(image_b64, str) or not image_b64.strip():
        raise ValueError("invalid image data")
    payload = image_b64.strip()
    if payload.startswith("data:"):
        try:
            header, payload = payload.split(",", 1)
        except ValueError:
            raise ValueError("invalid image data")
        if "base64" not in header:
            raise ValueError("image must be base64 encoded")
    payload = "".join(payload.split())
    if len(payload) > (max_bytes * 4 // 3) + 8:
        raise ValueError("image is too large")
    try:
        raw = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError("invalid image data")
    if not raw:
        raise ValueError("invalid image data")
    if len(raw) > max_bytes:
        raise ValueError("image is too large")
    extension = sniff_image_extension(raw)
    if not extension:
        raise ValueError(
            "unsupported image type (allowed: png, jpg, gif, webp)"
        )
    return raw, extension


def store_image(raw: bytes, extension: str, folder: str) -> str:
    """Store an image under its SHA-256 and return its path.

    Identical images share one file, so callers must never delete the returned
    path on their own: other messages may reference it. Raises OSError when the
    image cannot be stored.
    """
    digest = hashlib.sha256(raw).hexdigest()
    path = os.path.join(folder, f"{digest}.{extension}")
    if os.path.exists(path):
        return path
    # Write to a temporary file, then rename, so that a file with a final name
    # is always complete even after a crash or with concurrent uploads.
    temp_path = os.path.join(folder, f".{uuid.uuid4().hex}.tmp")
    try:
        with open(temp_path, "wb") as handle:
            handle.write(raw)
        os.replace(temp_path, path)
    except OSError:
        try:
            os.remove(temp_path)
        except OSError:
            pass
        # Windows refuses to replace a file that is being read: if a concurrent
        # upload already stored the same image, that copy is just as good.
        if not os.path.exists(path):
            raise
    return path


# -----------------------
# Rate limiting (in-process, single worker)
# -----------------------
class SlidingWindowLimiter:
    def __init__(self):
        self._lock = threading.Lock()
        self._hits = {}

    def allow(self, key: str, limit: int, window_seconds: float) -> bool:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            hits = self._hits.setdefault(key, deque())
            while hits and hits[0] <= cutoff:
                hits.popleft()
            if len(hits) >= limit:
                return False
            hits.append(now)
            return True

    def reset(self):
        with self._lock:
            self._hits.clear()


limiter = SlidingWindowLimiter()


def check_rate_limit(key: str, limit: int, window_seconds: float) -> bool:
    """Return True when the action is allowed. Respects RATE_LIMIT_ENABLED."""
    if not current_app.config.get("RATE_LIMIT_ENABLED", True):
        return True
    return limiter.allow(key, limit, window_seconds)


def rate_limit(limit, window_seconds, scope, include_username=False):
    """Rate-limit a Flask route by client address (and optionally username)."""

    def decorator(f):
        @wraps(f)
        def wrapper(*args, **kwargs):
            subject = ""
            if include_username:
                data = request.get_json(silent=True)
                if isinstance(data, dict):
                    subject = str(data.get("username") or "")
            key = f"{scope}:{request.remote_addr}:{subject}"
            if not check_rate_limit(key, limit, window_seconds):
                return (
                    jsonify(
                        {
                            "message": "Too many requests, please try again later."
                        }
                    ),
                    429,
                )
            return f(*args, **kwargs)

        return wrapper

    return decorator
