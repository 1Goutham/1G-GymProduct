from datetime import date, timedelta

from typing import Annotated

from fastapi import APIRouter, File, Request, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import func, select
from sqlalchemy.orm import joinedload

from app.config import settings
from app.models import Member, Trainer, TrainerPhoto, TrainerSession
from app.models.enums import ActivityKind, SessionKind
from app.schemas import ops
from app.security import DB, AnyStaff, Desk, Manager
from app.serializers import session_out, trainer_out
from app.services import photos
from app.services.common import AppError, Conflict, NotFound, get_or_404, log
from app.services.membership import biometric_taken
from app.timeutil import local_day_bounds, local_to_utc, parse_any, utcnow
from app.timeutil import today as local_today

router = APIRouter(tags=["trainers"])


def _clients(db) -> dict[int, int]:
    return dict(db.execute(select(Member.trainer_id, func.count()).where(Member.trainer_id.is_not(None)).group_by(Member.trainer_id)).all())


@router.get("/trainers", response_model=list[ops.TrainerOut])
def list_trainers(_: AnyStaff, db: DB, include_inactive: bool = False):
    q = select(Trainer).order_by(Trainer.id)
    if not include_inactive:
        q = q.where(Trainer.is_active.is_(True))
    clients = _clients(db)
    return [trainer_out(t, clients.get(t.id, 0)) for t in db.scalars(q)]


@router.post("/trainers", response_model=ops.TrainerOut, status_code=201)
def create_trainer(body: ops.TrainerIn, user: Manager, db: DB):
    data = body.model_dump()
    if data["biometric_id"]:
        if biometric_taken(db, data["biometric_id"]):
            raise Conflict(f"Biometric ID {data['biometric_id']} is already enrolled to someone else")
    else:
        n = 101 + (db.scalar(select(func.count()).select_from(Trainer)) or 0)
        while biometric_taken(db, f"T{n}"):
            n += 1
        data["biometric_id"] = f"T{n}"
    data["specialties"] = [s.strip() for s in data["specialties"] if s.strip()]
    data["hue"] = (37 * (db.scalar(select(func.count()).select_from(Trainer)) or 0)) % 360
    t = Trainer(**data)
    db.add(t)
    log(db, ActivityKind.member, f"Trainer {t.name} added", user.id)
    db.commit()
    return trainer_out(t, 0)


@router.get("/trainers/{trainer_id}", response_model=ops.TrainerOut)
def get_trainer(trainer_id: int, _: AnyStaff, db: DB):
    return trainer_out(get_or_404(db, Trainer, trainer_id, "Trainer"), _clients(db).get(trainer_id, 0))


@router.patch("/trainers/{trainer_id}", response_model=ops.TrainerOut)
def update_trainer(trainer_id: int, body: ops.TrainerUpdate, _: Manager, db: DB):
    t = get_or_404(db, Trainer, trainer_id, "Trainer")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(t, k, v)
    db.commit()
    return trainer_out(t, _clients(db).get(trainer_id, 0))


# ── Photos (BLOB) ──────────────────────────────────────────────────────────


@router.put("/trainers/{trainer_id}/photo", response_model=ops.TrainerOut)
async def upload_trainer_photo(trainer_id: int, user: Manager, db: DB, photo: Annotated[UploadFile, File(description="JPEG, PNG or WebP")]):
    """Add or replace the trainer's photo (multipart field `photo`)."""
    raw = await photo.read(settings.photo_max_bytes + 1)
    if len(raw) > settings.photo_max_bytes:
        raise photos.PhotoTooLarge(f"Photo is over the {settings.photo_max_bytes / 1024 / 1024:.0f} MB limit")

    def work():
        t = get_or_404(db, Trainer, trainer_id, "Trainer")
        photos.set_trainer_photo(db, t, raw, user.id)
        db.commit()
        return trainer_out(t, _clients(db).get(trainer_id, 0))

    return await run_in_threadpool(work)


