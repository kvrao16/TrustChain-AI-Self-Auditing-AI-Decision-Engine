"""Application settings, read from environment variables (see backend/.env.example)."""
from __future__ import annotations

import os
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = BACKEND_DIR.parent


def _load_dotenv() -> None:
    """Minimal .env loader so no extra dependency is required."""
    env_file = BACKEND_DIR / ".env"
    if not env_file.exists():
        return
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        os.environ.setdefault(key.strip(), value.strip())


_load_dotenv()

DATABASE_URL = os.getenv("TRUSTCHAIN_DATABASE_URL", f"sqlite:///{(BACKEND_DIR / 'trustchain.db').as_posix()}")
MODEL_PATH = Path(os.getenv("TRUSTCHAIN_MODEL_PATH", PROJECT_DIR / "ml" / "artifacts" / "model.joblib"))
METRICS_PATH = Path(os.getenv("TRUSTCHAIN_METRICS_PATH", PROJECT_DIR / "ml" / "artifacts" / "metrics.json"))
PIPELINE_METRICS_PATH = Path(os.getenv("TRUSTCHAIN_PIPELINE_METRICS_PATH", PROJECT_DIR / "ml" / "artifacts" / "pipeline_metrics.json"))
CORS_ORIGINS = [o.strip() for o in os.getenv(
    "TRUSTCHAIN_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]
MAX_INPUT_CHARS = int(os.getenv("TRUSTCHAIN_MAX_INPUT_CHARS", "5000"))
APP_VERSION = "1.1.0"
