"""
File        : api/app/crypto.py
Description : 저장하는 비밀값 암호화
Created     : 2026-12-07
Last Updated: 2026-12-07
"""
import base64
import hashlib
import json

from cryptography.fernet import Fernet

SECRET_PARAMETERS = frozenset(
    {
        "password",
        "passphrase",
        "private-key",
        "sftp-password",
        "sftp-passphrase",
        "sftp-private-key",
        "gateway-password",
    }
)


def _fernet(key: str) -> Fernet:
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(key.encode()).digest()))


def encrypt(values: dict[str, str], key: str) -> str:
    return _fernet(key).encrypt(json.dumps(values).encode()).decode() if values else ""


def decrypt(blob: str, key: str) -> dict[str, str]:
    return json.loads(_fernet(key).decrypt(blob.encode())) if blob else {}
