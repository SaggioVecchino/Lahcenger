import os

BASE_DIR = os.path.abspath(os.path.dirname(__file__))
PROJECT_ROOT = os.path.dirname(BASE_DIR)
DEFAULT_CORS_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000"


def load_env_file(path):
    """Load KEY=VALUE pairs from a .env file without overriding real env vars.

    Supports comments, blank lines and simple single/double quoted values.
    """
    if not os.path.isfile(path):
        return False
    try:
        with open(path, encoding="utf-8") as handle:
            lines = handle.readlines()
    except OSError:
        return False
    for raw_line in lines:
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if key.startswith("export "):
            key = key[len("export "):].strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if key:
            os.environ.setdefault(key, value)
    return True


# Load local configuration once at import time so `python app.py` and gunicorn
# pick up a project-root .env (see .example.env). Existing environment
# variables always win.
load_env_file(os.path.join(PROJECT_ROOT, ".env"))
load_env_file(os.path.join(BASE_DIR, ".env"))


class ConfigError(RuntimeError):
    """Raised when the application is misconfigured."""


def _parse_origins(raw):
    if isinstance(raw, str):
        origins = [origin.strip().rstrip("/") for origin in raw.split(",") if origin.strip()]
    else:
        origins = [str(origin).strip().rstrip("/") for origin in raw if str(origin).strip()]
    if not origins:
        raise ConfigError("CORS_ORIGINS must contain at least one origin.")
    return origins


def build_config(overrides=None):
    """Build the Flask config from environment variables and explicit overrides.

    Raises ConfigError when required security settings are missing so the app
    fails fast instead of booting with a forgeable secret.
    """
    overrides = overrides or {}
    testing = bool(overrides.get("TESTING", False))

    secret_key = overrides.get("SECRET_KEY")
    if secret_key is None:
        secret_key = os.environ.get("SECRET_KEY", "")
    secret_key = str(secret_key).strip()
    if not secret_key:
        raise ConfigError(
            "SECRET_KEY environment variable is required. Generate one with: "
            "python -c \"import secrets; print(secrets.token_hex(32))\""
        )
    if not testing and len(secret_key) < 16:
        raise ConfigError("SECRET_KEY must be at least 16 characters long.")

    db_path = (
        overrides.get("DB_PATH")
        or os.environ.get("DB_PATH")
        or os.path.join(BASE_DIR, "app.db")
    )
    upload_folder = (
        overrides.get("UPLOAD_FOLDER")
        or os.environ.get("UPLOAD_FOLDER")
        or os.path.join(BASE_DIR, "uploads")
    )
    cors_origins = _parse_origins(
        overrides.get("CORS_ORIGINS")
        or os.environ.get("CORS_ORIGINS")
        or DEFAULT_CORS_ORIGINS
    )

    max_image_bytes = int(os.environ.get("MAX_IMAGE_BYTES", 5 * 1024 * 1024))
    rate_limits_env = os.environ.get("RATE_LIMIT_ENABLED", "1") != "0"

    config = {
        "BASE_DIR": BASE_DIR,
        "SECRET_KEY": secret_key,
        "DB_PATH": db_path,
        "SQLALCHEMY_DATABASE_URI": overrides.get("SQLALCHEMY_DATABASE_URI")
        or "sqlite:///" + os.path.abspath(db_path).replace("\\", "/"),
        "SQLALCHEMY_TRACK_MODIFICATIONS": False,
        "UPLOAD_FOLDER": upload_folder,
        "CORS_ORIGINS": cors_origins,
        "JWT_ALGORITHM": "HS256",
        "JWT_EXP_DELTA_SECONDS": int(
            os.environ.get("JWT_EXP_DELTA_SECONDS", 7 * 24 * 3600)
        ),
        "UPLOAD_URL_MAX_AGE": int(os.environ.get("UPLOAD_URL_MAX_AGE", 24 * 3600)),
        "MAX_IMAGE_BYTES": max_image_bytes,
        "MAX_MESSAGE_LENGTH": int(os.environ.get("MAX_MESSAGE_LENGTH", 5000)),
        "SOCKET_MAX_BUFFER_BYTES": max_image_bytes * 2,
        # Firebase service account key (the JSON file, base64-encoded).
        "FIREBASE_KEY_BASE64": os.environ.get("FIREBASE_KEY_BASE64", "").strip(),
        "RATE_LIMIT_ENABLED": rate_limits_env and not testing,
        "AUTO_CREATE_TABLES": True,
        "TESTING": testing,
    }
    config.update(overrides)
    # Overrides may contain a raw CORS_ORIGINS string; always expose the
    # normalised list.
    config["CORS_ORIGINS"] = _parse_origins(config["CORS_ORIGINS"])
    return config
