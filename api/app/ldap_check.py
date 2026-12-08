"""
File        : api/app/ldap_check.py
Description : 실제 LDAP 서버 진단 (읽기 전용). 비밀번호는 입력받고 저장/출력하지 않는다
Created     : 2026-12-07
Last Updated: 2026-12-07
"""
import socket
import ssl
import sys
from getpass import getpass
from urllib.parse import urlparse

from ldap3 import ALL_ATTRIBUTES, Connection
from ldap3.core.exceptions import LDAPException
from ldap3.utils.conv import escape_filter_chars

from app.auth.ldap import LdapProvider, make_server
from app.config import Settings

# 값까지 출력하는 속성. 나머지는 이름만 보여준다 (비밀번호 해시 보호)
SHOWN_VALUES = {"uid", "cn", "objectclass", "memberof"}
MEMBER_ATTRIBUTES = ("memberUid", "member", "uniqueMember")


def ask(label: str, default: str = "") -> str:
    suffix = f" [{default}]" if default else ""
    return input(f"{label}{suffix}: ").strip() or default


def step(number: int, title: str) -> None:
    print(f"\n[{number}] {title}")


def stop(message: str) -> None:
    print(f"  FAIL {message}")
    sys.exit(1)


def check_certificate(host: str, port: int, name: str) -> None:
    try:
        with socket.create_connection((host, port), timeout=5) as raw:
            with ssl.create_default_context().wrap_socket(raw, server_hostname=name) as tls:
                print(f"  OK 인증서 검증 통과 ({tls.version()}, 이름 {name})")
    except ssl.SSLCertVerificationError as exc:
        stop(f"인증서 검증 실패: {exc.verify_message}")
    except OSError as exc:
        stop(f"접속 실패: {exc}")


def results(conn: Connection) -> list[dict]:
    return [e for e in conn.response or [] if e.get("type") == "searchResEntry"]


def as_list(value) -> list[str]:
    values = value if isinstance(value, (list, tuple)) else [value]
    return [v.decode(errors="replace") if isinstance(v, bytes) else str(v) for v in values if v not in (None, "")]


def mask(value: str) -> str:
    """다른 사용자의 이름은 가리고 형식만 보여준다"""
    if "=" not in value:
        return "***" + ("@" + value.split("@", 1)[1] if "@" in value else "")
    head, _, tail = value.partition(",")
    return f"{head.split('=')[0]}=***,{tail}"


def main() -> None:
    url = ask("LDAP URL", "ldaps://192.168.0.59:636")
    tls_name = ask("인증서 이름", "ldap.itdice.net") if url.startswith("ldaps://") else ""
    base = ask("Base DN", "dc=itdice,dc=net")
    bind_dn = ask("Bind DN (비우면 익명)")
    bind_password = getpass("Bind 비밀번호: ") if bind_dn else ""
    access_group = ask("접속 그룹", "remote")
    admin_group = ask("관리자 그룹", "administrators")
    username = ask("테스트할 로그인 ID")
    password = getpass("테스트 계정 비밀번호: ")
    if not username or not password:
        sys.exit("로그인 ID와 비밀번호가 필요해")

    parsed = urlparse(url)

    step(1, "연결")
    if parsed.scheme == "ldaps":
        check_certificate(parsed.hostname, parsed.port or 636, tls_name or parsed.hostname)
    else:
        print("  WARN 평문 LDAP: 비밀번호가 암호화되지 않고 전송돼")

    def connect(dn: str, secret: str) -> Connection:
        server = make_server(url, tls_name)
        return Connection(server, dn or None, secret or None, receive_timeout=5, check_names=False)

    step(2, "바인드 계정")
    service = connect(bind_dn, bind_password)
    if not service.bind():
        stop(f"{service.result['description']} {service.result.get('message', '')}")
    print("  OK")

    step(3, f"사용자 검색 (uid={username})")
    service.search(base, f"(uid={escape_filter_chars(username)})", attributes=ALL_ATTRIBUTES)
    users = results(service)
    print(f"  검색 결과 {len(users)}건 (search: {service.result['description']})")
    if len(users) != 1:
        service.search(base, f"(cn={escape_filter_chars(username)})", attributes=["cn"])
        print(f"  참고: cn={username} 검색 결과 {[e['dn'] for e in results(service)]}")
        stop("uid로 정확히 1명이 나와야 해")
    dn = users[0]["dn"]
    attributes = users[0]["attributes"]
    print(f"  DN: {dn}")
    for name in sorted(attributes):
        shown = f": {as_list(attributes[name])}" if name.lower() in SHOWN_VALUES else ""
        print(f"    - {name}{shown}")
    uid = (as_list(attributes.get("uid")) or [username])[0]

    step(4, "사용자 비밀번호 바인드")
    user = connect(dn, password)
    if not user.bind():
        stop(f"{user.result['description']} {user.result.get('message', '')}")
    print("  OK")
    user.unbind()

    step(5, "그룹")
    for group in (access_group, admin_group):
        service.search(base, f"(cn={escape_filter_chars(group)})", attributes=["objectClass", *MEMBER_ATTRIBUTES])
        # 응답을 보관한 뒤 순회 (다음 검색이 덮어쓴다)
        found = [e for e in results(service) if any("group" in c.lower() for c in as_list(e["attributes"].get("objectClass")))]
        print(f"  {group}: 그룹 {len(found)}건")
        for entry in found:
            print(f"    DN: {entry['dn']}")
            print(f"    objectClass: {as_list(entry['attributes'].get('objectClass'))}")
            for name in MEMBER_ATTRIBUTES:
                members = as_list(entry["attributes"].get(name))
                if not members:
                    continue
                target = uid if name == "memberUid" else dn
                included = target.lower() in (m.lower() for m in members)
                print(f"    {name}: {len(members)}명, 본인 포함={included}, 형식 예 {mask(members[0])}")
    service.unbind()

    step(6, "api 로그인 코드로 판정")
    settings = Settings(
        json_secret_key="0" * 32,
        encryption_key="0" * 32,
        ldap_url=url,
        ldap_tls_name=tls_name,
        ldap_base_dn=base,
        ldap_bind_dn=bind_dn,
        ldap_bind_password=bind_password,
        access_group=access_group,
        admin_group=admin_group,
    )
    identity = LdapProvider(settings, connect).authenticate(username, password)
    if identity is None:
        stop("로그인 거부")
    print(f"  uid: {identity.username}")
    print(f"  확인된 그룹: {sorted(identity.groups)}")
    print(f"  접속 가능: {access_group in identity.groups}")
    print(f"  PC 설정 가능: {identity.groups >= {access_group, admin_group}}")


if __name__ == "__main__":
    try:
        main()
    except LDAPException as exc:
        stop(f"{type(exc).__name__}: {exc}")
    except (KeyboardInterrupt, EOFError):
        sys.exit("\n중단")
