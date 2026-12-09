"""One request for the topbar's global search: members, trainers, equipment, plans, invoices."""

from fastapi import APIRouter, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import joinedload

from app.models import Equipment, Invoice, Member, MemberPhoto, Plan, Trainer
from app.models.enums import InvoiceStatus
from app.security import DB, AnyStaff
from app.services import billing, membership, photos
from app.timeutil import today as local_today

router = APIRouter(tags=["search"])


@router.get("/search")
def search(_: AnyStaff, db: DB, q: str = Query(min_length=1, max_length=80), limit: int = Query(5, ge=1, le=20)) -> dict:
    term = q.strip()
    if len(term) < 2:
        return {"q": term, "members": [], "trainers": [], "equipment": [], "plans": [], "invoices": []}
    like = f"%{term}%"
    today = local_today()

    members = db.scalars(select(Member).where(membership.search_clause(term)).order_by(Member.name).limit(limit)).all()
    shas = dict(db.execute(select(MemberPhoto.member_id, MemberPhoto.sha256).where(MemberPhoto.member_id.in_([m.id for m in members]))).all()) if members else {}

    trainers = db.scalars(
        select(Trainer).where(Trainer.is_active.is_(True), or_(Trainer.name.ilike(like), Trainer.phone.ilike(like), Trainer.role.ilike(like))).order_by(Trainer.name).limit(limit)
    ).all()
    equipment = db.scalars(
        select(Equipment).where(or_(Equipment.name.ilike(like), Equipment.tag.ilike(like), Equipment.brand.ilike(like), Equipment.zone.ilike(like))).order_by(Equipment.name).limit(limit)
    ).all()
    plans = db.scalars(select(Plan).where(Plan.name.ilike(like)).order_by(Plan.is_active.desc(), Plan.duration_months).limit(limit)).all()
    invoices = db.scalars(
        select(Invoice).options(joinedload(Invoice.member)).where(Invoice.invoice_no.ilike(like)).order_by(Invoice.issued_on.desc()).limit(limit)
    ).all()

    return {
        "q": term,
        "members": [
            {
                "id": m.id,
                "name": m.name,
                "code": m.member_code,
                "phone": m.phone,
                "status": membership.member_status(m, today).value,
                "photoUrl": photos.photo_url(m.id, shas.get(m.id)),
            }
            for m in members
        ],
        "trainers": [{"id": t.id, "name": t.name, "role": t.role, "phone": t.phone, "photoUrl": photos.trainer_photo_url(t.id, t.photo_sha256)} for t in trainers],
        "equipment": [{"id": e.id, "name": e.name, "tag": e.tag, "zone": e.zone, "nextService": e.next_service_on} for e in equipment],
        "plans": [{"id": p.id, "name": p.name, "months": p.duration_months, "price": p.price_on(today), "isActive": p.is_active} for p in plans],
        "invoices": [
            {
                "id": i.id,
                "invoiceNo": i.invoice_no,
                "memberId": i.member_id,
                "member": i.member.name,
                "amount": i.amount,
                "status": "void" if i.status == InvoiceStatus.void else billing.invoice_status(i, today),
            }
            for i in invoices
        ],
    }