@router.get("/trainers/{trainer_id}/photo", response_class=Response, responses={200: {"content": {"image/jpeg": {}, "image/png": {}, "image/webp": {}}}})
def get_trainer_photo(trainer_id: int, request: Request, _: AnyStaff, db: DB):
    meta = db.execute(select(TrainerPhoto.sha256, TrainerPhoto.content_type).where(TrainerPhoto.trainer_id == trainer_id)).first()
    if not meta:
        raise NotFound("No photo for this trainer")
    etag = f'"{meta.sha256}"'
    headers = {"ETag": etag, "Cache-Control": "private, max-age=31536000, immutable" if request.query_params.get("v") else "private, no-cache"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    content = db.scalar(select(TrainerPhoto.content).where(TrainerPhoto.trainer_id == trainer_id))
    return Response(content=content, media_type=meta.content_type, headers=headers)


# ── Sessions (the Gantt) ───────────────────────────────────────────────────


@router.get("/sessions", response_model=list[ops.SessionOut])
def list_sessions(_: AnyStaff, db: DB, on: date | None = None, trainer_id: int | None = None, days: int = 1, include_cancelled: bool = False):
    """Sessions for a local date (default today), optionally `days` days ahead."""
    start, _end = local_day_bounds(on or local_today())
    end = start + timedelta(days=max(1, min(days, 31)))
    q = (
        select(TrainerSession)
        .options(joinedload(TrainerSession.trainer), joinedload(TrainerSession.member))
        .where(TrainerSession.starts_at >= start, TrainerSession.starts_at < end)
    )
    if trainer_id:
        q = q.where(TrainerSession.trainer_id == trainer_id)
    if not include_cancelled:
        q = q.where(TrainerSession.cancelled_at.is_(None))
    return [session_out(s) for s in db.scalars(q.order_by(TrainerSession.starts_at))]


@router.post("/sessions", response_model=ops.SessionOut, status_code=201)
def book_session(body: ops.SessionIn, user: Desk, db: DB):
    t = get_or_404(db, Trainer, body.trainer_id, "Trainer")
    if not t.is_active or t.on_leave:
        raise Conflict(f"{t.name} isn't taking sessions right now")
    starts = parse_any(body.starts_at.isoformat()) if body.starts_at else local_to_utc(body.date or local_today(), body.start)
    if starts < utcnow() - timedelta(minutes=30):
        raise AppError("That slot is in the past")
    ends = starts + timedelta(minutes=body.minutes)
    clash = db.scalars(
        select(TrainerSession).where(
            TrainerSession.trainer_id == t.id,
            TrainerSession.cancelled_at.is_(None),
            TrainerSession.starts_at < ends,
            TrainerSession.starts_at > starts - timedelta(hours=4),  # bounded scan
        )
    ).all()
    if any(s.starts_at + timedelta(minutes=s.minutes) > starts for s in clash):
        raise Conflict("That slot overlaps an existing session")
    member = None
    if body.member_id:
        member = get_or_404(db, Member, body.member_id, "Member")
    elif body.member_name:
        matches = db.scalars(select(Member).where(func.lower(Member.name) == body.member_name.strip().lower()).limit(2)).all()
        if len(matches) > 1:
            raise Conflict(f"More than one member is called {body.member_name} — pick by member id")
        member = matches[0] if matches else None
    who = member.name if member else body.member_name
    if body.kind == SessionKind.pt and not who:
        raise AppError("A PT session needs a member")
    title = body.title or (f"PT · {who.split(' ')[0]}" if body.kind == SessionKind.pt else "Movement assessment" if body.kind == SessionKind.assessment else "Group class")
    s = TrainerSession(
        trainer_id=t.id,
        member_id=member.id if member else None,
        title=title,
        kind=body.kind,
        starts_at=starts,
        minutes=body.minutes,
        zone=body.zone,
        capacity=body.capacity,
        booked=0 if body.kind == SessionKind.class_ else None,
    )
    db.add(s)
    log(db, ActivityKind.member, f"{who or title} booked with {t.name}", user.id)
    db.commit()
    db.refresh(s)
    return session_out(s)


@router.post("/sessions/{session_id}/cancel", response_model=ops.SessionOut)
def cancel_session(session_id: int, user: Desk, db: DB):
    s = get_or_404(db, TrainerSession, session_id, "Session")
    if s.cancelled_at:
        raise Conflict("Session already cancelled")
    s.cancelled_at = utcnow()
    log(db, ActivityKind.member, f"{s.title} with {s.trainer.name} cancelled", user.id)
    db.commit()
    return session_out(s)

