"""Notifications: derived from the data, stored once, read once.

`sync` looks at what needs the desk today and inserts one row per situation
(keyed, so re-running is harmless). Rows for situations that have since been
handled — a machine serviced, a plan renewed, an invoice paid — are marked read
on their own so the bell only shows what still needs doing.
"""

from datetime import date, timedelta

from sqlalchemy import select, update
from sqlalchemy.orm import Session, joinedload

from app.models import Equipment, Invoice, Member, Notification, Plan
from app.models.enums import AccountStatus, InvoiceStatus
from app.timeutil import today as local_today
from app.timeutil import utcnow

SERVICE_WINDOW = 7  # days ahead a machine's service shows up
RENEWAL_WINDOW = 3  # days before a plan ends
OFFER_WINDOW = 3  # days before an offer ends
KINDS = ("service", "renewal", "dues", "offer")


def _when(d: date, today: date) -> str:
    n = (d - today).days
    if n < 0:
        return f"{-n} day{'s' if n < -1 else ''} overdue"
    return "today" if n == 0 else "tomorrow" if n == 1 else f"in {n} days"


def _inr(v) -> str:
    return f"₹{v:,.0f}"


def current(db: Session, today: date) -> list[dict]:
    out: list[dict] = []
    for e in db.scalars(
        select(Equipment).where(Equipment.next_service_on.is_not(None), Equipment.next_service_on <= today + timedelta(days=SERVICE_WINDOW)).order_by(Equipment.next_service_on)
    ):
        late = e.next_service_on < today
        out.append(
            dict(
                key=f"service:{e.id}:{e.next_service_on.isoformat()}",
                kind="service",
                title=f"{e.name} {'is overdue for service' if late else 'service due ' + _when(e.next_service_on, today)}",
                body=f"Next service was set for {e.next_service_on:%d %b %Y}" + (f" ({_when(e.next_service_on, today)})" if late else ""),
                href=f"/equipment?service={e.id}",
            )
        )
    for m in db.scalars(
        select(Member)
        .where(Member.account_status == AccountStatus.active, Member.expires_on.is_not(None), Member.expires_on >= today, Member.expires_on <= today + timedelta(days=RENEWAL_WINDOW))
        .order_by(Member.expires_on, Member.name)
    ):
        out.append(
            dict(
                key=f"renewal:{m.id}:{m.expires_on.isoformat()}",
                kind="renewal",
                title=f"{m.name}'s plan ends {_when(m.expires_on, today)}",
                body=f"{m.member_code} · {m.phone} · ends {m.expires_on:%d %b %Y}",
                href=f"/members/{m.id}",
            )
        )
    for i in db.scalars(
        select(Invoice).options(joinedload(Invoice.member)).where(Invoice.status == InvoiceStatus.open, Invoice.due_on < today).order_by(Invoice.due_on)
    ):
        out.append(
            dict(
                key=f"dues:{i.id}",
                kind="dues",
                title=f"{i.member.name} owes {_inr(i.amount - i.amount_paid)}",
                body=f"{i.invoice_no} · {i.description} · due {i.due_on:%d %b %Y}",
                href=f"/members/{i.member_id}",
            )
        )
    for p in db.scalars(
        select(Plan).where(Plan.is_active.is_(True), Plan.offer_price.is_not(None), Plan.offer_until.is_not(None), Plan.offer_until >= today, Plan.offer_until <= today + timedelta(days=OFFER_WINDOW))
    ):
        out.append(
            dict(
                key=f"offer:{p.id}:{p.offer_until.isoformat()}",
                kind="offer",
                title=f"{p.offer_label or 'Offer'} on {p.name} ends {_when(p.offer_until, today)}",
                body=f"{_inr(p.offer_price)} instead of {_inr(p.price)}. The regular price returns after {p.offer_until:%d %b}.",
                href="/plans",
            )
        )
    return out


def sync(db: Session, today: date | None = None) -> dict:
    """Insert new notifications and retire handled ones. Cheap enough to run on every bell load."""
    today = today or local_today()
    now = utcnow()
    live = current(db, today)
    keys = [n["key"] for n in live]
    have = set(db.scalars(select(Notification.key).where(Notification.key.in_(keys)))) if keys else set()
    added = 0
    for n in live:
        if n["key"] not in have:
            db.add(Notification(**n, created_at=now))
            added += 1
    # handled since: still unread, no longer true
    stale = update(Notification).where(Notification.read_at.is_(None), Notification.kind.in_(KINDS)).values(read_at=now)
    if keys:
        stale = stale.where(Notification.key.not_in(keys))
    retired = db.execute(stale).rowcount or 0
    db.flush()
    return {"added": added, "retired": retired}
