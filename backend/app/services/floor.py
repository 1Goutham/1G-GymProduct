"""Biometric ingestion (one path for ADMS, webhook and test punches) and the live floor."""

import math
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.models import (
    AttendanceEvent,
    Device,
    Member,
    Presence,
    Trainer,
    TrainerSession,
    Zone,
)
from app.models.enums import (
    ActivityKind,
    DeviceKind,
    Direction,
    EventSource,
    Method,
    PersonType,
)
from app.services.common import log
from app.services.membership import entitlement_at_gate
from app.timeutil import local_day_bounds, local_hour, to_local, utcnow

ONLINE_WINDOW = timedelta(minutes=5)


@dataclass
class Punch:
    user_id: str
    ts: datetime | None = None  # naive UTC
    device_serial: str | None = None
    direction: Direction | None = None
    method: Method | None = None


def device_online(d: Device, now: datetime | None = None) -> bool:
    return d.last_heartbeat_at is not None and (now or utcnow()) - d.last_heartbeat_at <= ONLINE_WINDOW


def heartbeat(db: Session, serial: str, source: EventSource = EventSource.adms, ip: str | None = None) -> Device:
    d = db.scalar(select(Device).where(Device.serial == serial))
    if not d:
        d = Device(name=f"Terminal {serial[-4:]}", model="Auto-registered", serial=serial, source=source, ip=ip)
        db.add(d)
        db.flush()  # visible to the next lookup in this transaction (sessions don't autoflush)
        log(db, ActivityKind.device, f"New terminal {serial} registered itself")
    d.last_heartbeat_at = utcnow()
    d.source = source
    if ip:
        d.ip = ip
    return d


def ingest(db: Session, p: Punch, source: EventSource) -> AttendanceEvent:
    now = utcnow()
    t = p.ts or now
    device = heartbeat(db, p.device_serial, source) if p.device_serial else None
    db.flush()

    # Terminals re-send their log after reconnecting — the same punch must count once.
    dup = db.scalar(
        select(AttendanceEvent).where(
            AttendanceEvent.user_pin == p.user_id,
            AttendanceEvent.ts == t,
            AttendanceEvent.device_id == (device.id if device else None),
        )
    )
    if dup:
        return dup

    member = db.scalar(select(Member).where(Member.biometric_id == p.user_id))
    trainer = None if member else db.scalar(select(Trainer).where(Trainer.biometric_id == p.user_id))
    key = f"m:{member.id}" if member else f"t:{trainer.id}" if trainer else None
    presence = db.scalar(select(Presence).where(Presence.person_key == key)) if key else None

    if p.direction:
        direction = p.direction
    elif device and device.kind == DeviceKind.entry:
        direction = Direction.in_
    elif device and device.kind == DeviceKind.exit:
        direction = Direction.out
    else:
        direction = Direction.out if presence else Direction.in_

    note = None
    verified = bool(member or trainer)
    if not verified:
        note = "Not enrolled in Aathlytx"
    elif member and direction == Direction.in_:
        ent = entitlement_at_gate(db, member, to_local(t).date())
        if not ent.allowed:
            verified, note = False, ent.reason

    # Only a punch newer than the person's last one may change who is inside (back-filled logs don't).
    if verified and key:
        last = db.scalar(
            select(func.max(AttendanceEvent.ts)).where(
                AttendanceEvent.member_id == member.id if member else AttendanceEvent.trainer_id == trainer.id,
                AttendanceEvent.verified.is_(True),
            )
        )
        current = last is None or t >= last
        if current and direction == Direction.in_ and now - t < timedelta(hours=settings.max_stay_hours):
            if presence:
                presence.entered_at = t
            else:
                db.add(
                    Presence(
                        person_key=key,
                        person_type=PersonType.member if member else PersonType.trainer,
                        member_id=member.id if member else None,
                        trainer_id=trainer.id if trainer else None,
                        entered_at=t,
                    )
                )
        elif current and direction == Direction.out and presence:
            db.delete(presence)
        if trainer and current:
            trainer.on_floor = direction == Direction.in_
            trainer.last_punch_at = t
        if member and direction == Direction.in_ and (member.last_visit_at is None or t > member.last_visit_at):
            member.last_visit_at = t

    ev = AttendanceEvent(
        ts=t,
        device_id=device.id if device else None,
        person_type=PersonType.member if member else PersonType.trainer if trainer else PersonType.unknown,
        member_id=member.id if member else None,
        trainer_id=trainer.id if trainer else None,
        user_pin=p.user_id,
        name=member.name if member else trainer.name if trainer else f"User {p.user_id}",
        direction=direction,
        method=p.method or Method.face,
        verified=verified,
        note=note,
        source=source,
    )
    db.add(ev)
    db.flush()
    return ev


