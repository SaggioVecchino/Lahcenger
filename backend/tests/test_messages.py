import time

from conftest import events_named
from models import Message


def _socket_pair(socket_factory, alice, bob):
    alice_socket = socket_factory(alice["token"])
    bob_socket = socket_factory(bob["token"])
    assert alice_socket.is_connected()
    assert bob_socket.is_connected()
    alice_socket.get_received()
    bob_socket.get_received()
    return alice_socket, bob_socket


def _send(sock, recipient_id, content=None, **extra):
    payload = {"recipient_id": recipient_id}
    if content is not None:
        payload["content"] = content
    payload.update(extra)
    sock.emit("send_message", payload)


def test_history_requires_friendship(client, user_factory):
    alice = user_factory("alice")
    bob = user_factory("bob")
    res = client.get(
        f"/messages/history/{bob['id']}", headers=alice["headers"]
    )
    assert res.status_code == 403


def test_socket_connect_requires_valid_token(client, socket_factory, user_factory):
    assert not socket_factory().is_connected()
    assert not socket_factory("garbage").is_connected()

    alice = user_factory("alice")
    assert socket_factory(alice["token"]).is_connected()

    client.post("/logout", headers=alice["headers"])
    assert not socket_factory(alice["token"]).is_connected()


def test_unauthenticated_socket_connection_is_refused(
    app, socket_factory, user_factory
):
    # Without a valid token the handshake itself is refused.
    sock = socket_factory()
    assert not sock.is_connected()

    alice = user_factory("alice")
    client_sock = socket_factory(alice["token"])
    assert client_sock.is_connected()
    # The connection is bound to the token's identity, not a client-supplied id.
    client_sock.disconnect()
    assert not client_sock.is_connected()


