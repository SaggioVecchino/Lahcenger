import datetime
import os
import uuid
from functools import wraps

import bcrypt
import jwt
from flask import current_app, g, jsonify, request, session
from flask_socketio import emit
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from extensions import db
from models import RevokedToken, User, now_utc

_IMAGE_SALT = "chat-uploads"

# Pre-computed hash used to equalise timing when a login targets an unknown user.
_DUMMY_PASSWORD_HASH = bcrypt.hashpw(
    b"dummy-password-for-timing", bcrypt.gensalt()
)


class TokenError(Exception):
    """Raised when a JWT is missing, invalid, expired or revoked."""


# -----------------------
# Passwords
# -----------------------
def hash_password(password: str) -> bytes:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt())


def check_password(password: str, hashed: bytes) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), hashed)
    except ValueError:
        return False


def authenticate_credentials(username: str, password: str):
    """Return the matching User or None.

    Always performs a bcrypt verification so unknown usernames take the same
    time as wrong passwords (no timing-based user enumeration).
    """
    user = User.query.filter_by(username=username).first()
    if user is None:
        bcrypt.checkpw(password.encode("utf-8"), _DUMMY_PASSWORD_HASH)
        return None
    if not check_password(password, user.password_hash):
        return None
    return user


# -----------------------
# JWT
# -----------------------
def generate_token(user_id: str) -> str:
    now = now_utc()
    payload = {
        "user_id": user_id,
        "exp": now
        + datetime.timedelta(seconds=current_app.config["JWT_EXP_DELTA_SECONDS"]),
        "iat": now,
        "jti": uuid.uuid4().hex,
    }
    token = jwt.encode(
        payload,
        current_app.config["SECRET_KEY"],
        algorithm=current_app.config["JWT_ALGORITHM"],
    )
    if isinstance(token, bytes):
        token = token.decode("utf-8")
    return token


def decode_token(token: str) -> dict:
    return jwt.decode(
        token,
        current_app.config["SECRET_KEY"],
        algorithms=[current_app.config["JWT_ALGORITHM"]],
    )


def _prune_expired_revocations():
    cutoff = now_utc() - datetime.timedelta(
        seconds=current_app.config["JWT_EXP_DELTA_SECONDS"]
    )
    RevokedToken.query.filter(RevokedToken.revoked_at < cutoff).delete(
        synchronize_session=False
    )


def revoke_token_jti(jti: str):
    _prune_expired_revocations()
    if not RevokedToken.query.filter_by(jti=jti).first():
        db.session.add(RevokedToken(jti=jti))
    db.session.commit()


def is_jti_revoked(jti: str) -> bool:
    if not jti:
        return True
    return (
        db.session.query(RevokedToken.id).filter_by(jti=jti).first() is not None
    )


def resolve_token(token):
    """Validate a raw JWT and return (user, jti). Raises TokenError."""
    if not token or not isinstance(token, str):
        raise TokenError("Not authenticated")
    try:
        payload = decode_token(token)
    except jwt.ExpiredSignatureError:
        raise TokenError("Token expired")
    except jwt.InvalidTokenError:
        raise TokenError("Invalid token")
    jti = payload.get("jti")
    if not jti or is_jti_revoked(jti):
        raise TokenError("Token revoked")
    user = db.session.get(User, payload.get("user_id"))
    if not user:
        raise TokenError("User not found")
    return user, jti


# -----------------------
# HTTP auth decorator
# -----------------------
def token_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        header = request.headers.get("Authorization", "")
        if not header.startswith("Bearer "):
            return (
                jsonify({"message": "Authorization header must be Bearer token"}),
                401,
            )
        token = header.split(" ", 1)[1].strip()
        try:
            user, jti = resolve_token(token)
        except TokenError as exc:
            return jsonify({"message": str(exc)}), 401
        g.current_user = user
        g.token_jti = jti
        return f(*args, **kwargs)

    return decorated


# -----------------------
# Socket.IO auth decorator
# -----------------------
def socket_authenticated(f):
    """Authenticate a Socket.IO event from the identity stored at connect time.

    The token's jti is re-checked on every event so logging out kills live
    sockets as well.
    """

    @wraps(f)
    def wrapper(*args, **kwargs):
        user_id = session.get("user_id")
        jti = session.get("jti")
        if not user_id or not jti:
            emit("error", {"message": "not authenticated"})
            return None
        if is_jti_revoked(jti):
            emit("error", {"message": "token revoked"})
            return None
        user = db.session.get(User, user_id)
        if not user:
            emit("error", {"message": "user not found"})
            return None
        g.current_user = user
        return f(*args, **kwargs)

    return wrapper


# -----------------------
# Signed upload URLs
# -----------------------
def _upload_serializer():
    return URLSafeTimedSerializer(
        current_app.config["SECRET_KEY"], salt=_IMAGE_SALT
    )


def sign_upload_filename(filename: str) -> str:
    return _upload_serializer().dumps(filename)


def verify_upload_token(filename: str, token: str) -> bool:
    if not token or not isinstance(token, str):
        return False
    try:
        signed_filename = _upload_serializer().loads(
            token, max_age=current_app.config["UPLOAD_URL_MAX_AGE"]
        )
    except (BadSignature, SignatureExpired):
        return False
    return signed_filename == filename


def build_image_url(image_path):
    if not image_path:
        return None
    filename = os.path.basename(image_path)
    return f"/uploads/{filename}?token={sign_upload_filename(filename)}"
