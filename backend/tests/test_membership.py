from datetime import date, timedelta

import pytest

from app.models.enums import MembershipStatus
from app.services.membership import period_end, status_for
from app.timeutil import add_months, today
from tests.conftest import API, new_member

T = date(2026, 12, 8)


@pytest.mark.parametrize(
    ("expires", "frozen", "want"),
    [
        (None, False, MembershipStatus.none),
        (T - timedelta(days=1), False, MembershipStatus.expired),
        (T, False, MembershipStatus.expiring),  # last day still counts
        (T + timedelta(days=10), False, MembershipStatus.expiring),  # window edge (EXPIRING_DAYS=10)
        (T + timedelta(days=11), False, MembershipStatus.active),
        (T - timedelta(days=5), True, MembershipStatus.frozen),  # frozen wins
    ],
)
def test_status_rules(expires, frozen, want):
    assert status_for(expires, frozen, T) == want


def test_period_end_is_inclusive_and_month_aware():
    assert period_end(date(2026, 1, 31), 1) == date(2026, 2, 27)
    assert period_end(date(2026, 12, 8), 3) == date(2027, 3, 7)
    assert period_end(date(2026, 12, 8), 12) == date(2027, 12, 7)


def test_join_with_plan_and_part_payment(desk):
    out = new_member(desk, planId=2, discount=499, payment={"method": "Cash", "amount": 2000})
    m, sale = out["member"], out["sale"]
    assert m["code"] == f"M{1000 + m['id']}" and m["biometricId"] == str(1000 + m["id"])
    assert m["status"] == "active" and m["plan"] == "Quarterly"
    assert m["expires"] == str(add_months(today(), 3) - timedelta(days=1))
    inv = sale["invoice"]
    assert (inv["amount"], inv["amountPaid"], inv["balance"], inv["status"]) == (6000, 2000, 4000, "due")
    assert inv["gstAmount"] == pytest.approx(915.25)  # 18% contained in 6000
    assert m["balanceDue"] == 4000

    r = desk.post(f"{API}/invoices/{inv['id']}/payments", json={"amount": 5000})
    assert r.status_code == 400 and "exceeds" in r.json()["detail"]
    r = desk.post(f"{API}/invoices/{inv['id']}/payments", json={"method": "UPI", "reference": "UPI123"})
    assert r.json()["status"] == "paid" and r.json()["balance"] == 0
    assert len(desk.get(f"{API}/invoices/{inv['id']}/payments").json()) == 2


def test_renewal_chains_after_current_period_and_rejects_overlap(desk):
    m = new_member(desk, planId=1)["member"]
    first_end = date.fromisoformat(m["expires"])
    r = desk.post(f"{API}/members/{m['id']}/subscriptions", json={"planId": 2})
    assert r.status_code == 201
    sub = r.json()["subscription"]
    assert sub["startDate"] == str(first_end + timedelta(days=1))
    assert sub["state"] == "upcoming" and sub["renewedFromId"] is not None
    assert r.json()["invoice"]["due"] == sub["startDate"]  # advance renewal is due when it starts

    r = desk.post(f"{API}/members/{m['id']}/subscriptions", json={"planId": 1, "startDate": str(first_end)})
    assert r.status_code == 409

    detail = desk.get(f"{API}/members/{m['id']}").json()
    assert detail["expires"] == sub["endDate"]
    assert detail["status"] == "active"
    assert [s["state"] for s in detail["subscriptions"]] == ["upcoming", "current"]


def test_gap_between_periods_can_be_filled(desk):
    m = new_member(desk, planId=1)["member"]
    end = date.fromisoformat(m["expires"])
    later = end + timedelta(days=40)
    assert desk.post(f"{API}/members/{m['id']}/subscriptions", json={"planId": 1, "startDate": str(later)}).status_code == 201
    # a one-month plan fits in the 39-day gap
    assert desk.post(f"{API}/members/{m['id']}/subscriptions", json={"planId": 1, "startDate": str(end + timedelta(days=1))}).status_code == 201


