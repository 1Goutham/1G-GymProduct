from datetime import timedelta

from fastapi import APIRouter, Query
from sqlalchemy import select
from sqlalchemy.orm import joinedload, selectinload

from app.models import (
    Equipment,
    FaultReport,
    InventoryItem,
    PurchaseOrder,
    ServiceTicket,
    Vendor,
)
from app.models.enums import ActivityKind, FaultStatus, POSource, POStatus, TicketStatus
from app.pagination import PageNo, PageSize, paginate
from app.schemas import ops
from app.schemas.base import Page
from app.security import DB, AnyStaff, Desk, Manager
from app.serializers import equipment_out, fault_out, inventory_out, po_out, ticket_out
from app.services import assets
from app.services.common import Conflict, get_or_404, log
from app.timeutil import today as local_today
from app.timeutil import utcnow

router = APIRouter()


# ── Vendors ────────────────────────────────────────────────────────────────


@router.get("/vendors", response_model=list[ops.VendorOut], tags=["vendors"])
def list_vendors(_: AnyStaff, db: DB):
    return db.scalars(select(Vendor).order_by(Vendor.name)).all()


@router.post("/vendors", response_model=ops.VendorOut, status_code=201, tags=["vendors"])
def create_vendor(body: ops.VendorIn, _: Manager, db: DB):
    v = Vendor(**body.model_dump())
    db.add(v)
    db.commit()
    return v


@router.patch("/vendors/{vendor_id}", response_model=ops.VendorOut, tags=["vendors"])
def update_vendor(vendor_id: int, body: ops.VendorUpdate, _: Manager, db: DB):
    v = get_or_404(db, Vendor, vendor_id, "Vendor")
    for k, val in body.model_dump(exclude_unset=True).items():
        setattr(v, k, val)
    db.commit()
    return v


# ── Equipment ──────────────────────────────────────────────────────────────


@router.get("/equipment", response_model=list[ops.EquipmentOut], tags=["equipment"])
def list_equipment(_: AnyStaff, db: DB):
    """Every asset with its live health score and 14-day breakdown risk."""
    return [equipment_out(e, h) for e, h in assets.equipment_with_health(db)]


def _one(db, equipment_id: int) -> ops.EquipmentOut:
    e = get_or_404(db, Equipment, equipment_id, "Equipment")
    faults = db.scalars(select(FaultReport).where(FaultReport.equipment_id == e.id, FaultReport.status != FaultStatus.resolved)).all()
    return equipment_out(e, assets.health_of(e, list(faults)))


@router.get("/equipment/due", response_model=list[ops.EquipmentOut], tags=["equipment"])
def list_due(_: AnyStaff, db: DB, within_days: int = Query(assets.DUE_SOON_DAYS, ge=0, le=90)):
    """Overdue machines and those due within `within_days` — feeds the header bell."""
    return [equipment_out(e, assets.health_of(e, [])) for e in assets.due_equipment(db, within_days)]


def _free_tag(db, name: str) -> str:
    stem = "".join(ch for ch in name.split(" ")[0].upper() if ch.isalnum())[:3] or "EQ"
    n = 1
    while db.scalar(select(Equipment.id).where(Equipment.tag == f"{stem}-{n:02d}")):
        n += 1
    return f"{stem}-{n:02d}"


@router.post("/equipment", response_model=ops.EquipmentOut, status_code=201, tags=["equipment"])
def create_equipment(body: ops.EquipmentIn, user: Manager, db: DB):
    data = body.model_dump()
    data["tag"] = (data.get("tag") or "").strip().upper() or _free_tag(db, body.name)
    if db.scalar(select(Equipment.id).where(Equipment.tag == data["tag"])):
        raise Conflict(f"Tag {data['tag']} is already in use")
    data["purchased_on"] = data.get("purchased_on") or local_today()
    e = Equipment(**data)
    db.add(e)
    log(db, ActivityKind.equipment, f"{e.name} added to equipment", user.id)
    db.commit()
    return _one(db, e.id)


