<!--
File        : README.md
Description : Remote Desktop 소개, 화면, 구성, 사용법, 배포와 개발 방법
Created     : 2026-12-31
Last Updated: 2026-12-31
-->
# Remote Desktop

웹 브라우저에서 집이나 사무실의 컴퓨터에 **RDP(원격 데스크톱)와 SSH(터미널)로 접속**하는 서비스다.
[Apache Guacamole](https://guacamole.apache.org/)을 접속 엔진으로 쓰되, 기본 화면과 인증은 쓰지 않고 직접 만든 화면(Vue)과 백엔드(FastAPI)로 감쌌다.
꺼져 있는 PC는 접속할 때 **WOL(Wake-on-LAN)로 깨우고**, 켜지면 자동으로 접속한다.

| 로그인 | PC 목록 |
|---|---|
| ![로그인](docs/images/login.jpg) | ![PC 목록](docs/images/machines-dark.jpg) |

| 접속 화면 (SSH) | 꺼진 PC를 깨우는 중 |
|---|---|
| ![접속 화면](docs/images/viewer.jpg) | ![깨우는 중](docs/images/wake.jpg) |

| PC 추가·수정 (관리자) | 라이트 테마 |
|---|---|
| ![PC 수정](docs/images/machine-drawer.jpg) | ![라이트 테마](docs/images/machines-light.jpg) |

> 스크린샷의 PC 이름, 주소, 계정은 모두 예시용 가짜 값이다.

## 기능

- **PC 하나에 RDP, SSH를 함께 등록**하고, 목록에서 `RDP` / `SSH` 버튼으로 접속한다. 공통 정보(주소, 계정, WOL)는 한 번만 입력한다.
- **꺼진 PC 깨우기**: WOL 패킷을 보내고 PC가 켜질 때까지 단계(깨우는 중 → 부팅 대기 → 연결 중 → 접속됨)를 보여주며 기다렸다가 자동으로 접속한다.
- **접속 화면**: 창 가득(몰입형), 전체 화면, 도구줄 자동 숨김, 클립보드 복사·붙여넣기, Ctrl+Alt+Del, 브라우저 창 크기에 맞춘 해상도.
- **해상도**: 브라우저 크기에 맞춤(창 크기를 따라감) 또는 고정(가로×세로). 고정이면 창에 맞게 채우거나 원래 크기로 본다.
- **로그인**: Synology LDAP 계정. 그룹으로 권한을 나눈다.
- **관리자 화면**: PC 추가·수정·삭제. 비밀번호와 SSH 키는 암호화해서 저장하고 화면에는 다시 보여주지 않는다.
- **디자인**: [itdice-design](https://github.com/itdice-cloud/itdice-design) 시스템을 복사해서 쓴다(디자인 서버 없이도 화면이 보인다). 라이트·다크 테마, 360px 폭까지 대응한다.

## 구성

```mermaid
flowchart LR
  B[브라우저] -->|HTTPS| T[Traefik<br>universal-gateway]
  T --> W[web<br>nginx + Vue]
  W -->|/api| A[api<br>FastAPI + SQLite]
  W -->|/tunnel WebSocket| G[guacamole<br>json-auth]
  G --> D[guacd<br>host 네트워크]
  A -->|토큰 발급| G
  A -->|로그인, 그룹 확인| L[(Synology LDAP)]
  D -->|RDP / SSH| P[대상 PC]
  D -->|WOL 브로드캐스트| P
```

| 컨테이너 | 이미지 | 역할 |
|---|---|---|
| `remote-desktop-web` | nginx 1.31 + Vue 3 빌드 | 화면 서빙, `/api` 프록시, `/tunnel` 프록시(로그인 세션 확인 후 통과). 403은 401로 바꾼다 |
| `remote-desktop-api` | Python 3.13 + FastAPI | LDAP 로그인과 그룹 확인, PC 설정 저장(SQLite), 접속 토큰 발급, PC 켜짐 확인 |
| `remote-desktop-guacamole` | guacamole 1.6.0 | json-auth 확장만 켠 웹앱. 브라우저의 WebSocket을 guacd로 중계한다 |
| `remote-desktop-guacd` | guacd 1.6.0 | RDP, SSH 프로토콜 처리와 WOL 패킷 전송 |

설계 포인트는 다음과 같다.

- **api는 화면 스트림 경로에 없다.** 로그인하고 토큰을 한 번 받으면 이후 키 입력과 화면은 `web → guacamole → guacd`로만 흐른다.
- **guacd만 `network_mode: host`**로 둔다. WOL 매직 패킷은 L2 브로드캐스트라서 브리지 컨테이너에서는 LAN으로 나가지 않는다.
  인증이 없는 데몬이라 LAN 전체에 열지 않고, 서비스 브리지(`remote-desktop-net`)의 게이트웨이 IP에만 바인드한다.
- **접속 토큰**은 api가 연결 정보(주소, 계정, 비밀번호)를 HMAC-SHA256 서명과 AES-128-CBC로 암호화해 guacamole json-auth에 넘기고 받는다. 브라우저는 비밀번호를 알 수 없고, 토큰은 60초만 유효하다.
- **권한 오류는 모두 401**로 응답한다(403을 차단하는 환경이 있어서). 관리자 권한 부족은 `{"detail":"admin_required"}`로 구분한다.
- 저장하는 데이터는 `data/api/remote-desktop.db`(SQLite)뿐이고, 컨테이너를 재시작해도 남는다.

자세한 결정 사항과 API 표는 [docs/architecture.md](docs/architecture.md)에 있다.

## 사용법

### 로그인과 권한

| 조건 | 할 수 있는 일 |
|---|---|
| LDAP 그룹 `remote` | 로그인, PC 목록, 접속 |
| `remote`와 `administrators` 둘 다 | 위에 더해 PC 추가·수정·삭제 |

그룹 이름은 `ACCESS_GROUP`, `ADMIN_GROUP`으로 바꾼다. 그룹을 바꾸면 다음 로그인부터 적용된다(세션 12시간). 로그인은 5번 틀리면 5분 동안 막힌다.

### PC 등록 (관리자)

1. 목록 오른쪽 위의 **PC 추가**를 누른다.
2. 이름(영문 소문자, 숫자, 하이픈), 주소, 계정을 입력한다. RDP와 SSH는 쓰는 것만 켜고 포트를 확인한다.
3. 꺼진 PC를 깨우려면 **깨우기(WOL)**를 켜고 PC 랜카드의 MAC 주소를 입력한다.
4. 항목마다 있는 **고급 설정**에서 해상도, 보안 방식, 색 깊이, SSH 개인 키 직접 입력, WOL 대기 시간 등을 바꾼다.
5. 저장한다. 저장한 비밀번호는 점으로 가려 보이고, 바꾸려면 눌러서 새로 입력한다.

### 접속

- 목록에서 `RDP` 또는 `SSH`를 누른다. 켜진 PC는 바로 접속하고, 꺼진 PC는 깨운 뒤 접속한다(WOL이 없으면 접속을 시도한다).
- 도구줄: 클립보드, Ctrl+Alt+Del(RDP), **창 가득**, **전체 화면**, 도구줄 자동 숨김, 연결 끊기.
- **붙여넣기**는 Ctrl+V(터미널은 Ctrl+Shift+V)를 그냥 누르면 된다. 원격에서 복사한 글자는 이 PC의 클립보드에 들어간다.
  브라우저가 막으면 도구줄의 클립보드 창에서 보내고 복사한다.
- 창 가득과 전체 화면에서는 **자동 숨김**을 켜면 도구줄이 접히고, 화면 맨 위에 마우스를 가져가면 내려온다.

## 배포

[universal-gateway](https://github.com/itdice-cloud/universal-gateway)(Traefik) 뒤에서 도는 Docker Compose 스택이다. 연결 규칙은 [docs/service-integration-guide.md](docs/service-integration-guide.md)를 따른다.

```bash
git clone https://github.com/itdice-cloud/remote-desktop.git
cd remote-desktop
cp .env.example .env && chmod 600 .env     # 값 채우기 (아래 표)
mkdir -p data/api                           # DB 저장 위치
docker compose up -d --build
```

| `.env` | 설명 |
|---|---|
| `JSON_SECRET_KEY` | api와 guacamole이 공유하는 키. `openssl rand -hex 16` |
| `ENCRYPTION_KEY` | 저장하는 비밀번호와 키의 암호화 키. `openssl rand -hex 32`. **바꾸면 저장한 비밀값을 못 읽는다** |
| `LDAP_URL`, `LDAP_TLS_NAME`, `LDAP_BASE_DN` | LDAP 서버 주소와 인증서 이름, 검색 기준. `ldaps://`는 항상 인증서를 검증한다 |
| `LDAP_BIND_DN`, `LDAP_BIND_PASSWORD` | 사용자를 찾고 그룹을 조회하는 전용 계정. 권한 그룹에 넣지 않는다 |
| `ACCESS_GROUP`, `ADMIN_GROUP` | 접속 그룹, 관리자 그룹(기본 `remote`, `administrators`) |
| `GUACD_BIND_IP`, `GUACD_PORT` | guacd가 열릴 주소(서비스 브리지 게이트웨이)와 포트 |

- Synology에서는 `data/api`(읽기·쓰기)와 `guacd/fonts`(읽기)에 Everyone ACL이 필요하다(컨테이너가 uid 1000으로 돈다).
- 비밀값(`.env`)은 git에 올리지 않는다.
- 확인: `curl -v --resolve <도메인>:443:<게이트웨이 IP> https://<도메인>/` 이 200이고, `/api/machines` 같은 로그인 필요 경로가 401이면 정상이다.

## 개발

```bash
# api: 테스트 (uv 필요)
cd api && uv run pytest

# web: 개발 서버 (Node 필요). /api, /tunnel은 로컬 테스트 스택으로 프록시한다
cd web && npm ci && npm run dev
npm run typecheck
```

- `api/app/ldap_check.py`는 실제 LDAP에 로그인과 그룹 조회가 되는지 진단하고, `ldap_acl_check.py`는 일반 계정으로 다른 사용자의 비밀번호 해시가 읽히는지 점검한다. 둘 다 읽기 전용이고 비밀번호를 저장하지 않는다.
- 디자인 시스템 복사본은 `web/public/ids/`에 있다. 갱신 방법은 그 폴더의 `VERSION.md`를 본다.
- 코드, 문서 파일 맨 위에는 `File`, `Description`, `Created`, `Last Updated` 헤더를 적는다.

## 알려진 제한

- **guacd 1.6.0의 WOL 대기 버그**: `wol-wait-time`을 0보다 크게 주면 패킷이 전송되지 않는다. 그래서 guacd에는 항상 0을 주고, 기다리는 일은 접속 화면이 한다(설정의 "켜질 때까지 기다리는 시간"). guacd를 올릴 때 고쳐졌는지 확인한다.
- 저장한 계정이 없는 RDP는 접속에 실패한다. SSH는 터미널 안에서 사용자 이름을 물어본다.
- RDP에서 접속 중 창 크기를 따라가는 것은 PC(xrdp 등)가 지원해야 한다. 지원하지 않으면 화면을 창에 맞게 줄여서 보여준다.
- 로그인은 지금 LDAP 직접 연결이다. SSO(Authentik)는 서버를 새로 구축한 뒤 OIDC로 연결할 계획이다.

## 문서

| 문서 | 내용 |
|---|---|
| [docs/architecture.md](docs/architecture.md) | 구성, 결정 사항, API, UI 구현 상태 |
| [docs/adoption.md](docs/adoption.md) | itdice-design 적용 가이드 |
| [docs/service-integration-guide.md](docs/service-integration-guide.md) | 게이트웨이 연결 규칙 |
