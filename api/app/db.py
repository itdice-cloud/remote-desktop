"""
File        : api/app/db.py
Description : SQLite 모델 (연결 설정, 세션, 감사 로그)
Created     : 2026-12-07
Last Updated: 2026-12-07
"""
from datetime import datetime, timezone

from sqlalchemy import JSON, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker


def now() -> datetime:
    # SQLite는 timezone을 저장하지 않으므로 naive UTC로 통일한다
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Base(DeclarativeBase):
    pass


class Machine(Base):
    __tablename__ = "connections"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(unique=True)
    protocol: Mapped[str]
    parameters: Mapped[dict] = mapped_column(JSON)  # 평문 파라미터
    secrets: Mapped[str] = mapped_column(default="")  # 암호화한 JSON


class LoginSession(Base):
    __tablename__ = "sessions"
    token_hash: Mapped[str] = mapped_column(primary_key=True)
    username: Mapped[str]
    is_admin: Mapped[bool]
    expires_at: Mapped[datetime]


class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    at: Mapped[datetime] = mapped_column(default=now)
    username: Mapped[str]
    ip: Mapped[str]
    action: Mapped[str]
    target: Mapped[str] = mapped_column(default="")


def make_session_factory(url: str) -> sessionmaker:
    engine = create_engine(url, connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def _pragma(conn, _):
        conn.execute("PRAGMA journal_mode=WAL")

    Base.metadata.create_all(engine)
    return sessionmaker(engine, expire_on_commit=False)
