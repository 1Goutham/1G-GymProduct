from datetime import date, datetime, time
from decimal import Decimal

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    Numeric,
    String,
    Text,
    Time,
)
from sqlalchemy.dialects.mysql import MEDIUMBLOB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base, Money
from app.models.enums import AccountStatus, Gender, Role, db_enum
from app.timeutil import utcnow


class StaffUser(Base):
    """People who log in to the ERP."""

    __tablename__ = "staff_users"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(190), unique=True)
    password_hash: Mapped[str] = mapped_column(String(100))
    role: Mapped[Role] = mapped_column(db_enum(Role, "staff_role"))
    trainer_id: Mapped[int | None] = mapped_column(ForeignKey("trainers.id", ondelete="SET NULL"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime)


class Plan(Base):
    __tablename__ = "plans"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    duration_months: Mapped[int] = mapped_column(Integer)
    price: Mapped[Money]  # GST-inclusive
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    # A limited-time offer: new sales use offer_price until offer_until (inclusive; None = until removed)
    offer_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    offer_label: Mapped[str | None] = mapped_column(String(60))
    offer_until: Mapped[date | None] = mapped_column(Date)

    def offer_active(self, today: date) -> bool:
        return self.offer_price is not None and (self.offer_until is None or self.offer_until >= today)

    def price_on(self, today: date) -> Decimal:
        return self.offer_price if self.offer_active(today) else self.price


class Trainer(Base):
    __tablename__ = "trainers"

    id: Mapped[int] = mapped_column(primary_key=True)
    biometric_id: Mapped[str] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str | None] = mapped_column(String(20))
    role: Mapped[str] = mapped_column(String(60))
    specialties: Mapped[list[str]] = mapped_column(JSON, default=list)
    rating: Mapped[Decimal] = mapped_column(Numeric(2, 1), default=Decimal("4.5"))
    years: Mapped[int] = mapped_column(Integer, default=0)
    shift_start: Mapped[time] = mapped_column(Time)
    shift_end: Mapped[time] = mapped_column(Time)
    monthly_salary: Mapped[Money]
    pt_rate: Mapped[Money]
    hue: Mapped[int] = mapped_column(Integer, default=210)
    on_leave: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    # cached from staff-room punches
    on_floor: Mapped[bool] = mapped_column(Boolean, default=False)
    last_punch_at: Mapped[datetime | None] = mapped_column(DateTime)
    # hash of the current photo (TrainerPhoto), so lists build versioned photo URLs without a join
    photo_sha256: Mapped[str | None] = mapped_column(String(64))


class Member(Base):
    __tablename__ = "members"

    id: Mapped[int] = mapped_column(primary_key=True)
    member_code: Mapped[str] = mapped_column(String(20), unique=True)  # shown as M1001
    biometric_id: Mapped[str] = mapped_column(String(32), unique=True)  # PIN on the terminal
    name: Mapped[str] = mapped_column(String(120), index=True)
    phone: Mapped[str] = mapped_column(String(20), unique=True)
    email: Mapped[str | None] = mapped_column(String(190))
    gender: Mapped[Gender] = mapped_column(db_enum(Gender, "gender"))
    dob: Mapped[date | None] = mapped_column(Date)
    goal: Mapped[str | None] = mapped_column(String(60))
    address: Mapped[str | None] = mapped_column(String(255))
    emergency_contact: Mapped[str | None] = mapped_column(String(120))
    notes: Mapped[str | None] = mapped_column(Text)
    trainer_id: Mapped[int | None] = mapped_column(ForeignKey("trainers.id", ondelete="SET NULL"), index=True)
    joined_on: Mapped[date] = mapped_column(Date)
    account_status: Mapped[AccountStatus] = mapped_column(db_enum(AccountStatus, "account_status"), default=AccountStatus.active)
    # Denormalised read caches (indexed). Source of truth: subscriptions / attendance_events.
    # Kept current by services.membership.sync_expiry and services.floor.ingest; re-derived nightly.
    expires_on: Mapped[date | None] = mapped_column(Date, index=True)  # MAX(end_date) of live subscriptions
    last_visit_at: Mapped[datetime | None] = mapped_column(DateTime, index=True)  # last verified punch
    # scored nightly by jobs.score_churn
    churn_risk: Mapped[Decimal] = mapped_column(Numeric(3, 2), default=Decimal("0"))
    churn_scored_at: Mapped[datetime | None] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    trainer: Mapped[Trainer | None] = relationship()
    subscriptions: Mapped[list["Subscription"]] = relationship(
        back_populates="member", order_by="Subscription.start_date", cascade="all, delete-orphan"
    )
    freezes: Mapped[list["Freeze"]] = relationship(back_populates="member", order_by="Freeze.from_date", cascade="all, delete-orphan")


