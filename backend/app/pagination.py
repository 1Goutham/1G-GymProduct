"""Pagination.

* `page`/`size` (offset) for bounded, filterable lists: members, invoices, equipment, POs…
  Returns `total` so the UI can show "Showing 50 of 1,240".
* Keyset cursors for append-only logs that grow forever: attendance, ledger, activity,
  reminders. `OFFSET 100000` makes MySQL read and discard 100k rows; a cursor is an
  index seek, so the 500th page costs the same as the first.
"""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import Query
from sqlalchemy import Select, and_, func, or_, select
from sqlalchemy.orm import Session

from app.services.common import AppError

MAX_SIZE = 200

PageNo = Annotated[int, Query(ge=1, description="1-based page number")]
PageSize = Annotated[int, Query(ge=1, le=MAX_SIZE, description=f"rows per page (max {MAX_SIZE})")]
Cursor = Annotated[str | None, Query(max_length=40, description="`nextCursor` from the previous page")]


def paginate(db: Session, stmt: Select, page: int, size: int, *, scalars: bool = True) -> tuple[list, int]:
    """Run `stmt` for one page and count the whole result set."""
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    res = db.execute(stmt.offset((page - 1) * size).limit(size))
    return (list(res.scalars().unique()) if scalars else list(res.all())), total


def _encode(ts: datetime, id_: int) -> str:
    return f"{int(ts.replace(tzinfo=UTC).timestamp())}.{id_}"


def _decode(cursor: str) -> tuple[datetime, int]:
    try:
        secs, id_ = cursor.split(".", 1)
        return datetime.fromtimestamp(int(secs), UTC).replace(tzinfo=None), int(id_)
    except (ValueError, OverflowError):
        raise AppError("Invalid cursor") from None


def keyset(db: Session, stmt: Select, ts_col, id_col, cursor: str | None, size: int) -> tuple[list, str | None]:
    """Newest-first page on (ts, id). Returns (rows, next_cursor or None)."""
    if cursor:
        ts, id_ = _decode(cursor)
        stmt = stmt.where(or_(ts_col < ts, and_(ts_col == ts, id_col < id_)))
    rows = list(db.scalars(stmt.order_by(ts_col.desc(), id_col.desc()).limit(size + 1)).unique())
    more = len(rows) > size
    rows = rows[:size]
    if not more or not rows:
        return rows, None
    last = rows[-1]
    return rows, _encode(getattr(last, ts_col.key), getattr(last, id_col.key))
