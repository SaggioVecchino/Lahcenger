import base64
import os

from conftest import events_named
from security import sign_upload_filename

PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def _b64(data, mime="image/png"):
    return f"data:{mime};base64," + base64.b64encode(data).decode("ascii")


def _uploaded_files(app):
    folder = app.config["UPLOAD_FOLDER"]
    return [name for name in os.listdir(folder) if not name.startswith(".")]


def _send_image(sock, recipient_id, image_b64, filename=None):
    payload = {"recipient_id": recipient_id, "image_b64": image_b64}
    if filename is not None:
        payload["filename"] = filename
    sock.emit("send_message", payload)


def test_image_message_gets_signed_url_and_is_served(
    app, client, user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    alice_socket = socket_factory(alice["token"])
    bob_socket = socket_factory(bob["token"])
    alice_socket.get_received()
    bob_socket.get_received()

    # Client-supplied filename is ignored: type comes from magic bytes.
    _send_image(alice_socket, bob["id"], _b64(PNG_BYTES), filename="evil.html")

    received = events_named(bob_socket, "new_message")
    assert len(received) == 1
    payload = received[0]["args"][0]
    image_url = payload["image_url"]
    assert image_url.startswith("/uploads/")
    path, _, query = image_url.partition("?")
    assert path.endswith(".png")
    assert query.startswith("token=")
    assert "evil.html" not in image_url

    filename = path.rsplit("/", 1)[1]
    assert filename.endswith(".png")

    # Signed URL works without an Authorization header (usable in <img>).
    res = client.get(image_url)
    assert res.status_code == 200
    assert res.data == PNG_BYTES
    assert res.headers["X-Content-Type-Options"] == "nosniff"
    assert res.headers["Content-Type"].startswith("image/png")

    # No token / tampered token / token for another file are all rejected.
    assert client.get(path).status_code == 401
    assert client.get(path + "?token=deadbeef").status_code == 401
    with app.app_context():
        other_token = sign_upload_filename("someone-else.png")
    assert client.get(path + f"?token={other_token}").status_code == 401


def test_rejects_non_image_payload(
    app, user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    alice_socket = socket_factory(alice["token"])
    bob_socket = socket_factory(bob["token"])
    alice_socket.get_received()
    bob_socket.get_received()
    before = _uploaded_files(app)

    html = _b64(b"<html><script>alert(1)</script></html>", mime="text/html")
    _send_image(alice_socket, bob["id"], html, filename="evil.html")

    errors = events_named(alice_socket, "error")
    assert errors and "unsupported image type" in errors[0]["args"][0]["message"]
    assert events_named(bob_socket, "new_message") == []
    assert _uploaded_files(app) == before


def test_rejects_invalid_base64(
    app, user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    alice_socket = socket_factory(alice["token"])
    alice_socket.get_received()

    _send_image(alice_socket, bob["id"], "data:image/png;base64,!!!not-base64!!!")
    errors = events_named(alice_socket, "error")
    assert errors and errors[0]["args"][0]["message"] == "invalid image data"


def test_rejects_oversized_image(
    app, user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    alice_socket = socket_factory(alice["token"])
    bob_socket = socket_factory(bob["token"])
    alice_socket.get_received()
    bob_socket.get_received()

    original = app.config["MAX_IMAGE_BYTES"]
    app.config["MAX_IMAGE_BYTES"] = 16
    try:
        _send_image(alice_socket, bob["id"], _b64(PNG_BYTES))
        errors = events_named(alice_socket, "error")
        assert errors and errors[0]["args"][0]["message"] == "image is too large"
        assert events_named(bob_socket, "new_message") == []
    finally:
        app.config["MAX_IMAGE_BYTES"] = original


def test_image_cannot_be_sent_to_non_friend(
    app, user_factory, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    alice_socket = socket_factory(alice["token"])
    bob_socket = socket_factory(bob["token"])
    alice_socket.get_received()
    bob_socket.get_received()
    before = _uploaded_files(app)

    _send_image(alice_socket, bob["id"], _b64(PNG_BYTES))
    errors = events_named(alice_socket, "error")
    assert errors and errors[0]["args"][0]["message"] == (
        "you are not friends with this user"
    )
    assert events_named(bob_socket, "new_message") == []
    assert _uploaded_files(app) == before
