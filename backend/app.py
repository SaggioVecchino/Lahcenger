import os

from flask import Flask, jsonify
from flask_cors import CORS

from config import build_config
from extensions import db, migrate, socketio


def create_app(test_config=None):
    app = Flask(__name__)
    app.config.from_mapping(build_config(test_config))

    os.makedirs(app.config["UPLOAD_FOLDER"], exist_ok=True)
    db_dir = os.path.dirname(os.path.abspath(app.config["DB_PATH"]))
    if db_dir:
        os.makedirs(db_dir, exist_ok=True)

    CORS(app, origins=app.config["CORS_ORIGINS"], send_wildcard=False)
    db.init_app(app)
    migrate.init_app(app, db)
    socketio.init_app(
        app,
        async_mode="threading",
        cors_allowed_origins=app.config["CORS_ORIGINS"],
        max_http_buffer_size=app.config["SOCKET_MAX_BUFFER_BYTES"],
        # Shorter than the 25s/20s defaults, so friends who lose their network
        # without closing the connection are shown offline sooner.
        ping_interval=10,
        ping_timeout=10,
    )

    from routes.auth import auth_bp
    from routes.friends import friends_bp
    from routes.messages import messages_bp
    from routes.push import push_bp

    app.register_blueprint(auth_bp)
    app.register_blueprint(friends_bp)
    app.register_blueprint(messages_bp)
    app.register_blueprint(push_bp)

    from push import init_push

    init_push(app)

    import sockets

    sockets.register_socket_handlers(socketio)

    @app.after_request
    def add_security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        return response

    @app.route("/health")
    def health():
        return jsonify({"status": "ok"})

    @app.cli.command("init-db")
    def init_db():
        """Initialize the database (create tables)."""
        db.create_all()

    if app.config["AUTO_CREATE_TABLES"]:
        with app.app_context():
            db.create_all()

    return app


app = create_app()


if __name__ == "__main__":
    # Development entrypoint only. Production runs through gunicorn (see Dockerfile).
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"
    socketio.run(
        app,
        host="0.0.0.0",
        port=port,
        debug=debug,
        allow_unsafe_werkzeug=True,
    )
