import re

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import func, select

from app.models import Plan, StaffUser, Subscription
from app.models.enums import ActivityKind
from app.schemas import crm
from app.security import (
    DB,
    AnyStaff,
    Owner,
    create_token,
    hash_password,
    verify_password,
)
from app.services.common import AppError, Conflict, get_or_404, log
from app.timeutil import today as local_today
from app.timeutil import utcnow

router = APIRouter(tags=["auth & staff"])


@router.post("/auth/login", response_model=crm.TokenOut)
def login(body: crm.LoginIn, db: DB):
    user = db.scalar(select(StaffUser).where(func.lower(StaffUser.email) == body.email.lower()))
    if not user or not user.is_active or not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong email or password")
    user.last_login_at = utcnow()
    db.commit()
    token, expires = create_token(user)
    return crm.TokenOut(access_token=token, expires_in=expires, user=crm.StaffOut.model_validate(user))


@router.get("/auth/me", response_model=crm.StaffOut)
def me(user: AnyStaff):
    return user


@router.post("/auth/password", response_model=crm.StaffOut)
def change_password(body: crm.PasswordChange, user: AnyStaff, db: DB):
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Current password is wrong")
    user.password_hash = hash_password(body.new_password)
    db.commit()
    return user


# ── Staff (owner only) ─────────────────────────────────────────────────────


@router.get("/staff", response_model=list[crm.StaffOut])
def list_staff(_: Owner, db: DB):
    return db.scalars(select(StaffUser).order_by(StaffUser.id)).all()


@router.post("/staff", response_model=crm.StaffOut, status_code=201)
def create_staff(body: crm.StaffCreate, _: Owner, db: DB):
    if db.scalar(select(StaffUser.id).where(func.lower(StaffUser.email) == body.email.lower())):
        raise Conflict(f"{body.email} already has an account")
    u = StaffUser(name=body.name, email=body.email.lower(), password_hash=hash_password(body.password), role=body.role, trainer_id=body.trainer_id)
    db.add(u)
    db.commit()
    return u


@router.patch("/staff/{staff_id}", response_model=crm.StaffOut)
def update_staff(staff_id: int, body: crm.StaffUpdate, owner: Owner, db: DB):
    u = get_or_404(db, StaffUser, staff_id, "Staff user")
    data = body.model_dump(exclude_unset=True)
    if u.id == owner.id and (data.get("is_active") is False or data.get("role", u.role) != u.role):
        raise Conflict("You can't demote or disable your own account")
    if "password" in data:
        u.password_hash = hash_password(data.pop("password"))
    for k, v in data.items():
        setattr(u, k, v)
    db.commit()
    return u


# ── Plans ──────────────────────────────────────────────────────────────────


def _plan_out(p: Plan, members: int, today) -> crm.PlanOut:
    return crm.PlanOut(
        id=p.id,
        code=p.code,
        name=p.name,
        duration_months=p.duration_months,
        price=p.price,
        is_active=p.is_active,
        offer_price=p.offer_price,
        offer_label=p.offer_label,
        offer_until=p.offer_until,
        offer_active=p.offer_active(today),
        effective_price=p.price_on(today),
        active_members=members,
    )


def _members_on_plans(db, today) -> dict[int, int]:
    rows = db.execute(
        select(Subscription.plan_id, func.count(func.distinct(Subscription.member_id)))
        .where(Subscription.cancelled_at.is_(None), Subscription.start_date <= today, Subscription.end_date >= today)
        .group_by(Subscription.plan_id)
    ).all()
    return dict(rows)


def _check_offer(price, offer_price, offer_until, today) -> None:
    if offer_price is not None and offer_price >= price:
        raise AppError("The offer price must be lower than the regular price")
    if offer_until is not None and offer_until < today:
        raise AppError("The offer end date is in the past")


@router.get("/plans", response_model=list[crm.PlanOut], tags=["plans"])
def list_plans(_: AnyStaff, db: DB, include_inactive: bool = False):
    today = local_today()
    q = select(Plan).order_by(Plan.duration_months, Plan.price)
    if not include_inactive:
        q = q.where(Plan.is_active.is_(True))
    counts = _members_on_plans(db, today)
    return [_plan_out(p, counts.get(p.id, 0), today) for p in db.scalars(q)]


@router.post("/plans", response_model=crm.PlanOut, status_code=201, tags=["plans"])
def create_plan(body: crm.PlanIn, user: Owner, db: DB):
    today = local_today()
    data = body.model_dump()
    if not data["code"]:
        stem = re.sub(r"[^a-z0-9]+", "-", body.name.lower()).strip("-")[:30] or "plan"
        code, n = stem, 2
        while db.scalar(select(Plan.id).where(Plan.code == code)):
            code, n = f"{stem}-{n}", n + 1
        data["code"] = code
    elif db.scalar(select(Plan.id).where(Plan.code == data["code"])):
        raise Conflict(f"Plan code {data['code']} already exists")
    _check_offer(body.price, body.offer_price, body.offer_until, today)
    p = Plan(**data, is_active=True)
    db.add(p)
    log(db, ActivityKind.finance, f"Plan {p.name} added at ₹{p.price:,.0f}", user.id)
    db.commit()
    return _plan_out(p, 0, today)


@router.patch("/plans/{plan_id}", response_model=crm.PlanOut, tags=["plans"])
def update_plan(plan_id: int, body: crm.PlanUpdate, user: Owner, db: DB):
    """Price and offer changes apply to new sales only — existing subscriptions keep the price they were sold at."""
    today = local_today()
    p = get_or_404(db, Plan, plan_id, "Plan")
    data = body.model_dump(exclude_unset=True)
    if "offer_price" in data and data["offer_price"] is None:
        data["offer_label"] = None
        data["offer_until"] = None
    for k, v in data.items():
        setattr(p, k, v)
    _check_offer(p.price, p.offer_price, p.offer_until if "offer_until" in data else None, today)
    if "offer_price" in data:
        log(db, ActivityKind.finance, f"Offer on {p.name}: ₹{p.offer_price:,.0f}{f' ({p.offer_label})' if p.offer_label else ''}" if p.offer_price is not None else f"Offer on {p.name} ended", user.id)
    elif "price" in data:
        log(db, ActivityKind.finance, f"{p.name} price set to ₹{p.price:,.0f}", user.id)
    db.commit()
    return _plan_out(p, _members_on_plans(db, today).get(p.id, 0), today)
