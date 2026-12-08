"""
File        : api/app/ldap_acl_check.py
Description : 다른 사용자의 비밀번호 해시가 읽히는지 점검 (읽기 전용, 값은 출력하지 않고 개수만 센다)
Created     : 2026-12-07
Last Updated: 2026-12-07
"""
import re
import sys
from getpass import getpass

from ldap3 import Connection
from ldap3.core.exceptions import LDAPException

from app.auth.ldap import make_server

HASH_ATTRIBUTES = ("userPassword", "sambaNTPassword", "sambaLMPassword", "sambaPasswordHistory")


def classify(value) -> str:
    """값의 종류만 판별한다"""
    text = value.decode(errors="replace") if isinstance(value, bytes) else str(value)
    if not text or re.fullmatch(r"[0Xx]+|NO PASSWORD.*|\*+|!+", text):
        return "자리표시"
    if re.fullmatch(r"[0-9A-Fa-f]{32,}|\{[\w-]+\}.+|\$\d\w?\$.+", text):
        return "해시"
    return "기타"


def report(conn: Connection, base: str, own_dn: str = "") -> bool:
    conn.search(base, "(objectClass=posixAccount)", attributes=["uid", *HASH_ATTRIBUTES])
    users = [
        e for e in conn.response or [] if e.get("type") == "searchResEntry" and e["dn"].lower() != own_dn.lower()
    ]
    print(f"  보이는 다른 사용자: {len(users)}명 (search: {conn.result['description']})")
    exposed = False
    for name in HASH_ATTRIBUTES:
        counts: dict[str, int] = {}
        for user in users:
            raw = user.get("raw_attributes", {}).get(name) or []
            if raw:
                kinds = {classify(v) for v in raw}
                kind = "해시" if "해시" in kinds else sorted(kinds)[0]
                counts[kind] = counts.get(kind, 0) + 1
        exposed |= counts.get("해시", 0) > 0 or counts.get("기타", 0) > 0
        summary = ", ".join(f"{k} {v}명" for k, v in counts.items()) or "안 읽힘"
        print(f"    {name}: {summary}")
    return exposed


def check(label: str, url: str, tls_name: str, base: str, dn: str, password: str) -> None:
    print(f"\n[{label}]")
    conn = Connection(
        make_server(url, tls_name), dn or None, password or None, receive_timeout=10, check_names=False
    )
    try:
        if not conn.bind():
            print(f"  바인드 거부: {conn.result['description']}")
            return
        exposed = report(conn, base, dn)
        print("  => 해시 노출 있음" if exposed else "  => 해시 노출 없음")
        conn.unbind()
    except LDAPException as exc:
        print(f"  FAIL {type(exc).__name__}: {exc}")


def ask(label: str, default: str = "") -> str:
    suffix = f" [{default}]" if default else ""
    return input(f"{label}{suffix}: ").strip() or default


def main() -> None:
    url = ask("LDAP URL", "ldaps://192.168.0.59:636")
    tls_name = ask("인증서 이름", "ldap.itdice.net") if url.startswith("ldaps://") else ""
    base = ask("Base DN", "dc=itdice,dc=net")

    check("로그인 없이 (익명)", url, tls_name, base, "", "")
    while True:
        dn = ask("\n점검할 계정의 DN (Enter면 종료)")
        if not dn:
            break
        password = getpass("비밀번호: ")
        if password:  # 빈 비밀번호는 익명 바인드가 되므로 건너뛴다
            check(dn.split(",")[0], url, tls_name, base, dn, password)


if __name__ == "__main__":
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        sys.exit("\n중단")
