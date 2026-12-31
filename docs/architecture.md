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
- **클립보드**: 붙여넣기(Ctrl+V, 터미널은 Ctrl+Shift+V)는 권한 팝업이 필요 없는 방식이다. Guacamole 라이브러리가 붙여넣기 키의 기본 동작을 막아
  브라우저의 `paste` 이벤트가 나지 않으므로, `remote.ts`가 키를 먼저 받아(캡처 단계) `paste` 이벤트의 글자를 원격 클립보드로 보낸 뒤 붙여넣기 키를 전달한다.
  전달 시점에 수정키가 눌려 있지 않으면(빠르게 두드린 경우) 대신 눌렀다 뗀다. 원격에서 복사한 글자는 `navigator.clipboard.writeText`로 이 PC에 넣고,
  브라우저가 막으면 한 번 알린 뒤 도구줄의 클립보드 Drawer(보내기/복사)를 쓴다. 화면에 포커스가 올 때 클립보드를 읽어 보내는 것은 사용자 동작이 없으면
  브라우저가 거부하므로 되면 쓰는 보조 수단이다 (권한 팝업이 뜨지 않는 것이 정상).
- 빌드: `web/Dockerfile`이 node 이미지에서 `npm ci && npm run build` 후 nginx로 서빙하고, `guacamole-common.js`는 Guacamole 웹앱에서 꺼내 같이 둔다. 로컬 확인은 `npm run typecheck`.
- 저장한 계정이 없는 SSH는 guacd가 터미널 안에서 "Login as:"로 물어본다. RDP는 계정이 없으면 실패하므로 저장해 둬야 한다(접속할 때 입력받는 화면은 아직 없다).

## UI 요구사항 (2026-12-08, 테스트 후)
1. **PC 단위 등록**: 목록은 PC 하나에 RDP, SSH 접속 버튼을 함께 보여준다. 등록할 때 공통 정보는 한 번 입력하고,
   RDP/SSH를 켠 것에 대해서만 추가 값을 받는다.
2. **접속 화면**: RDP, SSH 모두 브라우저 창에 꽉 차게 보인다.
3. **클립보드**: 별도 입력칸 없이 복사/붙여넣기. 브라우저 권한이 막힐 때만 보조 패널을 연다.

## UI 구성 (2026-12-19, itdice-design 적용)
- **디자인 시스템**: `itdice-design` v1.3.3의 `dist/`를 `web/public/ids/`에 복사해서 쓴다(버전과 갱신 방법은 그 폴더의 `VERSION.md`).
  디자인 서버에 의존하지 않는다(이 서비스만 살아 있어도 보여야 한다).
  `docs/adoption.md`가 적용 순서다.
- **상단 메뉴**: 서비스 이름, 테마, 계정 메뉴만 둔다. 레일과 GNB는 없다. 다른 서비스로 가는 링크는 두지 않는다.
- **접속 화면**: 평소엔 상단바 + 도구줄 + 화면. **창 가득**(몰입형)은 도구줄과 화면만 브라우저에 채우고, **전체 화면**은 디스플레이 전체를 덮는다.
  몰입형은 IDS 1.2.0에 예외로 추가했다. 전체 화면 중에는 창 가득 버튼이 비활성화된다(1.2.1).
  **도구줄 자동 숨김**(1.3.0): 창 가득·전체 화면에서 도구줄을 접고 위쪽에 마우스를 가져가면 내려온다. 접고 펼 때 원격 화면 크기가 바뀌므로 `ViewerView`의 `ResizeObserver`가 크기를 다시 맞춘다.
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
