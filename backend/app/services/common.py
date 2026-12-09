import uuid
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.orm import Session

from app.models import ActivityLog
from app.models.enums import ActivityKind


class AppError(Exception):
    """A business-rule failure; rendered as {"detail": message} with `status`."""

    status = 400

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class NotFound(AppError):
    status = 404


class Conflict(AppError):
    status = 409


def get_or_404[T](db: Session, model: type[T], id_: int, label: str | None = None) -> T:
    obj = db.get(model, id_)
    if obj is None:
        raise NotFound(f"{label or model.__name__} {id_} not found")
    return obj


def log(db: Session, kind: ActivityKind, text: str, actor_id: int | None = None) -> None:
    db.add(ActivityLog(kind=kind, text=text[:300], actor_id=actor_id))


def temp_code() -> str:
    return "tmp-" + uuid.uuid4().hex[:12]


def assign_code(db: Session, obj, attr: str, prefix: str, base: int) -> str:
    """Give a row a human code derived from its id (INV-5201, PO-1042, M1001)."""
    setattr(obj, attr, temp_code())
    db.add(obj)
    db.flush()
    code = f"{prefix}{base + obj.id}"
    setattr(obj, attr, code)
    return code


def money(x) -> Decimal:
    return Decimal(str(x)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
