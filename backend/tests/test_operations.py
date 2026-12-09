from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import func, select

from app.models import Equipment, InventoryItem, Transaction, Vendor
from app.models.enums import TxCategory
from app.services import reminders
from tests.conftest import API, new_member


def test_roles(anon, trainer, desk, manager, owner):
    assert anon.get(f"{API}/members").status_code == 401
    assert trainer.get(f"{API}/members").status_code == 200  # trainers can look people up
    assert trainer.post(f"{API}/members", json={"name": "x", "phone": "+91 90000 99999", "gender": "M"}).status_code == 403
    assert desk.get(f"{API}/finance/summary").status_code == 403
    assert manager.get(f"{API}/finance/summary").status_code == 200
    assert manager.post(f"{API}/plans", json={"code": "x", "name": "X", "durationMonths": 1, "price": 1}).status_code == 403
    assert owner.post(f"{API}/plans", json={"code": "promo", "name": "Promo", "durationMonths": 2, "price": 3999}).status_code == 201
    assert owner.get(f"{API}/staff").status_code == 200


def test_bad_login_and_token(anon):
    assert anon.post(f"{API}/auth/login", json={"email": "desk@test.example.com", "password": "nope"}).status_code == 401
    anon.headers["authorization"] = "Bearer not-a-jwt"
    assert anon.get(f"{API}/auth/me").status_code == 401


def test_service_ticket_completion_books_cost(manager, db):
    v = Vendor(name="Techno", category="Cardio", lead_days=2)
    db.add(v)
    db.flush()
    e = Equipment(tag="TRE-01", name="Treadmill 1", category="Cardio", purchased_on=date(2024, 1, 1), cost=400000, hours_since_service=700, service_interval_hours=500, vendor_id=v.id)
    db.add(e)
    db.commit()
    f = manager.post(f"{API}/faults", json={"equipmentId": e.id, "issue": "Belt slipping", "severity": "high", "reportedBy": "Coach"}).json()
    eq = manager.get(f"{API}/equipment/{e.id}").json()
    assert eq["status"] == "down" and eq["risk14"] == 1 and len(eq["openFaults"]) == 1

    t = manager.post(f"{API}/tickets", json={"equipmentId": e.id, "type": "breakdown", "inDays": 1}).json()
    assert t["vendor"] == "Techno" and t["cost"] == 6000
    assert manager.get(f"{API}/faults", params={"status": "in-service"}).json()["items"][0]["id"] == f["id"]
    done = manager.patch(f"{API}/tickets/{t['id']}", json={"status": "completed", "cost": 7200}).json()
    assert done["status"] == "completed" and done["closed"]
    eq = manager.get(f"{API}/equipment/{e.id}").json()
    assert eq["status"] == "operational" and eq["hoursSinceService"] == 0 and eq["openFaults"] == []
    spent = db.scalar(select(func.sum(Transaction.amount)).where(Transaction.category == TxCategory.maintenance))
    assert spent == Decimal("7200.00")
    assert manager.patch(f"{API}/tickets/{t['id']}", json={"status": "in-progress"}).status_code == 409


def test_auto_draft_and_receive_updates_stock_and_ledger(manager, desk, db):
    v = Vendor(name="NutriSource", category="Supplements", lead_days=3)
    db.add(v)
    db.flush()
    db.add(InventoryItem(sku="WHEY", name="Whey 2kg", category="Supplements", stock=2, reorder_point=10, unit_cost=4200, monthly_usage=22, vendor_id=v.id))
    db.commit()
    pos = manager.post(f"{API}/purchase-orders/auto-draft").json()
    assert len(pos) == 1 and pos[0]["source"] == "ai" and pos[0]["lines"][0]["qty"] == 31  # ceil(22*1.5) - 2
    assert manager.post(f"{API}/purchase-orders/auto-draft").json() == []  # already on order
    po = pos[0]["id"]
    assert manager.patch(f"{API}/purchase-orders/{po}", json={"status": "received"}).status_code == 409
    for s in ("approved", "ordered", "received"):
        assert manager.patch(f"{API}/purchase-orders/{po}", json={"status": s}).status_code == 200
    item = manager.get(f"{API}/inventory").json()[0]
    assert item["stock"] == 33 and item["low"] is False
    spent = db.scalar(select(func.sum(Transaction.amount)).where(Transaction.category == TxCategory.procurement))
    assert spent == Decimal("130200.00")
    assert desk.post(f"{API}/inventory/{item['id']}/adjust", json={"delta": -40, "reason": "count"}).status_code == 400


