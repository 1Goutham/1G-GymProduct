"""Invoices, payments and the ledger. Every rupee in or out lands in `transactions`."""

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Invoice, Member, Payment, Transaction
from app.models.enums import ActivityKind, InvoiceStatus, PayMethod, TxCategory, TxKind
from app.services.common import AppError, Conflict, log, money, temp_code
from app.timeutil import today as local_today
from app.timeutil import utcnow


def gst_part(amount: Decimal) -> Decimal:
    """GST contained in a GST-inclusive amount."""
    r = Decimal(str(settings.gst_rate))
    return money(amount * r / (1 + r))


def invoice_status(inv: Invoice, today: date | None = None) -> str:
    """paid | void | due | overdue — the frontend's vocabulary."""
    if inv.status != InvoiceStatus.open:
        return inv.status.value
    return "overdue" if inv.due_on < (today or local_today()) else "due"


def create_invoice(
    db: Session,
    *,
    member: Member,
    description: str,
    amount: Decimal,
    category: TxCategory,
    due_on: date,
    subscription_id: int | None = None,
    issued_on: date | None = None,
) -> Invoice:
    amount = money(amount)
    if amount < 0:
        raise AppError("Invoice amount can't be negative")
    inv = Invoice(
        invoice_no=temp_code(),
        member=member,
        subscription_id=subscription_id,
        description=description,
        category=category,
        amount=amount,
        gst_amount=gst_part(amount),
        issued_on=issued_on or local_today(),
        due_on=due_on,
    )
    db.add(inv)
    db.flush()
    inv.invoice_no = f"INV-{5200 + inv.id}"
    return inv


def record_payment(
    db: Session,
    inv: Invoice,
    *,
    amount: Decimal,
    method: PayMethod,
    reference: str | None,
    actor_id: int | None,
    paid_at: datetime | None = None,
) -> Payment:
    if inv.status == InvoiceStatus.void:
        raise Conflict(f"{inv.invoice_no} is void")
    if inv.status == InvoiceStatus.paid:
        raise Conflict(f"{inv.invoice_no} is already paid")
    amount = money(amount)
    if amount <= 0:
        raise AppError("Payment amount must be positive")
    if amount > inv.balance:
        raise AppError(f"Payment of ₹{amount} exceeds the balance of ₹{inv.balance}")
    ts = paid_at or utcnow()
    pay = Payment(invoice=inv, member_id=inv.member_id, amount=amount, method=method, reference=reference, paid_at=ts, received_by_id=actor_id)
    db.add(pay)
    inv.amount_paid = money(inv.amount_paid + amount)
    if inv.amount_paid >= inv.amount:
        inv.status = InvoiceStatus.paid
        inv.paid_at = ts
    db.flush()
    db.add(
        Transaction(
            ts=ts,
            kind=TxKind.in_,
            category=inv.category,
            label=f"{inv.description} — {inv.member.name}",
            amount=amount,
            method=method,
            payment_id=pay.id,
            ref_type="invoice",
            ref_id=inv.id,
            created_by_id=actor_id,
        )
    )
    part = "" if inv.status == InvoiceStatus.paid else f" (part, ₹{inv.balance} left)"
    log(db, ActivityKind.finance, f"{inv.invoice_no} paid{part} — {inv.member.name} · {method.value}", actor_id)
    return pay


def void_invoice(db: Session, inv: Invoice, actor_id: int | None, *, log_it: bool = True) -> None:
    if inv.status != InvoiceStatus.open:
        raise Conflict(f"Only open invoices can be voided ({inv.invoice_no} is {inv.status.value})")
    if inv.amount_paid > 0:
        raise Conflict(f"{inv.invoice_no} has payments against it — refund them first")
    inv.status = InvoiceStatus.void
    inv.voided_at = utcnow()
    if log_it:
        log(db, ActivityKind.finance, f"{inv.invoice_no} voided", actor_id)


def record_expense(
    db: Session,
    *,
    category: TxCategory,
    label: str,
    amount: Decimal,
    method: PayMethod,
    actor_id: int | None,
    ts: datetime | None = None,
    ref_type: str | None = None,
    ref_id: int | None = None,
) -> Transaction:
    tx = Transaction(
        ts=ts or utcnow(),
        kind=TxKind.out,
        category=category,
        label=label,
        amount=money(amount),
        method=method,
        ref_type=ref_type,
        ref_id=ref_id,
        created_by_id=actor_id,
    )
    db.add(tx)
    return tx


def balances_subquery():
    """member_id → total outstanding on open invoices."""
    return (
        select(Invoice.member_id, func.sum(Invoice.amount - Invoice.amount_paid).label("balance"))
        .where(Invoice.status == InvoiceStatus.open)
        .group_by(Invoice.member_id)
        .subquery("bal")
    )
