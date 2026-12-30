<!--
File        : docs/architecture.md
Description : Remote Desktop 구성과 결정 사항
Created     : 2026-12-07
Last Updated: 2026-12-30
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
| `GET /api/machines` | 접속 | 목록: 이름, 주소, 켜진 프로토콜, 마지막 접속 |
| `GET /api/status` | 접속 | PC별 켜짐 여부와 프로토콜별 포트 상태 |
| `POST /api/machines/{id}/token` | 접속 | `{protocol: rdp\|ssh, username?, password?}`로 `/tunnel`용 토큰 발급 |
| `GET/POST/PUT/DELETE /api/machines[/{id}]` | 관리자 | PC 설정. 비밀값은 생략하면 유지, 빈 문자열이면 삭제 |

PC 하나에 공통 정보(이름, 주소, 계정, WOL)와, 켠 프로토콜의 추가 정보(포트, 계정, SSH 키, 고급 파라미터)를 저장한다.
끈 프로토콜은 설정과 비밀값을 남기지 않는다. 고급 파라미터는 허용 목록에 있는 것만 받는다(호스트 파일을 쓰는 옵션 제외).
접속 화면 크기는 저장하지 않고 접속할 때 브라우저 크기를 쓴다.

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

## 웹 UI 구현 상태 (Vue 3 + Vite + TS, `web/`)
- 완료: 로그인, PC 목록, 접속 화면(꺼진 PC 깨우기 → 부팅 대기 → 자동 접속, 창 가득, 전체 화면, 클립보드, 연결 끊기 확인), 공통 상단바·하단
- 미완: PC 추가·수정 Drawer(관리자). 지금은 API로만 등록한다.
- **접속 화면 동작**: 켜진 PC는 바로 접속한다. 꺼져 있고 WOL이 있으면 접속을 한 번 시도해 guacd가 WOL 패킷을 보내게 하고,
  `/api/status`로 포트가 열릴 때까지(최대 2분) 기다린 뒤 다시 접속한다. 단계는 IDS `ids-steps`로 보여준다.
- **크기**: 접속할 때 화면 영역 크기를 보낸다. 창 크기가 바뀌면 SSH는 터미널이 따라 늘어나는 것을 확인했다(27행 → 30행).
  RDP는 `resize-method=display-update`를 기본으로 넣었고, 서버(xrdp 0.9.24)가 따라오지 못하면 화면을 영역에 맞게 줄여 보여준다. **RDP는 실제 PC로 확인 전**이다.
- **클립보드**: 화면에 포커스가 올 때 이 PC의 클립보드를 읽어 원격으로 보내고, 원격에서 복사한 글자는 이 PC의 클립보드에 넣는다.
  브라우저가 권한을 주지 않으면 한 번 알리고 도구줄의 클립보드 Drawer(보내기/복사)를 쓴다.
- 빌드: `web/Dockerfile`이 node 이미지에서 `npm ci && npm run build` 후 nginx로 서빙하고, `guacamole-common.js`는 Guacamole 웹앱에서 꺼내 같이 둔다. 로컬 확인은 `npm run typecheck`.
- 저장한 계정이 없는 SSH는 guacd가 터미널 안에서 "Login as:"로 물어본다. RDP는 계정이 없으면 실패하므로 저장해 둬야 한다(접속할 때 입력받는 화면은 아직 없다).

## UI 요구사항 (2026-12-08, 테스트 후)
1. **PC 단위 등록**: 목록은 PC 하나에 RDP, SSH 접속 버튼을 함께 보여준다. 등록할 때 공통 정보는 한 번 입력하고,
   RDP/SSH를 켠 것에 대해서만 추가 값을 받는다.
2. **접속 화면**: RDP, SSH 모두 브라우저 창에 꽉 차게 보인다.
3. **클립보드**: 별도 입력칸 없이 복사/붙여넣기. 브라우저 권한이 막힐 때만 보조 패널을 연다.

## UI 구성 (2026-12-19, itdice-design 적용)
- **디자인 시스템**: `itdice-design` v1.2.3의 `dist/`를 `web/public/ids/`에 복사해서 쓴다(버전과 갱신 방법은 그 폴더의 `VERSION.md`).
  디자인 서버에 의존하지 않는다(이 서비스만 살아 있어도 보여야 한다).
  `docs/adoption.md`가 적용 순서다.
- **상단 메뉴**: 서비스 이름, 테마, 계정 메뉴만 둔다. 레일과 GNB는 없다. 다른 서비스로 가는 링크는 두지 않는다.
- **접속 화면**: 평소엔 상단바 + 도구줄 + 화면. **창 가득**(몰입형)은 도구줄과 화면만 브라우저에 채우고, **전체 화면**은 디스플레이 전체를 덮는다.
  몰입형은 IDS 1.2.0에 예외로 추가했다. 전체 화면 중에는 창 가득 버튼이 비활성화된다(1.2.1).
- **IDS 규칙 요약(1.2.x)**: 아이콘 버튼은 `aria-label`만 달면 이름표가 자동으로 뜬다(따로 `title`을 달지 않는다).
  알림(`IDS.toast`)은 Drawer·대화상자 위에서도 보이므로 직접 만들지 않는다. 앱 셸의 하단은 레일 오른쪽 아래에만 놓인다.
- **빌드**: 이 PC에는 Node가 없어서 Vue 빌드와 테스트는 Docker(node 이미지)로 한다.
- **화면**: 로그인, PC 목록(+연결 진행 단계), PC 추가·수정 Drawer(관리자), 접속 화면, 오류.
  상세 페이지(개요, 접속 기록)와 일괄 선택은 뒤로 미뤘다.

## 할 일 (전환 시)
- 게이트웨이 레포 `docs/router-dsm-setup.md` 포트 표에 guacd 포트 등록
- `guacd/fonts`에 Everyone 읽기 ACL (guacd는 uid 1000)
- `data/api`를 만들고 Everyone 읽기·쓰기 ACL (api는 uid 1000)
- 기존 Guacamole 스택 중지
