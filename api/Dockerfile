# ------------------------------------------------------------------
# File        : api/Dockerfile
# Description : API 이미지 (uv로 lock 버전 설치, 비root)
# Created     : 2026-12-07
# Last Updated: 2026-12-07
# ------------------------------------------------------------------
FROM ghcr.io/astral-sh/uv:0.13.6 AS uv

FROM python:3.13.18-slim
COPY --from=uv /uv /usr/local/bin/uv
WORKDIR /srv
ENV UV_PROJECT_ENVIRONMENT=/opt/venv UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY app ./app
ENV PATH=/opt/venv/bin:$PATH PYTHONUNBUFFERED=1
USER 1000:1000
EXPOSE 8000
# remote-desktop-net(nginx)만 프록시로 신뢰한다
CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", \
     "--proxy-headers", "--forwarded-allow-ips", "172.30.50.0/24"]
