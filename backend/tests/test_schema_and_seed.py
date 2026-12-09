from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, selectinload

from app.db import Base
from app.models import Member
from app.services.membership import member_status
from tests.conftest import API


def test_migration_matches_models(tmp_path):
    """The Alembic migration and the ORM models must describe the same schema."""
    from alembic import command
    from alembic.config import Config

    url = f"sqlite:///{tmp_path / 'mig.db'}"
    cfg = Config("alembic.ini")
    cfg.set_main_option("sqlalchemy.url", url)
    import os

    old = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = url
    from app.config import settings

    prev_url = settings.database_url
    settings.database_url = url
    try:
        command.upgrade(cfg, "head")
    finally:
        settings.database_url = prev_url
        if old is not None:
            os.environ["DATABASE_URL"] = old
    eng = create_engine(url)
    with eng.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn, opts={"compare_type": True}), Base.metadata)
    assert diff == []


def test_seed_and_sql_status_matches_python(manager):
    """Seed a small gym, then check the SQL status CASE agrees with the Python rule for every member."""
    from app import seed
    from app.db import SessionLocal

    with SessionLocal.begin() as db:
        seed.wipe(db)
        result = seed.seed(db, members_n=150)
    assert result["members"] == 150

    with Session(bind=SessionLocal.kw["bind"]) as db:
        py = {
            m.id: member_status(m).value
            for m in db.query(Member).options(selectinload(Member.subscriptions), selectinload(Member.freezes))
        }
    c = manager  # logged in before the wipe — log in again as the seeded manager
    r = c.post(f"{API}/auth/login", json={"email": "manager@example.com", "password": "ChangeMe123!"})
    c.headers["authorization"] = f"Bearer {r.json()['accessToken']}"
    rows, page = [], 1
    while True:  # walk the pages like the UI's infinite scroll
        body = c.get(f"{API}/members", params={"size": 200, "page": page}).json()
        rows += body["items"]
        if not body["hasMore"]:
            break
        page += 1
    assert len(rows) == body["total"] == 150 and len({r["id"] for r in rows}) == 150
    assert {r["id"]: r["status"] for r in rows} == py
    stats = c.get(f"{API}/members/stats").json()
    assert sum(stats["byStatus"].values()) == 150
    for f in ("expiring", "expired", "frozen", "active"):
        assert c.get(f"{API}/members", params={"filter": f}).json()["total"] == stats["byStatus"][f]
    assert c.get(f"{API}/dashboard/today").status_code == 200
    assert len(c.get(f"{API}/finance/monthly").json()) == 12



def test_keyset_pages_cover_the_punch_log_exactly_once(manager, desk, db):
    from datetime import timedelta

    from app.models.enums import Direction, EventSource
    from app.services import floor
    from app.timeutil import utcnow
    from tests.conftest import new_member

    m = new_member(desk, planId=1)["member"]
    base = utcnow() - timedelta(minutes=30)
    for i in range(7):  # two share a timestamp, so the (ts, id) tie-break is exercised
        ts = base + timedelta(minutes=min(i, 5))
        floor.ingest(db, floor.Punch(user_id=m["biometricId"], ts=ts, direction=Direction.in_ if i % 2 == 0 else Direction.out, device_serial=f"T{i}"), EventSource.manual)
    db.commit()
    seen, cursor = [], None
    while True:
        body = manager.get(f"{API}/attendance", params={"size": 3, **({"cursor": cursor} if cursor else {})}).json()
        seen += [e["id"] for e in body["items"]]
        cursor = body["nextCursor"]
        if not cursor:
            break
    assert len(seen) == len(set(seen)) == 7
    assert manager.get(f"{API}/attendance", params={"cursor": "garbage"}).status_code == 400
    assert manager.get(f"{API}/members", params={"size": 201}).status_code == 422  # page size is capped


def test_list_endpoints_have_no_n_plus_one(manager, desk):
    """Relationships are lazy; every list must say what it loads, so the query count stays flat."""
    from sqlalchemy import event

    from app.db import engine
    from tests.conftest import new_member

    def queries(path, **params):
        n = 0

        def count(*_):
            nonlocal n
            n += 1

        event.listen(engine, "before_cursor_execute", count)
        try:
            assert manager.get(f"{API}{path}", params=params).status_code == 200
        finally:
            event.remove(engine, "before_cursor_execute", count)
        return n

    for i in range(3):
        new_member(desk, phone=f"+91 90000 1000{i}", planId=1)
    small = {p: queries(p) for p in ("/members", "/invoices", "/attendance", "/sessions", "/subscriptions/expiring", "/activity")}
    for i in range(12):
        mem = new_member(desk, phone=f"+91 90000 200{i:02d}", planId=1)["member"]
        manager.post(f"{API}/devices/test-punch", json={"userId": mem["biometricId"], "direction": "in"})
    big = {p: queries(p) for p in small}
    assert big == small, f"query count grew with row count: {small} → {big}"
