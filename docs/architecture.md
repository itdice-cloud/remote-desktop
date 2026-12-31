<!--
File        : docs/architecture.md
Description : Remote Desktop 구성과 결정 사항
Created     : 2026-12-07
Last Updated: 2026-12-31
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
- **사용자 정보**: 로그인할 때 LDAP의 `displayName`(없으면 `cn`), `mail`, `employeeNumber`와 소속 그룹을 가져와 `profiles` 테이블에 저장하고 마이페이지에 보여준다. 수정은 계정 서버에서 한다.
  값이 비어 있으면 "등록되지 않았어요"로 보인다. 이 기능 이전에 만든 세션은 프로필이 없어서 다시 로그인하면 채워진다.
- **SSO 자리**: 로그인 화면에 "IT DICE SSO로 계속" 버튼이 있고 누르면 "준비 중" 알림만 뜬다(`LoginView.vue`의 `TODO(SSO)`). Authentik을 구축하면 OIDC로 연결하고 알림은 지운다.
- **PC 설정**: Web UI에서 추가/수정/삭제한다. 저장은 api의 SQLite, 비밀번호와 키는 `.env`의 키로 암호화하고 API 응답으로 돌려주지 않는다.
- **클립보드**: 복사/붙여넣기를 허용한다. 새 UI에서 지원한다.
- **403 금지**: 인증/권한 실패는 모두 401. 관리자 권한 부족은 `{"detail":"admin_required"}`로 구분한다.

## API
POST/PUT/DELETE에는 `X-RD-Request: 1` 헤더가 필요하다 (CSRF 방지).

| 경로 | 권한 | 내용 |
|---|---|---|
| `POST /api/auth/login`, `/logout`, `GET /me` | - | 세션 쿠키 `rd_session`. 로그인과 `/me` 응답에는 이름, 이메일, 사번, 그룹이 들어 있다 |
| `GET /api/machines` | 접속 | 목록: 이름, 운영체제, 주소, 켜진 프로토콜, 마지막 접속 |
| `GET /api/status` | 접속 | PC별 켜짐 여부와 프로토콜별 포트 상태 |
| `POST /api/machines/{id}/token` | 접속 | `{protocol: rdp\|ssh, username?, password?}`로 `/tunnel`용 토큰 발급. 고정 해상도면 `fixed_size: {width, height, fit}`를 함께 준다. 응답에는 `os`와 `hangul_key`도 있어 화면이 Ctrl+Alt+Del 버튼과 한/영 키 변환을 정한다 |
| `GET/POST/PUT/DELETE /api/machines[/{id}]` | 관리자 | PC 설정. 비밀값은 생략하면 유지, 빈 문자열이면 삭제 |

PC 하나에 공통 정보(이름, 운영체제, 주소, 계정, WOL)와, 켠 프로토콜의 추가 정보(포트, 계정, SSH 키, 고급 파라미터)를 저장한다.

**운영체제**는 접속할 수 있는 방식을 정한다(`OS_PROTOCOLS`). API가 규칙을 검사하고 화면은 받지 않는 방식을 숨긴다. 이전 버전 DB에는 시작할 때 `os` 열을 `linux`로 추가한다.

