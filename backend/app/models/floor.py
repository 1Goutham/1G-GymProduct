from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models.enums import (
    DeviceKind,
    Direction,
    EventSource,
    Method,
    PersonType,
    SessionKind,
    db_enum,
)
from app.models.people import Member, Trainer
from app.timeutil import utcnow


class Zone(Base):
    __tablename__ = "zones"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(30), unique=True)
    name: Mapped[str] = mapped_column(String(80))
    capacity: Mapped[int] = mapped_column(Integer)
    # floor-plan geometry in the frontend's 100×60 viewbox
    x: Mapped[int] = mapped_column(Integer, default=0)
    y: Mapped[int] = mapped_column(Integer, default=0)
    w: Mapped[int] = mapped_column(Integer, default=10)
    h: Mapped[int] = mapped_column(Integer, default=10)


class Device(Base):
    __tablename__ = "devices"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    model: Mapped[str] = mapped_column(String(80), default="Unknown")
    serial: Mapped[str] = mapped_column(String(64), unique=True)
    location: Mapped[str] = mapped_column(String(120), default="Unassigned")
    kind: Mapped[DeviceKind] = mapped_column(db_enum(DeviceKind, "device_kind"), default=DeviceKind.entry)
    ip: Mapped[str | None] = mapped_column(String(45))
    templates: Mapped[int] = mapped_column(Integer, default=0)
    firmware: Mapped[str | None] = mapped_column(String(80))
    source: Mapped[EventSource] = mapped_column(db_enum(EventSource, "event_source"), default=EventSource.adms)
    last_heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AttendanceEvent(Base):
    """Every punch from every terminal — including denied ones. Append-only."""

    __tablename__ = "attendance_events"
    __table_args__ = (
        Index("ix_attendance_member_ts", "member_id", "ts"),
        Index("ix_attendance_trainer_ts", "trainer_id", "ts"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime, index=True)
    device_id: Mapped[int | None] = mapped_column(ForeignKey("devices.id", ondelete="SET NULL"))
    person_type: Mapped[PersonType] = mapped_column(db_enum(PersonType, "person_type"))
    member_id: Mapped[int | None] = mapped_column(ForeignKey("members.id", ondelete="CASCADE"))
    trainer_id: Mapped[int | None] = mapped_column(ForeignKey("trainers.id", ondelete="CASCADE"))
    user_pin: Mapped[str] = mapped_column(String(32))  # the id the terminal sent
    name: Mapped[str] = mapped_column(String(120))
    direction: Mapped[Direction] = mapped_column(db_enum(Direction, "direction"))
    method: Mapped[Method] = mapped_column(db_enum(Method, "method"))
    verified: Mapped[bool] = mapped_column(Boolean)
    note: Mapped[str | None] = mapped_column(String(160))
    source: Mapped[EventSource] = mapped_column(db_enum(EventSource, "event_source"))

    device: Mapped[Device | None] = relationship()


class Presence(Base):
    """Who is inside right now — one row per person, maintained by ingest."""

    __tablename__ = "floor_presence"

    id: Mapped[int] = mapped_column(primary_key=True)
    person_key: Mapped[str] = mapped_column(String(40), unique=True)  # "m:12" / "t:3"
    person_type: Mapped[PersonType] = mapped_column(db_enum(PersonType, "person_type"))
    member_id: Mapped[int | None] = mapped_column(ForeignKey("members.id", ondelete="CASCADE"))
    trainer_id: Mapped[int | None] = mapped_column(ForeignKey("trainers.id", ondelete="CASCADE"))
    entered_at: Mapped[datetime] = mapped_column(DateTime, index=True)


class TrainerSession(Base):
    __tablename__ = "trainer_sessions"
    __table_args__ = (Index("ix_sessions_trainer_start", "trainer_id", "starts_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    trainer_id: Mapped[int] = mapped_column(ForeignKey("trainers.id", ondelete="CASCADE"))
    member_id: Mapped[int | None] = mapped_column(ForeignKey("members.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(String(120))
    kind: Mapped[SessionKind] = mapped_column(db_enum(SessionKind, "session_kind"))
    starts_at: Mapped[datetime] = mapped_column(DateTime)
    minutes: Mapped[int] = mapped_column(Integer)
    zone: Mapped[str | None] = mapped_column(String(30))
    capacity: Mapped[int | None] = mapped_column(Integer)
    booked: Mapped[int | None] = mapped_column(Integer)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    trainer: Mapped[Trainer] = relationship()
    member: Mapped[Member | None] = relationship()
