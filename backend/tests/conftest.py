import os
import pathlib
import sys
import tempfile

BACKEND_DIR = pathlib.Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

# Configure the app before importing it so the module-level `app` used by
# gunicorn (app:app) never touches the developer's real database/uploads.
_TMP_DIR = tempfile.mkdtemp(prefix="messaging_app_tests_")
os.environ["SECRET_KEY"] = "test-secret-key-for-pytest-0123456789"
os.environ["DB_PATH"] = os.path.join(_TMP_DIR, "test.db")
os.environ["UPLOAD_FOLDER"] = os.path.join(_TMP_DIR, "uploads")
os.environ["RATE_LIMIT_ENABLED"] = "0"
os.environ["FIREBASE_KEY_BASE64"] = ""  # Never notify real phones.
os.environ["CORS_ORIGINS"] = "http://localhost:3000"

import pytest  # noqa: E402

from app import app as flask_app  # noqa: E402
from extensions import db, socketio  # noqa: E402
from utils import limiter  # noqa: E402


@pytest.fixture()
def app():
    flask_app.config.update(TESTING=True, RATE_LIMIT_ENABLED=False)
    with flask_app.app_context():
        db.session.remove()
        db.drop_all()
        db.create_all()
        limiter.reset()
    yield flask_app
    with flask_app.app_context():
        db.session.remove()
        db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


def register(client, username="alice", password="password123"):
    res = client.post(
        "/signup", json={"username": username, "password": password}
    )
    assert res.status_code == 201, res.get_json()
    return res.get_json()["user_id"]


def login(client, username="alice", password="password123"):
    res = client.post(
        "/login", json={"username": username, "password": password}
    )
    assert res.status_code == 200, res.get_json()
    return res.get_json()["token"]


def auth_headers(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def user_factory(client):
    def make(username, password="password123"):
        user_id = register(client, username, password)
        token = login(client, username, password)
        return {
            "id": user_id,
            "username": username,
            "token": token,
            "headers": auth_headers(token),
        }

    return make


@pytest.fixture()
def make_friends(client):
    def connect_friends(a, b):
        res = client.post(
            "/friends/send_request",
            json={"to_user_id": b["id"]},
            headers=a["headers"],
        )
        assert res.status_code == 201, res.get_json()
        request_id = res.get_json()["request_id"]
        res = client.post(
            "/friends/respond",
            json={"request_id": request_id, "action": "accept"},
            headers=b["headers"],
        )
        assert res.status_code == 200, res.get_json()
        return request_id

    return connect_friends


@pytest.fixture()
def socket_factory(app):
    opened = []

    def connect(token=None):
        auth = {"token": token} if token is not None else None
        sock = socketio.test_client(app, auth=auth)
        opened.append(sock)
        return sock

    yield connect
    for sock in opened:
        if sock.is_connected():
            sock.disconnect()


def events_named(sock, name):
    return [event for event in sock.get_received() if event["name"] == name]
