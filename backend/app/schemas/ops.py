"""Trainers, sessions, devices, equipment, service, inventory, procurement, finance, activity."""

from datetime import date as Date
from decimal import Decimal
from datetime import datetime, time

from pydantic import Field, model_validator

from app.models.enums import (
    ActivityKind,
    DeviceKind,
    EquipmentCategory,
    EquipmentStatus,
    FaultStatus,
    InventoryCategory,
    Method,
    PayMethod,
    POSource,
    POStatus,
    ReporterRole,
    SessionKind,
    Severity,
    TicketStatus,
    TicketType,
    TxCategory,
    TxKind,
)
from app.schemas.base import Email, Money, PositiveMoney, Schema, UTCDateTime

# ── Trainers & sessions ────────────────────────────────────────────────────


class TrainerIn(Schema):
    # generated (T101, T102…) when left out — enrol it on the terminal later
    biometric_id: str | None = Field(None, min_length=1, max_length=32, pattern=r"^[0-9A-Za-z]+$")
    name: str = Field(min_length=1, max_length=120)
    phone: str | None = Field(None, max_length=20)
    role: str = Field("Trainer", min_length=1, max_length=60)
    specialties: list[str] = Field([], max_length=12)
    years: int = Field(0, ge=0, le=60)
    shift_start: time = time(6, 0)
    shift_end: time = time(14, 0)
    monthly_salary: Money = Field(Decimal("0"), ge=0, max_digits=12, decimal_places=2)
    pt_rate: Money = Field(Decimal("0"), ge=0, max_digits=12, decimal_places=2)
    hue: int = Field(210, ge=0, le=360)


class TrainerUpdate(Schema):
    name: str | None = Field(None, min_length=1, max_length=120)
    phone: str | None = Field(None, max_length=20)
    role: str | None = Field(None, min_length=1, max_length=60)
    specialties: list[str] | None = None
    years: int | None = Field(None, ge=0, le=60)
    shift_start: time | None = None
    shift_end: time | None = None
    monthly_salary: PositiveMoney | None = None
    pt_rate: PositiveMoney | None = None
    hue: int | None = Field(None, ge=0, le=360)
    on_leave: bool | None = None
    is_active: bool | None = None


class Shift(Schema):
    start: float  # local fractional hour, as the Gantt expects
    end: float


class TrainerOut(Schema):
    id: int
    biometric_id: str
    name: str
    phone: str | None
    role: str
    specialties: list[str]
    rating: float
    years: int
    shift: Shift
    clients: int
    monthly_salary: Money
    pt_rate: Money
    hue: int
    on_floor: bool
    last_punch: UTCDateTime | None
    on_leave: bool
    is_active: bool
    photo_url: str | None


class SessionIn(Schema):
    trainer_id: int
    starts_at: datetime | None = None  # ISO; or give date + start (local fractional hour)
    date: Date | None = None
    start: float | None = Field(None, ge=0, lt=24)
    minutes: int = Field(60, ge=15, le=180)
    kind: SessionKind = SessionKind.pt
    member_id: int | None = None
    member_name: str | None = Field(None, max_length=120)  # the Gantt sends a name
    title: str | None = Field(None, max_length=120)
    zone: str | None = Field("strength", max_length=30)
    capacity: int | None = Field(None, ge=1, le=200)

    @model_validator(mode="after")
    def _when(self):
        if self.starts_at is None and self.start is None:
            raise ValueError("give startsAt, or start (local hour) with an optional date")
        return self


class SessionOut(Schema):
    id: int
    trainer_id: int
    trainer: str
    member_id: int | None
    member: str | None
    title: str
    kind: SessionKind
    starts_at: UTCDateTime
    date: Date
    start: float  # local fractional hour
    minutes: int
    zone: str | None
    capacity: int | None
    booked: int | None
    cancelled: bool


# ── Devices ────────────────────────────────────────────────────────────────