| 운영체제 | 접속 방식 | Ctrl+Alt+Del 버튼 |
|---|---|---|
| Linux | RDP, SSH | 없음 |
| Windows | RDP만 | RDP 접속 화면에 있음 |
| macOS | 아직 없음. 선택하면 "아직 지원하지 않아요"가 뜨고 저장할 수 없다(API는 `os_not_supported`). VNC를 지원할 때 채운다 | - |
끈 프로토콜은 설정과 비밀값을 남기지 않는다. 고급 파라미터는 허용 목록에 있는 것만 받는다(호스트 파일을 쓰는 옵션 제외).
접속 화면 크기는 기본적으로 저장하지 않고 접속할 때 브라우저 크기를 쓴다. 고정하려면 rdp 파라미터에 `width`, `height`를 함께 준다(범위를 벗어나면 422). rdp의 `fit`은 고정 크기의 표시 방식이고, WOL의 `wait_seconds`는 접속 화면의 대기 시간이다. 목록 응답에는 `wol_wait`이 있다.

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
- 완료: 로그인, PC 목록, 접속 화면(꺼진 PC 깨우기 → 부팅 대기 → 자동 접속, 창 가득, 전체 화면, 도구줄 자동 숨김, 클립보드, 연결 끊기 확인), PC 추가·수정·삭제(관리자), 공통 상단바·하단
- **한/영 키**: 브라우저는 한/영 키를 `key: HangulMode`로 알려 주고, 라이브러리는 이를 Hangul(`0xFF31`)로 보낸다. Guacamole 1.6.0의 RDP 키맵(`base`, `en_us_qwerty`)에는 Hangul이 없어서 **원격에 전달되지 않는다.** 그래서 RDP 설정의 "한/영 키"(`hangul_key`)로 원격 PC의 한/영 전환 키로 설정한 키를 골라 그 키로 바꿔 보낸다(`remote.ts`). 선택지는 오른쪽 Alt(`Alt_R`, 기본값), 오른쪽 Ctrl(`Control_R`), 바꾸지 않음이다. 둘 다 키맵에 스캔 코드가 있어서 전달된다. 원격 입력기의 전환 키를 같은 키로 맞춰야 한다.
- **VideoFrame 경고**: guacamole-common-js 1.6.0은 `ImageDecoder`로 받은 이미지(VideoFrame)를 그린 뒤 닫지 않아 콘솔에 "A VideoFrame was garbage collected without being closed"가 쌓인다. `web/Dockerfile`이 그린 직후 `close()`하도록 고친다(대상 줄이 하나가 아니면 빌드가 멈춘다). 라이브러리 버전을 올리면 이 패치가 필요한지 다시 확인한다.
- **PC 이름 입력**: 영문 소문자, 숫자, 하이픈만 쓸 수 있다(63자까지, 하이픈으로 시작 불가). 입력하는 순간 쓸 수 없는 글자(대문자, 공백, 밑줄 등)는 들어가지 않고 안내가 붉게 뜬다. 붙여넣기도 같은 규칙으로 걸러진다. 한글 입력기는 조합이 끝난 뒤에 거른다. 같은 규칙을 API도 검사한다.
- **PC 추가·수정 Drawer**: 공통 정보(이름, 주소, 계정, 비밀번호, WOL)를 한 번 입력하고 RDP, SSH는 켠 것만 추가 정보를 받는다.
  저장된 비밀번호와 키는 화면에 보여주지 않고 "바꿀 때만 입력" 또는 "지우기"로 다룬다(서버 규칙: 생략하면 유지, 빈 문자열이면 삭제). 다른 계정을 껐으면 저장해 둔 별도 비밀번호는 지운다.
  고급 설정은 항목(WOL, RDP, SSH)마다 따로 펼친다. WOL은 대기 시간·브로드캐스트·포트, RDP는 보안 방식·색 깊이·DPI·인증서 무시·그래픽 파이프라인,
  SSH는 개인 키 직접 입력(파일 선택과 같은 값)·글자 크기다. 기본값이 아닌 값이 있으면 펼친 채로 열린다. 저장된 비밀번호는 점으로 가려 보여주고, 누르면 비우고 새로 입력한다.
- **해상도**: RDP는 "브라우저 크기에 맞춤"(기본)과 "고정"(가로 320~7680, 세로 240~4320) 중에서 고른다. 고정이면 `width`·`height`를 Guacamole에 주고,
  토큰 응답의 `fixed_size`로 화면이 창 크기를 다시 보내지 않게 한다. 고정일 때 **표시 방식**을 고른다: "창에 맞게 채움"(기본, 비율을 지켜 늘이고 줄임) 또는
  "원래 크기"(1배, 창보다 크면 스크롤, 저장 항목 `fit`). 브라우저 크기를 따르는 PC는 창보다 클 때만 줄인다. 고정 해상도 RDP에 실제 접속하는 것은 실제 PC로 확인 전이다.
