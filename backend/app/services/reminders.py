"""The member-messaging outbox: renewal nudges, dues reminders, win-backs, trainer check-ins."""

import logging
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Invoice, Member, Reminder
from app.models.enums import (
    ActivityKind,
    Channel,
    InvoiceStatus,
    ReminderKind,
    ReminderStatus,
)
from app.services.common import log
from app.services.membership import expiring_between
from app.timeutil import today as local_today
from app.timeutil import utcnow

logger = logging.getLogger("aathlytx.reminders")


def _first(name: str) -> str:
    return name.split(" ")[0]


def renewal_text(m: Member, expires: date) -> str:
    today = local_today()
    when = "today" if expires == today else f"on {expires:%d %b}" if expires > today else f"on {expires:%d %b} (lapsed)"
    return f"Hi {_first(m.name)}, your {settings.gym_name} membership ends {when}. Renew at the desk or reply RENEW for a UPI link."


def dues_text(inv: Invoice) -> str:
    return f"Hi {_first(inv.member.name)}, ₹{inv.balance:,.0f} is pending on {inv.invoice_no} ({inv.description}). Reply PAY for a UPI link. — {settings.gym_name}"


def winback_text(m: Member) -> str:
    return f"Hi {_first(m.name)}, we miss you at {settings.gym_name}! Come back this week and we'll add 7 bonus days to your renewal."


def checkin_text(m: Member) -> str:
    return f"Trainer check-in requested for {m.name} ({m.member_code}) — attendance has dropped."


def _queue(db: Session, *, member: Member, kind: ReminderKind, channel: Channel, message: str, invoice_id: int | None = None, dedupe_key: str | None = None) -> bool:
    if dedupe_key and db.scalar(select(Reminder.id).where(Reminder.dedupe_key == dedupe_key)):
        return False
    r = Reminder(member_id=member.id, invoice_id=invoice_id, kind=kind, channel=channel, message=message, dedupe_key=dedupe_key)
    try:
        with db.begin_nested():
            db.add(r)
    except IntegrityError:  # a parallel job got there first
        return False
    return True


def nudge_members(db: Session, member_ids: list[int], channel: Channel, actor_id: int | None) -> int:
    """Manual bulk action from the Members table."""
    from app.services.membership import member_expires

    n = 0
    for m in db.scalars(select(Member).where(Member.id.in_(member_ids))):
        if channel == Channel.trainer:
            _queue(db, member=m, kind=ReminderKind.trainer_checkin, channel=channel, message=checkin_text(m))
        else:
            exp = member_expires(m)
            if exp and exp < local_today() - timedelta(days=settings.winback_after_days):
                _queue(db, member=m, kind=ReminderKind.winback, channel=channel, message=winback_text(m))
            else:
                _queue(db, member=m, kind=ReminderKind.renewal, channel=channel, message=renewal_text(m, exp or local_today()))
        n += 1
    text = f"Renewal links queued for {n} members on {channel.value}" if channel != Channel.trainer else f"{n} at-risk members assigned to trainers for a check-in"
    log(db, ActivityKind.member, text, actor_id)
    return n


def remind_invoices(db: Session, invoice_ids: list[int], channel: Channel, actor_id: int | None) -> int:
    n = 0
    for inv in db.scalars(select(Invoice).where(Invoice.id.in_(invoice_ids), Invoice.status == InvoiceStatus.open)):
        _queue(db, member=inv.member, kind=ReminderKind.dues, channel=channel, message=dues_text(inv), invoice_id=inv.id)
        n += 1
    log(db, ActivityKind.finance, f"Payment reminders queued for {n} members", actor_id)
    return n


def queue_scheduled(db: Session) -> dict[str, int]:
    """Daily: renewal nudges at T-7/T-3/T-0, win-back after lapse, dues every few days. Idempotent."""
    today = local_today()
    out = {"renewal": 0, "winback": 0, "dues": 0}
    for days in settings.renewal_reminder_days:
        d = today + timedelta(days=days)
        for m, expires in expiring_between(db, d, d):
            if _queue(db, member=m, kind=ReminderKind.renewal, channel=Channel.whatsapp, message=renewal_text(m, expires), dedupe_key=f"renewal:{m.id}:{expires}:{days}"):
                out["renewal"] += 1
    lapsed = today - timedelta(days=settings.winback_after_days)
    for m, expires in expiring_between(db, lapsed, lapsed):
        if _queue(db, member=m, kind=ReminderKind.winback, channel=Channel.whatsapp, message=winback_text(m), dedupe_key=f"winback:{m.id}:{expires}"):
            out["winback"] += 1
    every = max(1, settings.dues_reminder_every_days)
    for inv in db.scalars(select(Invoice).where(Invoice.status == InvoiceStatus.open, Invoice.due_on < today)):
        bucket = (today - inv.due_on).days // every
        if _queue(db, member=inv.member, kind=ReminderKind.dues, channel=Channel.whatsapp, message=dues_text(inv), invoice_id=inv.id, dedupe_key=f"dues:{inv.id}:{bucket}"):
            out["dues"] += 1
    return out


def send_queued(db: Session, limit: int = 500) -> int:
    """Drain the outbox through the configured sender."""
    if settings.reminder_sender == "none":
        return 0
    sent = 0
    for r in db.scalars(select(Reminder).where(Reminder.status == ReminderStatus.queued).order_by(Reminder.id).limit(limit)):
        if settings.reminder_sender == "log":
            logger.info("[%s → member %s] %s", r.channel.value, r.member_id, r.message)
            r.status = ReminderStatus.sent
            r.sent_at = utcnow()
            sent += 1
    return sent
