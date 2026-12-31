"""
File        : api/app/db.py
Description : SQLite 모델 (PC 설정, 세션, 감사 로그)
Created     : 2026-12-07
Last Updated: 2026-12-31
"""
from datetime import datetime, timezone

from sqlalchemy import JSON, create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker


def now() -> datetime:
    # SQLite는 timezone을 저장하지 않으므로 naive UTC로 통일한다
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Base(DeclarativeBase):
    pass


class Machine(Base):
    """PC 한 대. RDP와 SSH는 켜진 것만 설정을 갖는다 (None이면 꺼짐)"""

    __tablename__ = "machines"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(unique=True)
    # 운영체제. 접속할 수 있는 방식이 달라진다 (routes/machines.py의 OS_PROTOCOLS)
    os: Mapped[str] = mapped_column(default="linux", server_default="linux")
    hostname: Mapped[str]
    username: Mapped[str] = mapped_column(default="")  # RDP, SSH 공통 계정
    wol: Mapped[dict | None] = mapped_column(JSON, default=None)  # {mac, broadcast, udp_port}
    rdp: Mapped[dict | None] = mapped_column(JSON, default=None)  # {port, username, parameters}
    ssh: Mapped[dict | None] = mapped_column(JSON, default=None)
    secrets: Mapped[str] = mapped_column(default="")  # 암호화한 JSON. 키는 password, rdp.password, ssh.private-key 등


class LoginSession(Base):
    __tablename__ = "sessions"
    token_hash: Mapped[str] = mapped_column(primary_key=True)
    username: Mapped[str]
    is_admin: Mapped[bool]
    expires_at: Mapped[datetime]


class UserProfile(Base):
    """로그인할 때 LDAP(나중에는 OIDC)에서 가져온 사용자 정보. 마이페이지에 보여준다"""

    __tablename__ = "profiles"
    username: Mapped[str] = mapped_column(primary_key=True)
    display_name: Mapped[str] = mapped_column(default="")
    email: Mapped[str] = mapped_column(default="")
    employee_number: Mapped[str] = mapped_column(default="")
    groups: Mapped[list] = mapped_column(JSON, default=list)
    updated_at: Mapped[datetime] = mapped_column(default=now)


class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    at: Mapped[datetime] = mapped_column(default=now)
    username: Mapped[str]
    ip: Mapped[str]
    action: Mapped[str]
    target: Mapped[str] = mapped_column(default="")


def _add_missing_columns(engine) -> None:
    """create_all은 이미 있는 테이블에 새 열을 추가하지 않으므로, 이전 버전 DB에는 열을 직접 추가한다"""
    columns = {c["name"] for c in inspect(engine).get_columns("machines")}
    if "os" not in columns:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE machines ADD COLUMN os VARCHAR NOT NULL DEFAULT 'linux'"))


def make_session_factory(url: str) -> sessionmaker:
    engine = create_engine(url, connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def _pragma(conn, _):
        conn.execute("PRAGMA journal_mode=WAL")

    Base.metadata.create_all(engine)
    _add_missing_columns(engine)
    return sessionmaker(engine, expire_on_commit=False)
