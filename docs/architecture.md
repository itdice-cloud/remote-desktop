<!--
File        : docs/architecture.md
Description : Remote Desktop 구성과 결정 사항
Created     : 2026-12-07
Last Updated: 2026-12-08
-->
# Remote Desktop 구성

## 경로
```
Browser ─▶ Traefik ─▶ web(nginx) ─/tunnel─▶ guacamole ─▶ guacd ─RDP/SSH, WOL─▶ PC
                          └─/api─▶ api(FastAPI) ─▶ LDAP, SQLite
```
api는 화면 스트림 경로에 없다.

## 컨테이너
| 컨테이너 | 이미지 | 네트워크 |
|---|---|---|
| remote-desktop-web | nginx:1.31.10-alpine (+ Vue 3 빌드) | remote-desktop-net, service-network |
| remote-desktop-api | python 3.13 slim + FastAPI | remote-desktop-net |
| remote-desktop-guacamole | guacamole/guacamole:1.6.0 (json-auth) | remote-desktop-net |
| remote-desktop-guacd | guacamole/guacd:1.6.0 | host (172.30.50.1에만 바인드) |

## 결정 사항
- **guacd 포트**: `10022` (`.env`의 `GUACD_PORT`). NAS 대역 규칙: Docker 포트 노출 8000~8999, host 네트워크 지정 포트 10000~10999.
- **로그인**: Synology LDAP(base DN `dc=itdice,dc=net`) + 그룹 확인(`remote`면 접속, `remote`와 `administrators` 둘 다면 PC 설정). Authentik은 새로 구축한 뒤 OIDC로 연결한다. NAS에 있는 기존 Authentik은 쓰지 않는다.
- **LDAPS**: `ldaps://192.168.0.59:636`에 접속하고 인증서는 `LDAP_TLS_NAME` 이름으로 검증한다. NAS 인증서가 만료되면 로그인이 503이 된다.
  Synology LDAP 그룹은 `memberUid`와 `member`를 모두 채운다 (2026-12-07 확인).
- **바인드 계정**: `uid=remote.desktop` (권한 그룹 없는 전용 계정). 비밀번호는 서버 `.env`에만 둔다.
  `Directory Clients` 그룹에 넣지 않는다. 넣으면 다른 사용자의 NT 해시가 읽힌다 (2026-12-07 확인, 점검: `uv run python -m app.ldap_acl_check`).
- **PC 설정**: Web UI에서 추가/수정/삭제한다. 저장은 api의 SQLite, 비밀번호와 키는 `.env`의 키로 암호화하고 API 응답으로 돌려주지 않는다.
- **클립보드**: 복사/붙여넣기를 허용한다. 새 UI에서 지원한다.
- **403 금지**: 인증/권한 실패는 모두 401. 관리자 권한 부족은 `{"detail":"admin_required"}`로 구분한다.

## API
POST/PUT/DELETE에는 `X-RD-Request: 1` 헤더가 필요하다 (CSRF 방지).

| 경로 | 권한 | 내용 |
|---|---|---|
| `POST /api/auth/login`, `/logout`, `GET /me` | - | 세션 쿠키 `rd_session` |
| `GET /api/connections`, `GET /api/status` | 접속 | 목록, 전원 상태 |
| `POST /api/connections/{id}/token` | 접속 | `/tunnel`에 쓸 토큰 |
| `GET/POST/PUT/DELETE /api/connections[/{id}]` | 관리자 | PC 설정. 비밀값은 생략하면 유지, 빈 문자열이면 삭제 |

그룹 변경은 다음 로그인부터 적용된다 (세션 12시간).

## WOL: `wol-wait-time`은 `0`
guacd 1.6.0은 `wol-wait-time` > 0이면 TCP 접속 확인 후 실패할 때만 패킷을 보낸다. 그런데 `guac_tcp_connect`가
`SO_ERROR`를 확인하지 않아 꺼진 PC도 접속 성공으로 판단하고 **패킷을 보내지 않는다** (1.6.0 `src/libguac/tcp.c`).
- `0`이면 확인 없이 바로 보낸다 (2026-12-08 패킷 수신 확인). 대신 첫 접속은 실패하므로 부팅 후 다시 접속한다.
- SPA: 꺼진 PC는 "깨우는 중"을 표시하고, `/api/status`가 online이 되면 자동으로 다시 접속한다.
- guacd를 올릴 때 이 문제가 고쳐졌는지 확인한다.

## 원격 화면 표시 (SPA에도 적용)
`guacamole-common-js`의 canvas는 `z-index: -1`이다. 배경색이 있는 컨테이너에는 `isolation: isolate`를 줘야 한다.
없으면 RDP 화면이 배경 뒤에 가려 검게 보인다 (2026-12-08 확인).

## 임시 테스트 페이지
`web/public/`의 `index.html`, `test.js`는 접속 검증용이다. 정식 SPA를 만들면 지운다.
`guacamole-common.js`는 빌드할 때 Guacamole 웹앱에서 꺼낸다.

## 할 일 (전환 시)
- 게이트웨이 레포 `docs/router-dsm-setup.md` 포트 표에 guacd 포트 등록
- `guacd/fonts`에 Everyone 읽기 ACL (guacd는 uid 1000)
- `data/api`를 만들고 Everyone 읽기·쓰기 ACL (api는 uid 1000)
- 기존 Guacamole 스택 중지
