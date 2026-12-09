"""Model → response-schema mapping, including derived fields."""

from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.models import (
    AttendanceEvent,
    Equipment,
    InventoryItem,
    Invoice,
    Member,
    MemberPhoto,
    Presence,
    PurchaseOrder,
    ServiceTicket,
    Subscription,
    Trainer,
    TrainerSession,
)
from app.models.enums import Direction, TicketStatus
from app.schemas import crm, ops
from app.services import billing, membership, photos
from app.services.assets import Cover, Health
from app.timeutil import local_hour, to_local, utcnow
from app.timeutil import today as local_today


def hours(t) -> float:
    return t.hour + t.minute / 60


def subscription_out(s: Subscription, today: date | None = None) -> crm.SubscriptionOut:
    today = today or local_today()
    state = (
        "cancelled"
        if s.cancelled_at
        else "upcoming"
        if s.start_date > today
        else "ended"
        if s.end_date < today
        else "current"
    )
    return crm.SubscriptionOut(
        id=s.id,
        member_id=s.member_id,
        plan_id=s.plan_id,
        plan=s.plan.name,
        start_date=s.start_date,
        end_date=s.end_date,
        price=s.price,
        discount=s.discount,
        amount=s.amount,
        frozen_days=s.frozen_days,
        state=state,
        renewed_from_id=s.renewed_from_id,
        cancelled_at=s.cancelled_at,
        cancel_reason=s.cancel_reason,
        notes=s.notes,
        created_at=s.created_at,
    )


def invoice_out(i: Invoice, today: date | None = None) -> crm.InvoiceOut:
    return crm.InvoiceOut(
        id=i.id,
        invoice_no=i.invoice_no,
        member_id=i.member_id,
        member=i.member.name,
        phone=i.member.phone,
        subscription_id=i.subscription_id,
        description=i.description,
        category=i.category,
        amount=i.amount,
        gst_amount=i.gst_amount,
        amount_paid=i.amount_paid,
        balance=i.balance,
        issued=i.issued_on,
        due=i.due_on,
        status=billing.invoice_status(i, today),
        paid_at=i.paid_at,
    )


def member_detail(db: Session, m: Member) -> crm.MemberDetail:
    today = local_today()
    now = utcnow()
    cur = membership.current_subscription(m, today)
    visits30 = db.scalar(
        select(func.count()).where(
            AttendanceEvent.member_id == m.id,
            AttendanceEvent.direction == Direction.in_,
            AttendanceEvent.verified.is_(True),
            AttendanceEvent.ts >= now - timedelta(days=30),
        )
    )
    invoices = db.scalars(select(Invoice).options(joinedload(Invoice.member)).where(Invoice.member_id == m.id).order_by(Invoice.issued_on.desc(), Invoice.id.desc())).all()
    events = db.scalars(
        select(AttendanceEvent).options(joinedload(AttendanceEvent.device)).where(AttendanceEvent.member_id == m.id).order_by(AttendanceEvent.ts.desc()).limit(30)
    ).all()
    inside = db.scalar(select(Presence.id).where(Presence.member_id == m.id)) is not None
    ent = membership.entitlement(m, today)
    sha = db.scalar(select(MemberPhoto.sha256).where(MemberPhoto.member_id == m.id))
    age = None
    if m.dob:
        age = today.year - m.dob.year - ((today.month, today.day) < (m.dob.month, m.dob.day))
    return crm.MemberDetail(
        id=m.id,
        code=m.member_code,
        biometric_id=m.biometric_id,
        name=m.name,
        phone=m.phone,
        gender=m.gender,
        goal=m.goal,
        plan=cur.plan.name if cur else None,
        plan_id=cur.plan_id if cur else None,
        status=membership.member_status(m, today),
        account_status=m.account_status,
        expires=membership.member_expires(m),
        joined=m.joined_on,
        visits30=visits30 or 0,
        last_visit=m.last_visit_at,
        churn_risk=float(m.churn_risk),
        balance_due=sum((i.balance for i in invoices if i.status.value == "open"), start=0),
        trainer_id=m.trainer_id,
        trainer=m.trainer.name if m.trainer else None,
        inside=inside,
        has_photo=sha is not None,
        photo_url=photos.photo_url(m.id, sha),
        email=m.email,
        dob=m.dob,
        age=age,
        address=m.address,
        emergency_contact=m.emergency_contact,
        notes=m.notes,
        current_subscription=subscription_out(cur, today) if cur else None,
        subscriptions=[subscription_out(s, today) for s in sorted(m.subscriptions, key=lambda s: s.start_date, reverse=True)],
        freezes=[
            crm.FreezeOut(id=f.id, subscription_id=f.subscription_id, from_date=f.from_date, to_date=f.to_date, days=f.days, reason=f.reason, created_at=f.created_at)
            for f in sorted(m.freezes, key=lambda f: f.from_date, reverse=True)
        ],
        invoices=[invoice_out(i, today) for i in invoices],
        attendance=[
            crm.AttendanceOut(id=e.id, ts=e.ts, direction=e.direction.value, method=e.method.value, verified=e.verified, note=e.note, device=e.device.name if e.device else None)
            for e in events
        ],
        can_enter=ent.allowed,
        gate_note=ent.reason,
    )


