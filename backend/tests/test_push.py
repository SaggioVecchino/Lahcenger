import base64
import json

import pytest

import push
from conftest import auth_headers, events_named, login
from models import PushDevice

PHONE = "phone-registration-id"


class FakeResponse:
    def __init__(self, status_code=200, text=""):
        self.status_code = status_code
        self.text = text
        self.ok = status_code < 400


class FakeSession:
    def __init__(self):
        self.sent = []
        self.response = FakeResponse()

    def post(self, url, json, timeout):
        self.sent.append((url, json))
        return self.response


class ImmediateExecutor:
    def submit(self, fn, *args):
        fn(*args)


@pytest.fixture()
def firebase(app, monkeypatch):
    sender = push.PushSender.__new__(push.PushSender)
    sender._app = app
    sender._session = FakeSession()
    sender._url = "https://fcm.test/send"
    sender._executor = ImmediateExecutor()
    monkeypatch.setitem(app.extensions, "push", sender)
    return sender._session


def _register(client, headers, registration_id=PHONE):
    return client.post(
        "/push/register",
        json={"registration_id": registration_id},
        headers=headers,
    )


def _send(sock, recipient):
    sock.emit(
        "send_message", {"recipient_id": recipient["id"], "content": "secret"}
    )


def test_new_message_notifies_the_recipients_phone(
    client, firebase, user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    assert _register(client, bob["headers"]).status_code == 200
    alice_socket = socket_factory(alice["token"])

    _send(alice_socket, bob)

    assert firebase.sent == [
        (
            "https://fcm.test/send",
            {
                "message": {
                    "fid": PHONE,
                    "data": {
                        "sender_id": alice["id"],
                        "sender_username": "alice",
                    },
                    "android": {"priority": "HIGH"},
                }
            },
        )
    ]
    # The message itself never goes through Google.
    assert "secret" not in json.dumps(firebase.sent)


def test_logout_stops_notifications_for_that_login_only(
    client, firebase, user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    tablet_headers = auth_headers(login(client, "bob"))
    _register(client, bob["headers"])
    _register(client, tablet_headers, "tablet-registration-id")

    client.post("/logout", headers=bob["headers"])
    _send(socket_factory(alice["token"]), bob)

    assert [m["message"]["fid"] for _, m in firebase.sent] == [
        "tablet-registration-id"
    ]


def test_phone_follows_the_last_account_that_logged_in(
    client, firebase, user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    _register(client, bob["headers"])
    _register(client, alice["headers"])

    _send(socket_factory(alice["token"]), bob)
    assert firebase.sent == []


def test_uninstalled_app_is_forgotten_but_other_errors_are_not(
    app, client, firebase, user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    _register(client, bob["headers"])
    alice_socket = socket_factory(alice["token"])

    def count():
        with app.app_context():
            return PushDevice.query.count()

    firebase.response = FakeResponse(503, "UNAVAILABLE")
    _send(alice_socket, bob)
    assert count() == 1

    firebase.response = FakeResponse(404, '{"errorCode": "UNREGISTERED"}')
    _send(alice_socket, bob)
    assert count() == 0
    # The chat itself is never affected.
    assert len(events_named(alice_socket, "new_message")) == 2


def test_register_requires_login_and_a_valid_id(client, user_factory):
    alice = user_factory("alice")
    assert _register(client, {}).status_code == 401
    for bad in (None, "", 42, "short", "has spaces in it", "x" * 513):
        assert _register(client, alice["headers"], bad).status_code == 400


def test_messages_work_without_firebase_and_with_a_bad_key(
    app, monkeypatch, user_factory, make_friends, socket_factory
):
    monkeypatch.setitem(
        app.config,
        "FIREBASE_KEY_BASE64",
        base64.b64encode(b'{"project_id": "x"}').decode(),
    )
    push.init_push(app)
    assert "push" not in app.extensions

    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    alice_socket = socket_factory(alice["token"])
    _send(alice_socket, bob)
    assert len(events_named(alice_socket, "new_message")) == 1
