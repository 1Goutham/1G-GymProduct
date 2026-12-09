from typing import Literal

from fastapi import APIRouter
from sqlalchemy import func, select, update

from app.models import Notification
from app.pagination import PageNo, PageSize, paginate
from app.schemas.base import Page, Schema, UTCDateTime
from app.security import DB, AnyStaff
from app.services import notifications
from app.services.common import get_or_404
from app.timeutil import utcnow

router = APIRouter(tags=["notifications"])


class NotificationOut(Schema):
    id: int
    kind: str
    title: str
    body: str | None
    href: str
    created_at: UTCDateTime
    read_at: UTCDateTime | None


class NotificationPage(Page[NotificationOut]):
    unread: int


def _out(n: Notification) -> NotificationOut:
    return NotificationOut(id=n.id, kind=n.kind, title=n.title, body=n.body, href=n.href, created_at=n.created_at, read_at=n.read_at)


@router.get("/notifications", response_model=NotificationPage)
def list_notifications(
    _: AnyStaff,
    db: DB,
    status: Literal["unread", "read", "all"] = "unread",
    kind: Literal["service", "renewal", "dues", "offer"] | None = None,
    q: str | None = None,
    page: PageNo = 1,
    size: PageSize = 10,
):
    """Brings notifications up to date first, then lists them, newest first."""
    notifications.sync(db)
    db.commit()
    stmt = select(Notification)
    if status == "unread":
        stmt = stmt.where(Notification.read_at.is_(None))
    elif status == "read":
        stmt = stmt.where(Notification.read_at.is_not(None))
    if kind:
        stmt = stmt.where(Notification.kind == kind)
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(Notification.title.ilike(like) | Notification.body.ilike(like))
    rows, total = paginate(db, stmt.order_by(Notification.created_at.desc(), Notification.id.desc()), page, size)
    unread = db.scalar(select(func.count()).where(Notification.read_at.is_(None))) or 0
    return NotificationPage(items=[_out(n) for n in rows], total=total, page=page, size=size, unread=unread)


@router.post("/notifications/{notification_id}/read", response_model=NotificationOut)
def mark_read(notification_id: int, user: AnyStaff, db: DB):
    n = get_or_404(db, Notification, notification_id, "Notification")
    if n.read_at is None:
        n.read_at = utcnow()
        n.read_by_id = user.id
        db.commit()
    return _out(n)


@router.post("/notifications/read-all")
def mark_all_read(user: AnyStaff, db: DB):
    done = db.execute(update(Notification).where(Notification.read_at.is_(None)).values(read_at=utcnow(), read_by_id=user.id)).rowcount
    db.commit()
    return {"marked": done or 0}