class DeviceIn(Schema):
    name: str = Field(min_length=1, max_length=80)
    serial: str = Field(min_length=3, max_length=64)
    model: str = Field("Unknown", max_length=80)
    location: str = Field("Unassigned", max_length=120)
    kind: DeviceKind = DeviceKind.entry
    ip: str | None = Field(None, max_length=45)


class DeviceUpdate(Schema):
    name: str | None = Field(None, min_length=1, max_length=80)
    model: str | None = Field(None, max_length=80)
    location: str | None = Field(None, max_length=120)
    kind: DeviceKind | None = None
    ip: str | None = Field(None, max_length=45)
    templates: int | None = Field(None, ge=0)
    firmware: str | None = Field(None, max_length=80)


class SimulatorIn(Schema):
    on: bool


class TestPunchIn(Schema):
    user_id: str = Field(min_length=1, max_length=32)
    direction: str = Field("auto", pattern=r"^(in|out|auto)$")
    device_serial: str | None = None
    method: Method = Method.face


class TestPunchOut(Schema):
    name: str
    direction: str
    verified: bool
    note: str | None


# ── Vendors & equipment ────────────────────────────────────────────────────


class VendorIn(Schema):
    name: str = Field(min_length=1, max_length=120)
    category: str = Field(min_length=1, max_length=80)
    contact: str | None = Field(None, max_length=120)
    phone: str | None = Field(None, max_length=20)
    email: Email | None = None
    lead_days: int = Field(5, ge=0, le=180)
    amc: bool = False


class VendorUpdate(Schema):
    name: str | None = Field(None, min_length=1, max_length=120)
    category: str | None = Field(None, min_length=1, max_length=80)
    contact: str | None = Field(None, max_length=120)
    phone: str | None = Field(None, max_length=20)
    email: Email | None = None
    rating: float | None = Field(None, ge=0, le=5)
    lead_days: int | None = Field(None, ge=0, le=180)
    amc: bool | None = None


class VendorOut(Schema):
    id: int
    name: str
    category: str
    contact: str | None
    phone: str | None
    email: str | None
    rating: float
    lead_days: int
    amc: bool


class EquipmentIn(Schema):
    tag: str | None = Field(None, max_length=20)  # generated from the name when left out
    name: str = Field(min_length=1, max_length=120)
    category: EquipmentCategory
    brand: str | None = Field(None, max_length=80)
    model: str | None = Field(None, max_length=80)
    zone: str | None = Field(None, max_length=30)
    purchased_on: Date | None = None  # today when left out
    cost: Money = Field(Decimal("0"), ge=0, max_digits=12, decimal_places=2)
    warranty_until: Date | None = None
    usage_hours: int = Field(0, ge=0)
    service_interval_hours: int = Field(500, ge=10)
    vendor_id: int | None = None
    next_service_on: Date | None = None


class ServiceDoneIn(Schema):
    """One completed service, logged from the equipment screen."""

    amount: Money = Field(ge=0, max_digits=12, decimal_places=2)
    vendor_id: int | None = None
    vendor_name: str | None = Field(None, max_length=120)  # a new vendor, created on the fly
    serviced_on: Date | None = None  # today when left out
    next_service_on: Date
    notes: str | None = Field(None, max_length=400)


class EquipmentUpdate(Schema):
    name: str | None = Field(None, min_length=1, max_length=120)
    zone: str | None = Field(None, max_length=30)
    warranty_until: Date | None = None
    service_interval_hours: int | None = Field(None, ge=10)
    status: EquipmentStatus | None = None
    vendor_id: int | None = None
    next_service_on: Date | None = None


class MeterIn(Schema):
    usage_hours: int = Field(ge=0)


class FaultIn(Schema):
    equipment_id: int
    issue: str = Field(min_length=4, max_length=500)
    severity: Severity
    reported_by: str = Field(min_length=1, max_length=80)
    role: ReporterRole = ReporterRole.staff


class FaultOut(Schema):
    id: int
    equipment_id: int
    reported_by: str
    role: ReporterRole
    issue: str
    severity: Severity
    created_at: UTCDateTime
    status: FaultStatus
    ticket_id: int | None