def checkout_stale(db: Session) -> int:
    """Anyone inside longer than `max_stay_hours` forgot to punch out."""
    cutoff = utcnow() - timedelta(hours=settings.max_stay_hours)
    stale_trainers = db.scalars(select(Presence.trainer_id).where(Presence.entered_at < cutoff, Presence.trainer_id.is_not(None))).all()
    for tid in stale_trainers:
        t = db.get(Trainer, tid)
        if t:
            t.on_floor = False
    res = db.execute(delete(Presence).where(Presence.entered_at < cutoff))
    return res.rowcount or 0


# ── Forecast ───────────────────────────────────────────────────────────────


def crowd_curve(h: float, dow: int) -> float:
    """Expected share of capacity on the floor at local hour `h` (dow: 0=Sun)."""
    if h < settings.open_hour or h >= settings.close_hour:
        return 0.0

    def g(mu: float, sigma: float, amp: float) -> float:
        return amp * math.exp(-((h - mu) ** 2) / (2 * sigma**2))

    weekend = dow in (0, 6)
    v = 0.12 + g(9, 1.8, 0.55) + g(17.5, 1.6, 0.4) if weekend else 0.12 + g(6.9, 1.35, 0.56) + g(12.6, 1.4, 0.12) + g(19.1, 1.35, 0.76)
    v *= 0.86 if dow == 5 else 1
    v *= 0.72 if dow == 0 else 1
    return min(0.98, v)


def zone_weights(h: float) -> dict[str, float]:
    if h < 11:
        return {"cardio": 0.34, "strength": 0.27, "free": 0.2, "functional": 0.1, "studio": 0.09}
    return {"cardio": 0.22, "strength": 0.34, "free": 0.26, "functional": 0.1, "studio": 0.08}


# ── Snapshot ───────────────────────────────────────────────────────────────


_snap_lock = threading.Lock()
_snap: dict = {"at": 0.0, "data": None}


def cached_snapshot(db_factory, ttl: float = 2.0) -> dict:
    """One snapshot per `ttl` seconds per process, however many screens are watching."""
    now = time.monotonic()
    if _snap["data"] is not None and now - _snap["at"] < ttl:
        return _snap["data"]
    with _snap_lock:  # one thread recomputes; the rest wait and reuse it
        if _snap["data"] is None or time.monotonic() - _snap["at"] >= ttl:
            with db_factory() as db:
                _snap["data"] = snapshot(db)
            _snap["at"] = time.monotonic()
        return _snap["data"]


def invalidate_snapshot() -> None:
    _snap["at"] = 0.0


def lite(s: dict) -> dict:
    return {"now": s["now"], "inside": s["inside"], "capacity": s["capacity"]}


def _dow(dt_local: datetime) -> int:
    return (dt_local.weekday() + 1) % 7  # Python Mon=0 → JS Sun=0


