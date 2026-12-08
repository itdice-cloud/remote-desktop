"""
File        : api/app/config.py
Description : 환경 변수 설정
Created     : 2026-12-07
Last Updated: 2026-12-07
"""
from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    json_secret_key: str = Field(pattern=r"^[0-9a-fA-F]{32}$")
    encryption_key: str = Field(min_length=32)
    database_url: str = "sqlite:////data/remote-desktop.db"
    guacamole_url: str = "http://remote-desktop-guacamole:8080/guacamole"

    ldap_url: str
    ldap_tls_name: str = ""  # ldaps 인증서에서 확인할 이름
    ldap_base_dn: str
    ldap_bind_dn: str = ""
    ldap_bind_password: str = ""
    access_group: str = "remote"
    admin_group: str = "administrators"

    session_hours: int = 12
    cookie_secure: bool = True


@lru_cache
def get_settings() -> Settings:
    return Settings()
