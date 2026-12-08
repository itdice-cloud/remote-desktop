<!--
File        : docs/service-integration-guide.md
Description : 새 서비스를 Universal Gateway(Traefik)에 연결하는 에이전트용 가이드
              다른 서비스 레포의 작업 공간에 그대로 붙여 넣어 쓴다.
Created     : 2026-12-04
Last Updated: 2026-12-07
-->
# Universal Gateway 연결 가이드 (에이전트용)

이 문서는 `itdice.net` 아래에 새 서비스를 띄우는 에이전트를 위한 가이드다. Universal Gateway(Traefik)에 서비스를 연결할 때 필요한 사실과 규칙을 담았다.
원본은 `github.com/itdice-cloud/universal-gateway`의 `docs/service-integration-guide.md`다. 이 문서와 실제 설정이 다르면 그 레포의 `compose.yaml`, `traefik/`을 기준으로 한다.

## 1. 한눈에 보는 구조

```
Internet ─▶ ipTIME 공유기 (포트포워드: WAN 80/443 → 192.168.0.58)
               │
     ┌─────────▼──────────────────────────────────────────┐
     │ Traefik (universal-gateway-traefik)                 │
     │  · universal-gateway-host-network  192.168.0.58     │ ← macvlan. 외부/LAN 트래픽 입구, 기본 라우트
     │  · universal-gateway-service-network 10.200.0.0/24  │ ← internal 브리지. 백엔드 연결용
     │  TLS 종료 (*.itdice.net 와일드카드, Let's Encrypt)    │
     └───┬───────────────────────┬───────────────────────┬┘
         │ Docker 라벨            │ 파일 설정              │ catch-all (예정)
         ▼                       ▼                       ▼
  컨테이너 (service-network)  NAS 호스트 10.200.0.1:<port>   k8s Traefik (LAN)
                             (DSM 앱, host 네트워크 서비스)
```

| 항목 | 값 |
|---|---|
| 서버 | Synology NAS (DSM 7.4, Docker 24.0.2, Compose v2.20). LAN IP `192.168.0.59` |
| 배포 루트 | `/volume2/itdice-cloud/<서비스 이름>` (서비스마다 레포 하나) |
| 도메인 | `itdice.net`, Cloudflare DNS only(회색 구름). `*.itdice.net` A 레코드가 공인 IP를 가리킨다(DDNS 자동 갱신) |
| 인증서 | Traefik이 `itdice.net` + `*.itdice.net` 와일드카드를 관리한다. **서비스는 인증서를 신경 쓰지 않는다** |
| 백엔드 프로토콜 | Traefik → 서비스는 **평문 HTTP**. 서비스에서 TLS를 켜지 않는다 |
| 엔트리포인트 | `http`(:80, 전부 https로 리다이렉트), `https`(:443). 다른 포트나 TCP/UDP 라우팅은 없다 |
| 라우팅 우선순위 | 파일 정의 도메인 → Docker 라벨 도메인 → (나머지 전부 k8s, 예정) |

## 2. Docker 서비스 연결 (기본 방법)

### 2.1 compose 예시

```yaml
services:
  app:
    image: example/app:1.2.3            # 버전은 고정한다
    container_name: myapp-app           # <서비스>-<역할>
    restart: unless-stopped
    networks:
      - default                         # 자기 스택 네트워크 (DB 연결, 인터넷 outbound)
      - universal-gateway-service-network
    labels:
      traefik.enable: "true"
      traefik.docker.network: universal-gateway-service-network
      traefik.http.routers.myapp.rule: Host(`myapp.itdice.net`)
      traefik.http.routers.myapp.entrypoints: https
      traefik.http.routers.myapp.tls: "true"
      traefik.http.routers.myapp.service: myapp
      traefik.http.routers.myapp.middlewares: error-pages-gateway@file
      traefik.http.services.myapp.loadbalancer.server.port: "8080"   # 컨테이너 내부 포트
      # LAN에서만 열 거면 middlewares를 아래처럼 바꾼다 (순서 중요)
      # traefik.http.routers.myapp.middlewares: error-pages-403@file,lan-only@file,error-pages-gateway@file
    # ports: 를 쓰지 않는다. 외부 노출은 Traefik만 한다.

  db:
    image: postgres:17.2
    networks:
      - default                         # DB는 service-network에 붙이지 않는다

networks:
  universal-gateway-service-network:
    external: true
```

### 2.2 라벨 설명
위 예시의 라벨을 **모두 명시하는 것이 이 환경의 표준**이다. 일부는 Traefik 설정 덕분에 생략해도 동작하지만, 라벨만 보고 연결 방식을 알 수 있도록 명시한다.

