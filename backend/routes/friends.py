from flask import Blueprint, g, jsonify, request
from sqlalchemy import and_, or_
from sqlalchemy.exc import IntegrityError

from extensions import db, socketio
from models import FriendRequest, Friendship, User
from presence import share_presence
from search import rank_user_matches
from security import token_required
from utils import rate_limit, user_room

friends_bp = Blueprint("friends", __name__)


def _json_body():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else None


@friends_bp.route("/users/search", methods=["GET"])
@token_required
@rate_limit(30, 60, "search")
def search_users():
    user = g.current_user
    q = (request.args.get("q") or "").strip()
    if q == "" or len(q) > 64:
        return jsonify([]), 200
    candidates = (
        db.session.query(User.id, User.username)
        .filter(User.id != user.id)
        .all()
    )
    matches = rank_user_matches(candidates, q, limit=50)
    return jsonify(
        [{"id": user_id, "username": username} for user_id, username in matches]
    )


@friends_bp.route("/friends/send_request", methods=["POST"])
@token_required
def send_friend_request():
    user = g.current_user
    data = _json_body()
    if data is None:
        return jsonify({"message": "invalid JSON body"}), 400
    to_user_id = data.get("to_user_id")
    if not to_user_id or not isinstance(to_user_id, str):
        return jsonify({"message": "to_user_id is required"}), 400
    if to_user_id == user.id:
        return jsonify({"message": "cannot friend yourself"}), 400
    to_user = db.session.get(User, to_user_id)
    if not to_user:
        return jsonify({"message": "user not found"}), 404

    existing_friend = Friendship.query.filter(
        or_(
            and_(
                Friendship.user_id == user.id,
                Friendship.friend_id == to_user_id,
            ),
            and_(
                Friendship.user_id == to_user_id,
                Friendship.friend_id == user.id,
            ),
        )
    ).first()
    if existing_friend:
        return jsonify({"message": "already friends"}), 409

    reverse_pending = FriendRequest.query.filter_by(
        from_user_id=to_user_id, to_user_id=user.id, status="pending"
    ).first()
    if reverse_pending:
        return (
            jsonify(
                {"message": "this user already sent you a friend request"}
            ),
            409,
        )

    existing_request = FriendRequest.query.filter_by(
        from_user_id=user.id, to_user_id=to_user_id, status="pending"
    ).first()
    if existing_request:
        return jsonify({"message": "friend request already sent"}), 409

    fr = FriendRequest(from_user_id=user.id, to_user_id=to_user_id)
    db.session.add(fr)
    db.session.commit()

    payload = {
        "request_id": fr.id,
        "from_user_id": user.id,
        "from_username": user.username,
        "to_user_id": to_user_id,
        "to_username": to_user.username,
    }
    socketio.emit("new_request", payload, to=user_room(to_user_id))
    socketio.emit("new_request", payload, to=user_room(user.id))
    return jsonify({"message": "friend request sent", "request_id": fr.id}), 201


@friends_bp.route("/friends/incoming_requests", methods=["GET"])
@token_required
def incoming_friend_requests():
    user = g.current_user
    rows = (
        db.session.query(FriendRequest, User)
        .join(User, User.id == FriendRequest.from_user_id)
        .filter(
            FriendRequest.to_user_id == user.id,
            FriendRequest.status == "pending",
        )
        .order_by(FriendRequest.created_at.asc())
        .all()
    )
    return jsonify(
        [
            {
                "request_id": fr.id,
                "from_user_id": sender.id,
                "from_username": sender.username,
                "created_at": fr.created_at.isoformat(),
            }
            for fr, sender in rows
        ]
    )


@friends_bp.route("/friends/sent_requests", methods=["GET"])
@token_required
def sent_friend_requests():
    user = g.current_user
    rows = (
        db.session.query(FriendRequest, User)
        .join(User, User.id == FriendRequest.to_user_id)
        .filter(
            FriendRequest.from_user_id == user.id,
            FriendRequest.status == "pending",
        )
        .order_by(FriendRequest.created_at.asc())
        .all()
    )
    return jsonify(
        [
            {
                "request_id": fr.id,
                "to_user_id": recipient.id,
                "to_username": recipient.username,
                "created_at": fr.created_at.isoformat(),
            }
            for fr, recipient in rows
        ]
    )


@friends_bp.route("/friends/respond", methods=["POST"])
@token_required
def respond_friend_request():
    user = g.current_user
    data = _json_body()
    if data is None:
        return jsonify({"message": "invalid JSON body"}), 400
    request_id = data.get("request_id")
    action = data.get("action")
    if action not in ("accept", "reject"):
        return jsonify({"message": "action must be 'accept' or 'reject'"}), 400
    if not request_id or not isinstance(request_id, str):
        return jsonify({"message": "request_id is required"}), 400
    fr = db.session.get(FriendRequest, request_id)
    if not fr or fr.to_user_id != user.id:
        return jsonify({"message": "friend request not found"}), 404
    if fr.status != "pending":
        return jsonify({"message": "friend request already handled"}), 409

    fr.status = "accepted" if action == "accept" else "rejected"
    if action == "accept":
        for owner_id, friend_id in (
            (fr.from_user_id, fr.to_user_id),
            (fr.to_user_id, fr.from_user_id),
        ):
            exists = Friendship.query.filter_by(
                user_id=owner_id, friend_id=friend_id
            ).first()
            if not exists:
                db.session.add(
                    Friendship(user_id=owner_id, friend_id=friend_id)
                )
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify({"message": "friend request already handled"}), 409

    event = "request_accepted" if action == "accept" else "request_rejected"
    payload = {"request_id": request_id, "responder_id": user.id}
    socketio.emit(event, payload, to=user_room(fr.from_user_id))
    socketio.emit(event, payload, to=user_room(fr.to_user_id))
    if action == "accept":
        share_presence(fr.from_user_id, fr.to_user_id)
    return jsonify({"message": f"friend request {fr.status}"}), 200


@friends_bp.route("/friends/cancel_request", methods=["POST"])
@token_required
def cancel_sent_request():
    user = g.current_user
    data = _json_body()
    if data is None:
        return jsonify({"message": "invalid JSON body"}), 400
    request_id = data.get("request_id")
    if not request_id or not isinstance(request_id, str):
        return jsonify({"message": "request_id is required"}), 400
    fr = db.session.get(FriendRequest, request_id)
    if not fr or fr.from_user_id != user.id:
        return jsonify({"message": "friend request not found"}), 404
    if fr.status != "pending":
        return jsonify({"message": "friend request already handled"}), 409

    fr.status = "canceled"
    db.session.commit()

    payload = {"request_id": request_id, "canceler_id": user.id}
    socketio.emit("request_canceled", payload, to=user_room(fr.to_user_id))
    socketio.emit("request_canceled", payload, to=user_room(user.id))
    return jsonify({"message": "Request canceled with success"}), 200


@friends_bp.route("/friends/list", methods=["GET"])
@token_required
def friends_list():
    user = g.current_user
    rows = (
        db.session.query(User)
        .join(Friendship, Friendship.friend_id == User.id)
        .filter(Friendship.user_id == user.id)
        .order_by(User.username.asc())
        .all()
    )
    return jsonify([{"id": u.id, "username": u.username} for u in rows])
