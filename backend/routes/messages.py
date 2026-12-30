import datetime

from flask import Blueprint, current_app, g, jsonify, request, send_from_directory
from sqlalchemy import and_, or_

from models import Friendship, Message
from security import token_required, verify_upload_token
from utils import serialize_message

messages_bp = Blueprint("messages", __name__)

DEFAULT_HISTORY_LIMIT = 200
MAX_HISTORY_LIMIT = 500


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
        try:
            before_dt = datetime.datetime.fromisoformat(
                before.replace("Z", "+00:00")
            )
        except ValueError:
            return jsonify({"message": "invalid before parameter"}), 400
        if before_dt.tzinfo is not None:
            before_dt = before_dt.astimezone(datetime.timezone.utc).replace(
                tzinfo=None
            )
        query = query.filter(Message.created_at < before_dt)

    msgs = (
        query.order_by(Message.created_at.desc(), Message.id.desc())
        .limit(limit)
        .all()
    )
    msgs.reverse()
    return jsonify([serialize_message(m) for m in msgs])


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