def test_freeze_extends_membership_and_ending_early_gives_days_back(desk):
    m = new_member(desk, planId=2)["member"]
    expires = date.fromisoformat(m["expires"])
    renewal = desk.post(f"{API}/members/{m['id']}/subscriptions", json={"planId": 1}).json()["subscription"]

    start = today() + timedelta(days=1)
    r = desk.post(f"{API}/members/{m['id']}/freezes", json={"fromDate": str(start), "toDate": str(start + timedelta(days=9))})
    assert r.status_code == 201
    d = r.json()
    cur = next(s for s in d["subscriptions"] if s["state"] == "current")
    nxt = next(s for s in d["subscriptions"] if s["state"] == "upcoming")
    assert cur["endDate"] == str(expires + timedelta(days=10)) and cur["frozenDays"] == 10
    assert nxt["startDate"] == str(date.fromisoformat(renewal["startDate"]) + timedelta(days=10))  # later periods slide too

    assert desk.post(f"{API}/members/{m['id']}/freezes", json={"fromDate": str(start), "toDate": str(start)}).status_code == 409

    fid = d["freezes"][0]["id"]
    d = desk.post(f"{API}/members/{m['id']}/freezes/{fid}/end").json()  # before it started → fully undone
    assert d["freezes"] == []
    assert d["expires"] == renewal["endDate"]


def test_frozen_today_shows_frozen(desk, db):
    from app.models import Freeze, Subscription

    m = new_member(desk, planId=2)["member"]
    sub = db.query(Subscription).filter_by(member_id=m["id"]).one()
    db.add(Freeze(member_id=m["id"], subscription_id=sub.id, from_date=today(), to_date=today() + timedelta(days=3)))
    db.commit()
    assert desk.get(f"{API}/members/{m['id']}").json()["status"] == "frozen"
    assert desk.get(f"{API}/members", params={"filter": "frozen"}).json()["total"] == 1


def test_cancel_voids_unpaid_invoices(desk):
    out = new_member(desk, planId=1)
    m, inv = out["member"], out["sale"]["invoice"]
    r = desk.post(f"{API}/members/{m['id']}/cancel", json={"reason": "Moved city"})
    assert r.json()["accountStatus"] == "cancelled" and r.json()["expires"] is None
    assert desk.get(f"{API}/invoices/{inv['id']}").json()["status"] == "void"
    assert desk.post(f"{API}/members/{m['id']}/subscriptions", json={"planId": 1}).status_code == 409


def test_duplicate_phone_and_biometric_rejected(desk, manager):
    m = new_member(desk)["member"]
    r = desk.post(f"{API}/members", json={"name": "X", "phone": "+91 90000 00001", "gender": "M"})
    assert r.status_code == 409
    manager.post(
        f"{API}/trainers",
        json={"biometricId": "9001", "name": "Coach", "role": "Trainer", "shiftStart": "06:00", "shiftEnd": "14:00", "monthlySalary": 30000, "ptRate": 900},
    )
    assert desk.patch(f"{API}/members/{m['id']}", json={"biometricId": "9001"}).status_code == 409


def test_expiry_cache_follows_every_write_path(desk, db):
    """members.expires_on must always equal MAX(end_date) of live subscriptions."""
    from sqlalchemy import func, select

    from app.models import Member, Subscription

    def check(mid):
        db.expire_all()
        cached = db.get(Member, mid).expires_on
        truth = db.scalar(select(func.max(Subscription.end_date)).where(Subscription.member_id == mid, Subscription.cancelled_at.is_(None)))
        assert cached == truth
        return cached

    m = new_member(desk, planId=1)["member"]
    check(m["id"])
    renewal = desk.post(f"{API}/members/{m['id']}/subscriptions", json={"planId": 2}).json()["subscription"]
    assert check(m["id"]) == date.fromisoformat(renewal["endDate"])
    start = today() + timedelta(days=1)
    fz = desk.post(f"{API}/members/{m['id']}/freezes", json={"fromDate": str(start), "toDate": str(start + timedelta(days=4))}).json()
    check(m["id"])
    desk.post(f"{API}/members/{m['id']}/freezes/{fz['freezes'][0]['id']}/end")
    check(m["id"])
    desk.post(f"{API}/subscriptions/{renewal['id']}/cancel", json={})
    check(m["id"])
    desk.post(f"{API}/members/{m['id']}/cancel", json={})
    assert check(m["id"]) is None


def test_gate_punch_updates_last_visit(desk, manager, db):
    from app.models import Member

    m = new_member(desk, planId=1)["member"]
    assert m["lastVisit"] is None
    manager.post(f"{API}/devices/test-punch", json={"userId": m["biometricId"], "direction": "in"})
    db.expire_all()
    assert db.get(Member, m["id"]).last_visit_at is not None
    assert desk.get(f"{API}/members", params={"size": 1}).json()["items"][0]["id"] == m["id"]  # "recent" sort
