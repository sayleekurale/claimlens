"""add assistant requests

Revision ID: f5eb6663611e
Revises: 2674cc6ac2b2
Create Date: 2026-12-12 19:19:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "f5eb6663611e"
down_revision: str | Sequence[str] | None = "2674cc6ac2b2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "assistant_requests",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_assistant_requests_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_assistant_requests")),
    )
    # Per-user rolling window (and the user_id foreign key, as its leading column).
    op.create_index(
        "ix_assistant_requests_user_id_created_at",
        "assistant_requests",
        ["user_id", "created_at"],
        unique=False,
    )
    # Global daily count and the cleanup of old rows.
    op.create_index(
        "ix_assistant_requests_created_at", "assistant_requests", ["created_at"], unique=False
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index("ix_assistant_requests_created_at", table_name="assistant_requests")
    op.drop_index("ix_assistant_requests_user_id_created_at", table_name="assistant_requests")
    op.drop_table("assistant_requests")