| 라벨 | 필수 여부 | 이유 |
|---|---|---|
| `traefik.enable` | 필수 | `exposedByDefault: false`라서 없으면 무시된다 |
| `traefik.docker.network` | 명시 (생략 가능) | Traefik 기본값과 같다. 컨테이너가 네트워크 여러 개에 붙어 있어도 이 네트워크의 IP로 접속하게 한다 |
| `routers.<이름>.rule` | 필수 | `Host()`만 쓴다 |
| `routers.<이름>.entrypoints` | 필수 | `https` 하나만 쓴다 |
| `routers.<이름>.tls` | 명시 (생략 가능) | `https` 엔트리포인트가 이미 TLS와 와일드카드 인증서를 적용한다 |
| `routers.<이름>.middlewares` | 명시 | `error-pages-gateway@file`: 서비스가 죽었을 때(502~504) 게이트웨이 에러 페이지를 보여준다. 앱이 직접 보낸 4xx/500은 바꾸지 않는다 |
| `routers.<이름>.service` | 명시 | 서비스가 하나면 자동으로 연결되지만, 라우터나 서비스가 여러 개가 되면 반드시 필요하다 |
| `services.<이름>.loadbalancer.server.port` | **필수** | service-network가 internal이라 Docker가 포트 정보를 비워 둔다. 생략하면 `port is missing` 에러가 나고 404가 난다 |

**붙이지 않는 라벨**
- `tls.certresolver`, `tls.domains`: 엔트리포인트가 와일드카드 인증서로 처리한다. 붙이면 호스트별 인증서를 따로 발급하려 할 수 있다.
- `entrypoints=http`: http는 전부 https로 리다이렉트된다.

### 2.3 규칙
- **`traefik.enable: "true"`가 있어야 등록된다.** Traefik이 `exposedByDefault: false`로 설정돼 있다.
- **라우터 이름은 전체에서 유일해야 한다.** 서비스 이름을 접두사로 쓴다. 예: `myapp`, `myapp-api`.
- `rule`에는 반드시 `Host()`를 쓴다. `HostRegexp`나 `PathPrefix`만 쓰는 규칙은 다른 서비스나 k8s catch-all과 충돌한다.
- **`universal-gateway-service-network`는 `internal` 네트워크다.**
  - 이 네트워크로는 인터넷에 나갈 수 없다. 외부 API 호출, 패키지 다운로드, SMTP처럼 outbound가 필요하면 자기 스택의 `default` 네트워크도 같이 붙인다(위 예시처럼). `itdice.net` 도메인을 호출할 때도 마찬가지다(2.5).
  - internal로 둔 이유: Traefik의 기본 라우트를 macvlan에 고정하기 위해서다. 이 네트워크를 일반 브리지로 바꾸지 않는다.
- Traefik이 실제로 접속해야 하는 컨테이너만 service-network에 붙인다. DB, 캐시, 워커는 붙이지 않는다.
- `host` 네트워크나 `network_mode: host`를 쓰는 컨테이너는 라벨이 적용되지 않는다. 3장의 파일 설정 방식을 쓴다.

### 2.4 이미 쓰고 있는 호스트 이름 (2026-12-04 기준)

| 호스트 | 대상 | 비고 |
|---|---|---|
| `traefik.itdice.net` | Traefik 대시보드 | LAN 전용 |
| `itdice.net` | DSM 메인 (`10.200.0.1:5000`) | 파일 설정 `traefik/dynamic/synology.yml` |
| `file`, `drive`, `photo`, `virtual` `.itdice.net` | DSM 앱 (`10.200.0.1:7000/7100/7200/7300`) | 파일 설정 `traefik/dynamic/synology.yml` |
| `remote.itdice.net`, `login.itdice.net`, `home.itdice.net` | Guacamole, Authentik, Home Assistant | 새로 구성할 예정. 지금은 DSM 리버스 프록시가 처리 |

새 호스트 이름을 정하기 전에 이 표와 게이트웨이 레포의 `traefik/dynamic/*.yml`, 서버의 다른 스택 라벨을 확인한다.

### 2.5 다른 서비스를 도메인으로 호출하기

서비스가 백엔드에서 `*.itdice.net`을 호출해야 할 때(예: `login.itdice.net`의 OIDC 토큰·JWKS 엔드포인트)의 규칙이다. 도메인은 공인 IP로 풀리고, 요청은 공유기까지 나갔다가 `192.168.0.58`로 돌아온다(NAT 루프백).

