"""Equipment health, service tickets, inventory and purchase orders."""

import math
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models import (
    ActivityLog,
    Equipment,
    FaultReport,
    InventoryItem,
    POLine,
    PurchaseOrder,
    ServiceTicket,
    Vendor,
)
from app.models.enums import (
    ActivityKind,
    EquipmentCategory,
    EquipmentStatus,
    FaultStatus,
    PayMethod,
    POSource,
    POStatus,
    ReporterRole,
    Severity,
    TicketStatus,
    TicketType,
    TxCategory,
)
from app.services import billing
from app.services.common import (
    AppError,
    Conflict,
    NotFound,
    get_or_404,
    log,
    money,
    temp_code,
)
from app.timeutil import local_day_bounds, local_to_utc, utcnow
from app.timeutil import today as local_today

# ── Equipment health model ──────────────────────────────────────────────────
# health — 0..100, a blend of service debt, age, open reports and status
# risk14 — probability of a breakdown in the next 14 days (logistic)


@dataclass
class Health:
    health: int
    risk14: float
    service_due: int
    age_years: float
    in_warranty: bool
    reason: str
    open_faults: list[FaultReport]


def health_of(e: Equipment, open_faults: list[FaultReport], today: date | None = None) -> Health:
    today = today or local_today()
    debt = e.hours_since_service / max(1, e.service_interval_hours)
    age_years = (today - e.purchased_on).days / 365
    penalty = sum(22 if f.severity == Severity.high else 12 if f.severity == Severity.medium else 5 for f in open_faults)
    h = 100 - min(1.4, debt) * 34 - min(5, age_years) * 3.2 - penalty
    if e.status == EquipmentStatus.down:
        h = min(h, 18)
    if e.status == EquipmentStatus.attention:
        h = min(h, 58)
    h = max(4, min(99, round(h)))
    z = -4.2 + debt * 2.6 + age_years * 0.22 + penalty * 0.06 + (0.6 if e.category == EquipmentCategory.cardio else 0)
    risk = 1.0 if e.status == EquipmentStatus.down else round(1 / (1 + math.exp(-z)), 2)
    reasons = []
    if debt >= 1:
        reasons.append(f"{round(e.hours_since_service - e.service_interval_hours)}h past its service interval")
    elif debt > 0.8:
        reasons.append(f"service due in {round(e.service_interval_hours - e.hours_since_service)}h")
    if open_faults:
        reasons.append(f"{len(open_faults)} open report{'s' if len(open_faults) > 1 else ''}")
    if age_years > 3.5:
        reasons.append(f"{age_years:.1f} yrs old")
    return Health(
        health=h,
        risk14=risk,
        service_due=round(e.service_interval_hours - e.hours_since_service),
        age_years=round(age_years, 2),
        in_warranty=bool(e.warranty_until and e.warranty_until >= today),
        reason=" · ".join(reasons) or "Healthy",
        open_faults=open_faults,
    )


def equipment_with_health(db: Session) -> list[tuple[Equipment, Health]]:
    open_faults: dict[int, list[FaultReport]] = {}
    for f in db.scalars(select(FaultReport).where(FaultReport.status != FaultStatus.resolved)):
        open_faults.setdefault(f.equipment_id, []).append(f)
    today = local_today()
    return [(e, health_of(e, open_faults.get(e.id, []), today)) for e in db.scalars(select(Equipment).options(joinedload(Equipment.vendor)).order_by(Equipment.id))]


def log_meter(db: Session, e: Equipment, usage_hours: int) -> None:
    """Record an hour-meter reading; the delta counts towards the service interval."""
    if usage_hours < e.usage_hours:
        raise AppError(f"Meter reading {usage_hours}h is below the last reading of {e.usage_hours}h")
    e.hours_since_service += usage_hours - e.usage_hours
    e.usage_hours = usage_hours


# ── Faults & tickets ───────────────────────────────────────────────────────


def report_fault(db: Session, e: Equipment, *, issue: str, severity: Severity, reported_by: str, role: ReporterRole, actor_id: int | None) -> FaultReport:
    f = FaultReport(equipment_id=e.id, issue=issue, severity=severity, reported_by=reported_by, role=role)
    db.add(f)
    if severity == Severity.high:
        e.status = EquipmentStatus.down
    elif e.status == EquipmentStatus.operational:
        e.status = EquipmentStatus.attention
    log(db, ActivityKind.equipment, f"{reported_by} reported {e.name}: {issue[:60]}", actor_id)
    return f


