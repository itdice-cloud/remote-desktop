"""
File        : api/app/deps.py
Description : 요청 의존성: DB, 로그인 세션, CSRF, 감사 로그
Created     : 2026-12-07
Last Updated: 2026-12-07
"""
import hashlib
from collections.abc import Iterator
from typing import Annotated

from fastapi import Cookie, Depends, Header, HTTPException, Request
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.db import AuditEvent, LoginSession, now

COOKIE = "rd_session"


def get_db(request: Request) -> Iterator[Session]:
    with request.app.state.sessions() as db:
        yield db


Db = Annotated[Session, Depends(get_db)]
Config = Annotated[Settings, Depends(get_settings)]


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def current_user(db: Db, rd_session: Annotated[str | None, Cookie()] = None) -> LoginSession:
    session = db.get(LoginSession, hash_token(rd_session)) if rd_session else None
    if session is None or session.expires_at <= now():
        raise HTTPException(401, "unauthorized")
    return session


User = Annotated[LoginSession, Depends(current_user)]


def require_admin(user: User) -> LoginSession:
    # 이 서비스를 쓰는 환경은 403을 차단하므로 권한 부족도 401로 보낸다
    if not user.is_admin:
        raise HTTPException(401, "admin_required")
    return user


Admin = Annotated[LoginSession, Depends(require_admin)]


def require_app_header(x_rd_request: Annotated[str | None, Header()] = None) -> None:
    # *.itdice.net은 same-site라 SameSite 쿠키만으로는 부족하다. 커스텀 헤더로 CSRF를 막는다
    if x_rd_request != "1":
        raise HTTPException(400, "missing_request_header")


def client_ip(request: Request) -> str:
    return request.client.host if request.client else ""


def audit(db: Session, request: Request, username: str, action: str, target: str = "") -> None:
    db.add(AuditEvent(username=username, ip=client_ip(request), action=action, target=target))
    db.commit()
