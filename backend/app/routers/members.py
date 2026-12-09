from datetime import timedelta
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, Query, Request, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from sqlalchemy import exists, func, literal, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.config import settings
from app.models import (
    AttendanceEvent,
    Invoice,
    Member,
    MemberPhoto,
    Plan,
    Presence,
    Subscription,
)
from app.models.enums import Direction, InvoiceStatus, MembershipStatus
from app.pagination import PageNo, PageSize
from app.schemas import crm
from app.schemas.base import Count, Page
from app.security import DB, AnyStaff, Desk
from app.serializers import invoice_out, member_detail, subscription_out
from app.services import insights, membership, photos, reminders
from app.services.common import NotFound, get_or_404
from app.timeutil import today as local_today
from app.timeutil import utcnow

router = APIRouter(tags=["members"])

Filter = Literal["all", "inside", "risk", "expiring", "expired", "frozen", "active", "none", "dues"]
Sort = Literal["recent", "name", "expires", "-expires", "risk", "joined", "-joined"]


def load_member(db: Session, member_id: int) -> Member:
    m = db.scalar(
        select(Member)
        .options(joinedload(Member.trainer), selectinload(Member.subscriptions).joinedload(Subscription.plan), selectinload(Member.freezes))
        .where(Member.id == member_id)
    )
    if not m:
        raise NotFound(f"Member {member_id} not found")
    return m


@router.get("/members", response_model=Page[crm.MemberRow])
def list_members(
    _: AnyStaff,
    db: DB,
    filter: Filter = "all",
    q: str | None = Query(None, max_length=80, description="name, phone, member code or biometric id"),
    trainer_id: int | None = None,
    plan_id: int | None = None,
    within_days: int | None = Query(None, ge=0, le=90, description="with filter=expiring: override the expiring window"),
    sort: Sort | None = None,
    page: PageNo = 1,
    size: PageSize = 50,
):
    return query_members(db, filter=filter, q=q, trainer_id=trainer_id, plan_id=plan_id, within_days=within_days, sort=sort, page=page, size=size)


