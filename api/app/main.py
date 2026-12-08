"""
File        : api/app/main.py
Description : FastAPI 앱 구성
Created     : 2026-12-07
Last Updated: 2026-12-07
"""
from fastapi import FastAPI

from app.auth.base import PasswordProvider
from app.auth.ldap import LdapProvider
from app.config import Settings, get_settings
from app.db import make_session_factory
from app.routes import auth, connections


def create_app(settings: Settings | None = None, provider: PasswordProvider | None = None) -> FastAPI:
    settings = settings or get_settings()
    app = FastAPI(title="Remote Desktop API", docs_url=None, redoc_url=None, openapi_url=None)
    app.dependency_overrides[get_settings] = lambda: settings
    app.state.sessions = make_session_factory(settings.database_url)
    app.state.provider = provider or LdapProvider(settings)
    app.state.limiter = auth.RateLimiter()
    app.include_router(auth.router)
    app.include_router(connections.router)

    @app.get("/api/health")
    def health():
        return {"status": "ok"}

    return app
