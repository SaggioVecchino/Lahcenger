"""Android push notifications through Firebase Cloud Messaging (FCM).

Disabled unless FIREBASE_KEY_BASE64 is set. Only the sender's id and username
go through Google, never the message itself.
"""

import base64
import json
from concurrent.futures import ThreadPoolExecutor

from google.auth.transport.requests import AuthorizedSession
from google.oauth2 import service_account

from extensions import db
from models import PushDevice

_SCOPE = "https://www.googleapis.com/auth/firebase.messaging"


class PushSender:
    def __init__(self, app, key: dict):
        self._app = app
        credentials = service_account.Credentials.from_service_account_info(
            key, scopes=[_SCOPE]
        )
        self._session = AuthorizedSession(credentials)
        self._url = (
            "https://fcm.googleapis.com/v1/projects/"
            f"{key['project_id']}/messages:send"
        )
        # One worker: sending never delays the chat, and the session is only
        # used from a single thread.
        self._executor = ThreadPoolExecutor(1, thread_name_prefix="push")

    def submit(self, registration_ids, data):
        for registration_id in registration_ids:
            self._executor.submit(self._send, registration_id, data)

    def _send(self, registration_id, data):
        try:
            response = self._session.post(
                self._url,
                json={
                    "message": {
                        "fid": registration_id,
                        "data": data,
                        "android": {"priority": "HIGH"},
                    }
                },
                timeout=10,
            )
            if response.ok:
                return
            if response.status_code == 404 and "UNREGISTERED" in response.text:
                # The app was uninstalled or its registration expired.
                self._forget(registration_id)
                return
            self._app.logger.error(
                "Push notification refused (%s): %s",
                response.status_code,
                response.text[:500],
            )
        except Exception:
            self._app.logger.exception("Push notification failed")

    def _forget(self, registration_id):
        with self._app.app_context():
            PushDevice.query.filter_by(registration_id=registration_id).delete()
            db.session.commit()


def init_push(app):
    encoded = app.config["FIREBASE_KEY_BASE64"]
    if not encoded:
        return
    try:
        key = json.loads(base64.b64decode(encoded))
        app.extensions["push"] = PushSender(app, key)
    except Exception as exc:
        # A bad key must not take the whole chat down. The error type is
        # enough to help; the details could contain parts of the key.
        app.logger.error(
            "FIREBASE_KEY_BASE64 is invalid (%s): push notifications are off",
            type(exc).__name__,
        )
        return
    app.logger.warning(
        "Push notifications are on (Firebase project %s)", key["project_id"]
    )


def notify_new_message(app, message, sender_username: str):
    sender = app.extensions.get("push")
    if sender is None:
        return
    devices = PushDevice.query.filter_by(user_id=message.recipient_id).all()
    sender.submit(
        [device.registration_id for device in devices],
        {"sender_id": message.sender_id, "sender_username": sender_username},
    )


def register_device(registration_id: str, user_id: str, jti: str):
    """Link a phone to the login it is currently used with."""
    device = PushDevice.query.filter_by(registration_id=registration_id).first()
    if device is None:
        device = PushDevice(registration_id=registration_id)
        db.session.add(device)
    device.user_id = user_id
    device.jti = jti
    db.session.commit()


def forget_login(jti: str):
    PushDevice.query.filter_by(jti=jti).delete()
    db.session.commit()