def query_members(
    db: Session,
    *,
    filter: str = "all",
    q: str | None = None,
    trainer_id: int | None = None,
    plan_id: int | None = None,
    within_days: int | None = None,
    sort: str | None = None,
    page: int = 1,
    size: int = 50,
) -> Page[crm.MemberRow]:
    """One indexed query over `members` for the page, then small lookups for just those ids.

    Status, expiry and last visit come from cached columns on `members`, so filtering, sorting
    and counting never aggregate the subscription or attendance history.
    """
    today = local_today()
    st = membership.status_expr(today).label("status")
    inside = exists().where(Presence.member_id == Member.id)
    live_sub = (Subscription.cancelled_at.is_(None)) & (Subscription.start_date <= today) & (Subscription.end_date >= today)

    conds = []
    if q:
        conds.append(membership.search_clause(q))
    if trainer_id:
        conds.append(Member.trainer_id == trainer_id)
    if plan_id:
        conds.append(Member.id.in_(select(Subscription.member_id).where(live_sub, Subscription.plan_id == plan_id)))
    if filter == "inside":
        conds.append(inside)
    elif filter == "risk":
        conds += [st.in_([MembershipStatus.active.value, MembershipStatus.expiring.value]), Member.churn_risk >= Decimal("0.6")]
    elif filter == "expiring" and within_days is not None:
        conds += [~membership.frozen_clause(today), Member.expires_on >= today, Member.expires_on <= today + timedelta(days=within_days)]
    elif filter == "dues":
        conds.append(Member.id.in_(select(Invoice.member_id).where(Invoice.status == InvoiceStatus.open)))
    elif filter != "all":
        conds.append(st == literal(filter))

    sort = sort or {"risk": "risk", "expiring": "expires", "expired": "-expires", "inside": "recent"}.get(filter, "recent")
    order = {
        # "never visited" last on both MySQL (NULLs sort first ascending) and SQLite
        "recent": [Member.last_visit_at.is_(None), Member.last_visit_at.desc(), Member.id],
        "name": [Member.name, Member.id],
        "expires": [Member.expires_on, Member.id],
        "-expires": [Member.expires_on.desc(), Member.id],
        "risk": [Member.churn_risk.desc(), Member.id],
        "joined": [Member.joined_on, Member.id],
        "-joined": [Member.joined_on.desc(), Member.id],
    }[sort]

    total = db.scalar(select(func.count()).select_from(Member).where(*conds))
    rows = db.execute(select(Member, st, inside.label("inside")).options(joinedload(Member.trainer)).where(*conds).order_by(*order).offset((page - 1) * size).limit(size)).all()
    ids = [m.id for m, _, _ in rows]
    if not ids:
        return Page(items=[], total=total, page=page, size=size)

    since = utcnow() - timedelta(days=30)
    visits = dict(
        db.execute(
            select(AttendanceEvent.member_id, func.count())
            .where(AttendanceEvent.member_id.in_(ids), AttendanceEvent.direction == Direction.in_, AttendanceEvent.verified.is_(True), AttendanceEvent.ts >= since)
            .group_by(AttendanceEvent.member_id)
        ).all()
    )
    balances = dict(
        db.execute(
            select(Invoice.member_id, func.sum(Invoice.amount - Invoice.amount_paid))
            .where(Invoice.member_id.in_(ids), Invoice.status == InvoiceStatus.open)
            .group_by(Invoice.member_id)
        ).all()
    )
    plans: dict[int, Plan] = {}
    for mid, plan in db.execute(
        select(Subscription.member_id, Plan)
        .join(Plan)
        .where(Subscription.member_id.in_(ids), Subscription.cancelled_at.is_(None), Subscription.start_date <= today)
        .order_by(Subscription.end_date)
    ).all():
        plans[mid] = plan  # ordered by end_date → the latest started period wins
    shas = dict(db.execute(select(MemberPhoto.member_id, MemberPhoto.sha256).where(MemberPhoto.member_id.in_(ids))).all())

    items = []
    for m, status, ins in rows:
        plan = plans.get(m.id)
        sha = shas.get(m.id)
        items.append(
            crm.MemberRow(
                id=m.id,
                code=m.member_code,
                biometric_id=m.biometric_id,
                name=m.name,
                phone=m.phone,
                gender=m.gender,
                goal=m.goal,
                plan=plan.name if plan else None,
                plan_id=plan.id if plan else None,
                status=MembershipStatus(status),
                account_status=m.account_status,
                expires=m.expires_on,
                joined=m.joined_on,
                visits30=visits.get(m.id, 0),
                last_visit=m.last_visit_at,
                churn_risk=float(m.churn_risk),
                balance_due=Decimal(balances.get(m.id) or 0),
                trainer_id=m.trainer_id,
                trainer=m.trainer.name if m.trainer else None,
                inside=bool(ins),
                has_photo=sha is not None,
                photo_url=photos.photo_url(m.id, sha),
            )
        )
    return Page(items=items, total=total, page=page, size=size)


@router.get("/members/stats")
def member_stats(_: AnyStaff, db: DB) -> dict:
    """KPIs for the Members header: active, renewals due, at risk, plan mix…"""
    return insights.member_stats(db)


def _create(db: Session, body: crm.MemberCreate, actor_id: int, photo: bytes | None = None) -> crm.MemberCreated:
    """Member + optional first plan + optional photo — one transaction, all or nothing."""
    data = body.model_dump(exclude={"subscription"}, exclude_none=True)
    m = membership.create_member(db, data, actor_id)
    if photo:
        photos.set_photo(db, m, photo, actor_id)
    sale = None
    if body.subscription:
        plan = get_or_404(db, Plan, body.subscription.plan_id, "Plan")
        s = membership.sell_subscription(
            db,
            m,
            plan,
            actor_id=actor_id,
            start_date=body.subscription.start_date,
            discount=body.subscription.discount,
            notes=body.subscription.notes,
            payment=body.subscription.payment.model_dump() if body.subscription.payment else None,
        )
        sale = crm.SaleOut(subscription=subscription_out(s.subscription), invoice=invoice_out(s.invoice))
    db.commit()
    return crm.MemberCreated(member=member_detail(db, load_member(db, m.id)), sale=sale)