@router.post("/equipment/{equipment_id}/service", response_model=ops.TicketOut, status_code=201, tags=["equipment"])
def log_service(equipment_id: int, body: ops.ServiceDoneIn, user: Desk, db: DB):
    """Record a completed service: amount, vendor, and the date of the next one."""
    e = get_or_404(db, Equipment, equipment_id, "Equipment")
    vendor = assets.find_or_create_vendor(db, body.vendor_id, body.vendor_name)
    t = assets.record_service(
        db,
        e,
        amount=body.amount,
        vendor=vendor,
        serviced_on=body.serviced_on or local_today(),
        next_service_on=body.next_service_on,
        notes=body.notes,
        actor_id=user.id,
    )
    db.commit()
    db.refresh(t)
    return ticket_out(t)


@router.get("/equipment/{equipment_id}", response_model=ops.EquipmentOut, tags=["equipment"])
def get_equipment(equipment_id: int, _: AnyStaff, db: DB):
    return _one(db, equipment_id)


@router.patch("/equipment/{equipment_id}", response_model=ops.EquipmentOut, tags=["equipment"])
def update_equipment(equipment_id: int, body: ops.EquipmentUpdate, _: Manager, db: DB):
    e = get_or_404(db, Equipment, equipment_id, "Equipment")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(e, k, v)
    db.commit()
    return _one(db, equipment_id)


@router.post("/equipment/{equipment_id}/meter", response_model=ops.EquipmentOut, tags=["equipment"])
def log_meter(equipment_id: int, body: ops.MeterIn, _: Desk, db: DB):
    """Record an hour-meter reading from the console; drives service-due and risk."""
    assets.log_meter(db, get_or_404(db, Equipment, equipment_id, "Equipment"), body.usage_hours)
    db.commit()
    return _one(db, equipment_id)


@router.get("/faults", response_model=Page[ops.FaultOut], tags=["equipment"])
def list_faults(_: AnyStaff, db: DB, status: FaultStatus | None = None, equipment_id: int | None = None, page: PageNo = 1, size: PageSize = 50):
    q = select(FaultReport).order_by(FaultReport.created_at.desc(), FaultReport.id.desc())
    if status:
        q = q.where(FaultReport.status == status)
    if equipment_id:
        q = q.where(FaultReport.equipment_id == equipment_id)
    rows, total = paginate(db, q, page, size)
    return Page(items=[fault_out(f) for f in rows], total=total, page=page, size=size)


@router.post("/faults", response_model=ops.FaultOut, status_code=201, tags=["equipment"])
def report_fault(body: ops.FaultIn, user: AnyStaff, db: DB):
    """Any staff member (trainers included) can report a fault."""
    e = get_or_404(db, Equipment, body.equipment_id, "Equipment")
    f = assets.report_fault(db, e, issue=body.issue, severity=body.severity, reported_by=body.reported_by, role=body.role, actor_id=user.id)
    db.commit()
    return fault_out(f)


# ── Service tickets ────────────────────────────────────────────────────────


@router.get("/tickets", response_model=Page[ops.TicketOut], tags=["service"])
def list_tickets(_: AnyStaff, db: DB, status: TicketStatus | None = None, open_only: bool = False, page: PageNo = 1, size: PageSize = 50):
    q = (
        select(ServiceTicket)
        .options(joinedload(ServiceTicket.equipment), joinedload(ServiceTicket.vendor))
        .order_by(ServiceTicket.opened_at.desc(), ServiceTicket.id.desc())
    )
    if status:
        q = q.where(ServiceTicket.status == status)
    if open_only:
        q = q.where(ServiceTicket.status != TicketStatus.completed)
    rows, total = paginate(db, q, page, size)
    return Page(items=[ticket_out(t) for t in rows], total=total, page=page, size=size)


@router.post("/tickets", response_model=ops.TicketOut, status_code=201, tags=["service"])
def create_ticket(body: ops.TicketIn, user: Manager, db: DB):
    e = get_or_404(db, Equipment, body.equipment_id, "Equipment")
    t = assets.create_ticket(
        db,
        e,
        type=body.type,
        vendor_id=body.vendor_id,
        scheduled_for=utcnow() + timedelta(days=body.in_days),
        notes=body.notes,
        cost=body.cost,
        fault_id=body.fault_id,
        actor_id=user.id,
    )
    db.commit()
    db.refresh(t)
    return ticket_out(t)


@router.post("/tickets/auto-schedule", response_model=list[ops.TicketOut], tags=["service"])
def auto_schedule(user: Manager, db: DB):
    """Book preventive visits for everything the health model puts above 50% risk."""
    made = assets.auto_schedule(db, user.id)
    db.commit()
    for t in made:
        db.refresh(t)
    return [ticket_out(t) for t in made]


