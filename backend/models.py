import datetime
import uuid

from extensions import db


def now_utc():
    return datetime.datetime.now(datetime.timezone.utc)


def new_id():
    return str(uuid.uuid4())


class User(db.Model):
    id = db.Column(db.String(36), primary_key=True, default=new_id)
    username = db.Column(db.String(20), unique=True, nullable=False)
    password_hash = db.Column(db.LargeBinary(60), nullable=False)
    created_at = db.Column(db.DateTime, default=now_utc)


class RevokedToken(db.Model):
    id = db.Column(db.String(36), primary_key=True, default=new_id)
    jti = db.Column(db.String(64), unique=True, nullable=False)
    revoked_at = db.Column(db.DateTime, default=now_utc, index=True)


class PushDevice(db.Model):
    """A phone to notify, linked to the login (jti) it is used with."""

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    registration_id = db.Column(db.String(512), unique=True, nullable=False)
    user_id = db.Column(
        db.String, db.ForeignKey("user.id"), nullable=False, index=True
    )
    jti = db.Column(db.String(64), nullable=False, index=True)
    created_at = db.Column(db.DateTime, default=now_utc)


class FriendRequest(db.Model):
    __table_args__ = (
        db.Index(
            "ix_friend_request_from_to_status",
            "from_user_id",
            "to_user_id",
            "status",
        ),
        db.Index("ix_friend_request_to_status", "to_user_id", "status"),
    )

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    from_user_id = db.Column(db.String, db.ForeignKey("user.id"), nullable=False)
    to_user_id = db.Column(db.String, db.ForeignKey("user.id"), nullable=False)
    status = db.Column(
        db.String(10), default="pending"
    )  # pending, accepted, rejected, canceled
    created_at = db.Column(db.DateTime, default=now_utc)
    updated_at = db.Column(
        db.DateTime,
        default=now_utc,
        onupdate=now_utc,
    )


class Friendship(db.Model):
    __table_args__ = (
        db.UniqueConstraint(
            "user_id", "friend_id", name="uq_friendship_user_friend"
        ),
    )

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    user_id = db.Column(db.String, db.ForeignKey("user.id"), nullable=False, index=True)
    friend_id = db.Column(
        db.String, db.ForeignKey("user.id"), nullable=False, index=True
    )
    created_at = db.Column(db.DateTime, default=now_utc)


class Message(db.Model):
    __table_args__ = (
        db.Index(
            "ix_message_sender_recipient_created",
            "sender_id",
            "recipient_id",
            "created_at",
        ),
        db.Index(
            "ix_message_recipient_sender_created",
            "recipient_id",
            "sender_id",
            "created_at",
        ),
    )

    id = db.Column(db.String(36), primary_key=True, default=new_id)
    sender_id = db.Column(db.String, db.ForeignKey("user.id"), nullable=False)
    recipient_id = db.Column(db.String, db.ForeignKey("user.id"), nullable=False)
    content = db.Column(db.Text, nullable=True)
    image_path = db.Column(db.String(400), nullable=True)
    status = db.Column(db.String(10), default="sent")  # sent, received, read
    created_at = db.Column(db.DateTime, default=now_utc)
    updated_at = db.Column(
        db.DateTime,
        default=now_utc,
        onupdate=now_utc,
    )
