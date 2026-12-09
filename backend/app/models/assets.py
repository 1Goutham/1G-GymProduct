from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base, Money
from app.models.enums import (
    ActivityKind,
    EquipmentCategory,
    EquipmentStatus,
    FaultStatus,
    InventoryCategory,
    POSource,
    POStatus,
    ReporterRole,
    Severity,
    TicketStatus,
    TicketType,
    db_enum,
)
from app.timeutil import utcnow


class Vendor(Base):
    __tablename__ = "vendors"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(80))
    contact: Mapped[str | None] = mapped_column(String(120))
    phone: Mapped[str | None] = mapped_column(String(20))
    email: Mapped[str | None] = mapped_column(String(190))
    rating: Mapped[Decimal] = mapped_column(Numeric(2, 1), default=Decimal("4.0"))
    lead_days: Mapped[int] = mapped_column(Integer, default=5)
    amc: Mapped[bool] = mapped_column(Boolean, default=False)


class Equipment(Base):
    __tablename__ = "equipment"

    id: Mapped[int] = mapped_column(primary_key=True)
    tag: Mapped[str] = mapped_column(String(20), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    category: Mapped[EquipmentCategory] = mapped_column(db_enum(EquipmentCategory, "equipment_category"))
    brand: Mapped[str | None] = mapped_column(String(80))
    model: Mapped[str | None] = mapped_column(String(80))
    zone: Mapped[str | None] = mapped_column(String(30))
    purchased_on: Mapped[date] = mapped_column(Date)
    cost: Mapped[Money]
    warranty_until: Mapped[date | None] = mapped_column(Date)
    usage_hours: Mapped[int] = mapped_column(Integer, default=0)
    hours_since_service: Mapped[int] = mapped_column(Integer, default=0)
    service_interval_hours: Mapped[int] = mapped_column(Integer, default=500)
    last_service_at: Mapped[datetime | None] = mapped_column(DateTime)
    # The date staff set when they log a service; drives "due" and the reminder job.
    next_service_on: Mapped[date | None] = mapped_column(Date, index=True)
    status: Mapped[EquipmentStatus] = mapped_column(db_enum(EquipmentStatus, "equipment_status"), default=EquipmentStatus.operational)
    vendor_id: Mapped[int | None] = mapped_column(ForeignKey("vendors.id", ondelete="SET NULL"))

    vendor: Mapped[Vendor | None] = relationship()


class FaultReport(Base):
    __tablename__ = "fault_reports"

    id: Mapped[int] = mapped_column(primary_key=True)
    equipment_id: Mapped[int] = mapped_column(ForeignKey("equipment.id", ondelete="CASCADE"), index=True)
    reported_by: Mapped[str] = mapped_column(String(80))
    role: Mapped[ReporterRole] = mapped_column(db_enum(ReporterRole, "reporter_role"))
    issue: Mapped[str] = mapped_column(String(500))
    severity: Mapped[Severity] = mapped_column(db_enum(Severity, "severity"))
    status: Mapped[FaultStatus] = mapped_column(db_enum(FaultStatus, "fault_status"), default=FaultStatus.open)
    ticket_id: Mapped[int | None] = mapped_column(ForeignKey("service_tickets.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ServiceTicket(Base):
    __tablename__ = "service_tickets"

    id: Mapped[int] = mapped_column(primary_key=True)
    equipment_id: Mapped[int] = mapped_column(ForeignKey("equipment.id", ondelete="CASCADE"), index=True)
    vendor_id: Mapped[int | None] = mapped_column(ForeignKey("vendors.id", ondelete="SET NULL"))
    type: Mapped[TicketType] = mapped_column(db_enum(TicketType, "ticket_type"))
    status: Mapped[TicketStatus] = mapped_column(db_enum(TicketStatus, "ticket_status"), default=TicketStatus.scheduled)
    opened_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    scheduled_for: Mapped[datetime] = mapped_column(DateTime)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime)
    cost: Mapped[Money] = mapped_column(default=Decimal("0"))
    notes: Mapped[str] = mapped_column(Text, default="")
    sla_hours: Mapped[int] = mapped_column(Integer, default=96)
    next_service_on: Mapped[date | None] = mapped_column(Date)  # what was set when this service was logged

    equipment: Mapped[Equipment] = relationship()
    vendor: Mapped[Vendor | None] = relationship()


class InventoryItem(Base):
    __tablename__ = "inventory_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    sku: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    category: Mapped[InventoryCategory] = mapped_column(db_enum(InventoryCategory, "inventory_category"))
    stock: Mapped[int] = mapped_column(Integer, default=0)
    reorder_point: Mapped[int] = mapped_column(Integer, default=0)
    unit_cost: Mapped[Money]
    price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))  # retail price, if sold
    monthly_usage: Mapped[Decimal] = mapped_column(Numeric(8, 2), default=Decimal("0"))
    vendor_id: Mapped[int | None] = mapped_column(ForeignKey("vendors.id", ondelete="SET NULL"))

    vendor: Mapped[Vendor | None] = relationship()


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"

    id: Mapped[int] = mapped_column(primary_key=True)
    po_no: Mapped[str] = mapped_column(String(20), unique=True)  # PO-1042
    title: Mapped[str] = mapped_column(String(160))
    vendor_id: Mapped[int] = mapped_column(ForeignKey("vendors.id"))
    status: Mapped[POStatus] = mapped_column(db_enum(POStatus, "po_status"), default=POStatus.pending)
    requested_by: Mapped[str] = mapped_column(String(80))
    reason: Mapped[str] = mapped_column(String(300), default="")
    source: Mapped[POSource] = mapped_column(db_enum(POSource, "po_source"), default=POSource.manual)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    expected_at: Mapped[datetime | None] = mapped_column(DateTime)
    decided_by_id: Mapped[int | None] = mapped_column(ForeignKey("staff_users.id", ondelete="SET NULL"))

    vendor: Mapped[Vendor] = relationship()
    lines: Mapped[list["POLine"]] = relationship(back_populates="order", cascade="all, delete-orphan")

    @property
    def total(self) -> Decimal:
        return sum((l.qty * l.unit_cost for l in self.lines), Decimal("0"))


