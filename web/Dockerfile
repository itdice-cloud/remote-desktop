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
# 1.6.0은 ImageDecoder로 받은 이미지(VideoFrame)를 그린 뒤 닫지 않아 브라우저 콘솔에 경고가 쌓인다.
# 그린 직후 닫도록 고친다(Layer.drawImage는 바로 그려서 닫아도 안전하다). 대상 줄이 정확히 하나가 아니면(버전이 바뀌면) 빌드를 멈춘다
RUN cd /tmp/js \
    && [ "$(grep -c 'layer.drawImage(x, y, decodedFrame);' guacamole-common.js)" = 1 ] \
    && sed -i 's|layer.drawImage(x, y, decodedFrame);|layer.drawImage(x, y, decodedFrame); decodedFrame.close();|' guacamole-common.js \
    && [ "$(grep -c 'decodedFrame.close();' guacamole-common.js)" = 1 ]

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
