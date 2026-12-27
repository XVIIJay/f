# Ubuntu 24.04 ships the FFmpeg 6.1 build that the media tests run against.
FROM ubuntu:24.04
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3 ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --from=astral/uv:0.9 /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_LINK_MODE=copy UV_COMPILE_BYTECODE=1 PATH=/app/.venv/bin:$PATH \
    PYTHONUNBUFFERED=1 OFFCUT_WORK_DIR=/work OFFCUT_LIBRARY_DIR=/app/library HF_HOME=/models HF_HUB_DISABLE_XET=1
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project --python /usr/bin/python3
COPY offcut ./offcut
COPY migrations ./migrations
COPY library ./library
RUN uv sync --frozen --no-dev --no-editable --python /usr/bin/python3 \
 && useradd --uid 10001 offcut && mkdir -p /work /models && chown offcut /work /models
USER offcut
