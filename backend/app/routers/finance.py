from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Query
from sqlalchemy import select
from sqlalchemy.orm import joinedload

from app.models import Invoice, Member, Reminder, Transaction
from app.models.enums import (
    EXPENSE_CATEGORIES,
    InvoiceStatus,
    PayMethod,
    ReminderStatus,
    TxCategory,
    TxKind,
)
from app.pagination import Cursor, PageNo, PageSize, keyset, paginate
from app.schemas import crm, ops
from app.schemas.base import Count, CursorPage, Page
from app.security import DB, AnyStaff, Desk, Manager
from app.serializers import invoice_out
from app.services import billing, insights, reminders
from app.services.common import AppError, get_or_404
from app.timeutil import local_day_bounds, local_to_utc, parse_any, to_local
from app.timeutil import today as local_today

router = APIRouter()

InvoiceFilter = Literal["open", "due", "overdue", "paid", "void", "all"]


# ── Invoices & payments ────────────────────────────────────────────────────


@router.get("/invoices", response_model=Page[crm.InvoiceOut], tags=["billing"])
def list_invoices(
    _: AnyStaff,
    db: DB,
    status: InvoiceFilter = "open",
    member_id: int | None = None,
    q: str | None = Query(None, max_length=80),
    page: PageNo = 1,
    size: PageSize = 50,
):
    """`open` = due + overdue (the Dues & collections table), oldest due first."""
    today = local_today()
    conds = []
    if status in ("open", "due", "overdue"):
        conds.append(Invoice.status == InvoiceStatus.open)
        if status == "due":
            conds.append(Invoice.due_on >= today)
        if status == "overdue":
            conds.append(Invoice.due_on < today)
    elif status != "all":
        conds.append(Invoice.status == InvoiceStatus(status))
    if member_id:
        conds.append(Invoice.member_id == member_id)
    if q:
        like = f"%{q.strip()}%"
        conds.append(Invoice.invoice_no.ilike(like) | Invoice.member_id.in_(select(Member.id).where(Member.name.ilike(like) | Member.phone.ilike(like))))
    order = [Invoice.due_on, Invoice.id] if status in ("open", "due", "overdue") else [Invoice.issued_on.desc(), Invoice.id.desc()]
    rows, total = paginate(db, select(Invoice).options(joinedload(Invoice.member)).where(*conds).order_by(*order), page, size)
    return Page(items=[invoice_out(i, today) for i in rows], total=total, page=page, size=size)


@router.post("/invoices", response_model=crm.InvoiceOut, status_code=201, tags=["billing"])
def create_invoice(body: crm.InvoiceCreate, user: Desk, db: DB):
    """Charge a member for something other than a plan: PT package, merchandise, locker…"""
    m = get_or_404(db, Member, body.member_id, "Member")
    inv = billing.create_invoice(db, member=m, description=body.description, amount=body.amount, category=body.category, due_on=body.due_on or local_today())
    if body.payment:
        billing.record_payment(db, inv, amount=body.payment.amount or inv.amount, method=body.payment.method, reference=body.payment.reference, actor_id=user.id)
    db.commit()
    return invoice_out(inv)


@router.get("/invoices/{invoice_id}", response_model=crm.InvoiceOut, tags=["billing"])
def get_invoice(invoice_id: int, _: AnyStaff, db: DB):
    return invoice_out(get_or_404(db, Invoice, invoice_id, "Invoice"))


@router.get("/invoices/{invoice_id}/payments", response_model=list[crm.PaymentOut], tags=["billing"])
def invoice_payments(invoice_id: int, _: AnyStaff, db: DB):
    return get_or_404(db, Invoice, invoice_id, "Invoice").payments


@router.post("/invoices/{invoice_id}/payments", response_model=crm.InvoiceOut, status_code=201, tags=["billing"])
def pay_invoice(invoice_id: int, body: crm.PaymentIn, user: Desk, db: DB):
    """Record a payment. Omit `amount` to settle the balance in full ("Mark paid")."""
    inv = get_or_404(db, Invoice, invoice_id, "Invoice")
    billing.record_payment(db, inv, amount=body.amount or inv.balance, method=body.method, reference=body.reference, actor_id=user.id)
    db.commit()
    return invoice_out(inv)


@router.post("/invoices/{invoice_id}/void", response_model=crm.InvoiceOut, tags=["billing"])
def void_invoice(invoice_id: int, user: Manager, db: DB):
    inv = get_or_404(db, Invoice, invoice_id, "Invoice")
    billing.void_invoice(db, inv, user.id)
    db.commit()
    return invoice_out(inv)


@router.post("/invoices/remind", response_model=Count, tags=["reminders"])
def remind(body: crm.RemindInvoicesIn, user: Desk, db: DB):
    """"Remind all" on the dues table — queues a WhatsApp payment reminder per open invoice."""
    n = reminders.remind_invoices(db, body.invoice_ids, body.channel, user.id)
    db.commit()
    return Count(count=n)


@router.get("/reminders", response_model=CursorPage[crm.ReminderOut], tags=["reminders"])
def list_reminders(
    _: AnyStaff,
    db: DB,
    status: ReminderStatus | None = None,
    member_id: int | None = None,
    cursor: Cursor = None,
    size: PageSize = 50,
):
    """The message outbox, newest first (keyset-paged: it only ever grows)."""
    q = select(Reminder)
    if status:
        q = q.where(Reminder.status == status)
    if member_id:
        q = q.where(Reminder.member_id == member_id)
    rows, nxt = keyset(db, q, Reminder.created_at, Reminder.id, cursor, size)
    return CursorPage(items=rows, next_cursor=nxt, size=size)


