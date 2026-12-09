from enum import StrEnum

from sqlalchemy import Enum as SAEnum


def db_enum(cls: type[StrEnum], name: str) -> SAEnum:
    """A MySQL ENUM storing the *values* (e.g. "in-service"), not the member names."""
    return SAEnum(cls, name=name, values_callable=lambda e: [x.value for x in e], validate_strings=True)


class Role(StrEnum):
    owner = "owner"
    manager = "manager"
    frontdesk = "frontdesk"
    trainer = "trainer"


ROLE_RANK = {Role.trainer: 0, Role.frontdesk: 1, Role.manager: 2, Role.owner: 3}


class Gender(StrEnum):
    F = "F"
    M = "M"
    O = "O"  # noqa: E741


class AccountStatus(StrEnum):
    active = "active"
    cancelled = "cancelled"


class MembershipStatus(StrEnum):
    """Derived — never stored. Matches the frontend's MemberStatus plus `none`."""

    active = "active"
    expiring = "expiring"
    expired = "expired"
    frozen = "frozen"
    none = "none"  # never bought a plan


class InvoiceStatus(StrEnum):
    open = "open"
    paid = "paid"
    void = "void"


class PayMethod(StrEnum):
    UPI = "UPI"
    Card = "Card"
    Cash = "Cash"
    Bank = "Bank"


class TxKind(StrEnum):
    in_ = "in"
    out = "out"


class TxCategory(StrEnum):
    # revenue
    memberships = "memberships"
    pt = "pt"
    retail = "retail"
    other_income = "other_income"
    # expenses
    payroll = "payroll"
    rent = "rent"
    utilities = "utilities"
    maintenance = "maintenance"
    marketing = "marketing"
    procurement = "procurement"
    other_expense = "other_expense"


REVENUE_CATEGORIES = [TxCategory.memberships, TxCategory.pt, TxCategory.retail, TxCategory.other_income]
EXPENSE_CATEGORIES = [
    TxCategory.payroll,
    TxCategory.rent,
    TxCategory.utilities,
    TxCategory.maintenance,
    TxCategory.marketing,
    TxCategory.procurement,
    TxCategory.other_expense,
]


class ReminderKind(StrEnum):
    renewal = "renewal"
    dues = "dues"
    winback = "winback"
    trainer_checkin = "trainer_checkin"


class Channel(StrEnum):
    whatsapp = "whatsapp"
    sms = "sms"
    trainer = "trainer"


class ReminderStatus(StrEnum):
    queued = "queued"
    sent = "sent"
    failed = "failed"


class PersonType(StrEnum):
    member = "member"
    trainer = "trainer"
    staff = "staff"
    unknown = "unknown"


class Direction(StrEnum):
    in_ = "in"
    out = "out"


class Method(StrEnum):
    face = "face"
    finger = "finger"
    palm = "palm"
    card = "card"


class DeviceKind(StrEnum):
    entry = "entry"
    exit = "exit"
    staff = "staff"


class EventSource(StrEnum):
    adms = "adms"
    webhook = "webhook"
    manual = "manual"
    seed = "seed"


class SessionKind(StrEnum):
    pt = "pt"
    class_ = "class"
    assessment = "assessment"


class EquipmentCategory(StrEnum):
    cardio = "Cardio"
    strength = "Strength"
    free_weights = "Free weights"
    functional = "Functional"
    facility = "Facility"


class EquipmentStatus(StrEnum):
    operational = "operational"
    attention = "attention"
    down = "down"


class Severity(StrEnum):
    low = "low"
    medium = "medium"
    high = "high"


class ReporterRole(StrEnum):
    member = "member"
    trainer = "trainer"
    staff = "staff"
    ai = "ai"


class FaultStatus(StrEnum):
    open = "open"
    in_service = "in-service"
    resolved = "resolved"


class TicketType(StrEnum):
    preventive = "preventive"
    breakdown = "breakdown"
    amc = "amc"


class TicketStatus(StrEnum):
    scheduled = "scheduled"
    in_progress = "in-progress"
    awaiting_parts = "awaiting-parts"
    completed = "completed"


class InventoryCategory(StrEnum):
    supplements = "Supplements"
    consumables = "Consumables"
    merchandise = "Merchandise"
    spares = "Spares"


class POStatus(StrEnum):
    draft = "draft"
    pending = "pending"
    approved = "approved"
    ordered = "ordered"
    received = "received"
    rejected = "rejected"


class POSource(StrEnum):
    manual = "manual"
    ai = "ai"


class ActivityKind(StrEnum):
    equipment = "equipment"
    service = "service"
    purchase = "purchase"
    finance = "finance"
    member = "member"
    device = "device"
    ai = "ai"
