"""Online/offline presence, shared with friends only.

State lives in memory, like Socket.IO rooms and the rate limiter: the backend
runs as a single worker. A user is online while at least one socket is open.
"""

import threading

from extensions import db, socketio
from models import Friendship
from utils import user_room

# Reentrant and held while emitting, so that concurrent connects/disconnects
# (such as a page reload) can never deliver an outdated status last.
_lock = threading.RLock()
_user_by_sid = {}
_jti_by_sid = {}
_sids_by_user = {}


def is_online(user_id: str) -> bool:
    with _lock:
        return user_id in _sids_by_user


def _friend_ids(user_id):
    rows = db.session.query(Friendship.friend_id).filter_by(user_id=user_id)
    return [friend_id for (friend_id,) in rows]


def _emit_status(user_id, to_user_id):
    socketio.emit(
        "presence_changed",
        {"user_id": user_id, "online": is_online(user_id)},
        to=user_room(to_user_id),
    )


def user_connected(user_id: str, sid: str, jti: str):
    friend_ids = _friend_ids(user_id)
    with _lock:
        came_online = user_id not in _sids_by_user
        _user_by_sid[sid] = user_id
        _jti_by_sid[sid] = jti
        _sids_by_user.setdefault(user_id, set()).add(sid)
        socketio.emit(
            "presence_state",
            {"online_user_ids": [f for f in friend_ids if is_online(f)]},
            to=sid,
        )
        if came_online:
            for friend_id in friend_ids:
                _emit_status(user_id, friend_id)


def user_disconnected(sid: str):
    with _lock:
        user_id = _user_by_sid.pop(sid, None)
        _jti_by_sid.pop(sid, None)
        if user_id is None:
            return
        sids = _sids_by_user[user_id]
        sids.discard(sid)
        if sids:
            return
        del _sids_by_user[user_id]
    friend_ids = _friend_ids(user_id)
    with _lock:
        for friend_id in friend_ids:
            _emit_status(user_id, friend_id)


def disconnect_token(jti: str):
    """Close every socket opened with a token, once it has been revoked."""
    with _lock:
        sids = [sid for sid, value in _jti_by_sid.items() if value == jti]
    for sid in sids:
        socketio.server.disconnect(sid)


def share_presence(user_id: str, other_id: str):
    """Tell two users who just became friends about each other's status."""
    with _lock:
        _emit_status(user_id, other_id)
        _emit_status(other_id, user_id)
