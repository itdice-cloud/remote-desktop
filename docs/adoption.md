<!--
File        : docs/adoption.md
Description : 새 서비스나 기존 서비스에 itdice-design을 적용하는 공용 가이드 (사람과 AI 에이전트용)
Created     : 2026-12-19
Last Updated: 2026-12-19
-->
# 서비스에 적용하기

IT DICE 서비스의 웹 화면에 itdice-design(디자인 시스템 이름은 itdice-design-system, 줄여서 IDS)을 적용하는 순서다. 서비스 종류나 언어와 상관없이 같다. 사람이 읽어도 되고, 작업을 맡은 AI 에이전트에게 이 문서의 주소를 그대로 넘겨도 된다.

- 저장소: https://github.com/itdice-cloud/itdice-design
- 소개와 화면 모음: https://design.itdice.net/

## 1. 읽을 것

| 순서 | 문서 | 왜 |
|---|---|---|
| 1 | [AGENTS.md](../AGENTS.md) | 반드시 지킬 규칙과 금지 목록. 취향보다 우선한다 |
| 2 | [components.md](components.md) | 컴포넌트 마크업과 JS API. 클래스 이름을 추측하지 않는다 |
| 3 | [layout.md](layout.md) | 상단바, 하단 문구, 로그인, 오류 화면 규격 |
| 4 | [usage.md](usage.md) | 연결 방법(링크, 복사, Tailwind), 테마, CSP |

## 2. 연결 방식 고르기

| 상황 | 방식 |
|---|---|
| 일반 웹 서비스 (기본) | `design.itdice.net`에서 링크 |
| 오프라인, 내부 전용 도구, 게이트웨이 장애 때도 보여야 하는 화면 | `dist/` 복사 |
| `*.itdice.net` 밖에서 서빙하는 화면 | `dist/` 복사 (글꼴 CORS는 `*.itdice.net`만 허용) |
| `design.itdice.net` 주소가 아직 이 서비스로 연결되지 않는 환경 | `dist/` 복사, 또는 아래 임시 규칙의 `:8443` 주소 |

<!-- 삭제 예정: 컷오버 전 임시 규칙 시작 -->
> **임시 (게이트웨이 컷오버 전까지)**: 지금은 공유기의 80/443이 아직 DSM으로 가서, 포트 없는 `https://design.itdice.net/`은 이 사이트가 아니라 DSM 화면을 돌려준다. CSS 자리에 HTML이 와서 화면이 깨진다. 컷오버 전에는 주소에 테스트 포트 `:8443`을 붙인다. 내부망에서도 같다.
>
> ```html
> <!-- TODO(컷오버): 컷오버가 끝나면 ":8443"을 지운다 -->
> <link rel="stylesheet" href="https://design.itdice.net:8443/v1/itdice-design.css">
> <script src="https://design.itdice.net:8443/v1/itdice-design.js" defer></script>
> ```
>
> - 글꼴 CORS는 `https://*.itdice.net:8443` 출처도 허용한다.
> - 이 주소를 쓰는 곳에는 `TODO(컷오버)` 주석을 달아 `grep`으로 찾을 수 있게 한다.
> - 컷오버가 끝나면 `:8443`을 모두 지우고 이 블록을 삭제한다.
<!-- 삭제 예정: 컷오버 전 임시 규칙 끝 -->

링크 방식은 두 줄이다. 자체 reset, 자체 색 변수, 다른 UI 프레임워크는 같이 넣지 않는다.

```html
<link rel="stylesheet" href="https://design.itdice.net/v1/itdice-design.css">
<script src="https://design.itdice.net/v1/itdice-design.js" defer></script>
```

- `/v1/`은 최신 1.x다. 화면이 바뀌어도 되는 서비스는 이쪽을 쓴다.
- 바뀌면 안 되는 서비스는 `/v1.1.0/`처럼 버전을 고정한다. 고정한 경로는 내용이 바뀌지 않는다.
- 서비스에 CSP가 있으면 `style-src`, `script-src`, `font-src`에 `https://design.itdice.net`을, `img-src`에 `data:`를 허용한다.

