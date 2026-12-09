"""Membership plans and prices, as published on the gym's website
(https://man-of-steel-gym-coimbatore.web.app/, "Membership" section).

(code, name, duration in months, price in ₹ — GST-inclusive)

The website lists Personal training at ₹8,000 with the duration "to confirm";
it is set to 1 month here until the gym confirms it.
"""

GYM_PLANS: list[tuple[str, str, int, int]] = [
    ("monthly", "Monthly", 1, 1800),
    ("quarterly", "Quarterly", 3, 4000),
    ("half", "Half-Yearly", 6, 7000),
    ("annual", "Annual", 12, 12000),
    ("pt", "Personal training", 1, 8000),
]


def sync_plans(db) -> dict:
    """Upsert GYM_PLANS by code and retire any other active plan.

    Existing subscriptions keep the price they were sold at; only new sales use these.
    """
    from decimal import Decimal

    from sqlalchemy import select

    from app.models import Plan

    codes = {c for c, *_ in GYM_PLANS}
    added = updated = retired = 0
    for code, name, months, price in GYM_PLANS:
        p = db.scalar(select(Plan).where(Plan.code == code))
        if p is None:
            db.add(Plan(code=code, name=name, duration_months=months, price=Decimal(price), is_active=True))
            added += 1
        elif (p.name, p.duration_months, p.price, p.is_active) != (name, months, Decimal(price), True):
            p.name, p.duration_months, p.price, p.is_active = name, months, Decimal(price), True
            updated += 1
    for p in db.scalars(select(Plan).where(Plan.is_active.is_(True))):
        if p.code not in codes:
            p.is_active = False
            retired += 1
    return {"added": added, "updated": updated, "retired": retired}