| 호출하는 쪽 | 결과 (2026-12-05 NAS에서 확인) |
|---|---|
| NAS 호스트 (DSM, host 네트워크 서비스) | 된다 |
| 일반 브리지 네트워크에 붙은 컨테이너 | 된다 |
| `universal-gateway-service-network`에만 붙은 컨테이너 | **안 된다** (DNS 조회 실패, 연결 타임아웃) |

- **기본**: 호출하는 컨테이너에 자기 스택의 `default` 네트워크를 같이 붙인다(2.1 예시).
- **자주 호출되는 도메인(`login.itdice.net` 등)**: 게이트웨이 `compose.yaml`의 Traefik에 네트워크 alias를 추가한다. service-network의 컨테이너는 그 도메인을 Traefik의 내부 IP로 바로 찾는다. 공유기를 거치지 않고, URL과 인증서는 그대로다.

  ```yaml
  services:
    traefik:
      networks:
        service-network:
          aliases:
            - login.itdice.net
  ```

  - **아직 설정돼 있지 않다.** service-network에서 Traefik 내부 IP로 직접 접속하면 TLS까지 정상인 것은 확인했고, alias 자체는 적용할 때 확인한다.
  - 해당 도메인의 라우터가 게이트웨이에 등록되는 시점에 추가한다. 그 전에 추가하면 컨테이너에서 호출할 때 catch-all 404가 나온다.
  - 와일드카드는 쓸 수 없다. 도메인을 하나씩 적는다.
  - alias로 들어온 요청은 출발지가 `10.200.0.x`다. 그 라우터에 `lan-only`가 있으면 403이 난다.
  - DSM과 host 네트워크 서비스는 Docker DNS를 쓰지 않으므로 alias와 상관없이 공유기를 거친다.
- 도메인을 `192.168.0.58`로 직접 지정하는 방법(`extra_hosts`, 내부 DNS)은 NAS 안에서 쓰지 않는다. macvlan이라 NAS 호스트를 거치는 트래픽은 `.58`에 직접 닿지 않는다.

### 2.6 NAS 재부팅 후에도 올라오게 만들기

**부팅할 때는 `depends_on` 순서가 지켜지지 않는다.** `depends_on`은 `docker compose up`이 실행될 때만 적용된다. 재부팅 후에는 Docker가 컨테이너를 개별로 다시 시작하므로, 어떤 순서로 떠도 동작해야 한다.

| 실패 유형 | 예 | `restart` 정책이 다시 시도하나 |
|---|---|---|
| 시작은 됐는데 프로세스가 종료 | DB보다 앱이 먼저 떠서 접속 실패 | 한다 |
| 프로세스는 살아 있는데 동작하지 않음 | 접속 실패 후 에러 상태로 대기, `unhealthy` | **안 한다** |
| 컨테이너 시작 자체가 실패 | 네트워크를 빌려 줄 컨테이너가 아직 없음 | **안 한다** |

**규칙**
- 모든 서비스에 `restart: unless-stopped`를 둔다. DB, 캐시 같은 의존 대상에도 빠짐없이 둔다.
- 의존 대상에 접속하지 못하면 앱이 **스스로 재시도하거나 0이 아닌 코드로 종료**해야 한다. 앱이 둘 다 못 하면 entrypoint에서 의존 대상을 기다리게 한다.
- `depends_on`(`condition: service_healthy` 포함)은 평소 배포를 위해 쓰되, 부팅 순서의 보장 수단으로 기대하지 않는다.
- **`network_mode: service:<이름>`, `network_mode: container:<이름>`을 쓰지 않는다.** 순서가 어긋나면 시작 자체가 실패하고 멈춘 채로 남는다. 통신이 목적이면 같은 네트워크를 붙인다.
  - 꼭 필요하면 자동 복구 방법을 먼저 정하고 사용자에게 확인받는다.
  - 실제 사례(2026-12-07): 게이트웨이에 있던 `upnp` 컨테이너가 Traefik 네트워크를 빌려 쓰다가 재부팅 후 `cannot join network of a non running container`(exit 128)로 멈췄고, 외부 접속이 끊겼다. 지금은 공유기 수동 포트포워드로 바꾸고 컨테이너를 없앴다.
- 부팅 직후 없을 수 있는 대상(원격 마운트 등)을 bind mount하지 않는다.

**확인**
- 의존 대상을 멈춘 상태에서 앱만 시작해 보고, 의존 대상을 올리면 사람 손 없이 정상이 되는지 본다.
- 재부팅한 뒤에는 `docker ps -a`에서 `Exited` 컨테이너가 없는지 확인한다. 원인은 `docker inspect -f '{{.State.Error}}' <컨테이너>`로 본다.