DEFAULT_COST = {TicketType.breakdown: Decimal("6000"), TicketType.amc: Decimal("0"), TicketType.preventive: Decimal("2500")}
DEFAULT_SLA = {TicketType.breakdown: 48, TicketType.amc: 96, TicketType.preventive: 96}


def create_ticket(
    db: Session,
    e: Equipment,
    *,
    type: TicketType,
    vendor_id: int | None,
    scheduled_for: datetime,
    notes: str | None,
    cost: Decimal | None,
    fault_id: int | None,
    actor_id: int | None,
    log_it: bool = True,
) -> ServiceTicket:
    vendor_id = vendor_id or e.vendor_id
    vendor = db.get(Vendor, vendor_id) if vendor_id else None
    if vendor_id and not vendor:
        raise NotFound(f"Vendor {vendor_id} not found")
    t = ServiceTicket(
        equipment_id=e.id,
        vendor_id=vendor_id,
        type=type,
        scheduled_for=scheduled_for,
        cost=money(cost) if cost is not None else DEFAULT_COST[type],
        notes=notes or ("Preventive service booked by Aathlytx health model." if type == TicketType.preventive else "Service requested."),
        sla_hours=DEFAULT_SLA[type],
    )
    db.add(t)
    db.flush()
    q = select(FaultReport).where(FaultReport.equipment_id == e.id, FaultReport.status == FaultStatus.open)
    if fault_id:
        q = q.where(FaultReport.id == fault_id)
    for f in db.scalars(q):
        f.status = FaultStatus.in_service
        f.ticket_id = t.id
    if log_it:
        log(db, ActivityKind.service, f"Service ticket for {e.name} sent to {vendor.name if vendor else 'vendor'}", actor_id)
    return t


def set_ticket_status(db: Session, t: ServiceTicket, status: TicketStatus, actor_id: int | None, cost: Decimal | None = None) -> None:
    if t.status == TicketStatus.completed:
        raise Conflict("Ticket is already completed")
    if cost is not None:
        t.cost = money(cost)
    t.status = status
    if status == TicketStatus.completed:
        t.closed_at = utcnow()
        e = t.equipment
        e.hours_since_service = 0
        e.last_service_at = t.closed_at
        e.status = EquipmentStatus.operational
        for f in db.scalars(select(FaultReport).where(FaultReport.ticket_id == t.id)):
            f.status = FaultStatus.resolved
        if t.cost > 0:
            billing.record_expense(
                db,
                category=TxCategory.maintenance,
                label=f"{t.vendor.name if t.vendor else 'Service'} — {e.name}",
                amount=t.cost,
                method=PayMethod.Bank,
                actor_id=actor_id,
                ref_type="service_ticket",
                ref_id=t.id,
            )
        log(db, ActivityKind.service, f"{e.name} serviced and back in operation", actor_id)
    else:
        log(db, ActivityKind.service, f"Ticket ST-{t.id} → {status.value}", actor_id)


def auto_schedule(db: Session, actor_id: int | None) -> list[ServiceTicket]:
    """Book preventive visits for everything above 50% breakdown risk without an open ticket."""
    busy = set(db.scalars(select(ServiceTicket.equipment_id).where(ServiceTicket.status != TicketStatus.completed)))
    made = []
    for e, h in equipment_with_health(db):
        if e.status != EquipmentStatus.down and h.risk14 >= 0.5 and e.id not in busy:
            made.append(
                create_ticket(
                    db,
                    e,
                    type=TicketType.preventive,
                    vendor_id=e.vendor_id,
                    scheduled_for=utcnow() + timedelta(days=2),
                    notes=f"Auto-booked by Aathlytx AI: {h.reason}.",
                    cost=None,
                    fault_id=None,
                    actor_id=actor_id,
                    log_it=False,
                )
            )
    if made:
        log(db, ActivityKind.ai, f"Aathlytx AI booked {len(made)} preventive service visits", actor_id)
    return made


# ── Inventory ──────────────────────────────────────────────────────────────


@dataclass
class Cover:
    days_left: int
    low: bool
    suggest_qty: int


def cover_of(i: InventoryItem) -> Cover:
    usage = float(i.monthly_usage)
    daily = usage / 30
    days_left = math.floor(i.stock / daily) if daily > 0 else 999
    low = i.stock <= i.reorder_point
    suggest = max(math.ceil(usage * 1.5) - i.stock, i.reorder_point * 2 - i.stock, 1) if low else 0
    return Cover(days_left, low, suggest)


