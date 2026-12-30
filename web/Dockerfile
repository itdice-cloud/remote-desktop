# ------------------------------------------------------------------
# File        : web/Dockerfile
# Description : Vue 빌드(node) 후 nginx로 서빙. 디자인 시스템은 public/ids에 복사해 둔 것을 쓴다
# Created     : 2026-12-07
# Last Updated: 2026-12-31
# ------------------------------------------------------------------
# guacamole-common-js는 서버(웹앱)와 같은 버전을 웹앱 안에서 꺼내 쓴다
FROM guacamole/guacamole:1.6.0 AS common-js
RUN mkdir /tmp/js && cd /tmp/js \
    && jar xf /opt/guacamole/webapp/guacamole.war guacamole-common-js/modules \
    && cat guacamole-common-js/modules/*.js > guacamole-common.js

FROM node:26.15.1-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.31.10-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
COPY --from=common-js /tmp/js/guacamole-common.js /usr/share/nginx/html/