# ── Finance ────────────────────────────────────────────────────────────────


@router.get("/finance/summary", tags=["finance"])
def finance_summary(_: Manager, db: DB) -> dict:
    """Month-to-date, pacing, P&L vs last month, TTM, MRR/ARPU, dues, GST estimate."""
    return insights.finance_summary(db)


@router.get("/finance/monthly", tags=["finance"])
def finance_monthly(_: Manager, db: DB, months: int = Query(12, ge=1, le=36)) -> list[dict]:
    """Revenue and expenses by category per month — the shape of the frontend's FinanceMonth."""
    return insights.monthly(db, months)


@router.get("/finance/range", tags=["finance"])
def finance_range(_: Manager, db: DB, start: date, end: date) -> dict:
    """Money in and out for any span of local days: totals, a breakdown by category,
    a time series (by day up to 45 days, by week up to 120, else by month) and the
    same-length period before it for comparison."""
    if start > end:
        raise AppError("The start date is after the end date")
    if (end - start).days > 366 * 3:
        raise AppError("Pick a range of three years or less")
    span = (end - start).days + 1
    prev_start, prev_end = start - timedelta(days=span), start - timedelta(days=1)

    rows = db.execute(
        select(Transaction.ts, Transaction.kind, Transaction.category, Transaction.amount).where(
            Transaction.ts >= local_day_bounds(prev_start)[0], Transaction.ts < local_day_bounds(end)[1]
        )
    ).all()

    bucket = "day" if span <= 45 else "week" if span <= 120 else "month"

    def key(d: date) -> date:
        if bucket == "day":
            return d
        if bucket == "week":
            return start + timedelta(days=((d - start).days // 7) * 7)
        return d.replace(day=1)

    # every bucket in the range, so empty days still show as zero
    series: dict[date, dict] = {}
    d = start
    while d <= end:
        k = key(d)
        series.setdefault(k, {"in": Decimal(0), "out": Decimal(0)})
        d += timedelta(days=1)

    by_cat = {"in": defaultdict(Decimal), "out": defaultdict(Decimal)}
    prev = {"in": Decimal(0), "out": Decimal(0)}
    count = 0
    for ts, kind, cat, amount in rows:
        day = to_local(ts).date()
        k = "in" if kind == TxKind.in_ else "out"
        if day < start:
            prev[k] += amount
            continue
        count += 1
        by_cat[k][cat.value] += amount
        series[key(day)][k] += amount

    def bucket_end(k: date) -> date:
        if bucket == "day":
            return k
        if bucket == "week":
            return min(end, k + timedelta(days=6))
        nxt = (k.replace(day=28) + timedelta(days=4)).replace(day=1)
        return min(end, nxt - timedelta(days=1))

    total_in, total_out = sum(by_cat["in"].values(), Decimal(0)), sum(by_cat["out"].values(), Decimal(0))
    return {
        "start": start,
        "end": end,
        "bucket": bucket,
        "totals": {"in": total_in, "out": total_out, "profit": total_in - total_out, "count": count},
        "previous": {"start": prev_start, "end": prev_end, "in": prev["in"], "out": prev["out"], "profit": prev["in"] - prev["out"]},
        "byCategory": {"in": dict(by_cat["in"]), "out": dict(by_cat["out"])},
        "series": [{"start": k, "end": bucket_end(k), "in": v["in"], "out": v["out"]} for k, v in sorted(series.items())],
    }


@router.get("/transactions", response_model=CursorPage[ops.TransactionOut], tags=["finance"])
def list_transactions(
    _: Manager,
    db: DB,
    kind: TxKind | None = None,
    category: TxCategory | None = None,
    days: int | None = Query(None, ge=1, le=3650),
    start: date | None = Query(None, description="first local day (inclusive)"),
    end: date | None = Query(None, description="last local day (inclusive)"),
    cursor: Cursor = None,
    size: PageSize = 50,
):
    """The ledger, newest first (keyset-paged)."""
    if start and end and start > end:
        raise AppError("The start date is after the end date")
    q = select(Transaction)
    if kind:
        q = q.where(Transaction.kind == kind)
    if category:
        q = q.where(Transaction.category == category)
    if days:
        q = q.where(Transaction.ts >= local_to_utc(local_today() - timedelta(days=days), 0))
    if start:
        q = q.where(Transaction.ts >= local_day_bounds(start)[0])
    if end:
        q = q.where(Transaction.ts < local_day_bounds(end)[1])
    rows, nxt = keyset(db, q, Transaction.ts, Transaction.id, cursor, size)
    return CursorPage(items=rows, next_cursor=nxt, size=size)


@router.post("/expenses", response_model=ops.TransactionOut, status_code=201, tags=["finance"])
def record_expense(body: ops.ExpenseIn, user: Manager, db: DB):
    """Rent, payroll, utilities, marketing… anything paid out that isn't a PO or service ticket."""
    if body.category not in EXPENSE_CATEGORIES:
        raise AppError("Expenses need an expense category")
    # naive timestamps are gym-local, like everything a person types in
    ts = parse_any(body.ts.isoformat()) if body.ts else None
    tx = billing.record_expense(db, category=body.category, label=body.label, amount=body.amount, method=body.method or PayMethod.Bank, actor_id=user.id, ts=ts)
    db.commit()
    return tx