def adjust_stock(db: Session, i: InventoryItem, delta: int, reason: str, actor_id: int | None) -> None:
    if i.stock + delta < 0:
        raise AppError(f"Only {i.stock} of {i.name} in stock")
    i.stock += delta
    log(db, ActivityKind.purchase, f"Stock {'+' if delta >= 0 else ''}{delta} {i.name} — {reason}", actor_id)


# ── Purchase orders ────────────────────────────────────────────────────────

TRANSITIONS: dict[POStatus, set[POStatus]] = {
    POStatus.draft: {POStatus.pending, POStatus.rejected},
    POStatus.pending: {POStatus.approved, POStatus.rejected},
    POStatus.approved: {POStatus.ordered, POStatus.rejected},
    POStatus.ordered: {POStatus.received},
    POStatus.received: set(),
    POStatus.rejected: set(),
}


def create_po(
    db: Session,
    *,
    title: str,
    vendor_id: int,
    lines: list[dict],
    reason: str,
    requested_by: str,
    source: POSource,
    actor_id: int | None,
) -> PurchaseOrder:
    get_or_404(db, Vendor, vendor_id)
    po = PurchaseOrder(po_no=temp_code(), title=title, vendor_id=vendor_id, reason=reason, requested_by=requested_by, source=source, status=POStatus.pending)
    for ln in lines:
        item_id = ln.get("inventory_item_id")
        if item_id is None:  # match by name so receiving can update stock
            item_id = db.scalar(select(InventoryItem.id).where(InventoryItem.name == ln["name"]))
        po.lines.append(POLine(inventory_item_id=item_id, name=ln["name"], qty=ln["qty"], unit_cost=money(ln["unit_cost"])))
    db.add(po)
    db.flush()
    po.po_no = f"PO-{1000 + po.id}"
    log(db, ActivityKind.purchase, f"{requested_by} raised {po.po_no} — {title}", actor_id)
    return po


def set_po_status(db: Session, po: PurchaseOrder, status: POStatus, actor_id: int | None) -> None:
    if status not in TRANSITIONS[po.status]:
        raise Conflict(f"{po.po_no} can't go from {po.status.value} to {status.value}")
    po.status = status
    if status in (POStatus.approved, POStatus.rejected):
        po.decided_by_id = actor_id
    if status == POStatus.ordered:
        po.expected_at = utcnow() + timedelta(days=po.vendor.lead_days)
    if status == POStatus.received:
        for ln in po.lines:
            if ln.inventory_item_id:
                item = db.get(InventoryItem, ln.inventory_item_id)
                if item:
                    item.stock += ln.qty
        billing.record_expense(
            db,
            category=TxCategory.procurement,
            label=f"{po.po_no} — {po.vendor.name}",
            amount=po.total,
            method=PayMethod.Bank,
            actor_id=actor_id,
            ref_type="purchase_order",
            ref_id=po.id,
        )
    log(db, ActivityKind.purchase, f"{po.po_no} {status.value}", actor_id)


def auto_draft(db: Session, actor_id: int | None) -> list[PurchaseOrder]:
    """Turn every low-stock item into vendor-grouped POs sized for ~6 weeks."""
    on_order = set(
        db.scalars(
            select(POLine.inventory_item_id)
            .join(PurchaseOrder)
            .where(PurchaseOrder.status.in_([POStatus.draft, POStatus.pending, POStatus.approved, POStatus.ordered]), POLine.inventory_item_id.is_not(None))
        )
    )
    by_vendor: dict[int, list[tuple[InventoryItem, Cover]]] = {}
    for i in db.scalars(select(InventoryItem).order_by(InventoryItem.id)):
        c = cover_of(i)
        if c.low and i.id not in on_order and i.vendor_id:
            by_vendor.setdefault(i.vendor_id, []).append((i, c))
    made = []
    for vendor_id, items in by_vendor.items():
        vendor = db.get(Vendor, vendor_id)
        made.append(
            create_po(
                db,
                title=f"Restock — {vendor.category.split(' ')[0].lower()}",
                vendor_id=vendor_id,
                lines=[{"inventory_item_id": i.id, "name": i.name, "qty": c.suggest_qty, "unit_cost": i.unit_cost} for i, c in items],
                reason=f"Aathlytx AI: {len(items)} item{'s' if len(items) > 1 else ''} at or below reorder point. Quantities cover ~6 weeks of usage.",
                requested_by="Aathlytx AI",
                source=POSource.ai,
                actor_id=actor_id,
            )
        )
    return made


