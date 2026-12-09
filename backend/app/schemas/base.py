import re
from datetime import datetime
from decimal import Decimal
from typing import Annotated

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    PlainSerializer,
    computed_field,
)
from pydantic.alias_generators import to_camel


class Schema(BaseModel):
    """camelCase on the wire (matches the Next.js types), snake_case in Python. Both accepted on input.

    FastAPI serialises responses by alias; `model_dump()` stays snake_case so it can feed ORM constructors.
    """

    model_config = ConfigDict(
        alias_generator=to_camel,
        validate_by_name=True,
        validate_by_alias=True,
        from_attributes=True,
    )


def _utc(dt: datetime) -> str:
    return dt.isoformat() + "Z" if dt.tzinfo is None else dt.isoformat()


# Decimals travel as JSON numbers; naive UTC datetimes get a trailing Z.
Money = Annotated[Decimal, PlainSerializer(float, return_type=float, when_used="json")]
UTCDateTime = Annotated[datetime, PlainSerializer(_utc, return_type=str, when_used="json")]
PositiveMoney = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2), PlainSerializer(float, return_type=float, when_used="json")]


def _email(v: str) -> str:
    v = v.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[a-z]{2,}", v):
        raise ValueError("not a valid email address")
    return v


# A pragmatic check (no DNS / IDNA rules) — keeps `email-validator` out of the install.
Email = Annotated[str, Field(max_length=190), AfterValidator(_email)]


class Page[T](Schema):
    items: list[T]
    total: int
    page: int
    size: int

    @computed_field
    @property
    def has_more(self) -> bool:
        return self.page * self.size < self.total


class CursorPage[T](Schema):
    """Newest first. Pass `nextCursor` back as `cursor` for the next (older) page; null = no more."""

    items: list[T]
    next_cursor: str | None
    size: int


class Ok(Schema):
    ok: bool = True
    message: str | None = None


class Count(Schema):
    count: int
