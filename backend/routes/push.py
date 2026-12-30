import re

from flask import Blueprint, g, jsonify, request

from push import register_device
from security import token_required
from utils import rate_limit

push_bp = Blueprint("push", __name__)

_REGISTRATION_ID_RE = re.compile(r"[A-Za-z0-9_:-]{10,512}")


@push_bp.route("/push/register", methods=["POST"])
@token_required
@rate_limit(20, 60, "push_register")
def register():
    data = request.get_json(silent=True)
    registration_id = (
        data.get("registration_id") if isinstance(data, dict) else None
    )
    if not isinstance(
        registration_id, str
    ) or not _REGISTRATION_ID_RE.fullmatch(registration_id):
        return jsonify({"message": "valid registration_id required"}), 400
    register_device(registration_id, g.current_user.id, g.token_jti)
    return jsonify({"message": "registered"}), 200
