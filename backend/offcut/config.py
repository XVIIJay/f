"""All settings come from the environment. See .env.example for what each one does."""

import functools
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="OFFCUT_")

    # The owner URL is only used by migrations; the app role is subject to row-level security.
    database_url: str
    database_owner_url: str = ""

    s3_endpoint: str
    s3_public_endpoint: str  # how the browser reaches the same storage
    s3_access_key: str
    s3_secret_key: str
    s3_bucket: str = "offcut"
    s3_region: str = "us-east-1"
    url_ttl_seconds: int = 3600

    temporal_address: str = "localhost:7233"
    temporal_namespace: str = "default"

    work_dir: Path = Path("/tmp/offcut")
    cache_max_gb: float = 100

    transcriber: str = "faster-whisper"
    whisper_model: str = "small"
    whisper_device: str = "cpu"
    whisper_compute: str = "int8"

    render_parallel: int = 2  # chunks encoded at once per worker
    render_preset: str = "veryfast"
    render_crf: int = 18

    max_upload_bytes: int = 50 * 1024**3


@functools.lru_cache
def settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