@router.post("/members", response_model=crm.MemberCreated, status_code=201)
def create_member(body: crm.MemberCreate, user: Desk, db: DB):
    """JSON only. To include a photo in the same request use `POST /members/with-photo`."""
    return _create(db, body, user.id)


@router.post("/members/with-photo", response_model=crm.MemberCreated, status_code=201)
async def create_member_with_photo(
    user: Desk,
    db: DB,
    data: Annotated[str, Form(description="MemberCreate as a JSON string (same body as POST /members)")],
    photo: Annotated[UploadFile | None, File(description="JPEG, PNG or WebP")] = None,
):
    """multipart/form-data: `data` (JSON) + `photo` (file). The photo is stored as a BLOB."""
    try:
        body = crm.MemberCreate.model_validate_json(data)
    except ValidationError as e:
        raise RequestValidationError(e.errors()) from None
    raw = await _read_limited(photo) if photo else None
    return await run_in_threadpool(_create, db, body, user.id, raw)


async def _read_limited(f: UploadFile) -> bytes:
    raw = await f.read(settings.photo_max_bytes + 1)
    if len(raw) > settings.photo_max_bytes:
        raise photos.PhotoTooLarge(f"Photo is over the {settings.photo_max_bytes / 1024 / 1024:.0f} MB limit")
    return raw


# ── Photos (BLOB) ──────────────────────────────────────────────────────────


@router.put("/members/{member_id}/photo", response_model=crm.PhotoOut, tags=["members"])
async def upload_photo(member_id: int, user: Desk, db: DB, photo: Annotated[UploadFile, File(description="JPEG, PNG or WebP")]):
    """Add or replace the member's photo (multipart field `photo`)."""
    raw = await _read_limited(photo)

    def work():
        m = get_or_404(db, Member, member_id, "Member")
        ph = photos.set_photo(db, m, raw, user.id)
        db.commit()
        return crm.PhotoOut(
            member_id=m.id,
            content_type=ph.content_type,
            size_bytes=ph.size_bytes,
            sha256=ph.sha256,
            photo_url=photos.photo_url(m.id, ph.sha256),
            updated_at=ph.updated_at,
        )

    return await run_in_threadpool(work)