def test_send_message_requires_friendship(
    app, client, user_factory, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    alice_socket, bob_socket = _socket_pair(socket_factory, alice, bob)

    _send(alice_socket, bob["id"], "hello")
    errors = events_named(alice_socket, "error")
    assert errors and errors[0]["args"][0]["message"] == (
        "you are not friends with this user"
    )
    assert events_named(bob_socket, "new_message") == []
    with app.app_context():
        assert Message.query.count() == 0


def test_send_receive_message_and_history(
    app, client, user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    alice_socket, bob_socket = _socket_pair(socket_factory, alice, bob)

    _send(alice_socket, bob["id"], "  hello bob  ")
    bob_events = events_named(bob_socket, "new_message")
    assert len(bob_events) == 1
    payload = bob_events[0]["args"][0]
    assert payload["content"] == "hello bob"
    assert payload["sender_id"] == alice["id"]
    assert payload["sender_username"] == "alice"
    assert payload["status"] == "sent"

    # Sender gets the echo (multi-device sync).
    assert len(events_named(alice_socket, "new_message")) == 1

    history = client.get(
        f"/messages/history/{bob['id']}", headers=alice["headers"]
    ).get_json()
    assert [m["content"] for m in history] == ["hello bob"]
    assert history[0]["id"] == payload["id"]


def test_whitespace_only_message_rejected(
    app, user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    alice_socket, bob_socket = _socket_pair(socket_factory, alice, bob)

    _send(alice_socket, bob["id"], "   \n\t ")
    errors = events_named(alice_socket, "error")
    assert errors and errors[0]["args"][0]["message"] == (
        "message must have content or image"
    )
    assert events_named(bob_socket, "new_message") == []
    with app.app_context():
        assert Message.query.count() == 0


def test_message_length_limit(
    app, user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    alice_socket, bob_socket = _socket_pair(socket_factory, alice, bob)

    original = app.config["MAX_MESSAGE_LENGTH"]
    app.config["MAX_MESSAGE_LENGTH"] = 10
    try:
        _send(alice_socket, bob["id"], "x" * 11)
        errors = events_named(alice_socket, "error")
        assert errors and "too long" in errors[0]["args"][0]["message"]
    finally:
        app.config["MAX_MESSAGE_LENGTH"] = original


def test_cannot_send_to_yourself(app, user_factory, socket_factory):
    alice = user_factory("alice")
    alice_socket = socket_factory(alice["token"])
    alice_socket.get_received()
    _send(alice_socket, alice["id"], "hi me")
    errors = events_named(alice_socket, "error")
    assert errors and errors[0]["args"][0]["message"] == (
        "cannot message yourself"
    )


def test_receipt_and_read_cascade(
    app, user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    charlie = user_factory("charlie")
    make_friends(alice, bob)
    alice_socket, bob_socket = _socket_pair(socket_factory, alice, bob)
    charlie_socket = socket_factory(charlie["token"])
    charlie_socket.get_received()

    _send(alice_socket, bob["id"], "first")
    _send(alice_socket, bob["id"], "second")
    bob_events = events_named(bob_socket, "new_message")
    assert [e["args"][0]["content"] for e in bob_events] == [
        "first",
        "second",
    ]
    last_message = bob_events[-1]["args"][0]
    alice_socket.get_received()

    # Only the recipient may acknowledge; a third party gets an error.
    charlie_socket.emit(
        "i_received_message", {"message_id": last_message["id"]}
    )
    errors = events_named(charlie_socket, "error")
    assert errors and errors[0]["args"][0]["message"] == (
        "unexpected notification"
    )

    bob_socket.emit(
        "i_received_message", {"message_id": last_message["id"]}
    )
    received = events_named(alice_socket, "he_received_message")
    assert len(received) == 1
    assert received[0]["args"][0]["message_id"] == last_message["id"]
    assert received[0]["args"][0]["created_at"] == last_message["created_at"]
    with app.app_context():
        statuses = [
            m.status
            for m in Message.query.order_by(Message.created_at.asc()).all()
        ]
        assert statuses == ["received", "received"]

    # Duplicate acknowledgement is ignored silently.
    bob_socket.emit(
        "i_received_message", {"message_id": last_message["id"]}
    )
    assert events_named(alice_socket, "he_received_message") == []

    bob_socket.emit("i_read_message", {"message_id": last_message["id"]})
    read = events_named(alice_socket, "he_read_message")
    assert len(read) == 1
    assert read[0]["args"][0]["message_id"] == last_message["id"]
    with app.app_context():
        statuses = [
            m.status
            for m in Message.query.order_by(Message.created_at.asc()).all()
        ]
        assert statuses == ["read", "read"]

    # Reading an already-read message is ignored silently.
    bob_socket.emit("i_read_message", {"message_id": last_message["id"]})
    assert events_named(alice_socket, "he_read_message") == []

    charlie_socket.emit("i_read_message", {"message_id": last_message["id"]})
    errors = events_named(charlie_socket, "error")
    assert errors and errors[0]["args"][0]["message"] == (
        "unexpected notification"
    )


def test_history_pagination(
    client, user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    alice_socket, _ = _socket_pair(socket_factory, alice, bob)
    for text in ("one", "two", "three"):
        _send(alice_socket, bob["id"], text)

    page = client.get(
        f"/messages/history/{bob['id']}?limit=2", headers=alice["headers"]
    ).get_json()
    assert [m["content"] for m in page] == ["two", "three"]

    older = client.get(
        f"/messages/history/{bob['id']}?limit=2&before={page[0]['created_at']}",
        headers=alice["headers"],
    ).get_json()
    assert [m["content"] for m in older] == ["one"]

    bad = client.get(
        f"/messages/history/{bob['id']}?limit=abc", headers=alice["headers"]
    )
    assert bad.status_code == 400

    bad = client.get(
        f"/messages/history/{bob['id']}?before=not-a-date",
        headers=alice["headers"],
    )
    assert bad.status_code == 400


def test_connect_emits_server_time(user_factory, socket_factory):
    alice = user_factory("alice")
    sock = socket_factory(alice["token"])
    events = events_named(sock, "connected")
    assert len(events) == 1
    assert events[0]["args"][0]["server_time"]


def test_missed_messages_endpoint(
    client, user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    alice_socket, bob_socket = _socket_pair(socket_factory, alice, bob)

    _send(alice_socket, bob["id"], "first")
    first = events_named(bob_socket, "new_message")[0]["args"][0]
    time.sleep(0.005)
    _send(alice_socket, bob["id"], "second")
    second = events_named(bob_socket, "new_message")[0]["args"][0]

    assert (
        client.get("/messages/missed?since=2026-01-01T00:00:00").status_code
        == 401
    )
    assert client.get("/messages/missed", headers=bob["headers"]).status_code == 400
    assert (
        client.get(
            "/messages/missed?since=not-a-date", headers=bob["headers"]
        ).status_code
        == 400
    )

    all_incoming = client.get(
        "/messages/missed?since=1970-01-01T00:00:00", headers=bob["headers"]
    ).get_json()
    assert [m["content"] for m in all_incoming] == ["first", "second"]
    assert all_incoming[0]["sender_username"] == "alice"

    # Outgoing messages are not "missed" for the sender.
    assert (
        client.get(
            "/messages/missed?since=1970-01-01T00:00:00",
            headers=alice["headers"],
        ).get_json()
        == []
    )

    since_first = client.get(
        "/messages/missed",
        query_string={"since": first["created_at"]},
        headers=bob["headers"],
    ).get_json()
    assert [m["id"] for m in since_first] == [second["id"]]

    since_second = client.get(
        "/messages/missed",
        query_string={"since": second["created_at"]},
        headers=bob["headers"],
    ).get_json()
    assert since_second == []


def test_typing_events_only_between_friends(
    user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    charlie = user_factory("charlie")
    make_friends(alice, bob)
    alice_socket, bob_socket = _socket_pair(socket_factory, alice, bob)
    charlie_socket = socket_factory(charlie["token"])
    charlie_socket.get_received()

    alice_socket.emit("i_am_writing", {"recipient_id": bob["id"]})
    writing = events_named(bob_socket, "he_is_writing")
    assert writing and writing[0]["args"][0] == {"sender_id": alice["id"]}

    alice_socket.emit("i_stopped_writing", {"recipient_id": bob["id"]})
    stopped = events_named(bob_socket, "he_stopped_writing")
    assert stopped and stopped[0]["args"][0] == {"sender_id": alice["id"]}

    # Non-friends get an error and the target receives nothing.
    charlie_socket.emit("i_am_writing", {"recipient_id": bob["id"]})
    errors = events_named(charlie_socket, "error")
    assert errors and errors[0]["args"][0]["message"] == (
        "you are not friends with this user"
    )
    assert events_named(bob_socket, "he_is_writing") == []
