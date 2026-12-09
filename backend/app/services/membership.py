"""Members, subscriptions, freezes — and the single definition of membership status."""

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import case, exists, func, literal, or_, select, update
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Freeze, Invoice, Member, Plan, Subscription, Trainer
from app.models.enums import (
    AccountStatus,
    ActivityKind,
    InvoiceStatus,
    MembershipStatus,
    PayMethod,
    TxCategory,
)
from app.services import billing
from app.services.common import AppError, Conflict, NotFound, log, money, temp_code
from app.timeutil import add_months, utcnow
from app.timeutil import today as local_today

# ── Status (the one place it is defined) ────────────────────────────────────


def status_for(expires: date | None, frozen: bool, today: date) -> MembershipStatus:
    if frozen:
        return MembershipStatus.frozen
    if expires is None:
        return MembershipStatus.none
    if expires < today:
        return MembershipStatus.expired
    if expires <= today + timedelta(days=settings.expiring_days):
        return MembershipStatus.expiring
    return MembershipStatus.active


def frozen_clause(today: date):
    return exists().where(Freeze.member_id == Member.id, Freeze.from_date <= today, Freeze.to_date >= today)


def status_expr(today: date):
    """SQL CASE mirroring `status_for`, on the indexed members.expires_on cache."""
    expires_col = Member.expires_on
    return case(
        (frozen_clause(today), literal(MembershipStatus.frozen.value)),
        (expires_col.is_(None), literal(MembershipStatus.none.value)),
        (expires_col < today, literal(MembershipStatus.expired.value)),
        (expires_col <= today + timedelta(days=settings.expiring_days), literal(MembershipStatus.expiring.value)),
        else_=literal(MembershipStatus.active.value),
    )


def sync_expiry(member: Member) -> None:
    """Refresh the members.expires_on cache after any subscription change."""
    member.expires_on = member_expires(member)


def refresh_member_cache(db: Session) -> None:
    """Re-derive expires_on / last_visit_at for everyone from the source tables (nightly safety net)."""
    from app.models import AttendanceEvent

    db.flush()  # sessions don't autoflush — pending changes must reach the DB before the UPDATE reads it
    db.execute(
        update(Member).values(
            expires_on=select(func.max(Subscription.end_date))
            .where(Subscription.member_id == Member.id, Subscription.cancelled_at.is_(None))
            .scalar_subquery(),
            last_visit_at=select(func.max(AttendanceEvent.ts))
            .where(AttendanceEvent.member_id == Member.id, AttendanceEvent.verified.is_(True))
            .scalar_subquery(),
        )
    )


def live_subscriptions(member: Member) -> list[Subscription]:
    return [s for s in member.subscriptions if s.cancelled_at is None]


def member_expires(member: Member) -> date | None:
    subs = live_subscriptions(member)
    return max((s.end_date for s in subs), default=None)


def current_subscription(member: Member, on: date | None = None) -> Subscription | None:
    """The subscription covering `on`; else the most recent one."""
    on = on or local_today()
    subs = live_subscriptions(member)
    for s in subs:
        if s.start_date <= on <= s.end_date:
            return s
    return max(subs, key=lambda s: s.end_date, default=None)


def active_freeze(member: Member, on: date | None = None) -> Freeze | None:
    on = on or local_today()
    return next((f for f in member.freezes if f.from_date <= on <= f.to_date), None)


def member_status(member: Member, on: date | None = None) -> MembershipStatus:
    on = on or local_today()
    return status_for(member_expires(member), active_freeze(member, on) is not None, on)


@dataclass
class Entitlement:
    allowed: bool
    reason: str | None = None