@router.get(
    "/members/{member_id}/photo",
    response_class=Response,
    responses={200: {"content": {"image/jpeg": {}, "image/png": {}, "image/webp": {}}}, 304: {"description": "Not modified"}},
    tags=["members"],
)
def get_photo(member_id: int, request: Request, _: AnyStaff, db: DB):
    """The raw image bytes from the BLOB. Sends an ETag; answers `If-None-Match` with 304."""
    meta = db.execute(select(MemberPhoto.sha256, MemberPhoto.content_type).where(MemberPhoto.member_id == member_id)).first()
    if not meta:
        raise NotFound("No photo for this member")
    etag = f'"{meta.sha256}"'
    headers = {"ETag": etag, "Cache-Control": "private, max-age=31536000, immutable" if request.query_params.get("v") else "private, no-cache"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    content = db.scalar(select(MemberPhoto.content).where(MemberPhoto.member_id == member_id))
    return Response(content=content, media_type=meta.content_type, headers=headers)


@router.delete("/members/{member_id}/photo", status_code=204, tags=["members"])
def delete_photo(member_id: int, user: Desk, db: DB):
    m = get_or_404(db, Member, member_id, "Member")
    if not photos.delete_photo(db, m, user.id):
        raise NotFound("No photo for this member")
    db.commit()


@router.get("/members/{member_id}", response_model=crm.MemberDetail)
def get_member(member_id: int, _: AnyStaff, db: DB):
    return member_detail(db, load_member(db, member_id))


@router.patch("/members/{member_id}", response_model=crm.MemberDetail)
def update_member(member_id: int, body: crm.MemberUpdate, _: Desk, db: DB):
    m = load_member(db, member_id)
    membership.update_member(db, m, body.model_dump(exclude_unset=True))
    db.commit()
    return member_detail(db, m)


@router.post("/members/{member_id}/cancel", response_model=crm.MemberDetail)
def cancel_member(member_id: int, body: crm.CancelIn, user: Desk, db: DB):
    m = load_member(db, member_id)
    membership.cancel_member(db, m, body.reason, user.id)
    db.commit()
    return member_detail(db, load_member(db, member_id))


@router.post("/members/{member_id}/reactivate", response_model=crm.MemberDetail)
def reactivate_member(member_id: int, user: Desk, db: DB):
    m = load_member(db, member_id)
    membership.reactivate_member(db, m, user.id)
    db.commit()
    return member_detail(db, m)


# ── Subscriptions ──────────────────────────────────────────────────────────


@router.get("/members/{member_id}/subscriptions", response_model=list[crm.SubscriptionOut], tags=["subscriptions"])
def member_subscriptions(member_id: int, _: AnyStaff, db: DB):
    m = load_member(db, member_id)
    return [subscription_out(s) for s in sorted(m.subscriptions, key=lambda s: s.start_date, reverse=True)]


@router.post("/members/{member_id}/subscriptions", response_model=crm.SaleOut, status_code=201, tags=["subscriptions"])
def sell(member_id: int, body: crm.SellIn, user: Desk, db: DB):
    """New plan or renewal. Without `startDate`, a renewal starts the day after the current period ends."""
    m = load_member(db, member_id)
    plan = get_or_404(db, Plan, body.plan_id, "Plan")
    s = membership.sell_subscription(
        db,
        m,
        plan,
        actor_id=user.id,
        start_date=body.start_date,
        discount=body.discount,
        notes=body.notes,
        payment=body.payment.model_dump() if body.payment else None,
    )
    db.commit()
    return crm.SaleOut(subscription=subscription_out(s.subscription), invoice=invoice_out(s.invoice))


@router.post("/subscriptions/{subscription_id}/cancel", response_model=crm.SubscriptionOut, tags=["subscriptions"])
def cancel_subscription(subscription_id: int, body: crm.CancelIn, user: Desk, db: DB):
    s = get_or_404(db, Subscription, subscription_id, "Subscription")
    membership.cancel_subscription(db, s, body.reason, user.id)
    db.commit()
    return subscription_out(s)


@router.get("/subscriptions/expiring", response_model=Page[crm.MemberRow], tags=["subscriptions"])
def expiring(_: AnyStaff, db: DB, days: int = Query(10, ge=0, le=90), page: PageNo = 1, size: PageSize = 50):
    """Renewals due in the next `days` days (not yet renewed, not frozen), soonest first."""
    return query_members(db, filter="expiring", within_days=days, sort="expires", page=page, size=size)


# ── Freezes ────────────────────────────────────────────────────────────────


@router.post("/members/{member_id}/freezes", response_model=crm.MemberDetail, status_code=201, tags=["subscriptions"])
def freeze(member_id: int, body: crm.FreezeIn, user: Desk, db: DB):
    m = load_member(db, member_id)
    membership.freeze_member(db, m, body.from_date, body.to_date, body.reason, user.id)
    db.commit()
    return member_detail(db, load_member(db, member_id))


@router.post("/members/{member_id}/freezes/{freeze_id}/end", response_model=crm.MemberDetail, tags=["subscriptions"])
def end_freeze(member_id: int, freeze_id: int, user: Desk, db: DB):
    m = load_member(db, member_id)
    fz = next((f for f in m.freezes if f.id == freeze_id), None)
    if not fz:
        raise NotFound(f"Freeze {freeze_id} not found for this member")
    membership.end_freeze(db, m, fz, user.id)
    db.commit()
    return member_detail(db, load_member(db, member_id))


# ── Outreach ───────────────────────────────────────────────────────────────


@router.post("/members/nudge", response_model=Count, tags=["reminders"])
def nudge(body: crm.NudgeIn, user: Desk, db: DB):
    """Bulk WhatsApp renewal / win-back links, or trainer check-ins (the Members table buttons)."""
    n = reminders.nudge_members(db, body.member_ids, body.channel, user.id)
    db.commit()
    return Count(count=n)
