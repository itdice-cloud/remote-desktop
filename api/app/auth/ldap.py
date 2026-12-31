"""
File        : api/app/auth/ldap.py
Description : Synology LDAP 바인드 + 그룹 확인
Created     : 2026-12-07
Last Updated: 2026-12-07
"""
import ssl
from collections.abc import Callable

from ldap3 import NONE, Connection, Server, Tls
from ldap3.core.exceptions import LDAPException
from ldap3.utils.conv import escape_filter_chars

from app.auth.base import AuthUnavailable, Identity
from app.config import Settings


def make_server(url: str, tls_name: str = "") -> Server:
    """ldaps는 항상 인증서를 검증한다 (ldap3 기본값은 검증 안 함)"""
    # IP로 접속할 때는 tls_name으로 인증서 이름을 확인한다
    tls = Tls(validate=ssl.CERT_REQUIRED, valid_names=[tls_name] if tls_name else None, sni=tls_name or None)
    return Server(url, get_info=NONE, connect_timeout=5, tls=tls)


class LdapProvider:
    def __init__(self, settings: Settings, connect: Callable[[str, str], Connection] | None = None):
        self.settings = settings
        self._connect = connect or self._default_connect

    def _default_connect(self, dn: str, password: str) -> Connection:
        server = make_server(self.settings.ldap_url, self.settings.ldap_tls_name)
        return Connection(server, dn or None, password or None, receive_timeout=5, check_names=False)

    def authenticate(self, username: str, password: str) -> Identity | None:
        # 빈 비밀번호는 LDAP에서 익명 바인드로 성공하므로 반드시 거부한다
        if not username or not password:
            return None
        s = self.settings
        try:
            service = self._connect(s.ldap_bind_dn, s.ldap_bind_password)
            if not service.bind():
                raise AuthUnavailable("service bind failed")
            try:
                service.search(
                    s.ldap_base_dn,
                    f"(uid={escape_filter_chars(username)})",
                    attributes=["uid", "mail", "displayName", "cn", "employeeNumber"],
                )
                entries = [e for e in service.response if e.get("type") == "searchResEntry"]
                if len(entries) != 1:
                    return None
                dn = entries[0]["dn"]
                attributes = entries[0]["attributes"]

                user = self._connect(dn, password)
                if not user.bind():
                    return None
                user.unbind()

                uid = _first(attributes.get("uid")) or username
                groups = frozenset(g for g in (s.access_group, s.admin_group) if self._is_member(service, g, uid, dn))
                return Identity(
                    username=uid,
                    groups=groups,
                    email=_first(attributes.get("mail")),
                    display_name=_first(attributes.get("displayName")) or _first(attributes.get("cn")),
                    employee_number=_first(attributes.get("employeeNumber")),
                )
            finally:
                service.unbind()
        except LDAPException as exc:
            raise AuthUnavailable(type(exc).__name__) from exc

    def _is_member(self, conn: Connection, group: str, uid: str, dn: str) -> bool:
        uid, dn = escape_filter_chars(uid), escape_filter_chars(dn)
        # posixGroup(memberUid)과 groupOfNames(member/uniqueMember) 둘 다 지원
        conn.search(
            self.settings.ldap_base_dn,
            f"(&(cn={escape_filter_chars(group)})(|(memberUid={uid})(member={dn})(uniqueMember={dn})))",
            attributes=["cn"],
        )
        return any(e.get("type") == "searchResEntry" for e in conn.response)


def _first(value) -> str:
    if isinstance(value, (list, tuple)):
        value = value[0] if value else ""
    return value.decode() if isinstance(value, bytes) else str(value or "")