def entitlement_at_gate(db: Session, member: Member, on: date) -> Entitlement:
    """Same answer as `entitlement`, but with two indexed lookups instead of loading all history."""
    if member.account_status == AccountStatus.cancelled:
        return Entitlement(False, "Membership cancelled — gate held")
    if db.scalar(select(Freeze.id).where(Freeze.member_id == member.id, Freeze.from_date <= on, Freeze.to_date >= on).limit(1)):
        return Entitlement(False, "Membership frozen")
    live = (Subscription.member_id == member.id) & Subscription.cancelled_at.is_(None)
    if db.scalar(select(Subscription.id).where(live, Subscription.start_date <= on, Subscription.end_date >= on).limit(1)):
        return Entitlement(True)
    if member.expires_on is None:
        return Entitlement(False, "No membership — gate held")
    nxt = db.scalar(select(func.min(Subscription.start_date)).where(live, Subscription.start_date > on))
    if nxt:
        return Entitlement(False, f"Membership starts {nxt:%d %b} — gate held")
    return Entitlement(False, "Membership expired — gate held")


def entitlement(member: Member, on: date) -> Entitlement:
    """May this member pass the gate on `on`? (member with subscriptions/freezes loaded)"""
    if member.account_status == AccountStatus.cancelled:
        return Entitlement(False, "Membership cancelled — gate held")
    if active_freeze(member, on):
        return Entitlement(False, "Membership frozen")
    if any(s.start_date <= on <= s.end_date for s in live_subscriptions(member)):
        return Entitlement(True)
    st = status_for(member_expires(member), False, on)
    if st == MembershipStatus.none:
        return Entitlement(False, "No membership — gate held")
    upcoming = [s for s in live_subscriptions(member) if s.start_date > on]
    if upcoming:
        return Entitlement(False, f"Membership starts {min(s.start_date for s in upcoming):%d %b} — gate held")
    return Entitlement(False, "Membership expired — gate held")


# ── Members ────────────────────────────────────────────────────────────────


def biometric_taken(db: Session, pin: str, *, exclude_member: int | None = None) -> bool:
    q = select(Member.id).where(Member.biometric_id == pin)
    if exclude_member:
        q = q.where(Member.id != exclude_member)
    return bool(db.scalar(q.limit(1)) or db.scalar(select(Trainer.id).where(Trainer.biometric_id == pin).limit(1)))


def create_member(db: Session, data: dict, actor_id: int | None) -> Member:
    if db.scalar(select(Member.id).where(Member.phone == data["phone"])):
        raise Conflict(f"A member with phone {data['phone']} already exists")
    pin = data.pop("biometric_id", None)
    if data.get("trainer_id") and not db.get(Trainer, data["trainer_id"]):
        raise NotFound(f"Trainer {data['trainer_id']} not found")
    m = Member(**data, member_code=temp_code(), biometric_id=pin or temp_code(), joined_on=data.get("joined_on") or local_today())
    db.add(m)
    db.flush()
    m.member_code = f"M{1000 + m.id}"
    if not pin:
        pin = str(1000 + m.id)
    if biometric_taken(db, pin, exclude_member=m.id):
        raise Conflict(f"Biometric ID {pin} is already enrolled to someone else")
    m.biometric_id = pin
    log(db, ActivityKind.member, f"{m.name} joined ({m.member_code})", actor_id)
    return m


def update_member(db: Session, m: Member, data: dict) -> Member:
    if "phone" in data and data["phone"] != m.phone:
        if db.scalar(select(Member.id).where(Member.phone == data["phone"], Member.id != m.id)):
            raise Conflict(f"A member with phone {data['phone']} already exists")
    if "biometric_id" in data and data["biometric_id"] != m.biometric_id:
        if biometric_taken(db, data["biometric_id"], exclude_member=m.id):
            raise Conflict(f"Biometric ID {data['biometric_id']} is already enrolled to someone else")
    if data.get("trainer_id") and not db.get(Trainer, data["trainer_id"]):
        raise NotFound(f"Trainer {data['trainer_id']} not found")
    for k, v in data.items():
        setattr(m, k, v)
    return m


def cancel_member(db: Session, m: Member, reason: str | None, actor_id: int | None) -> None:
    """Close the account: cancels current and upcoming subscriptions (their unpaid invoices are voided)."""
    today = local_today()
    for s in live_subscriptions(m):
        if s.end_date >= today:
            cancel_subscription(db, s, reason or "Member cancelled", actor_id, log_it=False)
    m.account_status = AccountStatus.cancelled
    log(db, ActivityKind.member, f"{m.name}'s membership was cancelled", actor_id)


