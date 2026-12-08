"""
File        : api/app/routes/connections.py
Description : PC 연결 설정 CRUD, 접속 토큰, 상태 확인
Created     : 2026-12-07
Last Updated: 2026-12-07
"""
import asyncio
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app import guac_token
from app.crypto import SECRET_PARAMETERS, decrypt, encrypt
from app.db import Machine
from app.deps import Admin, Config, Db, User, audit, require_app_header

router = APIRouter(prefix="/api")

DEFAULT_PORTS = {"rdp": 3389, "ssh": 22}


class MachineBody(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    protocol: Literal["rdp", "ssh"]
    # 비밀값 키는 생략하면 기존 값 유지, 빈 문자열이면 삭제
    parameters: dict[str, str]


class Credentials(BaseModel):
    """저장하지 않은 계정을 접속할 때 입력"""

    username: str | None = None
    password: str | None = None


def _find(db, machine_id: int) -> Machine:
    machine = db.get(Machine, machine_id)
    if machine is None:
        raise HTTPException(404, "not_found")
    return machine


def _summary(machine: Machine) -> dict:
    return {"id": machine.id, "name": machine.name, "protocol": machine.protocol}


def _detail(machine: Machine, key: str) -> dict:
    # 비밀값은 어떤 응답에도 넣지 않고 저장 여부만 알려준다
    return _summary(machine) | {
        "parameters": machine.parameters,
        "secrets_set": sorted(decrypt(machine.secrets, key)),
    }


def apply(machine: Machine, body: MachineBody, key: str) -> None:
    if not body.parameters.get("hostname"):
        raise HTTPException(422, "hostname_required")
    secrets = decrypt(machine.secrets or "", key)
    for name in SECRET_PARAMETERS & body.parameters.keys():
        value = body.parameters[name]
        if value:
            secrets[name] = value
        else:
            secrets.pop(name, None)
    machine.name = body.name
    machine.protocol = body.protocol
    machine.parameters = {k: v for k, v in body.parameters.items() if k not in SECRET_PARAMETERS and v != ""}
    machine.secrets = encrypt(secrets, key)


def _save(db, machine: Machine) -> None:
    db.add(machine)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "name_exists")


@router.get("/connections")
def list_connections(db: Db, user: User):
    return [_summary(m) for m in db.scalars(select(Machine).order_by(Machine.id))]


@router.get("/connections/{machine_id}")
def get_connection(machine_id: int, db: Db, user: Admin, settings: Config):
    return _detail(_find(db, machine_id), settings.encryption_key)


@router.post("/connections", status_code=201, dependencies=[Depends(require_app_header)])
def create_connection(body: MachineBody, request: Request, db: Db, user: Admin, settings: Config):
    machine = Machine()
    apply(machine, body, settings.encryption_key)
    _save(db, machine)
    audit(db, request, user.username, "connection_create", machine.name)
    return _detail(machine, settings.encryption_key)


@router.put("/connections/{machine_id}", dependencies=[Depends(require_app_header)])
def update_connection(
    machine_id: int, body: MachineBody, request: Request, db: Db, user: Admin, settings: Config
):
    machine = _find(db, machine_id)
    apply(machine, body, settings.encryption_key)
    _save(db, machine)
    audit(db, request, user.username, "connection_update", machine.name)
    return _detail(machine, settings.encryption_key)


@router.delete("/connections/{machine_id}", status_code=204, dependencies=[Depends(require_app_header)])
def delete_connection(machine_id: int, request: Request, db: Db, user: Admin):
    machine = _find(db, machine_id)
    db.delete(machine)
    audit(db, request, user.username, "connection_delete", machine.name)


@router.post("/connections/{machine_id}/token", dependencies=[Depends(require_app_header)])
def issue_token(
    machine_id: int,
    request: Request,
    db: Db,
    user: User,
    settings: Config,
    credentials: Credentials | None = None,
):
    machine = _find(db, machine_id)
    parameters = machine.parameters | decrypt(machine.secrets, settings.encryption_key)
    if credentials:
        parameters |= credentials.model_dump(exclude_none=True)
    data = guac_token.build_data(
        settings.json_secret_key, user.username, machine.name, machine.protocol, parameters
    )
    try:
        token = guac_token.request_token(settings.guacamole_url, data)
    except (httpx.HTTPError, KeyError, ValueError):
        raise HTTPException(502, "guacamole_unavailable")
    audit(db, request, user.username, "connect", machine.name)
    return {"token": token, "data_source": "json", "connection_id": machine.name}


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
    results = await asyncio.gather(
        *(
            _online(m.parameters.get("hostname", ""), m.parameters.get("port") or DEFAULT_PORTS[m.protocol])
            for m in machines
        )
    )
    return [{"id": m.id, "online": online} for m, online in zip(machines, results)]
