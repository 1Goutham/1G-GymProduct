"""member read cache: members.expires_on and members.last_visit_at

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-08

Every member list, status count and reminder query used to aggregate the whole
subscription and attendance history. These two indexed columns cache the answer;
the application keeps them current and the nightly job re-derives them.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: Union[str, Sequence[str], None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("members") as b:
        b.add_column(sa.Column("expires_on", sa.Date(), nullable=True))
        b.add_column(sa.Column("last_visit_at", sa.DateTime(), nullable=True))
        b.create_index("ix_members_expires_on", ["expires_on"])
        b.create_index("ix_members_last_visit_at", ["last_visit_at"])
    op.execute(
        "UPDATE members SET expires_on = ("
        " SELECT MAX(s.end_date) FROM subscriptions s WHERE s.member_id = members.id AND s.cancelled_at IS NULL)"
    )
    op.execute(
        "UPDATE members SET last_visit_at = ("
        " SELECT MAX(a.ts) FROM attendance_events a WHERE a.member_id = members.id AND a.verified = 1)"
    )


def downgrade() -> None:
    with op.batch_alter_table("members") as b:
        b.drop_index("ix_members_last_visit_at")
        b.drop_index("ix_members_expires_on")
        b.drop_column("last_visit_at")
        b.drop_column("expires_on")
