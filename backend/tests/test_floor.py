import hashlib
import hmac
import json
from datetime import timedelta

import pytest

from app.models import AttendanceEvent, Device, Presence
from app.timeutil import to_local, utcnow
from tests.conftest import API, new_member


@pytest.fixture
def entry_device(db):
    db.add(Device(name="Main entrance", serial="SN-ENTRY", kind="entry", last_heartbeat_at=utcnow()))
    db.add(Device(name="Exit", serial="SN-EXIT", kind="exit", last_heartbeat_at=utcnow()))
    db.commit()


def punch(client, pin, serial=None, direction="auto"):
    body = {"userId": pin, "direction": direction}
    if serial:
        body["deviceSerial"] = serial
    r = client.post(f"{API}/devices/test-punch", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def test_gate_entitlement_and_presence(desk, manager, entry_device, db):
    active = new_member(desk, "+91 90000 00010", planId=1)["member"]
    lapsed = new_member(desk, "+91 90000 00011")["member"]  # never bought a plan

    ok = punch(manager, active["biometricId"], "SN-ENTRY")
    assert ok["verified"] and ok["direction"] == "in"
    assert desk.get(f"{API}/members/{active['id']}").json()["inside"] is True
    assert manager.get(f"{API}/live").json()["inside"] == 1

    held = punch(manager, lapsed["biometricId"], "SN-ENTRY")
    assert not held["verified"] and "gate held" in held["note"]

    unknown = punch(manager, "555555", "SN-ENTRY")
    assert not unknown["verified"] and unknown["note"] == "Not enrolled in Aathlytx"

    out = punch(manager, active["biometricId"], "SN-EXIT")
    assert out["direction"] == "out"
    assert db.query(Presence).count() == 0


def test_upcoming_only_member_is_held(desk, manager, entry_device):
    from datetime import date

    m = new_member(desk, "+91 90000 00012")["member"]
    start = date.today() + timedelta(days=5)
    desk.post(f"{API}/members/{m['id']}/subscriptions", json={"planId": 1, "startDate": str(start)})
    r = punch(manager, m["biometricId"], "SN-ENTRY")
    assert not r["verified"] and "starts" in r["note"]


def test_adms_protocol_dedupes_resent_logs(desk, anon, db):
    m = new_member(desk, "+91 90000 00013", planId=1)["member"]
    hs = anon.get("/iclock/cdata", params={"SN": "ZK-NEW-1", "options": "all"})
    assert hs.status_code == 200 and "TimeZone=5.5" in hs.text and "Realtime=1" in hs.text
    assert db.query(Device).filter_by(serial="ZK-NEW-1").one().model == "Auto-registered"

    t = to_local(utcnow() - timedelta(minutes=5)).strftime("%Y-%m-%d %H:%M:%S")
    body = f"{m['biometricId']}\t{t}\t0\t15\t0\n"
    assert anon.post("/iclock/cdata", params={"SN": "ZK-NEW-1", "table": "ATTLOG"}, content=body).text == "OK: 1"
    anon.post("/iclock/cdata", params={"SN": "ZK-NEW-1", "table": "ATTLOG"}, content=body)  # device re-sends
    evs = db.query(AttendanceEvent).filter_by(member_id=m["id"]).all()
    assert len(evs) == 1 and evs[0].method.value == "face" and evs[0].direction.value == "in"
    assert anon.get("/iclock/getrequest", params={"SN": "ZK-NEW-1"}).text == "OK"


def test_backfilled_old_punch_does_not_change_presence(desk, anon, db):
    m = new_member(desk, "+91 90000 00014", planId=1)["member"]
    now_l = to_local(utcnow())
    fmt = "%Y-%m-%d %H:%M:%S"
    late_in = (now_l - timedelta(minutes=10)).strftime(fmt)
    earlier_out = (now_l - timedelta(minutes=40)).strftime(fmt)
    anon.post("/iclock/cdata", params={"SN": "ZK-2", "table": "ATTLOG"}, content=f"{m['biometricId']}\t{late_in}\t0\t1\n")
    anon.post("/iclock/cdata", params={"SN": "ZK-2", "table": "ATTLOG"}, content=f"{m['biometricId']}\t{earlier_out}\t1\t1\n")
    assert db.query(Presence).filter_by(member_id=m["id"]).count() == 1


def test_webhook_requires_valid_signature_when_secret_set(desk, anon, monkeypatch):
    from app.config import settings

    m = new_member(desk, "+91 90000 00015", planId=1)["member"]
    monkeypatch.setattr(settings, "biometric_webhook_secret", "s3cret")
    raw = json.dumps({"events": [{"userId": m["biometricId"], "direction": "in", "method": "palm"}]})
    bad = anon.post(f"{API}/biometric/events", content=raw, headers={"x-aathlytx-signature": "00" * 32})
    assert bad.status_code == 401
    sig = hmac.new(b"s3cret", raw.encode(), hashlib.sha256).hexdigest()
    good = anon.post(f"{API}/biometric/events", content=raw, headers={"x-aathlytx-signature": f"sha256={sig}"})
    assert good.status_code == 200 and good.json()["accepted"] == 1
    assert good.json()["events"][0]["verified"] is True


def test_webhook_rejected_in_production_without_secret(anon, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "environment", "production")
    assert anon.post(f"{API}/biometric/events", json={"userId": "1"}).status_code == 401


def test_stale_presence_is_checked_out(desk, db):
    from app.services.floor import checkout_stale

    m = new_member(desk, "+91 90000 00016", planId=1)["member"]
    db.add(Presence(person_key=f"m:{m['id']}", person_type="member", member_id=m["id"], entered_at=utcnow() - timedelta(hours=7)))
    db.commit()
    assert checkout_stale(db) == 1


def test_live_snapshot_shape(manager):
    snap = manager.get(f"{API}/live").json()
    assert set(snap) >= {"inside", "capacity", "zones", "hourly", "events", "devices", "trainers", "peakToday", "entriesToday"}
    assert manager.get(f"{API}/live", params={}).status_code == 200


def test_simulator_drives_the_real_gate_pipeline(manager, desk, db):
    from datetime import datetime

    from sqlalchemy import select

    from app.models import AttendanceEvent, Presence
    from app.services import simulator
    from app.timeutil import local_to_utc, today

    for i in range(6):
        new_member(desk, phone=f"+91 90000 3000{i}", planId=1)
    peak = local_to_utc(today(), 18.5)  # 6:30 pm local: the evening rush
    sent = sum(simulator.tick(db, peak) for _ in range(20))
    db.commit()
    assert sent > 0
    assert db.scalar(select(Presence.id).limit(1)) is not None
    assert all(e.source.value == "seed" for e in db.scalars(select(AttendanceEvent)))
    assert manager.put(f"{API}/live/simulator", json={"on": True}).json()["on"] is True
    assert manager.get(f"{API}/live").json()["simulator"] is True
    assert desk.put(f"{API}/live/simulator", json={"on": False}).status_code == 403  # managers only
    manager.put(f"{API}/live/simulator", json={"on": False})
    assert isinstance(peak, datetime)
