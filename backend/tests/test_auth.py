import pytest

from config import ConfigError, build_config, load_env_file


def test_signup_and_login_return_token(client):
    res = client.post(
        "/signup", json={"username": "alice", "password": "password123"}
    )
    assert res.status_code == 201
    user_id = res.get_json()["user_id"]

    res = client.post(
        "/login", json={"username": "alice", "password": "password123"}
    )
    assert res.status_code == 200
    body = res.get_json()
    assert body["user_id"] == user_id
    assert body["username"] == "alice"
    assert body["token"]


@pytest.mark.parametrize(
    "payload",
    [
        {"username": "alice", "password": "short1"},
        {"username": "alice", "password": "onlyletters"},
        {"username": "alice", "password": "12345678"},
        {"username": "alice", "password": ""},
        {"username": "", "password": "password123"},
        {"username": "ab", "password": "password123"},
        {"username": "bad name!", "password": "password123"},
        {"username": "a" * 21, "password": "password123"},
    ],
)
def test_signup_rejects_invalid_input(client, payload):
    res = client.post("/signup", json=payload)
    assert res.status_code == 400, res.get_json()


def test_signup_rejects_non_json_body(client):
    res = client.post("/signup", data="not json", content_type="text/plain")
    assert res.status_code == 400


def test_signup_duplicate_username_conflict(client):
    client.post("/signup", json={"username": "alice", "password": "password123"})
    res = client.post(
        "/signup", json={"username": "alice", "password": "password123"}
    )
    assert res.status_code == 409


def test_login_invalid_credentials(client):
    client.post("/signup", json={"username": "alice", "password": "password123"})
    assert (
        client.post(
            "/login", json={"username": "alice", "password": "wrongpass1"}
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/login", json={"username": "nobody", "password": "password123"}
        ).status_code
        == 401
    )


def test_protected_routes_require_bearer_token(client):
    assert client.get("/check_token").status_code == 401
    assert (
        client.get(
            "/check_token", headers={"Authorization": "Basic abc"}
        ).status_code
        == 401
    )
    assert (
        client.get(
            "/check_token", headers={"Authorization": "Bearer garbage"}
        ).status_code
        == 401
    )


def test_check_token_logout_revokes_token(client):
    client.post("/signup", json={"username": "alice", "password": "password123"})
    token = client.post(
        "/login", json={"username": "alice", "password": "password123"}
    ).get_json()["token"]
    headers = {"Authorization": f"Bearer {token}"}

    assert client.get("/check_token", headers=headers).status_code == 200
    assert client.post("/logout", headers=headers).status_code == 200
    res = client.get("/check_token", headers=headers)
    assert res.status_code == 401
    assert res.get_json()["message"] == "Token revoked"
    assert client.post("/logout", headers=headers).status_code == 401


def test_health_endpoint(client):
    res = client.get("/health")
    assert res.status_code == 200
    assert res.get_json() == {"status": "ok"}


def test_cors_only_allows_configured_origins(client):
    allowed = client.get("/health", headers={"Origin": "http://localhost:3000"})
    assert allowed.headers.get("Access-Control-Allow-Origin") == (
        "http://localhost:3000"
    )
    blocked = client.get("/health", headers={"Origin": "http://evil.example"})
    assert blocked.headers.get("Access-Control-Allow-Origin") is None


def test_config_requires_strong_secret(monkeypatch):
    monkeypatch.delenv("SECRET_KEY", raising=False)
    with pytest.raises(ConfigError):
        build_config({})
    with pytest.raises(ConfigError):
        build_config({"SECRET_KEY": "too-short"})
    with pytest.raises(ConfigError):
        build_config({"SECRET_KEY": "   "})


def test_load_env_file_reads_values_without_overriding(tmp_path, monkeypatch):
    monkeypatch.delenv("ENV_TEST_NEW", raising=False)
    monkeypatch.setenv("ENV_TEST_EXISTING", "real")
    env_file = tmp_path / ".env"
    env_file.write_text(
        "# comment\n\n"
        "ENV_TEST_NEW=from-file\n"
        "ENV_TEST_EXISTING=from-file\n"
        "ENV_TEST_QUOTED=\"hello world\"\n",
        encoding="utf-8",
    )
    assert load_env_file(str(env_file)) is True
    import os

    assert os.environ["ENV_TEST_NEW"] == "from-file"
    assert os.environ["ENV_TEST_EXISTING"] == "real"
    assert os.environ["ENV_TEST_QUOTED"] == "hello world"
    assert load_env_file(str(tmp_path / "missing.env")) is False


def test_config_parses_cors_origins():
    config = build_config(
        {
            "SECRET_KEY": "a-sufficiently-long-secret-key",
            "CORS_ORIGINS": "http://localhost:3000/, https://chat.example.com",
        }
    )
    assert config["CORS_ORIGINS"] == [
        "http://localhost:3000",
        "https://chat.example.com",
    ]
