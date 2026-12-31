"""
File        : api/tests/test_api.py
Description : 로그인/권한/401 정책, 비밀값 보호, 토큰 형식, LDAP 그룹 확인
Created     : 2026-12-07
Last Updated: 2026-12-19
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
from app.db import Machine, UserProfile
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
    "name": "main",
    "hostname": "127.0.0.1",
    "username": "itdice",
    "password": "s3cret",
    "wol": {"mac": "b4:2e:99:31:39:5c"},
    "rdp": {"port": 1},
    "ssh": {"port": 2, "private_key": "KEY-BODY", "username": "ops"},
}


class FakeProvider:
    def authenticate(self, username, password):
        if username in USERS and password == "pw":
            return Identity(username, USERS[username], email=f"{username}@example.com", display_name=username.title(), employee_number="1001")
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
        ("get", "/api/machines"),
        ("get", "/api/machines/1"),
        ("get", "/api/status"),
        ("post", "/api/machines/1/token"),
        ("delete", "/api/machines/1"),
    ]:
        assert getattr(client, method)(path).status_code == 401, path


def test_non_admin_cannot_manage(app):
    client = client_for(app, "user")
    assert client.post("/api/machines", json=MACHINE).status_code == 401
    assert client.get("/api/machines/1").json() == {"detail": "admin_required"}


def test_csrf_header_required(app):
    client = client_for(app, "admin")
    del client.headers["X-RD-Request"]
    assert client.post("/api/machines", json=MACHINE).status_code == 400


def test_me_returns_profile_from_login(app):
    client = client_for(app, "admin")
    me = client.get("/api/auth/me").json()
    assert me == {
        "username": "admin", "is_admin": True, "display_name": "Admin", "email": "admin@example.com",
        "employee_number": "1001", "groups": ["administrators", "remote"],
    }


def test_me_without_profile_is_empty(app):
    # 프로필 저장 기능 이전에 만든 세션은 프로필이 없다
    client = client_for(app, "user")
    with app.state.sessions() as db:
        db.delete(db.get(UserProfile, "user"))
        db.commit()
    me = client.get("/api/auth/me").json()
    assert me["username"] == "user" and me["email"] == "" and me["groups"] == []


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


def test_machine_has_both_protocols_and_hides_secrets(app):
    client = client_for(app, "admin")
    created = client.post("/api/machines", json=MACHINE).json()
    assert created["rdp"]["port"] == 1 and created["ssh"]["port"] == 2
    assert created["wol"] == {"mac": "B4:2E:99:31:39:5C", "broadcast": "255.255.255.255", "udp_port": 2304, "wait_seconds": 120}
    assert created["rdp"]["fit"] is True
    assert created["secrets_set"] == ["password", "ssh.private-key"]
    assert "s3cret" not in json.dumps(created) and "KEY-BODY" not in json.dumps(created)
    with app.state.sessions() as db:
        assert "s3cret" not in db.get(Machine, created["id"]).secrets

    listed = client_for(app, "user").get("/api/machines").json()
    assert listed == [{
        "id": 1, "name": "main", "os": "linux", "hostname": "127.0.0.1", "protocols": ["rdp", "ssh"], "wol": True, "wol_wait": 120,
        "last_connected": None,
    }]


def test_secrets_are_kept_deleted_and_dropped_with_protocol(app):
    client = client_for(app, "admin")
    machine_id = client.post("/api/machines", json=MACHINE).json()["id"]
    url = f"/api/machines/{machine_id}"
    body = {"name": "main", "hostname": "10.0.0.1", "rdp": {}, "ssh": {"port": 2}}  # 비밀값을 생략하면 유지
    assert client.put(url, json=body).json()["secrets_set"] == ["password", "ssh.private-key"]

    body["password"] = ""  # 빈 문자열이면 삭제
    body["ssh"]["private_key"] = ""
    assert client.put(url, json=body).json()["secrets_set"] == []

    body["ssh"]["password"] = "pw"
    assert client.put(url, json=body).json()["secrets_set"] == ["ssh.password"]
    body["ssh"] = None  # 프로토콜을 끄면 그 비밀값도 지운다
    assert client.put(url, json=body).json()["secrets_set"] == []
    assert client.get(url).json()["ssh"] is None


@pytest.mark.parametrize("change", [
    {"rdp": None, "ssh": None},
    {"name": "Bad Name"},
    {"hostname": "bad host"},
    {"wol": {"mac": "not-a-mac"}},
    {"rdp": {"parameters": {"drive-path": "/"}}},
    {"ssh": {"port": 70000}},
])
def test_invalid_machine_is_rejected(app, change):
    response = client_for(app, "admin").post("/api/machines", json=MACHINE | change)
    assert response.status_code == 422


def test_os_defaults_to_linux_and_limits_protocols(app):
    client = client_for(app, "admin")
    created = client.post("/api/machines", json=MACHINE)
    assert created.json()["os"] == "linux" and client.get("/api/machines").json()[0]["os"] == "linux"

    windows = client.post("/api/machines", json=MACHINE | {"name": "win", "os": "windows", "ssh": None})
    assert windows.status_code == 201 and windows.json()["os"] == "windows"
    assert client.get("/api/machines").json()[1]["protocols"] == ["rdp"]

    # Windows는 SSH를 받지 않고, 모르는 운영체제도 받지 않는다
    assert client.post("/api/machines", json=MACHINE | {"name": "win2", "os": "windows"}).status_code == 422
    assert client.post("/api/machines", json=MACHINE | {"name": "bsd", "os": "freebsd", "ssh": None}).status_code == 422
    # macOS는 아직 접속 방식이 없어서 등록할 수 없다
    mac = client.post("/api/machines", json=MACHINE | {"name": "mac", "os": "macos", "ssh": None})
    assert mac.status_code == 422 and "os_not_supported" in mac.text
    # 바꿔서 저장할 때도 같은 규칙
    assert client.put("/api/machines/1", json=MACHINE | {"os": "windows"}).status_code == 422
    assert client.put("/api/machines/1", json=MACHINE | {"os": "windows", "ssh": None}).json()["os"] == "windows"


def test_hangul_key_option_is_saved_and_reported(app, monkeypatch):
    monkeypatch.setattr(guac_token, "request_token", lambda url, data: "TOKEN")
    client = client_for(app, "admin")
    client.post("/api/machines", json=MACHINE | {"rdp": {"port": 1, "hangul_key": "ctrl_r"}})
    assert client.get("/api/machines/1").json()["rdp"]["hangul_key"] == "ctrl_r"
    assert client.post("/api/machines/1/token", json={"protocol": "rdp"}).json()["hangul_key"] == "ctrl_r"
    assert client.post("/api/machines/1/token", json={"protocol": "ssh"}).json()["hangul_key"] == "none"  # SSH에는 해당 없음
    # 모르는 값은 받지 않고, 값을 안 주면 Alt_R
    assert client.put("/api/machines/1", json=MACHINE | {"rdp": {"port": 1, "hangul_key": "f13"}}).status_code == 422
    client.put("/api/machines/1", json=MACHINE | {"rdp": {"port": 1}})
    assert client.get("/api/machines/1").json()["rdp"]["hangul_key"] == "alt_r"


def test_old_database_gets_os_column(tmp_path):
    import sqlite3
    from sqlalchemy import text
    from app.db import make_session_factory

    path = tmp_path / "old.db"
    conn = sqlite3.connect(path)  # os 열이 없던 이전 버전의 machines 테이블
    conn.execute("CREATE TABLE machines (id INTEGER PRIMARY KEY, name VARCHAR NOT NULL UNIQUE, hostname VARCHAR NOT NULL, "
                 "username VARCHAR NOT NULL, wol JSON, rdp JSON, ssh JSON, secrets VARCHAR NOT NULL)")
    conn.execute("INSERT INTO machines (name, hostname, username, secrets) VALUES ('old', '10.0.0.1', '', '')")
    conn.commit()
    conn.close()

    factory = make_session_factory(f"sqlite:///{path}")
    with factory() as db:
        assert db.execute(text("SELECT os FROM machines WHERE name = 'old'")).scalar() == "linux"
    make_session_factory(f"sqlite:///{path}")  # 다시 열어도 오류가 없다


def test_duplicate_name_is_conflict(app):
    client = client_for(app, "admin")
    assert client.post("/api/machines", json=MACHINE).status_code == 201
    assert client.post("/api/machines", json=MACHINE).status_code == 409


def decrypt_data(data):
    decryptor = Cipher(algorithms.AES(bytes.fromhex(KEY)), modes.CBC(bytes(16))).decryptor()
    padded = decryptor.update(base64.b64decode(data)) + decryptor.finalize()
    unpadder = padding.PKCS7(128).unpadder()
    plain = unpadder.update(padded) + unpadder.finalize()
    signature, payload = plain[:32], plain[32:]
    assert signature == hmac.new(bytes.fromhex(KEY), payload, hashlib.sha256).digest()
    return json.loads(payload)


def test_token_builds_parameters_per_protocol(app, monkeypatch):
    sent = []
    monkeypatch.setattr(guac_token, "request_token", lambda url, data: sent.append(data) or "TOKEN")
    client_for(app, "admin").post("/api/machines", json=MACHINE)
    client = client_for(app, "user")

    rdp = client.post("/api/machines/1/token", json={"protocol": "rdp"})
    assert rdp.json() == {
        "token": "TOKEN", "data_source": "json", "connection_id": "main-rdp", "fixed_size": None,
        "os": "linux", "hangul_key": "alt_r",
    }
    ssh = client.post("/api/machines/1/token", json={"protocol": "ssh"})
    assert ssh.json()["connection_id"] == "main-ssh"

    rdp_params = decrypt_data(sent[0])["connections"]["main-rdp"]["parameters"]
    assert rdp_params.items() >= {
        "hostname": "127.0.0.1", "port": "1", "username": "itdice", "password": "s3cret",  # 공통 계정을 쓴다
        "disable-gfx": "true", "security": "any", "resize-method": "display-update",
        "wol-send-packet": "true", "wol-mac-addr": "B4:2E:99:31:39:5C", "wol-wait-time": "0",
    }.items()
    assert "width" not in rdp_params and "private-key" not in rdp_params

    ssh_params = decrypt_data(sent[1])["connections"]["main-ssh"]["parameters"]
    assert ssh_params["username"] == "ops" and ssh_params["password"] == "s3cret"  # SSH는 계정만 따로
    assert ssh_params["private-key"] == "KEY-BODY" and ssh_params["port"] == "2"
    assert decrypt_data(sent[1])["username"] == "user"


def test_fixed_resolution_is_validated_and_reported(app, monkeypatch):
    sent = []
    monkeypatch.setattr(guac_token, "request_token", lambda url, data: sent.append(data) or "TOKEN")
    client = client_for(app, "admin")
    for bad in ({"width": "1920"}, {"width": "abc", "height": "1080"}, {"width": "100", "height": "100"}, {"width": "9000", "height": "1080"}):
        response = client.post("/api/machines", json=MACHINE | {"name": "bad", "rdp": {"parameters": bad}})
        assert response.status_code == 422, bad

    created = client.post("/api/machines", json=MACHINE | {"rdp": {"parameters": {"width": "1920", "height": "1080"}}})
    assert created.status_code == 201
    token = client.post("/api/machines/1/token", json={"protocol": "rdp"}).json()
    assert token["fixed_size"] == {"width": 1920, "height": 1080, "fit": True}
    params = decrypt_data(sent[0])["connections"]["main-rdp"]["parameters"]
    assert params["width"] == "1920" and params["height"] == "1080"
    assert client.post("/api/machines/1/token", json={"protocol": "ssh"}).json()["fixed_size"] is None


def test_fixed_resolution_display_mode_and_wake_wait(app, monkeypatch):
    monkeypatch.setattr(guac_token, "request_token", lambda url, data: "TOKEN")
    client = client_for(app, "admin")
    body = MACHINE | {
        "wol": {"mac": "b4:2e:99:31:39:5c", "wait_seconds": 45},
        "rdp": {"fit": False, "parameters": {"width": "1280", "height": "720"}},
    }
    assert client.post("/api/machines", json=body).status_code == 201
    assert client.get("/api/machines").json()[0]["wol_wait"] == 45
    assert client.post("/api/machines/1/token", json={"protocol": "rdp"}).json()["fixed_size"] == {
        "width": 1280, "height": 720, "fit": False,
    }
    for bad in (5, 601):  # 대기 시간 범위: 10~600초
        response = client.post("/api/machines", json=MACHINE | {"name": "bad", "wol": {"mac": "b4:2e:99:31:39:5c", "wait_seconds": bad}})
        assert response.status_code == 422, bad
    # guacd에는 항상 0으로 보낸다 (wol-wait-time이 0보다 크면 패킷이 안 나간다)
    from app.routes.machines import guac_parameters
    with app.state.sessions() as db:
        assert guac_parameters(db.get(Machine, 1), "rdp", "k" * 32)["wol-wait-time"] == "0"


def test_token_prompt_overrides_and_disabled_protocol(app, monkeypatch):
    sent = []
    monkeypatch.setattr(guac_token, "request_token", lambda url, data: sent.append(data) or "TOKEN")
    client = client_for(app, "admin")
    client.post("/api/machines", json=MACHINE | {"ssh": None, "wol": None})

    typed = client.post("/api/machines/1/token", json={"protocol": "rdp", "username": "typed", "password": "typed-pw"})
    assert typed.status_code == 200
    params = decrypt_data(sent[0])["connections"]["main-rdp"]["parameters"]
    assert params["username"] == "typed" and params["password"] == "typed-pw"
    assert not any(k.startswith("wol") for k in params)

    assert client.post("/api/machines/1/token", json={"protocol": "ssh"}).status_code == 404


def test_status_and_last_connected(app, monkeypatch):
    monkeypatch.setattr(guac_token, "request_token", lambda url, data: "TOKEN")
    client_for(app, "admin").post("/api/machines", json=MACHINE)
    client = client_for(app, "user")
    assert client.get("/api/status").json() == [
        {"id": 1, "online": False, "protocols": {"rdp": False, "ssh": False}}
    ]
    client.post("/api/machines/1/token", json={"protocol": "ssh"})
    assert client.get("/api/machines").json()[0]["last_connected"].endswith("Z")


@pytest.fixture
def ldap_provider(tmp_path):
    server = Server("mock", get_info=OFFLINE_SLAPD_2_4)
    base = "dc=itdice,dc=net"
    entries = {
        f"cn=svc,{base}": {"userPassword": "svc", "objectClass": "person"},
        f"uid=alice,cn=users,{base}": {
            "uid": "alice", "userPassword": "pw", "objectClass": "inetOrgPerson", "cn": "Alice Kim",
            "mail": "alice@itdice.net", "displayName": "앨리스", "employeeNumber": "20260001",
        },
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
    assert (identity.email, identity.display_name, identity.employee_number) == ("alice@itdice.net", "앨리스", "20260001")


@pytest.mark.parametrize("username,password", [("alice", "bad"), ("alice", ""), ("*", "pw"), ("bob", "pw")])
def test_ldap_rejects(ldap_provider, username, password):
    assert ldap_provider.authenticate(username, password) is None
