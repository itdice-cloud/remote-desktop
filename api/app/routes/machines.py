"""
File        : api/app/routes/machines.py
Description : PC 설정 CRUD, 접속 토큰, 상태 확인
Created     : 2026-12-19
Last Updated: 2026-12-31
"""
import asyncio
import ipaddress
import re
from datetime import timezone
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app import guac_token
from app.crypto import decrypt, encrypt
from app.db import AuditEvent, Machine
from app.deps import Admin, Config, Db, User, audit, require_app_header

router = APIRouter(prefix="/api")

PROTOCOLS = ("rdp", "ssh")
# 운영체제별로 접속할 수 있는 방식. macOS는 VNC를 지원할 때 채운다(지금은 접속 방식이 없어 등록할 수 없다)
OS_PROTOCOLS = {"linux": ("rdp", "ssh"), "windows": ("rdp",), "macos": ()}
DEFAULT_PORTS = {"rdp": 3389, "ssh": 22}

# 화면 크기는 기본적으로 접속할 때 브라우저가 정한다. 고정하려면 rdp 고급 설정에 width, height를 함께 준다.
# wol-wait-time은 항상 0:
# guacd 1.6.0은 0보다 크면 접속 확인이 거짓 성공해서 WOL 패킷을 보내지 않는다 (docs/architecture.md)
GUAC_DEFAULTS = {
    "rdp": {
        "security": "any", "ignore-cert": "true", "disable-auth": "true", "disable-gfx": "true",
        "resize-method": "display-update",
    },
    "ssh": {"font-name": "Hack Nerd Font Mono", "font-size": "14", "scrollback": "1024"},
}

# 고급 설정으로 받는 Guacamole 파라미터. 호스트 파일을 쓰는 옵션(drive, recording 등)은 허용하지 않는다
ALLOWED_PARAMETERS = {
    "rdp": {
        "security", "ignore-cert", "disable-auth", "disable-gfx", "color-depth", "force-lossless", "cursor", "dpi",
        "enable-wallpaper", "enable-font-smoothing", "enable-theming", "enable-full-window-drag",
        "enable-desktop-composition", "enable-menu-animations", "resize-method", "server-layout", "timezone",
        "disable-copy", "disable-paste", "domain", "console", "read-only", "width", "height",
    },
    "ssh": {
        "font-name", "font-size", "scrollback", "color-scheme", "terminal-type", "server-alive-interval",
        "host-key", "disable-copy", "disable-paste", "read-only",
    },
}

NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,62}$")
HOST = re.compile(r"^[A-Za-z0-9._:-]{1,253}$")
MAC = re.compile(r"^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$")

# 비밀값을 받는 자리. 생략(None)하면 기존 값을 유지하고, 빈 문자열이면 지운다
SECRET_FIELDS = {
    None: {"password": "password"},
    "rdp": {"password": "rdp.password"},
    "ssh": {"password": "ssh.password", "private_key": "ssh.private-key", "passphrase": "ssh.passphrase"},
}


DEFAULT_WAKE_SECONDS = 120


class Wol(BaseModel):
    mac: str
    broadcast: str = "255.255.255.255"
    udp_port: int = Field(default=2304, ge=1, le=65535)
    # 접속 화면이 PC가 켜질 때까지 기다리는 최대 시간. guacd의 wol-wait-time으로는 넘기지 않는다
    # (guacd 1.6.0은 그 값이 0보다 크면 WOL 패킷을 보내지 않는다. docs/architecture.md)
    wait_seconds: int = Field(default=DEFAULT_WAKE_SECONDS, ge=10, le=600)

    @field_validator("mac")
    @classmethod
    def _mac(cls, value: str) -> str:
        if not MAC.match(value):
            raise ValueError("mac_invalid")
        return value.upper()

    @field_validator("broadcast")
    @classmethod
    def _broadcast(cls, value: str) -> str:
        ipaddress.IPv4Address(value)  # guacd는 IPv4 주소 문자열만 받는다
        return value


class ProtocolIn(BaseModel):
    port: int | None = Field(default=None, ge=1, le=65535)
    username: str = ""
    password: str | None = None
    parameters: dict[str, str] = {}


class RdpIn(ProtocolIn):
    # 고정 해상도일 때 화면을 창에 맞춰 채울지(True), 원래 크기로 보여줄지(False)
    fit: bool = True
    # 한/영 키를 원격에 어떤 키로 보낼지. Guacamole 1.6.0의 RDP는 Hangul 키를 전달하지 못해서(키맵에 없다)
    # 원격 PC의 한/영 전환 키로 설정한 키(Alt_R, Control_R)로 바꿔 보낸다. none이면 바꾸지 않는다 (docs/architecture.md)
    hangul_key: Literal["alt_r", "ctrl_r", "none"] = "alt_r"


class SshIn(ProtocolIn):
    private_key: str | None = None
    passphrase: str | None = None