def snapshot(db: Session, *, events: int = 40, lite: bool = False) -> dict:
    now = utcnow()
    nl = to_local(now)
    h_now = nl.hour + nl.minute / 60
    members_in = db.scalar(select(func.count()).select_from(Presence).where(Presence.person_type == PersonType.member)) or 0
    if lite:
        return {"now": now.isoformat() + "Z", "inside": members_in, "capacity": settings.floor_capacity}

    trainers_in = db.scalar(select(func.count()).select_from(Presence).where(Presence.person_type == PersonType.trainer)) or 0
    staff_in = db.scalar(select(func.count()).select_from(Presence).where(Presence.person_type == PersonType.staff)) or 0
    start, end = local_day_bounds(nl.date())

    # Replay today's member punches to get hour-by-hour occupancy and the peak.
    rows = db.execute(
        select(AttendanceEvent.ts, AttendanceEvent.member_id, AttendanceEvent.direction)
        .where(AttendanceEvent.ts >= start, AttendanceEvent.ts < end, AttendanceEvent.verified.is_(True), AttendanceEvent.member_id.is_not(None))
        .order_by(AttendanceEvent.ts)
    ).all()
    inside: set[int] = set()
    hourly: dict[int, int] = {}
    entries = 0
    peak = (0, now)
    for ts, mid, direction in rows:
        if direction == Direction.in_:
            if mid not in inside:
                entries += 1
            inside.add(mid)
        else:
            inside.discard(mid)
        hr = to_local(ts).hour
        hourly[hr] = max(hourly.get(hr, 0), len(inside))
        if len(inside) > peak[0]:
            peak = (len(inside), ts)
    if members_in > peak[0]:
        peak = (members_in, now)
    hourly[nl.hour] = max(hourly.get(nl.hour, 0), members_in)

    hours = []
    for hr in range(settings.open_hour, settings.close_hour):
        hours.append(
            {
                "hour": hr,
                "count": (hourly.get(hr, 0) if hr <= nl.hour else None),
                "forecast": round(crowd_curve(hr + 0.5, _dow(nl)) * settings.floor_capacity),
            }
        )

    # Terminals don't know zones; split the headcount by typical time-of-day usage.
    weights = zone_weights(h_now)
    zones = [
        {"id": z.code, "name": z.name, "capacity": z.capacity, "count": round(members_in * weights.get(z.code, 0)), "estimated": True}
        for z in db.scalars(select(Zone).order_by(Zone.id))
    ]

    recent = db.scalars(select(AttendanceEvent).options(joinedload(AttendanceEvent.device)).order_by(AttendanceEvent.ts.desc(), AttendanceEvent.id.desc()).limit(events)).all()
    devices = db.scalars(select(Device).order_by(Device.id)).all()
    trainers = db.scalars(select(Trainer).where(Trainer.is_active.is_(True)).order_by(Trainer.id)).all()
    sessions = db.scalars(
        select(TrainerSession).where(TrainerSession.starts_at >= start, TrainerSession.starts_at < end, TrainerSession.cancelled_at.is_(None))
    ).all()

    tr_out = []
    for t in trainers:
        todays = sorted(
            ((local_hour(s.starts_at), local_hour(s.starts_at) + s.minutes / 60) for s in sessions if s.trainer_id == t.id),
            key=lambda x: x[0],
        )
        cur = next(((a, b) for a, b in todays if a <= h_now < b), None)
        shift_end = t.shift_end.hour + t.shift_end.minute / 60
        next_free = None
        if t.on_floor:
            if not cur:
                next_free = h_now
            else:
                e = cur[1]
                for a, b in todays:
                    if abs(a - e) < 0.01:
                        e = b
                next_free = e if e < shift_end else None
        tr_out.append(
            {
                "id": t.id,
                "name": t.name,
                "onFloor": t.on_floor,
                "busyUntil": cur[1] if cur else None,
                "nextFree": next_free,
                "hue": t.hue,
                "role": t.role,
            }
        )

    return {
        "now": now.isoformat() + "Z",
        "inside": members_in,
        "capacity": settings.floor_capacity,
        "members": members_in,
        "trainersOnFloor": trainers_in,
        "staffOnFloor": staff_in,
        "entriesToday": entries,
        "peakToday": {"count": peak[0], "at": peak[1].isoformat() + "Z"},
        "zones": zones,
        "hourly": hours,
        "events": [event_dict(e) for e in recent],
        "devices": [device_dict(d, now) for d in devices],
        "trainers": tr_out,
        "simulator": False,
    }


def event_dict(e: AttendanceEvent) -> dict:
    person_id = f"m{e.member_id}" if e.member_id else f"t{e.trainer_id}" if e.trainer_id else "?"
    return {
        "id": e.id,
        "ts": e.ts.isoformat() + "Z",
        "deviceId": e.device_id,
        "deviceName": e.device.name if e.device else None,
        "personId": person_id,
        "personType": e.person_type.value,
        "name": e.name,
        "direction": e.direction.value,
        "method": e.method.value,
        "verified": e.verified,
        "note": e.note,
        "source": e.source.value,
    }


def device_dict(d: Device, now: datetime | None = None) -> dict:
    return {
        "id": d.id,
        "name": d.name,
        "model": d.model,
        "serial": d.serial,
        "location": d.location,
        "kind": d.kind.value,
        "ip": d.ip,
        "status": "online" if device_online(d, now) else "offline",
        "lastHeartbeat": d.last_heartbeat_at.isoformat() + "Z" if d.last_heartbeat_at else None,
        "templates": d.templates,
        "firmware": d.firmware,
        "source": d.source.value,
    }
