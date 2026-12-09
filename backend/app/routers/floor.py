import asyncio
import hashlib
import hmac
import json
from datetime import datetime, timedelta

from fastapi import APIRouter, HTTPException, Query, Request, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import PlainTextResponse, StreamingResponse
from pydantic import Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import joinedload

from app.config import settings
from app.db import SessionLocal
from app.models import ActivityLog, AttendanceEvent, Device, InventoryItem
from app.models.enums import (
    ROLE_RANK,
    ActivityKind,
    Direction,
    EventSource,
    Method,
    Role,
)
from app.pagination import Cursor, PageSize, keyset
from app.schemas import ops
from app.schemas.base import CursorPage, Schema
from app.security import DB, AnyStaff, Manager
from app.services import assets, floor, insights, membership, simulator
from app.services.common import Conflict, get_or_404, log
from app.timeutil import local_day_bounds, parse_any, utcnow
from app.timeutil import today as local_today

router = APIRouter()
iclock = APIRouter(tags=["biometric · ADMS"])  # mounted at the root: terminals hard-code /iclock/…


# ── Live floor ─────────────────────────────────────────────────────────────


@router.get("/live", tags=["live floor"])
def live(_: AnyStaff, lite: bool = False) -> dict:
    """Same shape as the frontend's LiveSnapshot. Served from a 2-second shared cache."""
    s = {**floor.cached_snapshot(SessionLocal), "simulator": simulator.enabled()}
    return floor.lite(s) if lite else s


@router.get("/live/simulator", tags=["live floor"])
def simulator_state(_: AnyStaff) -> dict:
    return {"on": simulator.enabled(), "running": simulator.enabled() and settings.enable_scheduler}


@router.put("/live/simulator", tags=["live floor"])
def set_simulator(body: ops.SimulatorIn, user: Manager, db: DB) -> dict:
    """Switch the floor simulator on or off (this process; FLOOR_SIMULATOR sets the default)."""
    simulator.set_enabled(body.on)
    log(db, ActivityKind.device, "Floor simulator turned on" if body.on else "Floor simulator paused — live count now from real terminals only", user.id)
    db.commit()
    floor.invalidate_snapshot()
    return simulator_state(user)


@router.get("/live/stream", tags=["live floor"])
async def live_stream(request: Request, _: AnyStaff, lite: bool = False):
    """Server-sent events. Every client reads the same cached snapshot (one DB pass per 2 s for
    all screens), and a frame is only sent when something changed — otherwise a 15 s keep-alive."""

    async def gen():
        last_key, idle = None, 0.0
        tick = 5 if lite else 2
        while not await request.is_disconnected():
            s = {**await run_in_threadpool(floor.cached_snapshot, SessionLocal), "simulator": simulator.enabled()}
            data = floor.lite(s) if lite else s
            key = json.dumps({k: v for k, v in data.items() if k != "now"}, sort_keys=True, default=str)
            if key != last_key:
                last_key, idle = key, 0.0
                yield f"data: {json.dumps(data, default=str)}\n\n"
            elif (idle := idle + tick) >= 15:
                idle = 0.0
                yield ": keep-alive\n\n"
            await asyncio.sleep(tick)

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"cache-control": "no-cache, no-transform", "x-accel-buffering": "no"})


@router.get("/attendance", response_model=CursorPage[dict], tags=["live floor"])
def attendance(
    _: AnyStaff,
    db: DB,
    member_id: int | None = None,
    trainer_id: int | None = None,
    denied_only: bool = False,
    days: int = Query(1, ge=1, le=366),
    cursor: Cursor = None,
    size: PageSize = 100,
):
    """The punch log (biometric event stream), newest first. Keyset-paged on (ts, id) —
    the busiest table in the system, so no OFFSET scans and no COUNT(*)."""
    start, _end = local_day_bounds(local_today() - timedelta(days=days - 1))
    q = select(AttendanceEvent).options(joinedload(AttendanceEvent.device)).where(AttendanceEvent.ts >= start)
    if member_id:
        q = q.where(AttendanceEvent.member_id == member_id)
    if trainer_id:
        q = q.where(AttendanceEvent.trainer_id == trainer_id)
    if denied_only:
        q = q.where(AttendanceEvent.verified.is_(False))
    rows, nxt = keyset(db, q, AttendanceEvent.ts, AttendanceEvent.id, cursor, size)
    return CursorPage(items=[floor.event_dict(e) for e in rows], next_cursor=nxt, size=size)


# ── Devices ────────────────────────────────────────────────────────────────


@router.get("/devices", tags=["biometric"])
def list_devices(_: AnyStaff, db: DB) -> list[dict]:
    now = utcnow()
    return [floor.device_dict(d, now) for d in db.scalars(select(Device).order_by(Device.id))]