class MachineBody(BaseModel):
    name: str
    os: Literal["linux", "windows", "macos"] = "linux"
    hostname: str
    username: str = ""
    password: str | None = None
    wol: Wol | None = None
    rdp: RdpIn | None = None
    ssh: SshIn | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        if not NAME.match(value):
            raise ValueError("name_invalid")
        return value

    @field_validator("hostname")
    @classmethod
    def _hostname(cls, value: str) -> str:
        if not HOST.match(value):
            raise ValueError("hostname_invalid")
        return value

    @model_validator(mode="after")
    def _check(self):
        if not OS_PROTOCOLS[self.os]:
            raise ValueError("os_not_supported")
        if self.rdp is None and self.ssh is None:
            raise ValueError("protocol_required")
        for protocol in PROTOCOLS:
            if getattr(self, protocol) is not None and protocol not in OS_PROTOCOLS[self.os]:
                raise ValueError("protocol_not_allowed")
        for protocol in PROTOCOLS:
            conf = getattr(self, protocol)
            unknown = set(conf.parameters) - ALLOWED_PARAMETERS[protocol] if conf else set()
            if unknown:
                raise ValueError(f"parameter_not_allowed: {sorted(unknown)}")
        _check_resolution(self.rdp.parameters if self.rdp else {})
        return self


def _check_resolution(parameters: dict[str, str]) -> None:
    """고정 해상도는 width와 height를 함께, 범위 안의 정수로 받는다"""
    if "width" not in parameters and "height" not in parameters:
        return
    try:
        width, height = int(parameters["width"]), int(parameters["height"])
    except (KeyError, ValueError):
        raise ValueError("resolution_invalid")
    if not (320 <= width <= 7680 and 240 <= height <= 4320):
        raise ValueError("resolution_invalid")


class Prompt(BaseModel):
    """저장하지 않은 계정을 접속할 때 입력"""

    protocol: Literal["rdp", "ssh"]
    username: str | None = None
    password: str | None = None


def _find(db, machine_id: int) -> Machine:
    machine = db.get(Machine, machine_id)
    if machine is None:
        raise HTTPException(404, "not_found")
    return machine


def _protocols(machine: Machine) -> list[str]:
    return [p for p in PROTOCOLS if getattr(machine, p) is not None]


def _utc(value) -> str | None:
    return value.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z") if value else None


def _last_connected(db) -> dict[str, str]:
    """PC 이름 -> 마지막 접속 시각. 접속 기록의 대상은 '<이름>:<프로토콜>'이다"""
    rows = db.execute(
        select(AuditEvent.target, func.max(AuditEvent.at)).where(AuditEvent.action == "connect").group_by(AuditEvent.target)
    )
    latest: dict[str, str] = {}
    for target, at in rows:
        name = target.split(":", 1)[0]
        if name not in latest or at > latest[name]:
            latest[name] = at
    return latest


def _summary(machine: Machine, last: dict) -> dict:
    return {
        "id": machine.id,
        "name": machine.name,
        "os": machine.os,
        "hostname": machine.hostname,
        "protocols": _protocols(machine),
        "wol": machine.wol is not None,
        "wol_wait": machine.wol.get("wait_seconds", DEFAULT_WAKE_SECONDS) if machine.wol else None,
        "last_connected": _utc(last.get(machine.name)),
    }


def _detail(machine: Machine, key: str) -> dict:
    # 비밀값은 어떤 응답에도 넣지 않고 저장 여부만 알려준다
    return {
        "id": machine.id,
        "name": machine.name,
        "os": machine.os,
        "hostname": machine.hostname,
        "username": machine.username,
        "wol": {"wait_seconds": DEFAULT_WAKE_SECONDS, **machine.wol} if machine.wol else None,
        "rdp": machine.rdp,
        "ssh": machine.ssh,
        "secrets_set": sorted(decrypt(machine.secrets, key)),
    }


def apply(machine: Machine, body: MachineBody, key: str) -> None:
    secrets = decrypt(machine.secrets or "", key)

    def merge(section: str | None, source: BaseModel | MachineBody) -> None:
        for field, secret_key in SECRET_FIELDS[section].items():
            value = getattr(source, field, None)
            if value is None:
                continue
            if value:
                secrets[secret_key] = value
            else:
                secrets.pop(secret_key, None)

    merge(None, body)
    for protocol in PROTOCOLS:
        conf: ProtocolIn | None = getattr(body, protocol)
        if conf is None:  # 끈 프로토콜의 비밀값은 남기지 않는다
            for secret_key in [k for k in secrets if k.startswith(f"{protocol}.")]:
                del secrets[secret_key]
            setattr(machine, protocol, None)
            continue
        merge(protocol, conf)
        setattr(machine, protocol, {
            "port": conf.port or DEFAULT_PORTS[protocol], "username": conf.username, "parameters": conf.parameters,
            **({"fit": conf.fit, "hangul_key": conf.hangul_key} if isinstance(conf, RdpIn) else {}),
        })

    machine.name = body.name
    machine.os = body.os
    machine.hostname = body.hostname
    machine.username = body.username
    machine.wol = body.wol.model_dump() if body.wol else None
    machine.secrets = encrypt(secrets, key)


