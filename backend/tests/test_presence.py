from conftest import auth_headers, events_named, login


def _states(sock):
    return [e["args"][0] for e in events_named(sock, "presence_state")]


def _changes(sock):
    return [e["args"][0] for e in events_named(sock, "presence_changed")]


def test_friends_see_each_other_come_and_go(
    user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)

    alice_socket = socket_factory(alice["token"])
    assert _states(alice_socket) == [{"online_user_ids": []}]

    bob_socket = socket_factory(bob["token"])
    assert _states(bob_socket) == [{"online_user_ids": [alice["id"]]}]
    assert _changes(alice_socket) == [{"user_id": bob["id"], "online": True}]

    bob_socket.disconnect()
    assert _changes(alice_socket) == [{"user_id": bob["id"], "online": False}]


def test_user_stays_online_until_last_tab_closes(
    user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    alice_socket = socket_factory(alice["token"])
    first_tab = socket_factory(bob["token"])
    alice_socket.get_received()

    second_tab = socket_factory(bob["token"])
    first_tab.disconnect()
    assert _changes(alice_socket) == []

    second_tab.disconnect()
    assert _changes(alice_socket) == [{"user_id": bob["id"], "online": False}]


def test_presence_is_hidden_from_strangers(user_factory, socket_factory):
    alice = user_factory("alice")
    bob = user_factory("bob")
    alice_socket = socket_factory(alice["token"])
    alice_socket.get_received()

    bob_socket = socket_factory(bob["token"])
    assert _states(bob_socket) == [{"online_user_ids": []}]
    bob_socket.disconnect()
    assert _changes(alice_socket) == []


def test_new_friends_learn_each_others_status(
    user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    alice_socket = socket_factory(alice["token"])
    alice_socket.get_received()

    make_friends(alice, bob)
    assert _changes(alice_socket) == [{"user_id": bob["id"], "online": False}]

    carol = user_factory("carol")
    carol_socket = socket_factory(carol["token"])
    carol_socket.get_received()
    make_friends(alice, carol)
    assert _changes(alice_socket) == [{"user_id": carol["id"], "online": True}]
    assert _changes(carol_socket) == [{"user_id": alice["id"], "online": True}]


def test_logout_shows_user_offline_and_keeps_other_devices(
    client, user_factory, make_friends, socket_factory
):
    alice = user_factory("alice")
    bob = user_factory("bob")
    make_friends(alice, bob)
    alice_socket = socket_factory(alice["token"])
    laptop = socket_factory(bob["token"])
    phone_token = login(client, "bob")
    phone = socket_factory(phone_token)
    alice_socket.get_received()

    # Logging out closes that login's sockets even if the client does not.
    client.post("/logout", headers=bob["headers"])
    assert not laptop.is_connected()
    assert phone.is_connected()
    assert _changes(alice_socket) == []

    client.post("/logout", headers=auth_headers(phone_token))
    assert not phone.is_connected()
    assert _changes(alice_socket) == [{"user_id": bob["id"], "online": False}]