@router.patch("/tickets/{ticket_id}", response_model=ops.TicketOut, tags=["service"])
def set_ticket_status(ticket_id: int, body: ops.TicketStatusIn, user: Manager, db: DB):
    """Completing a ticket resets the machine's service clock and books the cost to maintenance."""
    t = get_or_404(db, ServiceTicket, ticket_id, "Ticket")
    assets.set_ticket_status(db, t, body.status, user.id, body.cost)
    db.commit()
    return ticket_out(t)


# ── Inventory ──────────────────────────────────────────────────────────────


@router.get("/inventory", response_model=list[ops.InventoryOut], tags=["procurement"])
def list_inventory(_: AnyStaff, db: DB, low_only: bool = False):
    out = [inventory_out(i, assets.cover_of(i)) for i in db.scalars(select(InventoryItem).order_by(InventoryItem.category, InventoryItem.name))]
    return [i for i in out if i.low] if low_only else out


@router.post("/inventory", response_model=ops.InventoryOut, status_code=201, tags=["procurement"])
def create_item(body: ops.InventoryIn, _: Manager, db: DB):
    if db.scalar(select(InventoryItem.id).where(InventoryItem.sku == body.sku)):
        raise Conflict(f"SKU {body.sku} already exists")
    i = InventoryItem(**body.model_dump())
    db.add(i)
    db.commit()
    return inventory_out(i, assets.cover_of(i))


@router.patch("/inventory/{item_id}", response_model=ops.InventoryOut, tags=["procurement"])
def update_item(item_id: int, body: ops.InventoryUpdate, _: Manager, db: DB):
    i = get_or_404(db, InventoryItem, item_id, "Item")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(i, k, v)
    db.commit()
    return inventory_out(i, assets.cover_of(i))


@router.post("/inventory/{item_id}/adjust", response_model=ops.InventoryOut, tags=["procurement"])
def adjust_stock(item_id: int, body: ops.StockAdjustIn, user: Desk, db: DB):
    """Stock count corrections, sales over the counter, breakage (negative delta)."""
    i = get_or_404(db, InventoryItem, item_id, "Item")
    assets.adjust_stock(db, i, body.delta, body.reason, user.id)
    db.commit()
    return inventory_out(i, assets.cover_of(i))


# ── Purchase orders ────────────────────────────────────────────────────────


@router.get("/purchase-orders", response_model=Page[ops.POOut], tags=["procurement"])
def list_pos(_: AnyStaff, db: DB, status: POStatus | None = None, page: PageNo = 1, size: PageSize = 50):
    q = (
        select(PurchaseOrder)
        .options(joinedload(PurchaseOrder.vendor), selectinload(PurchaseOrder.lines))
        .order_by(PurchaseOrder.created_at.desc(), PurchaseOrder.id.desc())
    )
    if status:
        q = q.where(PurchaseOrder.status == status)
    rows, total = paginate(db, q, page, size)
    return Page(items=[po_out(p) for p in rows], total=total, page=page, size=size)


@router.post("/purchase-orders", response_model=ops.POOut, status_code=201, tags=["procurement"])
def create_po(body: ops.POIn, user: Desk, db: DB):
    po = assets.create_po(
        db,
        title=body.title,
        vendor_id=body.vendor_id,
        lines=[l.model_dump() for l in body.lines],
        reason=body.reason,
        requested_by=body.requested_by or user.name,
        source=POSource.manual,
        actor_id=user.id,
    )
    db.commit()
    db.refresh(po)
    return po_out(po)


@router.post("/purchase-orders/auto-draft", response_model=list[ops.POOut], tags=["procurement"])
def auto_draft(user: Manager, db: DB):
    """Group every low-stock item by vendor and size orders for ~6 weeks."""
    made = assets.auto_draft(db, user.id)
    db.commit()
    for p in made:
        db.refresh(p)
    return [po_out(p) for p in made]


@router.patch("/purchase-orders/{po_id}", response_model=ops.POOut, tags=["procurement"])
def set_po_status(po_id: int, body: ops.POStatusIn, user: Manager, db: DB):
    """pending → approved → ordered → received (or rejected). Receiving adds stock and books the spend."""
    po = get_or_404(db, PurchaseOrder, po_id, "Purchase order")
    assets.set_po_status(db, po, body.status, user.id)
    db.commit()
    return po_out(po)