@router.post("/devices", status_code=201, tags=["biometric"])
def create_device(body: ops.DeviceIn, user: Manager, db: DB) -> dict:
    if db.scalar(select(Device.id).where(Device.serial == body.serial)):
        raise Conflict(f"Serial {body.serial} is already registered")
    d = Device(**body.model_dump(), source=EventSource.adms)
    db.add(d)
    log(db, ActivityKind.device, f"Terminal {body.name} ({body.serial}) added", user.id)
    db.commit()
    return floor.device_dict(d)


@router.patch("/devices/{device_id}", tags=["biometric"])
def update_device(device_id: int, body: ops.DeviceUpdate, _: Manager, db: DB) -> dict:
    d = get_or_404(db, Device, device_id, "Device")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(d, k, v)
    db.commit()
    return floor.device_dict(d)


@router.delete("/devices/{device_id}", status_code=204, tags=["biometric"])
def delete_device(device_id: int, user: Manager, db: DB):
    d = get_or_404(db, Device, device_id, "Device")
    log(db, ActivityKind.device, f"Terminal {d.name} ({d.serial}) removed", user.id)
    db.delete(d)
    db.commit()


@router.post("/devices/test-punch", response_model=ops.TestPunchOut, tags=["biometric"])
def test_punch(body: ops.TestPunchIn, _: Manager, db: DB):
    """Send a punch through the exact pipeline real terminals use."""
    serial = body.device_serial or db.scalar(select(Device.serial).order_by(Device.id).limit(1))
    ev = floor.ingest(
        db,
        floor.Punch(
            user_id=body.user_id.strip(),
            device_serial=serial,
            direction=None if body.direction == "auto" else Direction(body.direction),
            method=body.method,
        ),
        EventSource.manual,
    )
    db.commit()
    floor.invalidate_snapshot()
    return ops.TestPunchOut(name=ev.name, direction=ev.direction.value, verified=ev.verified, note=ev.note)


# ── Signed webhook (BioTime / eTimeTrackLite / Hikvision bridges, scripts) ─


class WebhookEvent(Schema):
    user_id: str | int
    ts: str | int | float | None = None
    device_serial: str | None = Field(None, max_length=64)
    direction: Direction | None = None
    method: Method | None = None


class WebhookBatch(Schema):
    events: list[WebhookEvent] = Field(max_length=500)


def _verify(raw: bytes, sig: str | None) -> bool:
    secret = settings.biometric_webhook_secret
    if not secret:
        return not settings.is_production  # open in local dev only
    if not sig:
        return False
    want = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return hmac.compare_digest(want, sig.removeprefix("sha256=").strip().lower())


@router.post("/biometric/events", tags=["biometric"])
async def biometric_webhook(request: Request) -> dict:
    """
    `x-aathlytx-signature: hex(HMAC-SHA256(BIOMETRIC_WEBHOOK_SECRET, rawBody))`

    Body: `{"userId": "1042", "ts": "2026-11-06T18:42:10+05:30", "deviceSerial": "CKUH224960231", "direction": "in", "method": "face"}`
    or `{"events": [ …up to 500 ]}`.
    """
    raw = await request.body()
    if not _verify(raw, request.headers.get("x-aathlytx-signature")):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid signature")
    try:
        data = json.loads(raw)
        events = WebhookBatch.model_validate(data).events if isinstance(data, dict) and "events" in data else [WebhookEvent.model_validate(data)]
    except (json.JSONDecodeError, ValidationError) as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from None

    def work():
        with SessionLocal.begin() as db:
            out = []
            for e in events:
                ev = floor.ingest(
                    db,
                    floor.Punch(user_id=str(e.user_id), ts=parse_any(e.ts), device_serial=e.device_serial, direction=e.direction, method=e.method),
                    EventSource.webhook,
                )
                out.append(floor.event_dict(ev))
            return out

    accepted = await run_in_threadpool(work)
    floor.invalidate_snapshot()
    return {"ok": True, "accepted": len(accepted), "events": accepted}


# ── ADMS / iclock push protocol (ZKTeco, eSSL…) ───────────────────────────

VERIFY = {"1": Method.finger, "4": Method.card, "15": Method.face, "25": Method.palm}


def _known_or_register(db, sn: str, request: Request) -> bool:
    known = db.scalar(select(Device.id).where(Device.serial == sn))
    if not known and not settings.adms_auto_register:
        return False
    floor.heartbeat(db, sn, EventSource.adms, request.client.host if request.client else None)
    return True


@iclock.get("/iclock/cdata", response_class=PlainTextResponse)
def adms_handshake(request: Request, db: DB, SN: str = ""):  # noqa: N803 — protocol casing
    if SN:
        if not _known_or_register(db, SN, request):
            return PlainTextResponse("Unknown device", status_code=403)
        db.commit()
    return "\n".join(
        [
            f"GET OPTION FROM: {SN}",
            "ATTLOGStamp=None",
            "OPERLOGStamp=9999",
            "ATTPHOTOStamp=None",
            "ErrorDelay=30",
            "Delay=10",
            "TransTimes=00:00;14:05",
            "TransInterval=1",
            "TransFlag=TransData AttLog",
            f"TimeZone={_tz_hours()}",
            "Realtime=1",
            "Encrypt=None",
        ]
    )


