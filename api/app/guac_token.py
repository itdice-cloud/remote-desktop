"""
File        : api/app/guac_token.py
Description : guacamole-auth-json 데이터 생성과 토큰 발급
Created     : 2026-12-07
Last Updated: 2026-12-07
"""
import base64
import hashlib
import hmac
import json
import time

import httpx
from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

EXPIRES_SECONDS = 60


def build_data(secret_hex: str, username: str, name: str, protocol: str, parameters: dict[str, str]) -> str:
    """HMAC-SHA256 서명 + JSON을 AES-128-CBC(IV=0)로 암호화한 base64 문자열"""
    key = bytes.fromhex(secret_hex)
    payload = json.dumps(
        {
            "username": username,
            "expires": int((time.time() + EXPIRES_SECONDS) * 1000),
            "connections": {name: {"protocol": protocol, "parameters": parameters}},
        }
    ).encode()
    signed = hmac.new(key, payload, hashlib.sha256).digest() + payload
    padder = padding.PKCS7(128).padder()
    encryptor = Cipher(algorithms.AES(key), modes.CBC(bytes(16))).encryptor()
    return base64.b64encode(encryptor.update(padder.update(signed) + padder.finalize()) + encryptor.finalize()).decode()


def request_token(guacamole_url: str, data: str) -> str:
    response = httpx.post(f"{guacamole_url}/api/tokens", data={"data": data}, timeout=10)
    response.raise_for_status()
    return response.json()["authToken"]
