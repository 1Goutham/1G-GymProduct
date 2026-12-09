"""Read models: finance P&L from the ledger, member KPIs, churn scoring."""

import calendar
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import AttendanceEvent, Invoice, Member, Plan, Subscription, Transaction
from app.models.enums import (
    EXPENSE_CATEGORIES,
    REVENUE_CATEGORIES,
    AccountStatus,
    Direction,
    InvoiceStatus,
    MembershipStatus,
    TxCategory,
)
from app.services.membership import count_by_status, status_expr
from app.timeutil import add_months, local_day_bounds, utcnow
from app.timeutil import today as local_today

# Frontend keys for ledger categories
REV_KEY = {TxCategory.memberships: "memberships", TxCategory.pt: "pt", TxCategory.retail: "retail", TxCategory.other_income: "other"}
EXP_KEY = {
    TxCategory.payroll: "payroll",
    TxCategory.rent: "rent",
    TxCategory.utilities: "utilities",
    TxCategory.maintenance: "maintenance",
    TxCategory.marketing: "marketing",
    TxCategory.procurement: "procurement",
    TxCategory.other_expense: "other",
}


def monthly(db: Session, months: int = 12) -> list[dict]:
    """Revenue and expenses by category per local calendar month — one query for all months."""
    first = local_today().replace(day=1)
    starts = [add_months(first, -k) for k in range(months - 1, -1, -1)]
    bounds = [local_day_bounds(m)[0] for m in [*starts, add_months(first, 1)]]
    bucket = case(*[((Transaction.ts >= bounds[i]) & (Transaction.ts < bounds[i + 1]), i) for i in range(months)], else_=-1)
    inner = (
        select(bucket.label("b"), Transaction.category.label("cat"), Transaction.amount.label("amt"))
        .where(Transaction.ts >= bounds[0], Transaction.ts < bounds[-1])
        .subquery()
    )
    totals: dict[tuple[int, TxCategory], Decimal] = {
        (b, TxCategory(c)): Decimal(v or 0) for b, c, v in db.execute(select(inner.c.b, inner.c.cat, func.sum(inner.c.amt)).group_by(inner.c.b, inner.c.cat))
    }
    return [
        {
            "month": f"{m:%Y-%m}",
            "revenue": {REV_KEY[c]: float(totals.get((i, c), 0)) for c in REVENUE_CATEGORIES},
            "expenses": {EXP_KEY[c]: float(totals.get((i, c), 0)) for c in EXPENSE_CATEGORIES},
        }
        for i, m in enumerate(starts)
    ]


def rev(m: dict) -> float:
    return sum(m["revenue"].values())


def exp(m: dict) -> float:
    return sum(m["expenses"].values())


def mrr_and_active(db: Session, today: date) -> tuple[float, int]:
    rows = db.execute(
        select(Subscription.member_id, Subscription.price, Subscription.discount, Plan.duration_months)
        .join(Plan)
        .join(Member, Member.id == Subscription.member_id)
        .where(
            Subscription.cancelled_at.is_(None),
            Subscription.start_date <= today,
            Subscription.end_date >= today,
            Member.account_status == AccountStatus.active,
        )
    ).all()
    mrr = sum(float(price - discount) / months for _, price, discount, months in rows)
    return mrr, len({r[0] for r in rows})


def finance_summary(db: Session) -> dict:
    today = local_today()
    months = monthly(db, 12)
    cur, prev = months[-1], months[-2]
    cur_rev, prev_rev = rev(cur), rev(prev)
    dim = calendar.monthrange(today.year, today.month)[1]
    projected = cur_rev / max(1, today.day) * dim
    projected_exp = exp(cur) / max(1, today.day) * dim
    ttm_rev = sum(rev(m) for m in months)
    ttm_exp = sum(exp(m) for m in months)
    mrr, active = mrr_and_active(db, today)
    open_q = select(func.count(), func.coalesce(func.sum(Invoice.amount - Invoice.amount_paid), 0)).where(Invoice.status == InvoiceStatus.open)
    overdue_n, overdue_total = db.execute(open_q.where(Invoice.due_on < today)).one()
    due_n, due_total = db.execute(open_q.where(Invoice.due_on >= today)).one()
    r = settings.gst_rate
    gst_in_base = cur["expenses"]["procurement"] + cur["expenses"]["maintenance"] + cur["expenses"]["marketing"]
    return {
        "months": months,
        "cur": cur,
        "prev": prev,
        "curRev": cur_rev,
        "prevRev": prev_rev,
        "projected": round(projected, 2),
        "projectedExp": round(projected_exp, 2),
        "projectedProfit": round(projected - projected_exp, 2),
        "prevProfit": prev_rev - exp(prev),
        "ttmRev": ttm_rev,
        "ttmExp": ttm_exp,
        "margin": round((ttm_rev - ttm_exp) / ttm_rev, 4) if ttm_rev else 0,
        "mrr": round(mrr, 2),
        "arpu": round(mrr / max(1, active), 2),
        "overdueCount": overdue_n,
        "overdueTotal": float(overdue_total),
        "dueCount": due_n,
        "dueTotal": float(due_total),
        "gst": {"output": round(cur_rev * r / (1 + r), 2), "input": round(gst_in_base * r / (1 + r), 2)},
    }


