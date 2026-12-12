"""add viewer role

Revision ID: 823b08982b75
Revises: f5eb6663611e
Create Date: 2026-12-13 02:44:14.963372

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "823b08982b75"
down_revision: str | Sequence[str] | None = "f5eb6663611e"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add the read-only 'viewer' value to the user_role enum."""
    # Allowed inside a transaction since Postgres 12; the value is not used in this migration.
    op.execute("ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'viewer'")


def downgrade() -> None:
    """Remove 'viewer' from user_role.

    Postgres cannot drop a value from an enum, so the type is rebuilt without it. Viewer
    accounts cannot exist under the old type and are deleted first; every foreign key to
    users is ON DELETE CASCADE or SET NULL, so their tokens and assistant requests go with them.
    """
    op.execute("DELETE FROM users WHERE role = 'viewer'")
    op.execute("ALTER TYPE user_role RENAME TO user_role_old")
    op.execute("CREATE TYPE user_role AS ENUM ('admin', 'analyst', 'customer')")
    op.execute("ALTER TABLE users ALTER COLUMN role TYPE user_role USING role::text::user_role")
    op.execute("DROP TYPE user_role_old")