def _save(db, machine: Machine) -> None:
    db.add(machine)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "name_exists")


def guac_parameters(machine: Machine, protocol: str, key: str, prompt: Prompt | None = None) -> dict[str, str]:
    conf = getattr(machine, protocol)
    if conf is None:
        raise HTTPException(404, "protocol_disabled")
    secrets = decrypt(machine.secrets, key)

    params = {**GUAC_DEFAULTS[protocol], **conf["parameters"], "hostname": machine.hostname, "port": str(conf["port"])}
    username = (prompt and prompt.username) or conf["username"] or machine.username
    password = (prompt and prompt.password) or secrets.get(f"{protocol}.password") or secrets.get("password")
    if username:
        params["username"] = username
    if password:
        params["password"] = password
    if protocol == "ssh":
        for name in ("private-key", "passphrase"):
            if secrets.get(f"ssh.{name}"):
                params[name] = secrets[f"ssh.{name}"]
    if machine.wol:
        params |= {
            "wol-send-packet": "true",
            "wol-mac-addr": machine.wol["mac"],
            "wol-broadcast-addr": machine.wol["broadcast"],
            "wol-udp-port": str(machine.wol["udp_port"]),
            "wol-wait-time": "0",
        }
    return params


@router.get("/machines")
def list_machines(db: Db, user: User):
    last = _last_connected(db)
    return [_summary(m, last) for m in db.scalars(select(Machine).order_by(Machine.id))]


@router.get("/machines/{machine_id}")
def get_machine(machine_id: int, db: Db, user: Admin, settings: Config):
    return _detail(_find(db, machine_id), settings.encryption_key)


@router.post("/machines", status_code=201, dependencies=[Depends(require_app_header)])
def create_machine(body: MachineBody, request: Request, db: Db, user: Admin, settings: Config):
    machine = Machine()
    apply(machine, body, settings.encryption_key)
    _save(db, machine)
    audit(db, request, user.username, "machine_create", machine.name)
    return _detail(machine, settings.encryption_key)


@router.put("/machines/{machine_id}", dependencies=[Depends(require_app_header)])
def update_machine(machine_id: int, body: MachineBody, request: Request, db: Db, user: Admin, settings: Config):
    machine = _find(db, machine_id)
    apply(machine, body, settings.encryption_key)
    _save(db, machine)
    audit(db, request, user.username, "machine_update", machine.name)
    return _detail(machine, settings.encryption_key)


@router.delete("/machines/{machine_id}", status_code=204, dependencies=[Depends(require_app_header)])
def delete_machine(machine_id: int, request: Request, db: Db, user: Admin):
    machine = _find(db, machine_id)
    db.delete(machine)
    audit(db, request, user.username, "machine_delete", machine.name)


@router.post("/machines/{machine_id}/token", dependencies=[Depends(require_app_header)])
def issue_token(machine_id: int, prompt: Prompt, request: Request, db: Db, user: User, settings: Config):
    machine = _find(db, machine_id)
    protocol = prompt.protocol
    parameters = guac_parameters(machine, protocol, settings.encryption_key, prompt)
    connection_id = f"{machine.name}-{protocol}"
    data = guac_token.build_data(settings.json_secret_key, user.username, connection_id, protocol, parameters)
    try:
        token = guac_token.request_token(settings.guacamole_url, data)
    except (httpx.HTTPError, KeyError, ValueError):
        raise HTTPException(502, "guacamole_unavailable")
    audit(db, request, user.username, "connect", f"{machine.name}:{protocol}")
    # 고정 해상도면 화면이 창 크기를 다시 보내지 않게 알려 준다
    fixed = None
    if protocol == "rdp" and parameters.get("width") and parameters.get("height"):
        fixed = {
            "width": int(parameters["width"]), "height": int(parameters["height"]),
            "fit": machine.rdp.get("fit", True),
        }
    return {
        "token": token, "data_source": "json", "connection_id": connection_id, "fixed_size": fixed,
        "os": machine.os,
        # 화면이 한/영 키와 Ctrl+Alt+Del 버튼을 어떻게 다룰지 정하는 값
        "hangul_key": machine.rdp.get("hangul_key", "alt_r") if protocol == "rdp" else "none",
    }


async def _online(host: str, port: int) -> bool:
    try:
        _, writer = await asyncio.wait_for(asyncio.open_connection(host, port), timeout=1.5)
    except (OSError, ValueError, asyncio.TimeoutError):
        return False
    writer.close()
    return True


@router.get("/status")
async def status(db: Db, user: User):
    machines = list(db.scalars(select(Machine).order_by(Machine.id)))
    probes = [(m, p) for m in machines for p in _protocols(m)]
    results = await asyncio.gather(*(_online(m.hostname, getattr(m, p)["port"]) for m, p in probes))

    ports: dict[int, dict[str, bool]] = {m.id: {} for m in machines}
    for (machine, protocol), online in zip(probes, results):
        ports[machine.id][protocol] = online
    return [{"id": m.id, "online": any(ports[m.id].values()), "protocols": ports[m.id]} for m in machines]
