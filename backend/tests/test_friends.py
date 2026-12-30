def test_search_excludes_self_and_escapes_wildcards(client, user_factory):
    alice = user_factory("alice")
    user_factory("bob")
    user_factory("charlie")

    res = client.get(
        "/users/search", query_string={"q": "%"}, headers=alice["headers"]
    )
    assert res.status_code == 200
    assert res.get_json() == []

    res = client.get(
        "/users/search", query_string={"q": "_"}, headers=alice["headers"]
    )
    assert res.get_json() == []

    res = client.get(
        "/users/search", query_string={"q": "bo"}, headers=alice["headers"]
    )
    assert [u["username"] for u in res.get_json()] == ["bob"]

    res = client.get(
        "/users/search", query_string={"q": "alice"}, headers=alice["headers"]
    )
    assert res.get_json() == []


def test_search_requires_auth(client):
    assert client.get("/users/search?q=bo").status_code == 401


def test_search_tolerates_typos_and_transpositions(client, user_factory):
    alice = user_factory("alice")
    user_factory("lahcen")

    for query in ("ahcen", "lahecn", "LAHECN"):
        res = client.get(
            "/users/search",
            query_string={"q": query},
            headers=alice["headers"],
        )
        assert res.status_code == 200
        assert [u["username"] for u in res.get_json()] == ["lahcen"]


def test_search_only_does_typo_matching_for_longer_queries(
    client, user_factory
):
    alice = user_factory("alice")
    user_factory("bob")

    res = client.get(
        "/users/search",
        query_string={"q": "bx"},
        headers=alice["headers"],
    )
    assert res.get_json() == []


def test_search_ranks_exact_prefix_substring_then_fuzzy(
    client, user_factory
):
    alice = user_factory("alice")
    for username in ("mylahcen", "lahecn", "lahcen2", "lahcen"):
        user_factory(username)

    res = client.get(
        "/users/search",
        query_string={"q": "lahcen"},
        headers=alice["headers"],
    )
    assert [u["username"] for u in res.get_json()] == [
        "lahcen",
        "lahcen2",
        "mylahcen",
        "lahecn",
    ]


def test_search_orders_fuzzy_matches_by_edit_distance(client, user_factory):
    alice = user_factory("alice")
    user_factory("lahn")
    user_factory("lahcen")

    res = client.get(
        "/users/search",
        query_string={"q": "lahecn"},
        headers=alice["headers"],
    )
    assert [u["username"] for u in res.get_json()] == ["lahcen", "lahn"]


def test_send_request_to_unknown_user_returns_404(client, user_factory):
    alice = user_factory("alice")
    res = client.post(
        "/friends/send_request",
        json={"to_user_id": "does-not-exist"},
        headers=alice["headers"],
    )
    assert res.status_code == 404
    assert res.get_json()["message"] == "user not found"


def test_cannot_friend_yourself(client, user_factory):
    alice = user_factory("alice")
    res = client.post(
        "/friends/send_request",
        json={"to_user_id": alice["id"]},
        headers=alice["headers"],
    )
    assert res.status_code == 400


def test_friend_request_lifecycle(client, user_factory):
    alice = user_factory("alice")
    bob = user_factory("bob")

    res = client.post(
        "/friends/send_request",
        json={"to_user_id": bob["id"]},
        headers=alice["headers"],
    )
    assert res.status_code == 201
    request_id = res.get_json()["request_id"]

    # Duplicate request is rejected.
    res = client.post(
        "/friends/send_request",
        json={"to_user_id": bob["id"]},
        headers=alice["headers"],
    )
    assert res.status_code == 409

    incoming = client.get(
        "/friends/incoming_requests", headers=bob["headers"]
    ).get_json()
    assert [r["request_id"] for r in incoming] == [request_id]
    sent = client.get(
        "/friends/sent_requests", headers=alice["headers"]
    ).get_json()
    assert [r["request_id"] for r in sent] == [request_id]

    assert (
        client.get("/friends/list", headers=alice["headers"]).get_json() == []
    )

    res = client.post(
        "/friends/respond",
        json={"request_id": request_id, "action": "accept"},
        headers=bob["headers"],
    )
    assert res.status_code == 200

    alice_friends = client.get(
        "/friends/list", headers=alice["headers"]
    ).get_json()
    bob_friends = client.get(
        "/friends/list", headers=bob["headers"]
    ).get_json()
    assert [f["username"] for f in alice_friends] == ["bob"]
    assert [f["username"] for f in bob_friends] == ["alice"]

    # Responding twice is rejected.
    res = client.post(
        "/friends/respond",
        json={"request_id": request_id, "action": "accept"},
        headers=bob["headers"],
    )
    assert res.status_code == 409

    # Sending a request when already friends is rejected.
    res = client.post(
        "/friends/send_request",
        json={"to_user_id": alice["id"]},
        headers=bob["headers"],
    )
    assert res.status_code == 409