class Subscription(Base):
    """One paid membership period. Renewals add rows; history is never overwritten."""

    __tablename__ = "subscriptions"
    __table_args__ = (Index("ix_subscriptions_member_end", "member_id", "end_date"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    member_id: Mapped[int] = mapped_column(ForeignKey("members.id", ondelete="CASCADE"))
    plan_id: Mapped[int] = mapped_column(ForeignKey("plans.id"))
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date, index=True)  # inclusive; pushed out by freezes
    price: Mapped[Money]  # list price at the time of sale
    discount: Mapped[Money] = mapped_column(default=Decimal("0"))
    frozen_days: Mapped[int] = mapped_column(Integer, default=0)
    renewed_from_id: Mapped[int | None] = mapped_column(ForeignKey("subscriptions.id", ondelete="SET NULL"))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime)
    cancel_reason: Mapped[str | None] = mapped_column(String(255))
    notes: Mapped[str | None] = mapped_column(String(255))
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("staff_users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    member: Mapped[Member] = relationship(back_populates="subscriptions")
    plan: Mapped[Plan] = relationship()

    @property
    def amount(self) -> Decimal:
        return self.price - self.discount


class Freeze(Base):
    """A pause. Days frozen are added to the subscription's end date."""

    __tablename__ = "freezes"

    id: Mapped[int] = mapped_column(primary_key=True)
    member_id: Mapped[int] = mapped_column(ForeignKey("members.id", ondelete="CASCADE"), index=True)
    subscription_id: Mapped[int] = mapped_column(ForeignKey("subscriptions.id", ondelete="CASCADE"))
    from_date: Mapped[date] = mapped_column(Date)
    to_date: Mapped[date] = mapped_column(Date)  # inclusive
    reason: Mapped[str | None] = mapped_column(String(255))
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("staff_users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    member: Mapped[Member] = relationship(back_populates="freezes")

    @property
    def days(self) -> int:
        return (self.to_date - self.from_date).days + 1


class TrainerPhoto(Base):
    """Trainer photo as a BLOB, kept out of the trainers table like member photos."""

    __tablename__ = "trainer_photos"

    trainer_id: Mapped[int] = mapped_column(ForeignKey("trainers.id", ondelete="CASCADE"), primary_key=True)
    content: Mapped[bytes] = mapped_column(LargeBinary().with_variant(MEDIUMBLOB(), "mysql"), deferred=True)
    content_type: Mapped[str] = mapped_column(String(30))
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    uploaded_by_id: Mapped[int | None] = mapped_column(ForeignKey("staff_users.id", ondelete="SET NULL"))
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class MemberPhoto(Base):
    """Member photo as a BLOB — its own table so member queries never drag image bytes along."""

    __tablename__ = "member_photos"

    member_id: Mapped[int] = mapped_column(ForeignKey("members.id", ondelete="CASCADE"), primary_key=True)
    # BLOB caps at 64 KB in MySQL; MEDIUMBLOB holds up to 16 MB.
    content: Mapped[bytes] = mapped_column(LargeBinary().with_variant(MEDIUMBLOB(), "mysql"), deferred=True)
    content_type: Mapped[str] = mapped_column(String(30))
    size_bytes: Mapped[int] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64))
    uploaded_by_id: Mapped[int | None] = mapped_column(ForeignKey("staff_users.id", ondelete="SET NULL"))
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
