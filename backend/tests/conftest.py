import os
import sys
import tempfile
from pathlib import Path

import pytest

_tmp = Path(tempfile.mkdtemp()) / "test.db"
os.environ["TRUSTCHAIN_DATABASE_URL"] = f"sqlite:///{_tmp.as_posix()}"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.scenarios import SCENARIOS  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


def scenario(key: str) -> dict:
    s = next(s for s in SCENARIOS if s["key"] == key)
    return {"text": s["text"], **s["metadata"], "scenario": s["title"]}


@pytest.fixture
def analyze(client):
    def _run(payload: dict) -> dict:
        r = client.post("/api/analyze", json=payload)
        assert r.status_code == 200, r.text
        return r.json()
    return _run