def test_session_booking_clash(manager, desk):
    t = manager.post(
        f"{API}/trainers",
        json={"biometricId": "9100", "name": "Coach Ravi", "role": "Trainer", "shiftStart": "05:00", "shiftEnd": "23:00", "monthlySalary": 30000, "ptRate": 900},
    ).json()
    m = new_member(desk, planId=1)["member"]
    day = str(date.today() + timedelta(days=1))
    s = desk.post(f"{API}/sessions", json={"trainerId": t["id"], "date": day, "start": 7.5, "memberId": m["id"]})
    assert s.status_code == 201 and s.json()["start"] == 7.5 and s.json()["title"] == "PT · Asha"
    assert desk.post(f"{API}/sessions", json={"trainerId": t["id"], "date": day, "start": 8.0, "memberName": "Asha Kumar"}).status_code == 409
    assert desk.post(f"{API}/sessions", json={"trainerId": t["id"], "date": day, "start": 8.5, "memberName": "Asha Kumar"}).status_code == 201
    assert len(desk.get(f"{API}/sessions", params={"on": day}).json()) == 2


def test_finance_reads_from_ledger(desk, manager):
    out = new_member(desk, planId=3, payment={"method": "Card"})
    assert out["sale"]["invoice"]["status"] == "paid"
    manager.post(f"{API}/expenses", json={"category": "rent", "label": "Rent", "amount": 50000})
    fs = manager.get(f"{API}/finance/summary").json()
    assert fs["cur"]["revenue"]["memberships"] == 19999
    assert fs["cur"]["expenses"]["rent"] == 50000
    assert fs["mrr"] == round(19999 / 12, 2)
    assert manager.post(f"{API}/expenses", json={"category": "pt", "label": "x", "amount": 1}).status_code == 400


def test_dues_listing_and_reminders(desk, db):
    out = new_member(desk, planId=1)  # unpaid, due in 7 days
    inv = out["sale"]["invoice"]
    due = desk.get(f"{API}/invoices", params={"status": "due"}).json()
    assert due["total"] == 1 and due["items"][0]["id"] == inv["id"]
    assert desk.post(f"{API}/invoices/remind", json={"invoiceIds": [inv["id"]]}).json()["count"] == 1
    assert len(desk.get(f"{API}/reminders").json()["items"]) == 1


def test_scheduled_reminders_are_idempotent(desk, db):
    from app.models import Subscription

    m = new_member(desk, planId=1)["member"]
    sub = db.query(Subscription).filter_by(member_id=m["id"]).one()
    sub.end_date = date.today() + timedelta(days=7)  # T-7 renewal nudge (edited behind the service's back…)
    from app.services.membership import refresh_member_cache

    refresh_member_cache(db)  # …so re-derive the cache, as the nightly job does
    db.commit()
    first = reminders.queue_scheduled(db)
    db.commit()
    second = reminders.queue_scheduled(db)
    db.commit()
    assert first["renewal"] == 1 and second["renewal"] == 0


def test_jobs_run_and_scheduler_loop_stops(desk):
    import asyncio

    from app import jobs

    new_member(desk, planId=1)
    out = jobs.run_daily()
    assert out["churn_scored"] == 1 and "renewal" in out["reminders_queued"]
    assert jobs.run_frequent() == {"checked_out": 0, "reminders_sent": 0}

    async def run_then_stop():
        stop = asyncio.Event()
        task = asyncio.create_task(jobs.loop(stop))
        await asyncio.sleep(0.05)
        stop.set()
        await asyncio.wait_for(task, timeout=2)

    asyncio.run(run_then_stop())