def reactivate_member(db: Session, m: Member, actor_id: int | None) -> None:
    m.account_status = AccountStatus.active
    log(db, ActivityKind.member, f"{m.name}'s account was reactivated", actor_id)


# ── Subscriptions ──────────────────────────────────────────────────────────


def period_end(start: date, months: int) -> date:
    return add_months(start, months) - timedelta(days=1)


@dataclass
class Sale:
    subscription: Subscription
    invoice: Invoice


def sell_subscription(
    db: Session,
    member: Member,
    plan: Plan,
    *,
    actor_id: int | None,
    start_date: date | None = None,
    discount: Decimal = Decimal("0"),
    notes: str | None = None,
    payment: dict | None = None,
) -> Sale:
    """New join or renewal. Renewals start the day after the current period ends."""
    if member.account_status == AccountStatus.cancelled:
        raise Conflict("This account is cancelled — reactivate it before selling a plan")
    if not plan.is_active:
        raise Conflict(f"Plan {plan.name} is no longer on sale")
    today = local_today()
    current_end = member_expires(member)
    default_start = max(today, current_end + timedelta(days=1)) if current_end else today
    start = start_date or default_start
    if start < today - timedelta(days=31):
        raise AppError("Start date can be back-dated by at most 31 days")
    end = period_end(start, plan.duration_months)
    clash = next((s for s in live_subscriptions(member) if s.start_date <= end and start <= s.end_date), None)
    if clash:
        raise Conflict(
            f"Overlaps the {clash.plan.name} period {clash.start_date:%d %b %Y} → {clash.end_date:%d %b %Y}. "
            f"Start on or after {current_end + timedelta(days=1):%d %b %Y}."
        )
    discount = money(discount)
    sale_price = plan.price_on(today)
    if discount < 0 or discount > sale_price:
        raise AppError("Discount must be between 0 and the plan price")
    if plan.offer_active(today):
        # keep the regular price on record; the offer is a discount with its name in the notes
        discount = money(plan.price - sale_price + discount)
        label = plan.offer_label or "Offer"
        notes = f"{label} — {notes}" if notes else label
    previous = max(live_subscriptions(member), key=lambda s: s.end_date, default=None)
    sub = Subscription(
        member=member,
        plan=plan,
        start_date=start,
        end_date=end,
        price=plan.price,
        discount=discount,
        renewed_from_id=previous.id if previous else None,
        notes=notes,
        created_by_id=actor_id,
    )
    db.add(sub)
    sync_expiry(member)
    db.flush()
    is_renewal = previous is not None
    due_on = start if start > today else today + timedelta(days=settings.invoice_due_days)
    inv = billing.create_invoice(
        db,
        member=member,
        subscription_id=sub.id,
        description=f"{plan.name} {'renewal' if is_renewal else 'membership'}",
        amount=plan.price - discount,
        category=TxCategory.memberships,
        due_on=due_on,
    )
    log(
        db,
        ActivityKind.member,
        f"{member.name} {'renewed' if is_renewal else 'bought'} {plan.name} · {sub.start_date:%d %b} → {sub.end_date:%d %b %Y}",
        actor_id,
    )
    if payment and inv.amount > 0:
        billing.record_payment(
            db,
            inv,
            amount=money(payment.get("amount") or inv.amount),
            method=PayMethod(payment.get("method", "UPI")),
            reference=payment.get("reference"),
            actor_id=actor_id,
        )
    elif inv.amount == 0:
        inv.status = InvoiceStatus.paid
        inv.paid_at = utcnow()
    return Sale(sub, inv)