def test_reverse_pending_request_conflict(client, user_factory):
    alice = user_factory("alice")
    bob = user_factory("bob")
    client.post(
        "/friends/send_request",
        json={"to_user_id": bob["id"]},
        headers=alice["headers"],
    )
    res = client.post(
        "/friends/send_request",
        json={"to_user_id": alice["id"]},
        headers=bob["headers"],
    )
    assert res.status_code == 409
    assert "friend request" in res.get_json()["message"]


def test_only_recipient_can_respond(client, user_factory):
    alice = user_factory("alice")
    bob = user_factory("bob")
    charlie = user_factory("charlie")
    request_id = client.post(
        "/friends/send_request",
        json={"to_user_id": bob["id"]},
        headers=alice["headers"],
    ).get_json()["request_id"]

    res = client.post(
        "/friends/respond",
        json={"request_id": request_id, "action": "accept"},
        headers=charlie["headers"],
    )
    assert res.status_code == 404

    res = client.post(
        "/friends/respond",
        json={"request_id": request_id, "action": "accept"},
        headers=alice["headers"],
    )
    assert res.status_code == 404


def test_cancel_pending_request_then_accept_fails(client, user_factory):
    alice = user_factory("alice")
    bob = user_factory("bob")
    request_id = client.post(
        "/friends/send_request",
        json={"to_user_id": bob["id"]},
        headers=alice["headers"],
    ).get_json()["request_id"]

    res = client.post(
        "/friends/cancel_request",
        json={"request_id": request_id},
        headers=alice["headers"],
    )
    assert res.status_code == 200

    res = client.post(
        "/friends/respond",
        json={"request_id": request_id, "action": "accept"},
        headers=bob["headers"],
    )
    assert res.status_code == 409

    res = client.post(
        "/friends/cancel_request",
        json={"request_id": request_id},
        headers=alice["headers"],
    )
    assert res.status_code == 409


def test_cannot_cancel_an_accepted_request(client, user_factory):
    alice = user_factory("alice")
    bob = user_factory("bob")
    request_id = client.post(
        "/friends/send_request",
        json={"to_user_id": bob["id"]},
        headers=alice["headers"],
    ).get_json()["request_id"]
    client.post(
        "/friends/respond",
        json={"request_id": request_id, "action": "accept"},
        headers=bob["headers"],
    )

    res = client.post(
        "/friends/cancel_request",
        json={"request_id": request_id},
        headers=alice["headers"],
    )
    assert res.status_code == 409
    # Friendship created by the accept survives.
    friends = client.get("/friends/list", headers=alice["headers"]).get_json()
    assert [f["username"] for f in friends] == ["bob"]


def test_only_sender_can_cancel(client, user_factory):
    alice = user_factory("alice")
    bob = user_factory("bob")
    request_id = client.post(
        "/friends/send_request",
        json={"to_user_id": bob["id"]},
        headers=alice["headers"],
    ).get_json()["request_id"]
    res = client.post(
        "/friends/cancel_request",
        json={"request_id": request_id},
        headers=bob["headers"],
    )
    assert res.status_code == 404