def trainer_out(t: Trainer, clients: int) -> ops.TrainerOut:
    return ops.TrainerOut(
        id=t.id,
        biometric_id=t.biometric_id,
        name=t.name,
        phone=t.phone,
        role=t.role,
        specialties=t.specialties or [],
        rating=float(t.rating),
        years=t.years,
        shift=ops.Shift(start=hours(t.shift_start), end=hours(t.shift_end)),
        clients=clients,
        monthly_salary=t.monthly_salary,
        pt_rate=t.pt_rate,
        hue=t.hue,
        on_floor=t.on_floor,
        last_punch=t.last_punch_at,
        on_leave=t.on_leave,
        is_active=t.is_active,
        photo_url=photos.trainer_photo_url(t.id, t.photo_sha256),
    )


def session_out(s: TrainerSession) -> ops.SessionOut:
    return ops.SessionOut(
        id=s.id,
        trainer_id=s.trainer_id,
        trainer=s.trainer.name,
        member_id=s.member_id,
        member=s.member.name if s.member else None,
        title=s.title,
        kind=s.kind,
        starts_at=s.starts_at,
        date=to_local(s.starts_at).date(),
        start=round(local_hour(s.starts_at), 4),
        minutes=s.minutes,
        zone=s.zone,
        capacity=s.capacity,
        booked=s.booked,
        cancelled=s.cancelled_at is not None,
    )


def fault_out(f) -> ops.FaultOut:
    return ops.FaultOut.model_validate(f, from_attributes=True)


def equipment_out(e: Equipment, h: Health) -> ops.EquipmentOut:
    return ops.EquipmentOut(
        id=e.id,
        tag=e.tag,
        name=e.name,
        category=e.category,
        brand=e.brand,
        model=e.model,
        zone=e.zone,
        purchased=e.purchased_on,
        cost=e.cost,
        warranty_until=e.warranty_until,
        usage_hours=e.usage_hours,
        hours_since_service=e.hours_since_service,
        service_interval_hours=e.service_interval_hours,
        last_service=e.last_service_at,
        status=e.status,
        vendor_id=e.vendor_id,
        vendor=e.vendor.name if e.vendor else None,
        health=h.health,
        risk14=h.risk14,
        service_due=h.service_due,
        age_years=h.age_years,
        in_warranty=h.in_warranty,
        reason=h.reason,
        open_faults=[fault_out(f) for f in h.open_faults],
        next_service=e.next_service_on,
        due_in_days=(e.next_service_on - local_today()).days if e.next_service_on else None,
    )


def ticket_out(t: ServiceTicket) -> ops.TicketOut:
    breached = t.status != TicketStatus.completed and (utcnow() - t.opened_at).total_seconds() / 3600 > t.sla_hours
    return ops.TicketOut(
        id=t.id,
        code=f"ST-{t.id}",
        equipment_id=t.equipment_id,
        equipment=t.equipment.name,
        vendor_id=t.vendor_id,
        vendor=t.vendor.name if t.vendor else None,
        type=t.type,
        status=t.status,
        opened=t.opened_at,
        scheduled_for=t.scheduled_for,
        closed=t.closed_at,
        cost=t.cost,
        notes=t.notes,
        next_service=t.next_service_on,
        sla_hours=t.sla_hours,
        sla_breached=breached,
    )


def inventory_out(i: InventoryItem, c: Cover) -> ops.InventoryOut:
    return ops.InventoryOut(
        id=i.id,
        sku=i.sku,
        name=i.name,
        category=i.category,
        stock=i.stock,
        reorder_point=i.reorder_point,
        unit_cost=i.unit_cost,
        price=i.price,
        monthly_usage=float(i.monthly_usage),
        vendor_id=i.vendor_id,
        days_left=c.days_left,
        low=c.low,
        suggest_qty=c.suggest_qty,
    )


def po_out(po: PurchaseOrder) -> ops.POOut:
    return ops.POOut(
        id=po.id,
        code=po.po_no,
        title=po.title,
        vendor_id=po.vendor_id,
        vendor=po.vendor.name,
        lines=[ops.POLineOut(name=l.name, qty=l.qty, unit_cost=l.unit_cost, inventory_item_id=l.inventory_item_id) for l in po.lines],
        total=po.total,
        status=po.status,
        requested_by=po.requested_by,
        created_at=po.created_at,
        expected=po.expected_at,
        reason=po.reason,
        source=po.source,
    )
