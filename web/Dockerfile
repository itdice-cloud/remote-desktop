# ------------------------------------------------------------------
# File        : web/Dockerfile
# Description : nginx 이미지. Vue 빌드 스테이지는 4단계에서 추가
# Created     : 2026-12-07
# Last Updated: 2026-12-07
# ------------------------------------------------------------------
# guacamole-common-js는 서버(웹앱)와 같은 버전을 웹앱 안에서 꺼내 쓴다
FROM guacamole/guacamole:1.6.0 AS common-js
RUN mkdir /tmp/js && cd /tmp/js \
    && jar xf /opt/guacamole/webapp/guacamole.war guacamole-common-js/modules \
    && cat guacamole-common-js/modules/*.js > guacamole-common.js

FROM nginx:1.31.10-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY public/ /usr/share/nginx/html/
COPY --from=common-js /tmp/js/guacamole-common.js /usr/share/nginx/html/