def _tz_hours() -> str:
    off = datetime.now(settings.tz).utcoffset() or timedelta(0)
    h = off.total_seconds() / 3600
    return str(int(h)) if h == int(h) else str(h)


@iclock.post("/iclock/cdata", response_class=PlainTextResponse)
async def adms_push(request: Request, SN: str = "", table: str = ""):  # noqa: N803
    """ATTLOG lines: PIN \\t YYYY-MM-DD HH:MM:SS \\t status(0 in/1 out) \\t verify \\t workcode…"""
    body = (await request.body()).decode("utf-8", errors="replace")

    def work() -> str:
        with SessionLocal.begin() as db:
            if SN and not _known_or_register(db, SN, request):
                return "Unknown device"
            if table.upper() != "ATTLOG":
                return "OK"
            n = 0
            for line in body.splitlines():
                f = line.split("\t")
                if len(f) < 2 or not f[0].strip():
                    continue
                st = f[2].strip() if len(f) > 2 else ""
                floor.ingest(
                    db,
                    floor.Punch(
                        user_id=f[0].strip(),
                        ts=parse_any(f[1].strip().replace(" ", "T")),  # device clocks are gym-local
                        device_serial=SN or None,
                        direction=Direction.in_ if st == "0" else Direction.out if st == "1" else None,
                        method=VERIFY.get(f[3].strip() if len(f) > 3 else "", Method.face),
                    ),
                    EventSource.adms,
                )
                n += 1
            return f"OK: {n}"

    result = await run_in_threadpool(work)
    floor.invalidate_snapshot()
    return result


@iclock.get("/iclock/getrequest", response_class=PlainTextResponse)
def adms_heartbeat(request: Request, db: DB, SN: str = ""):  # noqa: N803
    if SN and _known_or_register(db, SN, request):
        db.commit()
    return "OK"


@iclock.post("/iclock/devicecmd", response_class=PlainTextResponse)
def adms_devicecmd():
    return "OK"


# ── Activity & dashboard ───────────────────────────────────────────────────


@router.get("/activity", response_model=CursorPage[ops.ActivityOut], tags=["dashboard"])
def activity(_: AnyStaff, db: DB, kind: ActivityKind | None = None, cursor: Cursor = None, size: PageSize = 30):
    """The activity feed, newest first; pass `nextCursor` back to load older entries."""
    q = select(ActivityLog)
    if kind:
        q = q.where(ActivityLog.kind == kind)
    rows, nxt = keyset(db, q, ActivityLog.ts, ActivityLog.id, cursor, size)
    return CursorPage(items=rows, next_cursor=nxt, size=size)


@router.get("/gym", tags=["dashboard"])
def gym(_: AnyStaff) -> dict:
    return {
        "name": settings.gym_name,
        "branch": settings.gym_branch,
        "city": settings.gym_city,
        "timeZone": settings.time_zone,
        "capacity": settings.floor_capacity,
        "open": settings.open_hour,
        "close": settings.close_hour,
        "currency": "INR",
        "expiringDays": settings.expiring_days,
    }


@router.get("/dashboard/today", tags=["dashboard"])
def today(user: AnyStaff, db: DB) -> dict:
    """The morning briefing: floor, members, fleet, dues — revenue for managers and owners."""
    snap = floor.lite(floor.cached_snapshot(SessionLocal))
    ms = insights.member_stats(db)
    fleet = assets.equipment_with_health(db)
    out = {
        "live": snap,
        "members": {k: ms[k] for k in ("total", "active", "expiring", "expired", "frozen", "atRisk", "newThisMonth")},
        "renewalsDue": [
            {"id": m.id, "name": m.name, "phone": m.phone, "expires": exp.isoformat()}
            for m, exp in membership.expiring_between(db, local_today(), local_today() + timedelta(days=settings.expiring_days))[:20]
        ],
        "fleet": {
            "total": len(fleet),
            "down": sum(1 for e, _ in fleet if e.status.value == "down"),
            "attention": sum(1 for e, _ in fleet if e.status.value == "attention"),
            "atRisk": sum(1 for e, h in fleet if h.risk14 >= 0.5 and e.status.value != "down"),
            "avgHealth": round(sum(h.health for _, h in fleet) / max(1, len(fleet))),
        },
        "lowStock": sum(1 for i in db.scalars(select(InventoryItem)) if assets.cover_of(i).low),
        "deniedToday": db.scalar(
            select(func.count()).where(AttendanceEvent.verified.is_(False), AttendanceEvent.ts >= local_day_bounds(local_today())[0])
        ),
    }
    if ROLE_RANK[user.role] >= ROLE_RANK[Role.manager]:
        f = insights.finance_summary(db)
        out["finance"] = {k: f[k] for k in ("curRev", "projected", "projectedProfit", "mrr", "overdueTotal", "overdueCount", "dueTotal", "dueCount")}
    return out

