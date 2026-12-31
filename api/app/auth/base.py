"""
File        : api/app/auth/base.py
Description : 로그인 provider 공통 타입 (Authentik OIDC도 Identity를 만든다)
Created     : 2026-12-07
Last Updated: 2026-12-07
"""
from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class Identity:
    username: str
    groups: frozenset[str]
    email: str = ""
    display_name: str = ""
    employee_number: str = ""


class AuthUnavailable(Exception):
    """인증 서버에 접속하지 못함"""


class PasswordProvider(Protocol):
    def authenticate(self, username: str, password: str) -> Identity | None: ...
