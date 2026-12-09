"""Staff, plans, members, subscriptions, invoices, payments, reminders."""

from datetime import date
from decimal import Decimal

from pydantic import Field, field_validator

from app.models.enums import (
    AccountStatus,
    Channel,
    Gender,
    MembershipStatus,
    PayMethod,
    ReminderKind,
    ReminderStatus,
    Role,
    TxCategory,
)
from app.schemas.base import Email, Money, PositiveMoney, Schema, UTCDateTime

PHONE_RE = r"^\+?[0-9 ()-]{7,20}$"


# ── Auth & staff ───────────────────────────────────────────────────────────


class LoginIn(Schema):
    email: Email
    password: str = Field(min_length=1, max_length=200)


class StaffOut(Schema):
    id: int
    name: str
    email: str
    role: Role
    trainer_id: int | None
    is_active: bool
    last_login_at: UTCDateTime | None


class TokenOut(Schema):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: StaffOut


class StaffCreate(Schema):
    name: str = Field(min_length=1, max_length=120)
    email: Email
    password: str = Field(min_length=8, max_length=200)
    role: Role
    trainer_id: int | None = None


class StaffUpdate(Schema):
    name: str | None = Field(None, min_length=1, max_length=120)
    role: Role | None = None
    trainer_id: int | None = None
    is_active: bool | None = None
    password: str | None = Field(None, min_length=8, max_length=200)


class PasswordChange(Schema):
    current_password: str
    new_password: str = Field(min_length=8, max_length=200)


# ── Plans ──────────────────────────────────────────────────────────────────


class PlanIn(Schema):
    code: str | None = Field(None, min_length=2, max_length=40, pattern=r"^[a-z0-9_-]+$")  # derived from the name when left out
    name: str = Field(min_length=1, max_length=80)
    duration_months: int = Field(ge=1, le=36)
    price: PositiveMoney
    offer_price: PositiveMoney | None = None
    offer_label: str | None = Field(None, max_length=60)
    offer_until: date | None = None


class PlanUpdate(Schema):
    """Send offerPrice: null to end an offer."""

    name: str | None = Field(None, min_length=1, max_length=80)
    duration_months: int | None = Field(None, ge=1, le=36)
    price: PositiveMoney | None = None
    is_active: bool | None = None
    offer_price: PositiveMoney | None = None
    offer_label: str | None = Field(None, max_length=60)
    offer_until: date | None = None


class PlanOut(Schema):
    id: int
    code: str
    name: str
    duration_months: int
    price: Money
    is_active: bool
    offer_price: Money | None
    offer_label: str | None
    offer_until: date | None
    offer_active: bool
    effective_price: Money  # what a sale today costs before any manual discount
    active_members: int  # members whose current plan is this one


# ── Members ────────────────────────────────────────────────────────────────


class MemberBase(Schema):
    name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=7, max_length=20, pattern=PHONE_RE)
    email: Email | None = None
    gender: Gender
    dob: date | None = None
    goal: str | None = Field(None, max_length=60)
    address: str | None = Field(None, max_length=255)
    emergency_contact: str | None = Field(None, max_length=120)
    notes: str | None = Field(None, max_length=2000)
    trainer_id: int | None = None

    @field_validator("dob")
    @classmethod
    def _dob(cls, v: date | None):
        if v and not (date(1920, 1, 1) <= v <= date.today()):
            raise ValueError("date of birth looks wrong")
        return v


class PaymentIn(Schema):
    amount: PositiveMoney | None = None  # default: the full balance
    method: PayMethod = PayMethod.UPI
    reference: str | None = Field(None, max_length=120)


class SellIn(Schema):
    plan_id: int
    start_date: date | None = None  # default: today, or the day after the current period ends
    discount: Money = Decimal("0")
    notes: str | None = Field(None, max_length=255)
    payment: PaymentIn | None = None  # collect now


class MemberCreate(MemberBase):
    biometric_id: str | None = Field(None, min_length=1, max_length=32, pattern=r"^[0-9A-Za-z]+$")
    joined_on: date | None = None
    subscription: SellIn | None = None  # sell a plan in the same request


class MemberUpdate(Schema):
    name: str | None = Field(None, min_length=1, max_length=120)
    phone: str | None = Field(None, min_length=7, max_length=20, pattern=PHONE_RE)
    email: Email | None = None
    gender: Gender | None = None
    dob: date | None = None
    goal: str | None = Field(None, max_length=60)
    address: str | None = Field(None, max_length=255)
    emergency_contact: str | None = Field(None, max_length=120)
    notes: str | None = Field(None, max_length=2000)
    trainer_id: int | None = None
    biometric_id: str | None = Field(None, min_length=1, max_length=32, pattern=r"^[0-9A-Za-z]+$")


