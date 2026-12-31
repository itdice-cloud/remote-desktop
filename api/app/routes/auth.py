"""
File        : api/app/routes/auth.py
Description : 로그인, 로그아웃, 현재 사용자
Created     : 2026-12-07
Last Updated: 2026-12-07
"""
import secrets
import time
from collections import defaultdict, deque
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete

from app.auth.base import AuthUnavailable
from app.db import LoginSession, UserProfile, now
from app.deps import COOKIE, Config, Db, User, audit, client_ip, hash_token, require_app_header

router = APIRouter(prefix="/api/auth")

MAX_FAILURES = 5
WINDOW_SECONDS = 300


class RateLimiter:
    """(IP, 사용자)별 로그인 실패 횟수. 프로세스 메모리에만 둔다"""

    def __init__(self):
        self.failures: dict[tuple[str, str], deque[float]] = defaultdict(deque)

    def blocked(self, key) -> bool:
        queue = self.failures[key]
        while queue and queue[0] < time.monotonic() - WINDOW_SECONDS:
            queue.popleft()
        return len(queue) >= MAX_FAILURES

    def fail(self, key) -> None:
        self.failures[key].append(time.monotonic())


class LoginBody(BaseModel):
    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=1, max_length=256)


def _user(session: LoginSession, db=None) -> dict:
    profile = db.get(UserProfile, session.username) if db is not None else None
    return {
        "username": session.username,
        "is_admin": session.is_admin,
        # 프로필이 없으면(이 기능 이전에 만든 세션) 빈 값. 다시 로그인하면 채워진다
        "display_name": profile.display_name if profile else "",
        "email": profile.email if profile else "",
        "employee_number": profile.employee_number if profile else "",
        "groups": profile.groups if profile else [],
    }


@router.post("/login", dependencies=[Depends(require_app_header)])
def login(body: LoginBody, request: Request, response: Response, db: Db, settings: Config):
    limiter: RateLimiter = request.app.state.limiter
    key = (client_ip(request), body.username.lower())
    if limiter.blocked(key):
        raise HTTPException(429, "too_many_attempts")
    try:
        identity = request.app.state.provider.authenticate(body.username, body.password)
    except AuthUnavailable:
        raise HTTPException(503, "auth_unavailable")

    # 비밀번호 오류와 그룹 미소속은 같은 응답을 보낸다
    if identity is None or settings.access_group not in identity.groups:
        limiter.fail(key)
        audit(db, request, body.username, "login_failed", "bad_credentials" if identity is None else "not_in_group")
        raise HTTPException(401, "login_failed")

    token = secrets.token_urlsafe(32)
    db.execute(delete(LoginSession).where(LoginSession.expires_at <= now()))
    session = LoginSession(
        token_hash=hash_token(token),
        username=identity.username,
        is_admin=settings.admin_group in identity.groups,
        expires_at=now() + timedelta(hours=settings.session_hours),
    )
    db.add(session)
    db.merge(
        UserProfile(
            username=identity.username,
            display_name=identity.display_name,
            email=identity.email,
            employee_number=identity.employee_number,
            groups=sorted(identity.groups),
            updated_at=now(),
        )
    )
    audit(db, request, identity.username, "login")
    response.set_cookie(
        COOKIE,
        token,
        max_age=settings.session_hours * 3600,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
    )
    db.flush()
    return _user(session, db)


@router.post("/logout", dependencies=[Depends(require_app_header)])
def logout(request: Request, response: Response, db: Db, user: User):
    db.delete(user)
    audit(db, request, user.username, "logout")
    response.delete_cookie(COOKIE)
    return {}


@router.get("/me")
def me(user: User, db: Db):
    return _user(user, db)