- **WOL 대기 시간**: 접속 화면이 PC가 켜질 때까지 기다리는 최대 시간이다(10~600초, 기본 120). guacd의 `wol-wait-time`으로는 넘기지 않는다(위 WOL 절: 0보다 크면 패킷이 안 나간다).
- **접속 화면 동작**: 켜진 PC는 바로 접속한다. 꺼져 있고 WOL이 있으면 접속을 한 번 시도해 guacd가 WOL 패킷을 보내게 하고,
  `/api/status`로 포트가 열릴 때까지(최대 2분) 기다린 뒤 다시 접속한다. 단계는 IDS `ids-steps`로 보여준다.
- **크기**: 접속할 때 화면 영역 크기를 보낸다. 창 크기가 바뀌면 SSH는 터미널이 따라 늘어나는 것을 확인했다(27행 → 30행).
  RDP는 `resize-method=display-update`를 기본으로 넣었고, 서버(xrdp 0.9.24)가 따라오지 못하면 화면을 영역에 맞게 줄여 보여준다. **RDP는 실제 PC로 확인 전**이다.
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
- **디자인 시스템**: `itdice-design` v1.3.6의 `dist/`를 `web/public/ids/`에 복사해서 쓴다(버전과 갱신 방법은 그 폴더의 `VERSION.md`).
  디자인 서버에 의존하지 않는다(이 서비스만 살아 있어도 보여야 한다).
  `docs/adoption.md`가 적용 순서다.
- **메뉴**: 상단바에는 서비스 이름, 테마, 계정 메뉴(마이페이지, 로그아웃)만 둔다. 서비스 안의 화면 이동은 **왼쪽 사이드바(레일)**로 한다(`web/src/components/AppSide.vue`). 위쪽은 주 메뉴(지금은 "원격 데스크톱" 하나), 아래쪽은 보조 메뉴("마이페이지"; 계정 메뉴에도 같은 항목이 있다).
  모니터링 대시보드나 전역 설정 같은 화면이 생기면 이 파일에 항목을 추가한다(7개 이하, 관리자 전용 항목은 권한으로 거른다). GNB는 쓰지 않는다. 다른 서비스로 가는 링크는 두지 않는다.
  본문은 IDS 앱 셸(`ids-shell`)에 올리고, 접속 화면만 본문 폭 제한을 풀며 하단을 두지 않는다. 창 가득에서는 IDS가 상단바와 사이드바를 숨긴다.
- **접속 화면**: 평소엔 상단바 + 도구줄 + 화면. **창 가득**(몰입형)은 도구줄과 화면만 브라우저에 채우고, **전체 화면**은 디스플레이 전체를 덮는다.
  몰입형은 IDS 1.2.0에 예외로 추가했다. 전체 화면 중에는 창 가득 버튼이 비활성화된다(1.2.1).
  **도구줄 자동 숨김**(1.3.0): 창 가득·전체 화면에서 도구줄을 접고 위쪽에 마우스를 가져가면 내려온다. 접고 펼 때 원격 화면 크기가 바뀌므로 `ViewerView`의 `ResizeObserver`가 크기를 다시 맞춘다.
- **IDS 규칙 요약(1.2.x)**: 아이콘 버튼은 `aria-label`만 달면 이름표가 자동으로 뜬다(따로 `title`을 달지 않는다).
  알림(`IDS.toast`)은 Drawer·대화상자 위에서도 보이므로 직접 만들지 않는다. 앱 셸의 하단은 레일 오른쪽 아래에만 놓인다.
- **개발 환경**: Node는 nvm으로 설치한다(`~/.nvm/versions/node/<버전>/bin`). 로컬 확인은 `web/`에서 `npm run dev`(Vite, 5173)를 띄우고 `/api`·`/tunnel`은 테스트 스택으로 프록시한다. 배포 이미지는 Docker(node 이미지)에서 빌드한다.
- **화면**: 로그인, PC 목록(+연결 진행 단계), PC 추가·수정 Drawer(관리자), 접속 화면, 오류.
  상세 페이지(개요, 접속 기록)와 일괄 선택은 뒤로 미뤘다.

## 할 일 (전환 시)
- 게이트웨이 레포 `docs/router-dsm-setup.md` 포트 표에 guacd 포트 등록
- `guacd/fonts`에 Everyone 읽기 ACL (guacd는 uid 1000)
- `data/api`를 만들고 Everyone 읽기·쓰기 ACL (api는 uid 1000)
- 기존 Guacamole 스택 중지