class MemberRow(Schema):
    """One row of the Members table — field names match the frontend's MemberRow."""

    id: int
    code: str
    biometric_id: str
    name: str
    phone: str
    gender: Gender
    goal: str | None
    plan: str | None
    plan_id: int | None
    status: MembershipStatus
    account_status: AccountStatus
    expires: date | None
    joined: date
    visits30: int
    last_visit: UTCDateTime | None
    churn_risk: float
    balance_due: Money
    trainer_id: int | None
    trainer: str | None
    inside: bool
    has_photo: bool = False
    photo_url: str | None = None  # GET it with the same bearer token (proxy it through Next.js for <img>)


class PhotoOut(Schema):
    member_id: int
    content_type: str
    size_bytes: int
    sha256: str
    photo_url: str
    updated_at: UTCDateTime


class SubscriptionOut(Schema):
    id: int
    member_id: int
    plan_id: int
    plan: str
    start_date: date
    end_date: date
    price: Money
    discount: Money
    amount: Money
    frozen_days: int
    state: str  # upcoming | current | ended | cancelled
    renewed_from_id: int | None
    cancelled_at: UTCDateTime | None
    cancel_reason: str | None
    notes: str | None
    created_at: UTCDateTime


class FreezeIn(Schema):
    from_date: date
    to_date: date
    reason: str | None = Field(None, max_length=255)


class FreezeOut(Schema):
    id: int
    subscription_id: int
    from_date: date
    to_date: date
    days: int
    reason: str | None
    created_at: UTCDateTime


class CancelIn(Schema):
    reason: str | None = Field(None, max_length=255)


class InvoiceOut(Schema):
    id: int
    invoice_no: str
    member_id: int
    member: str
    phone: str
    subscription_id: int | None
    description: str
    category: TxCategory
    amount: Money
    gst_amount: Money
    amount_paid: Money
    balance: Money
    issued: date
    due: date
    status: str  # paid | due | overdue | void
    paid_at: UTCDateTime | None


class PaymentOut(Schema):
    id: int
    invoice_id: int
    member_id: int
    amount: Money
    method: PayMethod
    reference: str | None
    paid_at: UTCDateTime


class SaleOut(Schema):
    subscription: SubscriptionOut
    invoice: InvoiceOut


class AttendanceOut(Schema):
    id: int
    ts: UTCDateTime
    direction: str
    method: str
    verified: bool
    note: str | None
    device: str | None


class MemberDetail(MemberRow):
    email: str | None
    dob: date | None
    age: int | None
    address: str | None
    emergency_contact: str | None
    notes: str | None
    current_subscription: SubscriptionOut | None
    subscriptions: list[SubscriptionOut]
    freezes: list[FreezeOut]
    invoices: list[InvoiceOut]
    attendance: list[AttendanceOut]
    can_enter: bool
    gate_note: str | None


class MemberCreated(Schema):
    member: MemberDetail
    sale: SaleOut | None


class InvoiceCreate(Schema):
    """Ad-hoc charge: PT package, merchandise, locker…"""

    member_id: int
    description: str = Field(min_length=1, max_length=200)
    amount: PositiveMoney
    category: TxCategory = TxCategory.pt
    due_on: date | None = None
    payment: PaymentIn | None = None

    @field_validator("category")
    @classmethod
    def _rev(cls, v: TxCategory):
        if v not in (TxCategory.memberships, TxCategory.pt, TxCategory.retail, TxCategory.other_income):
            raise ValueError("invoices must use a revenue category")
        return v


# ── Reminders ──────────────────────────────────────────────────────────────


class NudgeIn(Schema):
    member_ids: list[int] = Field(min_length=1, max_length=5000)
    channel: Channel = Channel.whatsapp


class RemindInvoicesIn(Schema):
    invoice_ids: list[int] = Field(min_length=1, max_length=5000)
    channel: Channel = Channel.whatsapp


class ReminderOut(Schema):
    id: int
    member_id: int
    invoice_id: int | None
    kind: ReminderKind
    channel: Channel
    status: ReminderStatus
    message: str
    created_at: UTCDateTime
    sent_at: UTCDateTime | None
