"""equipment.next_service_on and service_tickets.next_service_on

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-09

Servicing is now logged as a dated record (amount, vendor, next service date). The
next date lives on the machine, indexed, so the due list and the daily reminder are
a range scan. Existing machines get a date projected from their hour meter.
"""

from datetime import date, timedelta
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: Union[str, Sequence[str], None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("equipment") as b:
        b.add_column(sa.Column("next_service_on", sa.Date(), nullable=True))
        b.create_index("ix_equipment_next_service_on", ["next_service_on"])
    with op.batch_alter_table("service_tickets") as b:
        b.add_column(sa.Column("next_service_on", sa.Date(), nullable=True))

    conn = op.get_bind()
    today = date.today()
    rows = conn.execute(sa.text("SELECT id, purchased_on, usage_hours, hours_since_service, service_interval_hours FROM equipment")).all()
    for eid, purchased, usage, since, interval in rows:
        if isinstance(purchased, str):
            purchased = date.fromisoformat(purchased[:10])
        days_owned = max(1, (today - purchased).days)
        per_day = max(1.0, (usage or 0) / days_owned)
        left_days = round(((interval or 500) - (since or 0)) / per_day)
        nxt = today + timedelta(days=max(-30, min(180, left_days)))
        conn.execute(sa.text("UPDATE equipment SET next_service_on = :d WHERE id = :i"), {"d": nxt, "i": eid})


def downgrade() -> None:
    with op.batch_alter_table("service_tickets") as b:
        b.drop_column("next_service_on")
    with op.batch_alter_table("equipment") as b:
        b.drop_index("ix_equipment_next_service_on")
        b.drop_column("next_service_on")
