"""
File        : api/tests/test_api.py
Description : 로그인/권한/401 정책, 비밀값 보호, 토큰 형식, LDAP 그룹 확인
Created     : 2026-12-07
Last Updated: 2026-12-07
"""
import base64
import hashlib
import hmac
import json

import pytest
from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from fastapi.testclient import TestClient
from ldap3 import MOCK_SYNC, OFFLINE_SLAPD_2_4, Connection, Server

from app import guac_token
from app.auth.base import Identity
from app.auth.ldap import LdapProvider
from app.config import Settings
from app.db import Machine
from app.main import create_app

KEY = "0123456789abcdef0123456789abcdef"
HEADERS = {"X-RD-Request": "1"}
USERS = {
    "admin": frozenset({"remote", "administrators"}),
    "user": frozenset({"remote"}),
    "outsider": frozenset(),
    "only-admin": frozenset({"administrators"}),
}
MACHINE = {
    "name": "Main",
    "protocol": "rdp",
    "parameters": {"hostname": "127.0.0.1", "port": "1", "password": "s3cret"},
}


class FakeProvider:
    def authenticate(self, username, password):
        if username in USERS and password == "pw":
            return Identity(username, USERS[username])
        return None


def settings_for(tmp_path):
    return Settings(
        json_secret_key=KEY,
        encryption_key="k" * 32,
        database_url=f"sqlite:///{tmp_path}/test.db",
        ldap_url="ldap://unused",
        ldap_base_dn="dc=itdice,dc=net",
    )


@pytest.fixture
def app(tmp_path):
    return create_app(settings_for(tmp_path), FakeProvider())


def client_for(app, username=None):
    client = TestClient(app, base_url="https://testserver", headers=HEADERS)
    if username:
        assert client.post("/api/auth/login", json={"username": username, "password": "pw"}).status_code == 200
    return client


@pytest.mark.parametrize(
    "username,password", [("user", "wrong"), ("nobody", "pw"), ("outsider", "pw"), ("only-admin", "pw")]
)
def test_login_rejected_with_401(app, username, password):
    response = client_for(app).post("/api/auth/login", json={"username": username, "password": password})
    assert (response.status_code, response.json()) == (401, {"detail": "login_failed"})


def test_admin_needs_both_groups(app):
    assert client_for(app, "admin").get("/api/auth/me").json()["is_admin"] is True
    assert client_for(app, "user").get("/api/auth/me").json()["is_admin"] is False


def test_anonymous_is_401(app):
    client = client_for(app)
    for method, path in [
        ("get", "/api/auth/me"),
        ("get", "/api/connections"),
        ("get", "/api/connections/1"),
        ("get", "/api/status"),
        ("post", "/api/connections/1/token"),
        ("delete", "/api/connections/1"),
    ]:
        assert getattr(client, method)(path).status_code == 401, path


def test_non_admin_cannot_manage(app):
    client = client_for(app, "user")
    assert client.post("/api/connections", json=MACHINE).status_code == 401
    assert client.get("/api/connections/1").json() == {"detail": "admin_required"}


def test_csrf_header_required(app):
    client = client_for(app, "admin")
    del client.headers["X-RD-Request"]
    assert client.post("/api/connections", json=MACHINE).status_code == 400


def test_logout_ends_session(app):
    client = client_for(app, "user")
    cookie = client.cookies.get("rd_session")
    assert client.post("/api/auth/logout").status_code == 200
    client.cookies.set("rd_session", cookie)
    assert client.get("/api/auth/me").status_code == 401


def test_rate_limit(app):
    client = client_for(app)
    codes = [
        client.post("/api/auth/login", json={"username": "user", "password": "no"}).status_code for _ in range(6)
    ]
    assert codes == [401] * 5 + [429]


def test_secrets_are_hidden_encrypted_and_kept(app):
    client = client_for(app, "admin")
    created = client.post("/api/connections", json=MACHINE).json()
    assert created["secrets_set"] == ["password"]
    assert "s3cret" not in json.dumps(created)
    with app.state.sessions() as db:
        row = db.get(Machine, created["id"])
        assert "s3cret" not in row.secrets and "password" not in row.parameters

    # 비밀값을 생략하면 유지, 빈 문자열이면 삭제
    url = f"/api/connections/{created['id']}"
    body = MACHINE | {"parameters": {"hostname": "10.0.0.1"}}
    assert client.put(url, json=body).json()["secrets_set"] == ["password"]
    body["parameters"]["password"] = ""
    assert client.put(url, json=body).json()["secrets_set"] == []
    assert client.post("/api/connections", json=body).status_code == 409


def test_token_and_status(app, monkeypatch):
    sent = {}
    monkeypatch.setattr(guac_token, "request_token", lambda url, data: sent.update(data=data) or "TOKEN")
    client_for(app, "admin").post("/api/connections", json=MACHINE)
    client = client_for(app, "user")
    response = client.post("/api/connections/1/token", json={"username": "typed"})
    assert response.json() == {"token": "TOKEN", "data_source": "json", "connection_id": "Main"}

    decryptor = Cipher(algorithms.AES(bytes.fromhex(KEY)), modes.CBC(bytes(16))).decryptor()
    padded = decryptor.update(base64.b64decode(sent["data"])) + decryptor.finalize()
    unpadder = padding.PKCS7(128).unpadder()
    plain = unpadder.update(padded) + unpadder.finalize()
    signature, payload = plain[:32], plain[32:]
    assert signature == hmac.new(bytes.fromhex(KEY), payload, hashlib.sha256).digest()
    parameters = json.loads(payload)["connections"]["Main"]["parameters"]
    assert parameters["password"] == "s3cret" and parameters["username"] == "typed"

    assert client.get("/api/status").json() == [{"id": 1, "online": False}]


@pytest.fixture
def ldap_provider(tmp_path):
    server = Server("mock", get_info=OFFLINE_SLAPD_2_4)
    base = "dc=itdice,dc=net"
    entries = {
        f"cn=svc,{base}": {"userPassword": "svc", "objectClass": "person"},
        f"uid=alice,cn=users,{base}": {"uid": "alice", "userPassword": "pw", "objectClass": "inetOrgPerson"},
        f"cn=remote,cn=groups,{base}": {"cn": "remote", "memberUid": ["alice"], "objectClass": "posixGroup"},
        f"cn=administrators,cn=groups,{base}": {
            "cn": "administrators",
            "member": [f"uid=alice,cn=users,{base}"],
            "objectClass": "groupOfNames",
        },
    }

    def connect(dn, password):
        connection = Connection(server, dn, password, client_strategy=MOCK_SYNC)
        for entry_dn, attributes in entries.items():
            connection.strategy.add_entry(entry_dn, dict(attributes))
        return connection

    settings = settings_for(tmp_path).model_copy(
        update={"ldap_bind_dn": f"cn=svc,{base}", "ldap_bind_password": "svc"}
    )
    return LdapProvider(settings, connect)


def test_ldap_groups(ldap_provider):
    identity = ldap_provider.authenticate("alice", "pw")
    assert identity.groups == {"remote", "administrators"}


@pytest.mark.parametrize("username,password", [("alice", "bad"), ("alice", ""), ("*", "pw"), ("bob", "pw")])
def test_ldap_rejects(ldap_provider, username, password):
    assert ldap_provider.authenticate(username, password) is None
