"""Floor simulator — keeps a demo or training install's live floor moving.

It doesn't fake the floor: it sends punches through the same `floor.ingest` pipeline a
real terminal uses (gate rules, denied punches for lapsed members, presence, last visit),
tagged `source=seed`. Turn it off (FLOOR_SIMULATOR=false, or the toggle on the Live
floor screen) once real terminals are connected.
"""

import logging
import math
import random
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Device, Member, Presence, Trainer
from app.models.enums import AccountStatus, DeviceKind, Direction, EventSource, Method
from app.services import floor
from app.timeutil import to_local, utcnow

logger = logging.getLogger("aathlytx.simulator")

TICK_SECONDS = 15
_state = {"on": settings.floor_simulator}


def enabled() -> bool:
    return _state["on"]


def set_enabled(on: bool) -> None:
    _state["on"] = on


def _method() -> Method:
    x = random.random()
    return Method.face if x < 0.72 else Method.finger if x < 0.9 else Method.palm if x < 0.96 else Method.card


def _random():
    """RAND() on MySQL, RANDOM() elsewhere."""
    return func.rand() if settings.database_url.startswith("mysql") else func.random()


def _target(now: datetime) -> float:
    local = to_local(now)
    h = local.hour + local.minute / 60
    m = now.timestamp() / 60
    wobble = 1 + 0.05 * math.sin(m / 7.3) + 0.03 * math.sin(m / 2.1 + 1.7)
    return floor.crowd_curve(h, (local.weekday() + 1) % 7) * settings.floor_capacity * wobble


def tick(db: Session, now: datetime | None = None) -> int:
    """One step (about TICK_SECONDS of floor time). Returns the number of punches sent."""
    now = now or utcnow()
    local = to_local(now)
    h = local.hour + local.minute / 60
    open_now = settings.open_hour <= h < settings.close_hour - 0.25
    devices = db.scalars(select(Device)).all()
    entry = next((d.serial for d in devices if d.kind == DeviceKind.entry), None)
    staff_dev = next((d.serial for d in devices if d.kind == DeviceKind.staff), entry)
    sent = 0

    def punch(user_id: str, direction: Direction, serial: str | None) -> None:
        nonlocal sent
        floor.ingest(db, floor.Punch(user_id=user_id, ts=now, device_serial=serial, direction=direction, method=_method()), EventSource.seed)
        sent += 1

    # exits — the longer someone has trained, the likelier they leave
    inside = db.execute(
        select(Member.biometric_id, Presence.entered_at).join(Presence, Presence.member_id == Member.id)
    ).all()
    for bio, entered in inside:
        mins = (now - entered).total_seconds() / 60
        p = 0.35 if not open_now else (0.08 * mins / 70 if mins > 70 else 0.003)
        if random.random() < p:
            punch(bio, Direction.out, entry)

    # arrivals — pull the headcount toward the expected curve
    if open_now:
        target = _target(now)
        gap = target - (len(inside) - sent)
        lam = max(0.0, target / 70 / (60 / TICK_SECONDS) + gap * 0.04)
        n = int(lam) + (1 if random.random() < lam % 1 else 0)
        if n:
            not_inside = ~select(Presence.id).where(Presence.member_id == Member.id).exists()
            ok = db.scalars(
                select(Member.biometric_id)
                .where(Member.account_status == AccountStatus.active, Member.expires_on >= local.date(), not_inside)
                .order_by(_random())
                .limit(n)
            ).all()
            for bio in ok:
                punch(bio, Direction.in_, entry)
            if random.random() < 0.06:  # the odd lapsed member tries the gate
                lapsed = db.scalar(select(Member.biometric_id).where(Member.expires_on < local.date()).order_by(_random()).limit(1))
                if lapsed:
                    punch(lapsed, Direction.in_, entry)

    # trainers punch by shift
    for t in db.scalars(select(Trainer).where(Trainer.is_active.is_(True))).all():
        start = t.shift_start.hour + t.shift_start.minute / 60
        end = t.shift_end.hour + t.shift_end.minute / 60
        should = not t.on_leave and start <= h < end
        if should != bool(t.on_floor):
            punch(t.biometric_id, Direction.in_ if should else Direction.out, staff_dev)
    return sent
