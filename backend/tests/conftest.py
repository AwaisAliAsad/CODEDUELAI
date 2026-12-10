"""Test setup: a throwaway database and vector store, no local LLM."""

import os
import shutil
import tempfile

import pytest

_TMP = tempfile.mkdtemp(prefix="codeduel-test-")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP}/test.db"
os.environ["CHROMA_PATH"] = f"{_TMP}/chroma"
os.environ["UPLOAD_DIR"] = f"{_TMP}/uploads"
os.environ["LLM_ENABLED"] = "false"
os.environ["INTEGRITY_KEY"] = "test-integrity-key"
# Never call a real AI API from tests, even when backend/.env has a key
os.environ["AI_API_KEY"] = ""
os.environ["OPENAI_API_KEY"] = ""
os.environ["AI_PROVIDER"] = "openai"


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient
    from app.main import app

    with TestClient(app) as c:
        yield c
    shutil.rmtree(_TMP, ignore_errors=True)


@pytest.fixture(scope="session")
def db_session():
    from app.core.database import SessionLocal

    with SessionLocal() as db:
        yield db


_counter = {"n": 0}


def _signup(client, role=None):
    _counter["n"] += 1
    email = f"user{_counter['n']}@example.com"
    r = client.post("/api/auth/signup", json={"full_name": f"Test User {_counter['n']}", "email": email, "password": "secret123"})
    assert r.status_code == 201, r.text
    data = r.json()
    if role:
        from app.core.database import SessionLocal
        from app.models.user import User

        with SessionLocal() as db:
            u = db.query(User).filter_by(email=email).first()
            u.role = role
            db.commit()
    return {"Authorization": f"Bearer {data['access_token']}"}, data["user"]["id"]


@pytest.fixture
def candidate(client):
    return _signup(client)[0]


@pytest.fixture
def other_candidate(client):
    return _signup(client)[0]


@pytest.fixture
def recruiter(client):
    return _signup(client, role="recruiter")[0]


@pytest.fixture
def started(client, candidate):
    """A consented, running interview for `candidate`."""
    sid = client.post("/api/interview/setup", headers=candidate, json={"topic": "DBMS", "difficulty": "Medium", "question_count": 1}).json()["session_id"]
    r = client.post(f"/api/interview/session/{sid}/consent", headers=candidate, json={"mode": "full", "camera": True, "microphone": True, "browser_monitoring": True})
    assert r.status_code == 200, r.text
    assert client.post(f"/api/interview/session/{sid}/start", headers=candidate).status_code == 200
    return sid
