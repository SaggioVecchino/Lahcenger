from flask import current_app, g, request, session
from flask_socketio import ConnectionRefusedError, emit, join_room

from extensions import db
from models import Friendship, Message, now_utc
from presence import user_connected, user_disconnected
from push import notify_new_message
from security import (
    TokenError,
    resolve_token,
    socket_authenticated,
)
from utils import (
    check_rate_limit,
    decode_image_b64,
    serialize_message,
    store_image,
    user_room,
)


def on_connect(auth=None):
    token = auth.get("token") if isinstance(auth, dict) else None
    try:
        user, jti = resolve_token(token)
    except TokenError as exc:
        raise ConnectionRefusedError(str(exc))
    session["user_id"] = user.id
    session["jti"] = jti
    join_room(user_room(user.id))
    emit(
        "connected",
        {
            "message": "connected",
            "user_id": user.id,
            # Naive UTC ISO string, matching Message.created_at serialization.
            "server_time": now_utc().replace(tzinfo=None).isoformat(),
        },
    )
    user_connected(user.id, request.sid, jti)
    return True


def on_disconnect(reason=None):
    session.pop("user_id", None)
    session.pop("jti", None)
    user_disconnected(request.sid)


def _emit_error(message, recipient_id=None):
    payload = {"message": message}
    if recipient_id:
        payload["recipient_id"] = recipient_id
    emit("error", payload)


@socket_authenticated
def on_send_message(data):
    user = g.current_user
    if not isinstance(data, dict):
        _emit_error("invalid payload")
        return
    recipient_id = data.get("recipient_id")
    scoped_recipient = (
        recipient_id if isinstance(recipient_id, str) else None
    )

    def fail(message):
        _emit_error(message, scoped_recipient)

    if not check_rate_limit(f"send_message:{user.id}", 60, 10):
        fail("rate limit exceeded, slow down")
        return
    if not recipient_id or not isinstance(recipient_id, str):
        _emit_error("recipient_id required")
        return
    if recipient_id == user.id:
        fail("cannot message yourself")
        return
    if not Friendship.query.filter_by(
        user_id=user.id, friend_id=recipient_id
    ).first():
        fail("you are not friends with this user")
        return

    content_raw = data.get("content")
    content = content_raw.strip() if isinstance(content_raw, str) else ""
    image_b64 = data.get("image_b64")
    if not content and not image_b64:
        fail("message must have content or image")
        return
    max_length = current_app.config["MAX_MESSAGE_LENGTH"]
    if len(content) > max_length:
        fail(f"message is too long (max {max_length} characters)")
        return

    image_path = None
    if image_b64:
        try:
            raw, extension = decode_image_b64(
                image_b64, current_app.config["MAX_IMAGE_BYTES"]
            )
        except ValueError as exc:
            fail(str(exc))
            return
        try:
            image_path = store_image(
                raw, extension, current_app.config["UPLOAD_FOLDER"]
            )
        except OSError:
            fail("could not store image")
            return

    message = Message(
        sender_id=user.id,
        recipient_id=recipient_id,
        content=content or None,
        image_path=image_path,
    )
    try:
        db.session.add(message)
        db.session.commit()
    except Exception:
        # Keep the image file: it may be shared with other messages, and a
        # retry will reuse it.
        db.session.rollback()
        fail("could not save message")
        return

    payload = serialize_message(message)
    payload["sender_username"] = user.username
    emit("new_message", payload, to=user_room(recipient_id))
    emit("new_message", payload, to=user_room(user.id))
    notify_new_message(current_app, message, user.username)


@socket_authenticated
def on_received_message(data):
    user = g.current_user
    data = data if isinstance(data, dict) else {}
    msg_id = data.get("message_id")
    if not msg_id or not isinstance(msg_id, str):
        _emit_error("no message_id provided")
        return
    message = db.session.get(Message, msg_id)
    if not message:
        _emit_error("message not found")
        return
    if message.recipient_id != user.id:
        _emit_error("unexpected notification")
        return
    if message.status != "sent":
        # Already acknowledged, nothing to update.
        return

    created_at = message.created_at.isoformat()
    updated = Message.query.filter(
        Message.created_at <= message.created_at,
        Message.sender_id == message.sender_id,
        Message.recipient_id == message.recipient_id,
        Message.status == "sent",
    ).update({Message.status: "received"}, synchronize_session=False)
    db.session.commit()
    if updated:
        emit(
            "he_received_message",
            {"message_id": msg_id, "created_at": created_at},
            to=user_room(message.sender_id),
        )


@socket_authenticated
def on_read_message(data):
    user = g.current_user
    data = data if isinstance(data, dict) else {}
    msg_id = data.get("message_id")
    if not msg_id or not isinstance(msg_id, str):
        _emit_error("no message_id provided")
        return
    message = db.session.get(Message, msg_id)
    if not message:
        _emit_error("message not found")
        return
    if message.recipient_id != user.id:
        _emit_error("unexpected notification")
        return
    if message.status not in ("sent", "received"):
        # Already read, nothing to update.
        return

    created_at = message.created_at.isoformat()
    updated = Message.query.filter(
        Message.created_at <= message.created_at,
        Message.sender_id == message.sender_id,
        Message.recipient_id == message.recipient_id,
        Message.status.in_(("sent", "received")),
    ).update({Message.status: "read"}, synchronize_session=False)
    db.session.commit()
    if updated:
        emit(
            "he_read_message",
            {"message_id": msg_id, "created_at": created_at},
            to=user_room(message.sender_id),
        )


def _typing_recipient(data, user):
    data = data if isinstance(data, dict) else {}
    recipient_id = data.get("recipient_id")
    if not recipient_id or not isinstance(recipient_id, str):
        _emit_error("recipient_id required")
        return None
    if not Friendship.query.filter_by(
        user_id=user.id, friend_id=recipient_id
    ).first():
        _emit_error("you are not friends with this user")
        return None
    return recipient_id


@socket_authenticated
def on_writing_message(data):
    user = g.current_user
    recipient_id = _typing_recipient(data, user)
    if recipient_id is None:
        return
    emit(
        "he_is_writing",
        {"sender_id": user.id},
        to=user_room(recipient_id),
    )


@socket_authenticated
def on_stopped_writing(data):
    user = g.current_user
    recipient_id = _typing_recipient(data, user)
    if recipient_id is None:
        return
    emit(
        "he_stopped_writing",
        {"sender_id": user.id},
        to=user_room(recipient_id),
    )


def register_socket_handlers(sio):
    sio.on_event("connect", on_connect, namespace="/")
    sio.on_event("disconnect", on_disconnect, namespace="/")
    sio.on_event("send_message", on_send_message, namespace="/")
    sio.on_event("i_received_message", on_received_message, namespace="/")
    sio.on_event("i_read_message", on_read_message, namespace="/")
    sio.on_event("i_am_writing", on_writing_message, namespace="/")
    sio.on_event("i_stopped_writing", on_stopped_writing, namespace="/")