## 3. 시작점 고르기

만들 화면에 가장 가까운 템플릿을 복사해서 시작한다. 처음부터 쓰지 않는다. 템플릿의 `../dist/` 경로는 위 연결 방식에 맞게 바꾼다. 실제 동작은 https://design.itdice.net/examples.html 에서 눌러 볼 수 있다.

| 만들 화면 | 템플릿 |
|---|---|
| 콘솔 기본 틀 (상단바, 레일, 본문, 하단) | `templates/app-shell.html` |
| 로그인 | `templates/login.html` |
| HTTP 오류 | `templates/error.html` (오류만 외부 요청 없는 `dist/error/`도 있다) |
| 서비스 소개 | `templates/landing.html` |
| 목록과 상태, 일괄 작업, 추가 폼(Drawer) | `templates/machines.html` |
| 상세, 탭, 설정 폼 | `templates/machine-detail.html` |
| 도구줄이 있는 전체 화면 작업 영역 | `templates/viewer.html` |

화면에 쓰는 서비스 이름, 메뉴, 샘플 데이터는 서비스에 맞게 바꾼다. 상단바 구조와 하단 문구 `© <연도> IT DICE. All rights reserved.`는 그대로 둔다.

## 4. 작업 순서

1. 템플릿을 복사하고 CSS와 JS를 연결한다.
2. 서비스 이름, 메뉴, 문구를 바꾼다. 문구는 `~해요`체로 짧게 쓴다.
3. 샘플 데이터를 실제 API 데이터로 바꾼다. 클래스와 `data-ids-*` 속성은 건드리지 않는다.
4. 서비스 전용 스타일이 필요하면 서비스 쪽 CSS에 쓴다. 클래스에는 `ids-`를 붙이지 않고, 색과 간격은 `var(--ids-…)` 토큰만 쓴다.
5. 아래 확인 목록을 지나면 끝이다.

## 5. 확인 목록

- [ ] 직접 적은 색 값(hex, rgb)이 없다
- [ ] Light와 Dark 모두에서 본다 (`<html data-theme="dark">`로 고정해서 확인한다)
- [ ] 360px 폭에서 가로 스크롤이 없다
- [ ] 키보드만으로 조작되고 포커스 테두리가 보인다
- [ ] 화면마다 primary 버튼이 하나다
- [ ] 삭제·연결 끊기처럼 되돌릴 수 없는 동작은 `IDS.confirm({ tone: "danger" })`를 거친다
- [ ] 동작 결과는 `IDS.toast()`로 알린다. `alert()`, `confirm()`을 직접 쓰지 않는다
- [ ] 상태는 점이나 배지에 글자를 함께 적었다 (색만으로 구분하지 않는다)
- [ ] 외부 도메인 요청이 `design.itdice.net`뿐이다 (브라우저 네트워크 탭으로 본다)

## 6. 필요한 요소가 없을 때

서비스 안에서 새 컴포넌트를 임의로 만들지 않는다. 서비스마다 모양이 갈라진다.

1. [components.md](components.md)의 요소를 조합해서 되는지 먼저 본다.
2. 안 되면 itdice-design 저장소에 추가해 달라고 요청한다(이슈나 담당자 전달). 요청에는 화면 용도, 필요한 동작, 비슷한 기존 요소를 적는다.
3. 추가 절차는 [extending.md](extending.md)다. 새 버전이 나오면 `/v1/`을 쓰는 서비스는 자동으로 받고, 버전을 고정한 서비스는 주소의 버전만 올린다.

## 7. 알아둘 것

- 글꼴은 `*.itdice.net`에서만 불러온다. 개발 중 `localhost`에서는 시스템 글꼴로 보일 수 있는데, 배포하면 정상이다.
- 이 저장소의 예시 화면 데이터는 모두 샘플이다. 실제 연동은 각 서비스 몫이다.
- 테마 선택은 도메인별로 저장되어 서비스끼리 공유되지 않는다.
- 지원 브라우저는 Chrome/Edge 123+, Safari 17.5+, Firefox 125+ 기준이다. 실제 확인은 Chrome에서만 했다.
