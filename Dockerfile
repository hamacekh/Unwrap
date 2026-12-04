# syntax=docker/dockerfile:1

# ---- web: build the static pages
FROM node:22-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# ---- app: FastAPI serving the API and the built pages
FROM python:3.13-slim AS app
COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /usr/local/bin/uv
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy
WORKDIR /app
COPY server/pyproject.toml server/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY server/rozbal ./rozbal
COPY --from=web /web/dist ./static
ENV STATIC_DIR=/app/static \
    PATH="/app/.venv/bin:$PATH"
RUN useradd --create-home --uid 10001 rozbal
USER rozbal
EXPOSE 8000
# One worker on purpose: rate limits and the per-gift unwrap lock live in this process.
# No access log: request paths contain gift IDs.
CMD ["sh", "-c", "exec uvicorn rozbal.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1 --no-access-log"]