def cancel_subscription(db: Session, sub: Subscription, reason: str | None, actor_id: int | None, *, log_it: bool = True) -> None:
    if sub.cancelled_at:
        raise Conflict("Subscription is already cancelled")
    sub.cancelled_at = utcnow()
    sub.cancel_reason = reason
    sync_expiry(sub.member)
    for inv in db.scalars(select(Invoice).where(Invoice.subscription_id == sub.id, Invoice.status == InvoiceStatus.open)):
        if inv.amount_paid == 0:
            billing.void_invoice(db, inv, actor_id, log_it=False)
    if log_it:
        log(db, ActivityKind.member, f"{sub.member.name}'s {sub.plan.name} plan was cancelled", actor_id)


# ── Freezes ────────────────────────────────────────────────────────────────


def _shift_from(member: Member, anchor: Subscription, days: int) -> None:
    """Push `anchor`'s end and every later subscription by `days` (negative pulls back)."""
    later = [s for s in live_subscriptions(member) if s.start_date > anchor.end_date]
    anchor.end_date += timedelta(days=days)
    anchor.frozen_days += days
    for s in later:
        s.start_date += timedelta(days=days)
        s.end_date += timedelta(days=days)
    sync_expiry(member)


def freeze_member(db: Session, member: Member, from_date: date, to_date: date, reason: str | None, actor_id: int | None) -> Freeze:
    if to_date < from_date:
        raise AppError("Freeze must end on or after it starts")
    if from_date < local_today():
        raise AppError("A freeze can't start in the past")
    sub = next((s for s in live_subscriptions(member) if s.start_date <= from_date <= s.end_date), None)
    if not sub:
        raise Conflict(f"No active membership on {from_date:%d %b %Y} to freeze")
    if any(f.from_date <= to_date and from_date <= f.to_date for f in member.freezes):
        raise Conflict("Overlaps an existing freeze")
    fz = Freeze(member=member, subscription_id=sub.id, from_date=from_date, to_date=to_date, reason=reason, created_by_id=actor_id)
    db.add(fz)
    _shift_from(member, sub, fz.days)
    log(db, ActivityKind.member, f"{member.name} frozen {from_date:%d %b} → {to_date:%d %b} ({fz.days} days added)", actor_id)
    return fz


def end_freeze(db: Session, member: Member, fz: Freeze, actor_id: int | None) -> None:
    """Resume today. Unused freeze days are taken back off the membership."""
    today = local_today()
    if fz.to_date < today:
        raise Conflict("This freeze has already ended")
    sub = db.get(Subscription, fz.subscription_id)
    if today <= fz.from_date:
        unused = fz.days
        member.freezes.remove(fz)
        db.delete(fz)
    else:
        unused = (fz.to_date - (today - timedelta(days=1))).days
        fz.to_date = today - timedelta(days=1)
    if sub and unused:
        _shift_from(member, sub, -unused)
    log(db, ActivityKind.member, f"{member.name}'s freeze ended early", actor_id)


# ── Listing ────────────────────────────────────────────────────────────────

MEMBER_FILTERS = {"all", "inside", "risk", "expiring", "expired", "frozen", "active", "none", "dues"}


def search_clause(q: str):
    like = f"%{q.strip()}%"
    return or_(Member.name.ilike(like), Member.phone.ilike(like), Member.member_code.ilike(like), Member.biometric_id == q.strip())


def count_by_status(db: Session, today: date) -> dict[str, int]:
    # GROUP BY an inner column, not the CASE itself — safe under MySQL's ONLY_FULL_GROUP_BY
    inner = select(status_expr(today).label("st")).select_from(Member).subquery()
    rows = db.execute(select(inner.c.st, func.count()).group_by(inner.c.st)).all()
    out = {s.value: 0 for s in MembershipStatus}
    out.update({k: v for k, v in rows})
    return out


def expiring_between(db: Session, start: date, end: date):
    """Members whose coverage ends within [start, end], not renewed, not frozen, account active."""
    return db.execute(
        select(Member, Member.expires_on)
        .where(
            Member.expires_on >= start,
            Member.expires_on <= end,
            Member.account_status == AccountStatus.active,
            ~frozen_clause(local_today()),
        )
        .order_by(Member.expires_on, Member.id)
    ).all()
