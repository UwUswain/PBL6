"""patient identity and contact details, soft-delete reason

Revision ID: 0004_patient_profile
Revises: 0003_cases
Create Date: 2026-12-08
"""
from alembic import op
import sqlalchemy as sa


revision = '0004_patient_profile'
down_revision = '0003_cases'
branch_labels = None
depends_on = None

COLUMNS = [
    ('full_name', sa.String(200)), ('date_of_birth', sa.Date()), ('phone', sa.String(20)), ('email', sa.String(200)),
    ('address', sa.String(500)), ('emergency_name', sa.String(200)), ('emergency_phone', sa.String(20)),
    ('delete_reason', sa.String(500)),
]


def upgrade() -> None:
    for name, type_ in COLUMNS:
        op.add_column('patients', sa.Column(name, type_, nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('patients') as batch:  # batch: SQLite cannot drop columns in place
        for name, _ in reversed(COLUMNS):
            batch.drop_column(name)