# ── Members ────────────────────────────────────────────────────────────────


def visits_subquery(since):
    return (
        select(AttendanceEvent.member_id, func.count().label("visits"))
        .where(
            AttendanceEvent.member_id.is_not(None),
            AttendanceEvent.direction == Direction.in_,
            AttendanceEvent.verified.is_(True),
            AttendanceEvent.ts >= since,
        )
        .group_by(AttendanceEvent.member_id)
        .subquery("vis")
    )


def member_stats(db: Session) -> dict:
    today = local_today()
    counts = count_by_status(db, today)
    active = counts["active"] + counts["expiring"]
    st = status_expr(today)
    at_risk = db.scalar(
        select(func.count())
        .select_from(Member)
        .where(st.in_([MembershipStatus.active.value, MembershipStatus.expiring.value]), Member.churn_risk >= Decimal("0.6"))
    )
    new_30 = db.scalar(select(func.count()).select_from(Member).where(Member.joined_on > today - timedelta(days=30)))
    plan_rows = db.execute(
        select(Plan.id, Plan.code, Plan.name, Plan.duration_months, Plan.price, func.count(func.distinct(Subscription.member_id)))
        .select_from(Plan)
        .outerjoin(
            Subscription,
            (Subscription.plan_id == Plan.id)
            & Subscription.cancelled_at.is_(None)
            & (Subscription.start_date <= today)
            & (Subscription.end_date >= today),
        )
        .group_by(Plan.id, Plan.code, Plan.name, Plan.duration_months, Plan.price)
        .order_by(Plan.id)
    ).all()
    since = utcnow() - timedelta(days=30)
    visits = db.scalar(
        select(func.count()).where(
            AttendanceEvent.member_id.is_not(None),
            AttendanceEvent.direction == Direction.in_,
            AttendanceEvent.verified.is_(True),
            AttendanceEvent.ts >= since,
        )
    )
    return {
        "total": db.scalar(select(func.count()).select_from(Member)),
        "active": active,
        "byStatus": counts,
        "expiring": counts["expiring"],
        "expired": counts["expired"],
        "frozen": counts["frozen"],
        "atRisk": at_risk,
        "newThisMonth": new_30,
        "avgVisits": round((visits or 0) / max(1, active), 1),
        "planMix": [
            {"id": pid, "code": code, "name": name, "months": months, "price": float(price), "count": n}
            for pid, code, name, months, price, n in plan_rows
        ],
    }


# ── Churn ──────────────────────────────────────────────────────────────────


def churn_score(visits30: int, days_since_visit: int | None, status: MembershipStatus, monthly_plan: bool) -> float:
    """Explainable score (0..1). Same rule the UI describes on the Members page."""
    if status in (MembershipStatus.expired, MembershipStatus.none):
        return 1.0
    gap = days_since_visit if days_since_visit is not None else 60
    risk = 0.85 - visits30 / 20 + (0.25 if gap > 10 else 0) + (0.12 if status == MembershipStatus.expiring else 0) + (0.06 if monthly_plan else -0.04)
    return round(min(0.97, max(0.02, risk)), 2)


def score_churn(db: Session) -> int:
    today = local_today()
    now = utcnow()
    vis = visits_subquery(now - timedelta(days=30))
    st = status_expr(today).label("st")
    current_plan = (
        select(Plan.code)
        .join(Subscription, Subscription.plan_id == Plan.id)
        .where(Subscription.member_id == Member.id, Subscription.cancelled_at.is_(None), Subscription.start_date <= today)
        .order_by(Subscription.end_date.desc())
        .limit(1)
        .correlate(Member)
        .scalar_subquery()
    )
    rows = db.execute(
        select(Member, st, func.coalesce(vis.c.visits, 0), Member.last_visit_at, current_plan)
        .outerjoin(vis, vis.c.member_id == Member.id)
        .where(Member.account_status == AccountStatus.active)
    ).all()
    for m, status, visits, last, plan_code in rows:
        gap = (now - last).days if last else None
        m.churn_risk = Decimal(str(churn_score(visits, gap, MembershipStatus(status), plan_code == "monthly")))
        m.churn_scored_at = now
    return len(rows)

