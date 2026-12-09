"""Time helpers.

Convention: every DATETIME column holds *naive UTC*. Calendar dates that the
gym reasons about (membership start/end, invoice due dates) are DATE columns in
the gym's local time zone (Asia/Kolkata by default).
"""

import calendar
from datetime import UTC, date, datetime, time, timedelta

from app.config import settings


def utcnow() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None, microsecond=0)


def to_local(dt: datetime) -> datetime:
    return dt.replace(tzinfo=UTC).astimezone(settings.tz)


def today() -> date:
    return datetime.now(settings.tz).date()


def local_day_bounds(d: date) -> tuple[datetime, datetime]:
    """UTC (naive) [start, end) of a local calendar day."""
    start = datetime.combine(d, time.min, tzinfo=settings.tz).astimezone(UTC).replace(tzinfo=None)
    return start, start + timedelta(days=1)


def local_to_utc(d: date, hour: float) -> datetime:
    """Local date + fractional hour (6.5 = 06:30) → naive UTC."""
    local = datetime.combine(d, time.min, tzinfo=settings.tz) + timedelta(seconds=round(hour * 3600))
    return local.astimezone(UTC).replace(tzinfo=None)


def local_hour(dt: datetime) -> float:
    """Fractional local hour of a naive-UTC datetime."""
    l = to_local(dt)
    return l.hour + l.minute / 60 + l.second / 3600


def parse_any(value: str | int | float | None) -> datetime | None:
    """Accept ISO strings (with or without offset) or epoch seconds/millis → naive UTC.

    Naive ISO strings are interpreted as gym-local time (device clocks are local).
    Sub-second precision is dropped: DATETIME columns hold whole seconds, and
    duplicate-punch detection compares timestamps exactly.
    """
    if value is None:
        return None
    if isinstance(value, (int, float)):
        secs = value / 1000 if value > 1e11 else value
        return datetime.fromtimestamp(int(secs), UTC).replace(tzinfo=None)
    try:
        dt = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=settings.tz)
    return dt.astimezone(UTC).replace(tzinfo=None, microsecond=0)


def add_months(d: date, months: int) -> date:
    """Calendar month arithmetic, clamped to the month's last day (31 Jan + 1 → 28/29 Feb)."""
    y, m = divmod(d.month - 1 + months, 12)
    year, month = d.year + y, m + 1
    return d.replace(year=year, month=month, day=min(d.day, calendar.monthrange(year, month)[1]))
