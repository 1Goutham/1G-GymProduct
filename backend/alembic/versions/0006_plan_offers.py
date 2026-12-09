"""plans: offer_price, offer_label, offer_until

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-09
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0006"
down_revision: Union[str, Sequence[str], None] = "0005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("plans") as b:
        b.add_column(sa.Column("offer_price", sa.Numeric(12, 2), nullable=True))
        b.add_column(sa.Column("offer_label", sa.String(60), nullable=True))
        b.add_column(sa.Column("offer_until", sa.Date(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("plans") as b:
        b.drop_column("offer_until")
        b.drop_column("offer_label")
        b.drop_column("offer_price")
