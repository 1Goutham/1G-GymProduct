import os
import tempfile
from pathlib import Path

# Must run before the app is imported: point it at a throwaway SQLite file.
_tmp = Path(tempfile.mkdtemp(prefix="aathlytx-test-"))
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp / 'test.db'}"
os.environ["ENVIRONMENT"] = "test"
os.environ.pop("BIOMETRIC_WEBHOOK_SECRET", None)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import app.models  # noqa: E402, F401
from app.db import Base, SessionLocal, engine  # noqa: E402
from app.main import app as fastapi_app  # noqa: E402
from app.models import Plan, StaffUser  # noqa: E402
from app.models.enums import Role  # noqa: E402
from app.security import hash_password  # noqa: E402

PASSWORD = "Password123!"
USERS = {
    Role.owner: "owner@test.example.com",
    Role.manager: "manager@test.example.com",
    Role.frontdesk: "desk@test.example.com",
    Role.trainer: "trainer@test.example.com",
}


@pytest.fixture(autouse=True)
def fresh_db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal.begin() as db:
        pw = hash_password(PASSWORD)
        for role, email in USERS.items():
            db.add(StaffUser(name=role.value.title(), email=email, password_hash=pw, role=role))
        db.add_all(
            [
                Plan(code="monthly", name="Monthly", duration_months=1, price=2499),
                Plan(code="quarterly", name="Quarterly", duration_months=3, price=6499),
                Plan(code="annual", name="Annual", duration_months=12, price=19999),
            ]
        )
    yield


@pytest.fixture
def db():
    s = SessionLocal()
    yield s
    s.close()


def _client(role: Role) -> TestClient:
    c = TestClient(fastapi_app)
    r = c.post("/api/v1/auth/login", json={"email": USERS[role], "password": PASSWORD})
    assert r.status_code == 200, r.text
    c.headers["authorization"] = f"Bearer {r.json()['accessToken']}"
    return c


@pytest.fixture
def desk() -> TestClient:
    return _client(Role.frontdesk)


@pytest.fixture
def manager() -> TestClient:
    return _client(Role.manager)


@pytest.fixture
def owner() -> TestClient:
    return _client(Role.owner)


@pytest.fixture
def trainer() -> TestClient:
    return _client(Role.trainer)


@pytest.fixture
def anon() -> TestClient:
    return TestClient(fastapi_app)


API = "/api/v1"


def new_member(client: TestClient, phone: str = "+91 90000 00001", **sell) -> dict:
    body = {"name": "Asha Kumar", "phone": phone, "gender": "F"}
    if sell:
        body["subscription"] = sell
    r = client.post(f"{API}/members", json=body)
    assert r.status_code == 201, r.text
    return r.json()