## 3. 컨테이너가 아닌 백엔드 연결 (파일 설정)

DSM 내장 앱이나 `network_mode: host`로 도는 서비스(예: Home Assistant)가 여기에 해당한다. 이런 백엔드는 **게이트웨이 레포**의 `traefik/dynamic/<이름>.yml`에 라우터를 추가한다. 이 파일은 저장하면 Traefik이 재시작 없이 반영한다.

```yaml
http:
  routers:
    myhost:
      rule: Host(`myhost.itdice.net`)
      entryPoints: [https]
      tls: {}
      service: myhost
  services:
    myhost:
      loadBalancer:
        servers:
          - url: http://10.200.0.1:8123
```

- **NAS 호스트 주소로 `192.168.0.59`를 쓰면 안 된다.** Traefik은 macvlan이라 자기 호스트의 LAN IP에 접속할 수 없다(`Host is unreachable`). 대신 service-network의 게이트웨이 IP `10.200.0.1`을 쓴다. 이 IP가 곧 NAS 호스트다.
- 호스트 쪽 서비스는 `0.0.0.0`(모든 인터페이스)에서 listen해야 `10.200.0.1`로 접근할 수 있다.
- 호스트에 포트를 열어야 하면 게이트웨이 레포 `docs/router-dsm-setup.md`의 "NAS 포트 할당" 대역 규칙과 사용 중인 포트 목록을 보고 고른 뒤, 그 표에 추가한다.
- LAN의 다른 머신(예: k8s 노드)은 `192.168.0.x`로 바로 접근할 수 있다. macvlan 제약은 NAS 자신에게만 걸린다.

## 4. 클라이언트 실제 IP

- Traefik이 `X-Forwarded-For`, `X-Real-Ip`, `X-Forwarded-Proto: https`, `X-Forwarded-Host`를 붙인다. 클라이언트가 보낸 같은 이름의 헤더는 지운다.
- 백엔드가 보는 TCP 출발지는 Traefik의 service-network IP(`10.200.0.x`)다. 그래서 **서비스 쪽에서 신뢰할 프록시로 `10.200.0.0/24`를 설정한다.** 이 설정이 없으면 모든 요청이 Traefik IP에서 온 것으로 보인다. 그러면 로그가 쓸모없어지고, rate limit이나 차단 기능에 Traefik IP 자체가 걸려서 모든 사용자가 막힐 수 있다.
  - 예) Home Assistant: `http.use_x_forwarded_for: true`, `http.trusted_proxies: [10.200.0.0/24]`
  - 예) Authentik: `AUTHENTIK_LISTEN__TRUSTED_PROXY_CIDRS`에 `10.200.0.0/24` 포함
  - 예) nginx: `set_real_ip_from 10.200.0.0/24; real_ip_header X-Forwarded-For; real_ip_recursive on;`
- 파일 설정으로 연결한 NAS 호스트 서비스(3장)도 출발지가 `10.200.0.x`로 보인다. 같은 설정이 필요하다.
- **LAN에서 도메인으로 접속하면** 공유기 NAT 루프백을 거치면서 출발지가 `192.168.0.1`(공유기)로 바뀐다. 이건 정상이다. 내부 DNS는 아직 없다.
- 백엔드가 리다이렉트 URL이나 쿠키를 만들 때는 `X-Forwarded-Proto`를 신뢰해서 `https://<호스트>`를 쓰게 설정한다. 이 설정이 없으면 http 리다이렉트 루프가 생기거나 Secure 쿠키 문제가 생긴다.

## 5. 대용량 전송, WebSocket, 장시간 연결
- WebSocket은 별도 설정 없이 동작한다.
- `https` 엔트리포인트의 `readTimeout`이 `0`(무제한)이라 GB 단위 업로드도 끊기지 않는다.
- buffering 미들웨어는 쓰지 않는다. 쓰면 대용량 업로드가 메모리에 쌓인다.
- 업로드 크기 제한은 백엔드 애플리케이션 쪽 설정을 확인한다.

## 6. 쓸 수 있는 공용 미들웨어

| 이름 | 내용 |
|---|---|
| `lan-only@file` | `192.168.0.0/24`에서만 허용한다. 관리 화면에 쓴다 |
| `error-pages-gateway@file` | 백엔드 502~504를 게이트웨이 에러 페이지로 바꾼다. 모든 라우터에 붙인다 |
| `error-pages-403@file` | `lan-only`가 거부한 403을 에러 페이지로 바꾼다. 체인에서 `lan-only`보다 **앞에** 둔다 |

