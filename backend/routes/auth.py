from flask import Blueprint, g, jsonify, request

from extensions import db
from models import User
from presence import disconnect_token
from push import forget_login
from security import (
    authenticate_credentials,
    generate_token,
    hash_password,
    revoke_token_jti,
    token_required,
)
from utils import is_password_acceptable, is_username_acceptable, rate_limit

auth_bp = Blueprint("auth", __name__)

PASSWORD_RULE_MESSAGE = (
    "password must be at least 8 characters and include both letters and numbers."
)
USERNAME_RULE_MESSAGE = (
    "username must be 3-20 characters and contain only letters, numbers, '.', '_' or '-'."
)


def _json_body():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else None


@auth_bp.route("/signup", methods=["POST"])
@rate_limit(5, 60, "signup")
def signup():
    data = _json_body()
    if data is None:
        return jsonify({"message": "invalid JSON body"}), 400
    username = str(data.get("username") or "").strip()
    password = data.get("password")
    if not isinstance(password, str):
        password = ""
    if not username or not password:
        return jsonify({"message": "username and password required"}), 400
    if not is_username_acceptable(username):
        return jsonify({"message": USERNAME_RULE_MESSAGE}), 400
    if not is_password_acceptable(password):
        return jsonify({"message": PASSWORD_RULE_MESSAGE}), 400
    if User.query.filter_by(username=username).first():
        return jsonify({"message": "username already exists"}), 409
    user = User(username=username, password_hash=hash_password(password))
    db.session.add(user)
    db.session.commit()
    return jsonify({"message": "user created", "user_id": user.id}), 201


@auth_bp.route("/login", methods=["POST"])
@rate_limit(10, 60, "login", include_username=True)
def login():
    data = _json_body()
    if data is None:
        return jsonify({"message": "invalid JSON body"}), 400
    username = str(data.get("username") or "").strip()
    password = data.get("password")
    if not isinstance(password, str):
        password = ""
    if not username or not password:
        return jsonify({"message": "username and password required"}), 400
    user = authenticate_credentials(username, password)
    if not user:
        return jsonify({"message": "invalid credentials"}), 401
    token = generate_token(user.id)
    return jsonify(
        {"token": token, "user_id": user.id, "username": user.username}
    )


@auth_bp.route("/logout", methods=["POST"])
@token_required
def logout():
    revoke_token_jti(g.token_jti)
    forget_login(g.token_jti)
    disconnect_token(g.token_jti)
    return jsonify({"message": "logged out"}), 200


@auth_bp.route("/check_token", methods=["GET"])
@token_required
def check_token():
    return jsonify({"message": "valid"}), 200