class POLine(Base):
    __tablename__ = "po_lines"

    id: Mapped[int] = mapped_column(primary_key=True)
    po_id: Mapped[int] = mapped_column(ForeignKey("purchase_orders.id", ondelete="CASCADE"), index=True)
    inventory_item_id: Mapped[int | None] = mapped_column(ForeignKey("inventory_items.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(160))
    qty: Mapped[int] = mapped_column(Integer)
    unit_cost: Mapped[Money]

    order: Mapped[PurchaseOrder] = relationship(back_populates="lines")


class ActivityLog(Base):
    __tablename__ = "activity_log"

    id: Mapped[int] = mapped_column(primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    kind: Mapped[ActivityKind] = mapped_column(db_enum(ActivityKind, "activity_kind"))
    text: Mapped[str] = mapped_column(String(300))
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("staff_users.id", ondelete="SET NULL"))


class Notification(Base):
    """An alert for the desk (service due, a plan ending, an unpaid invoice, an offer ending).

    `key` makes generation idempotent: the same situation never notifies twice.
    Read state is shared by all staff — a small gym has one bell.
    """

    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(primary_key=True)
    key: Mapped[str] = mapped_column(String(120), unique=True)
    kind: Mapped[str] = mapped_column(String(20), index=True)  # service | renewal | dues | offer
    title: Mapped[str] = mapped_column(String(160))
    body: Mapped[str | None] = mapped_column(String(300))
    href: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    read_at: Mapped[datetime | None] = mapped_column(DateTime, index=True)
    read_by_id: Mapped[int | None] = mapped_column(ForeignKey("staff_users.id", ondelete="SET NULL"))