- 에러 페이지는 원래 상태 코드를 유지하고, 브라우저 언어(한국어/영어)에 맞춰 나온다. 미리보기: 등록되지 않은 호스트에 경로를 붙인다. 예) `https://preview.itdice.net/502.html?lang=ko`
- 4xx 전체나 500에는 걸지 않는다. 앱이 API 응답으로 보내는 JSON 에러까지 HTML로 바뀌어서 앱이 깨진다.
- 등록되지 않은 호스트는 catch-all 라우터가 404 페이지로 응답한다 (7단계 이후 k8s로 넘어감).

새 공용 미들웨어(보안 헤더, forwardAuth 등)가 필요하면 게이트웨이 레포의 `traefik/dynamic/middlewares.yml`에 추가한다. 한 서비스에서만 쓰는 미들웨어는 그 서비스의 라벨로 정의해도 된다(`traefik.http.middlewares.<이름>.*`).

## 7. 작업 규칙 (이 환경의 운영 방식)
- **배포**: 로컬에서 커밋하고 `git push`한 뒤 서버에서 `git pull`과 `docker compose up -d`로 반영한다. 서버 접속은 `ssh synology-server`이고 docker는 `/usr/local/bin/docker`다. 비대화형 ssh에는 이 경로가 PATH에 없어서 직접 지정해야 한다.
- **서버(NAS) 작업은 실행 전에 반드시 사용자에게 확인을 받는다.** 관리자 계정이다. sudo는 쓰지 않는다(docker는 sudo 없이 실행된다).
- **커밋과 푸시도 사용자 승인을 받고 한다.**
- **비밀값**
  - 서버의 `.env`에만 두고 git에는 넣지 않는다(`.gitignore`).
  - `.env`는 `chmod 600`으로 둔다. Synology에서 chmod를 하면 ACL이 빠지고 Linux mode가 된다.
  - 비밀값을 출력하거나 로그에 남기지 않는다.
- **Synology ACL**
  - 컨테이너를 non-root(`user:`)로 돌리면서 bind mount를 쓰면, 그 경로에 Everyone 읽기(쓰기가 필요하면 읽기·쓰기) ACL이 필요하다. ACL은 사용자가 DSM에서 직접 준다. 어떤 경로에 어떤 권한이 필요한지 사용자에게 알려준다.
  - root로 도는 컨테이너는 ACL 작업이 필요 없다.
- **파일 헤더**: 모든 파일 맨 위에 주석으로 `File`, `Description`, `Created`, `Last Updated`를 적는다.
- **이름 규칙**: 컨테이너는 `<서비스>-<역할>`로 짓고 네트워크는 이름을 명시한다.
- 게이트웨이 레포를 고쳐야 하면(3장의 파일 설정, 공용 미들웨어 등) 그 레포에서 작업하고 같은 규칙을 따른다. `universal-gateway-*` 컨테이너와 네트워크는 서비스 레포에서 건드리지 않는다.

## 8. 연결 검증

| 확인 | 명령 / 기준 |
|---|---|
| 라우터 등록 | Traefik 대시보드 `https://traefik.itdice.net/dashboard/` (LAN). 또는 `ssh synology-server '/usr/local/bin/docker logs universal-gateway-traefik 2>&1 \| grep -i myapp'` |
| LAN 직접 접속 | `curl -v --resolve myapp.itdice.net:443:192.168.0.58 https://myapp.itdice.net/` → 와일드카드 인증서, 200 응답 |
| 외부 접속 | 모바일 데이터(Wi-Fi 끔)로 `https://myapp.itdice.net` |
| 실제 IP | 서비스 로그에 클라이언트 IP가 찍히는지 확인. `10.200.0.x`가 찍히면 4장의 신뢰 프록시 설정이 빠진 것이다 |
| 404 | Host 규칙 오타, `traefik.enable` 누락, service-network 미연결, 포트 라벨 누락(`port is missing`) 중 하나다 |
| 502/504 | 포트 라벨이 틀렸거나 앱이 `127.0.0.1`에서만 listen하는 경우다. `0.0.0.0`으로 바꾼다 |

> 현재 상태(2026-12-07): 외부 80/443은 아직 DSM이 받고 있다(6단계 컷오버 전). 서버 안에서 `https://<호스트>`(443)를 호출해도 DSM으로 간다. 그때까지 외부 테스트는 `https://<호스트>:8443`(공유기 테스트 포트포워드)으로 하고, LAN 테스트는 `--resolve`로 한다.
