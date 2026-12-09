from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Date, DateTime, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base, Money
from app.models.enums import (
    Channel,
    InvoiceStatus,
    PayMethod,
    ReminderKind,
    ReminderStatus,
    TxCategory,
    TxKind,
    db_enum,
)
from app.models.people import Member
from app.timeutil import utcnow


class Invoice(Base):
    __tablename__ = "invoices"
    __table_args__ = (Index("ix_invoices_status_due", "status", "due_on"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    invoice_no: Mapped[str] = mapped_column(String(20), unique=True)  # INV-5201
    member_id: Mapped[int] = mapped_column(ForeignKey("members.id", ondelete="CASCADE"), index=True)
    subscription_id: Mapped[int | None] = mapped_column(ForeignKey("subscriptions.id", ondelete="SET NULL"))
    description: Mapped[str] = mapped_column(String(200))
    category: Mapped[TxCategory] = mapped_column(db_enum(TxCategory, "tx_category"), default=TxCategory.memberships)
    amount: Mapped[Money]  # GST-inclusive total
    gst_amount: Mapped[Money]
    amount_paid: Mapped[Money] = mapped_column(default=Decimal("0"))
    issued_on: Mapped[date] = mapped_column(Date)
    due_on: Mapped[date] = mapped_column(Date)
    # open/paid/void are stored; "due" vs "overdue" is derived from due_on
    status: Mapped[InvoiceStatus] = mapped_column(db_enum(InvoiceStatus, "invoice_status"), default=InvoiceStatus.open)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime)
    voided_at: Mapped[datetime | None] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    member: Mapped[Member] = relationship()
    payments: Mapped[list["Payment"]] = relationship(back_populates="invoice", order_by="Payment.paid_at")

    @property
    def balance(self) -> Decimal:
        return self.amount - self.amount_paid


class Payment(Base):
    __tablename__ = "payments"

    id: Mapped[int] = mapped_column(primary_key=True)
    invoice_id: Mapped[int] = mapped_column(ForeignKey("invoices.id", ondelete="CASCADE"), index=True)
    member_id: Mapped[int] = mapped_column(ForeignKey("members.id", ondelete="CASCADE"), index=True)
    amount: Mapped[Money]
    method: Mapped[PayMethod] = mapped_column(db_enum(PayMethod, "pay_method"))
    reference: Mapped[str | None] = mapped_column(String(120))  # UPI ref / card txn id
    paid_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    received_by_id: Mapped[int | None] = mapped_column(ForeignKey("staff_users.id", ondelete="SET NULL"))

    invoice: Mapped[Invoice] = relationship(back_populates="payments")


class Transaction(Base):
    """The general ledger. Finance reports are GROUP BYs over this table."""

    __tablename__ = "transactions"
    __table_args__ = (Index("ix_transactions_ts_kind", "ts", "kind"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    kind: Mapped[TxKind] = mapped_column(db_enum(TxKind, "tx_kind"))
    category: Mapped[TxCategory] = mapped_column(db_enum(TxCategory, "tx_category"))
    label: Mapped[str] = mapped_column(String(200))
    amount: Mapped[Money]
    method: Mapped[PayMethod] = mapped_column(db_enum(PayMethod, "pay_method"))
    payment_id: Mapped[int | None] = mapped_column(ForeignKey("payments.id", ondelete="SET NULL"))
    ref_type: Mapped[str | None] = mapped_column(String(40))  # service_ticket | purchase_order | …
    ref_id: Mapped[int | None] = mapped_column()
    created_by_id: Mapped[int | None] = mapped_column(ForeignKey("staff_users.id", ondelete="SET NULL"))


class Reminder(Base):
    """Outbox of messages to members. A sender (WhatsApp/SMS provider) drains `queued` rows."""

    __tablename__ = "reminders"
    __table_args__ = (Index("ix_reminders_member_kind", "member_id", "kind", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    member_id: Mapped[int] = mapped_column(ForeignKey("members.id", ondelete="CASCADE"))
    invoice_id: Mapped[int | None] = mapped_column(ForeignKey("invoices.id", ondelete="SET NULL"))
    kind: Mapped[ReminderKind] = mapped_column(db_enum(ReminderKind, "reminder_kind"))
    channel: Mapped[Channel] = mapped_column(db_enum(Channel, "channel"))
    status: Mapped[ReminderStatus] = mapped_column(db_enum(ReminderStatus, "reminder_status"), default=ReminderStatus.queued)
    dedupe_key: Mapped[str | None] = mapped_column(String(80), unique=True)  # stops the daily job double-sending
    message: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime)
    error: Mapped[str | None] = mapped_column(String(255))
