import datetime

from flask import Blueprint, current_app, g, jsonify, request, send_from_directory
from sqlalchemy import and_, or_

from models import Friendship, Message, User
from security import token_required, verify_upload_token
from utils import serialize_message

messages_bp = Blueprint("messages", __name__)

DEFAULT_HISTORY_LIMIT = 200
MAX_HISTORY_LIMIT = 500


def _parse_iso_utc(value):
    """Parse an ISO timestamp into a naive UTC datetime (or None if invalid)."""
    try:
        dt = datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (AttributeError, ValueError):
        return None
    if dt.tzinfo is not None:
        dt = dt.astimezone(datetime.timezone.utc).replace(tzinfo=None)
    return dt


@messages_bp.route("/messages/history/<other_user_id>", methods=["GET"])
@token_required
def messages_history(other_user_id):
    user = g.current_user
    friendship = Friendship.query.filter_by(
        user_id=user.id, friend_id=other_user_id
    ).first()
    if not friendship:
        return jsonify({"message": "not friends"}), 403

    limit_raw = request.args.get("limit", str(DEFAULT_HISTORY_LIMIT))
    try:
        limit = int(limit_raw)
    except (TypeError, ValueError):
        return jsonify({"message": "limit must be an integer"}), 400
    limit = max(1, min(limit, MAX_HISTORY_LIMIT))

    query = Message.query.filter(
        or_(
            and_(
                Message.sender_id == user.id,
                Message.recipient_id == other_user_id,
            ),
            and_(
                Message.sender_id == other_user_id,
                Message.recipient_id == user.id,
            ),
        )
    )

    before = request.args.get("before")
    if before:
        before_dt = _parse_iso_utc(before)
        if before_dt is None:
            return jsonify({"message": "invalid before parameter"}), 400
        query = query.filter(Message.created_at < before_dt)

    msgs = (
        query.order_by(Message.created_at.desc(), Message.id.desc())
        .limit(limit)
        .all()
    )
    msgs.reverse()
    return jsonify([serialize_message(m) for m in msgs])


@messages_bp.route("/messages/missed", methods=["GET"])
@token_required
def messages_missed():
    """Return incoming messages created after `since` (for reconnect catch-up)."""
    user = g.current_user
    since = request.args.get("since")
    if not since:
        return jsonify({"message": "since parameter is required"}), 400
    since_dt = _parse_iso_utc(since)
    if since_dt is None:
        return jsonify({"message": "invalid since parameter"}), 400

    msgs = (
        Message.query.filter(
            Message.recipient_id == user.id,
            Message.created_at > since_dt,
        )
        .order_by(Message.created_at.asc(), Message.id.asc())
        .limit(MAX_HISTORY_LIMIT)
        .all()
    )
    sender_ids = {m.sender_id for m in msgs}
    usernames = {}
    if sender_ids:
        usernames = {
            u.id: u.username
            for u in User.query.filter(User.id.in_(sender_ids)).all()
        }
    result = []
    for message in msgs:
        item = serialize_message(message)
        item["sender_username"] = usernames.get(message.sender_id)
        result.append(item)
    return jsonify(result)


@messages_bp.route("/uploads/<filename>", methods=["GET"])
def uploaded_file(filename):
    token = request.args.get("token", "")
    if not verify_upload_token(filename, token):
        return jsonify({"message": "invalid or expired image link"}), 401
    response = send_from_directory(
        current_app.config["UPLOAD_FOLDER"], filename
    )
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "private, max-age=3600"
    return response