# ── Simple service log ─────────────────────────────────────────────────────
#
# The equipment screen's one write: "this machine was serviced, it cost X, vendor Y
# did it, next one is on Z". Stored as a completed ServiceTicket so the history,
# the ledger and the machine's service clock all stay in one place.

DUE_SOON_DAYS = 7  # what the header bell and the "due soon" badge count


def find_or_create_vendor(db: Session, vendor_id: int | None, vendor_name: str | None) -> Vendor | None:
    if vendor_id:
        return get_or_404(db, Vendor, vendor_id, "Vendor")
    name = (vendor_name or "").strip()
    if not name:
        return None
    found = db.scalar(select(Vendor).where(Vendor.name.ilike(name)))
    if found:
        return found
    v = Vendor(name=name[:120], category="Equipment service")
    db.add(v)
    db.flush()
    return v


def record_service(
    db: Session,
    e: Equipment,
    *,
    amount: Decimal,
    vendor: Vendor | None,
    serviced_on: date,
    next_service_on: date,
    notes: str | None,
    actor_id: int | None,
) -> ServiceTicket:
    if next_service_on <= serviced_on:
        raise AppError("The next service date must be after the service date")
    when = utcnow() if serviced_on == local_today() else local_to_utc(serviced_on, 12)
    t = ServiceTicket(
        equipment_id=e.id,
        vendor_id=vendor.id if vendor else None,
        type=TicketType.preventive,
        status=TicketStatus.completed,
        opened_at=when,
        scheduled_for=when,
        closed_at=when,
        cost=money(amount),
        notes=(notes or "").strip() or "Serviced.",
        sla_hours=DEFAULT_SLA[TicketType.preventive],
        next_service_on=next_service_on,
    )
    db.add(t)
    db.flush()
    e.hours_since_service = 0
    e.last_service_at = when
    e.next_service_on = next_service_on
    e.status = EquipmentStatus.operational
    if vendor and not e.vendor_id:
        e.vendor_id = vendor.id
    for f in db.scalars(select(FaultReport).where(FaultReport.equipment_id == e.id, FaultReport.status != FaultStatus.resolved)):
        f.status, f.ticket_id = FaultStatus.resolved, t.id
    if t.cost > 0:
        billing.record_expense(
            db,
            category=TxCategory.maintenance,
            label=f"{vendor.name if vendor else 'Service'} — {e.name}",
            amount=t.cost,
            method=PayMethod.Bank,
            actor_id=actor_id,
            ts=when,
            ref_type="service_ticket",
            ref_id=t.id,
        )
    log(db, ActivityKind.service, f"{e.name} serviced · next service {next_service_on:%d %b %Y}", actor_id)
    return t


def due_equipment(db: Session, within_days: int = DUE_SOON_DAYS) -> list[Equipment]:
    """Machines whose next service is overdue or falls within `within_days`."""
    until = local_today() + timedelta(days=within_days)
    return list(
        db.scalars(
            select(Equipment)
            .where(Equipment.next_service_on.is_not(None), Equipment.next_service_on <= until)
            .order_by(Equipment.next_service_on, Equipment.name)
        )
    )


def notify_service_due(db: Session) -> int:
    """Daily: one activity-feed line listing what is due in the next 3 days or overdue.

    Idempotent — skips if today's line is already written.
    """
    today = local_today()
    start, _ = local_day_bounds(today)
    if db.scalar(select(ActivityLog.id).where(ActivityLog.kind == ActivityKind.service, ActivityLog.ts >= start, ActivityLog.text.like("Service due%"))):
        return 0
    due = due_equipment(db, within_days=3)
    if not due:
        return 0

    def when(d: date) -> str:
        n = (d - today).days
        return "overdue" if n < 0 else "today" if n == 0 else "tomorrow" if n == 1 else f"in {n} days"

    parts = [f"{e.name} ({when(e.next_service_on)})" for e in due[:6]]
    more = f" and {len(due) - 6} more" if len(due) > 6 else ""
    log(db, ActivityKind.service, f"Service due: {', '.join(parts)}{more}")
    return len(due)