class EquipmentOut(Schema):
    id: int
    tag: str
    name: str
    category: EquipmentCategory
    brand: str | None
    model: str | None
    zone: str | None
    purchased: Date
    cost: Money
    warranty_until: Date | None
    usage_hours: int
    hours_since_service: int
    service_interval_hours: int
    last_service: UTCDateTime | None
    status: EquipmentStatus
    vendor_id: int | None
    vendor: str | None
    # health model
    health: int
    risk14: float
    service_due: int
    age_years: float
    in_warranty: bool
    reason: str
    open_faults: list[FaultOut]
    # simple service schedule
    next_service: Date | None
    due_in_days: int | None


class TicketIn(Schema):
    equipment_id: int
    fault_id: int | None = None
    type: TicketType
    vendor_id: int | None = None
    in_days: int = Field(0, ge=0, le=60)
    notes: str | None = Field(None, max_length=400)
    cost: Money | None = None


class TicketStatusIn(Schema):
    status: TicketStatus
    cost: Money | None = None  # final invoice amount when completing


class TicketOut(Schema):
    id: int
    code: str
    equipment_id: int
    equipment: str
    vendor_id: int | None
    vendor: str | None
    type: TicketType
    status: TicketStatus
    opened: UTCDateTime
    scheduled_for: UTCDateTime
    closed: UTCDateTime | None
    cost: Money
    notes: str
    next_service: Date | None
    sla_hours: int
    sla_breached: bool


# ── Inventory & procurement ────────────────────────────────────────────────


class InventoryIn(Schema):
    sku: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=160)
    category: InventoryCategory
    stock: int = Field(0, ge=0)
    reorder_point: int = Field(0, ge=0)
    unit_cost: PositiveMoney
    price: Money | None = None
    monthly_usage: float = Field(0, ge=0)
    vendor_id: int | None = None


class InventoryUpdate(Schema):
    name: str | None = Field(None, min_length=1, max_length=160)
    reorder_point: int | None = Field(None, ge=0)
    unit_cost: PositiveMoney | None = None
    price: Money | None = None
    monthly_usage: float | None = Field(None, ge=0)
    vendor_id: int | None = None


class StockAdjustIn(Schema):
    delta: int
    reason: str = Field(min_length=1, max_length=120)


class InventoryOut(Schema):
    id: int
    sku: str
    name: str
    category: InventoryCategory
    stock: int
    reorder_point: int
    unit_cost: Money
    price: Money | None
    monthly_usage: float
    vendor_id: int | None
    days_left: int
    low: bool
    suggest_qty: int


class POLineIn(Schema):
    name: str = Field(min_length=1, max_length=160)
    qty: int = Field(ge=1, le=10000)
    unit_cost: Money = Field(ge=0)
    inventory_item_id: int | None = None


class POIn(Schema):
    title: str = Field(min_length=3, max_length=120)
    vendor_id: int
    lines: list[POLineIn] = Field(min_length=1, max_length=30)
    reason: str = Field("", max_length=300)
    requested_by: str | None = Field(None, max_length=80)


class POStatusIn(Schema):
    status: POStatus


class POLineOut(Schema):
    name: str
    qty: int
    unit_cost: Money
    inventory_item_id: int | None


class POOut(Schema):
    id: int
    code: str
    title: str
    vendor_id: int
    vendor: str
    lines: list[POLineOut]
    total: Money
    status: POStatus
    requested_by: str
    created_at: UTCDateTime
    expected: UTCDateTime | None
    reason: str
    source: POSource


# ── Finance ────────────────────────────────────────────────────────────────


class ExpenseIn(Schema):
    category: TxCategory
    label: str = Field(min_length=1, max_length=200)
    amount: PositiveMoney
    method: PayMethod = PayMethod.Bank
    ts: datetime | None = None


class TransactionOut(Schema):
    id: int
    ts: UTCDateTime
    kind: TxKind
    label: str
    category: TxCategory
    amount: Money
    method: PayMethod


class ActivityOut(Schema):
    id: int
    ts: UTCDateTime
    kind: ActivityKind
    text: str
