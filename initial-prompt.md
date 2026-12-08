# Initial prompt for Remote Desktop

## 개요
Guacamole을 이용하여 Web 기반으로 물리 컴퓨터를 원격 제어하는 기능

## 구성 방안
현재 1대의 Linux computer가 있으며, ubuntu desktop이 동작 중임
RDP를 이용해 desktop 화면을 제어하거나 SSH를 통해 CLI로 제어하는 두 가지 방법 사용중
컴퓨터를 끄는 경우도 있어서 WOL로 켤 수 있도록 구축함
ubuntu 내에는 이미 xrdp로 구성해뒀기 때문에 Guacamole만 제대로 구축되면 정상적으로 이용가능
(옵션도 우선 기존 guacamole의 설정 값을 그대로 가져다 쓸 예정)

## 요구사항
guacamole에서 기본으로 제공하는 UI가 너무 구 시대적인 느낌이라 새롭게 웹 페이지를 구성해야 함
(디자인 가이드라인은 별도로 제공 예정 - 그걸 통해 다양한 후보를 만들어서 최종 후보 선정하는 과정이 필요함)
Linux computer는 host network와 같은 선상에 있으므로 WOL을 위해서는 guacamole daemon을 host network와 같은 선상에 둬야함
(제시된 service integration guide를 확인하고 서비스 구성을 위해 필요한 네트워크 설정이 어떻게 되어 있는지 파악하여 설계해야함)
해당 서비스를 사용할 환경에서 HTTP return code 403이 나오면 차단하기 때문에 모두 401로 전환해둘 필요가 있음(물론 UI를 완전히 갈아 엎으면 해당 작업이 필요 없을지 모름)
추후 Authentik와 연결하여 SSO를 제공해야함
(그냥 로그인도 Synology LDAP을 기반으로 계정 생성하거나, 자체적으로 구축하고 SSO에서 제공하는 아이디, 이메일로 증명해야할 거 같)

## 기타사항
docker restart가 일어나도 설정한 정보가 날라가지 않도록 해야함
ldap의 특정 그룹에 속한 사용자만 접속 가능하게 해야함(이건 authentik에서 처리하면 될거 같은데, 혹시 다른 방법 있나해)

이 토대로 구성 방안과 계획을 세워