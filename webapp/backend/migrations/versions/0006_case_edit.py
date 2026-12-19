"""case soft-delete reason, idempotency key for case creation

Revision ID: 0006_case_edit
Revises: 0005_evaluations
Create Date: 2026-12-18
"""
from alembic import op
import sqlalchemy as sa


revision = '0006_case_edit'
down_revision = '0005_evaluations'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('cases', sa.Column('delete_reason', sa.String(500), nullable=True))
    op.add_column('cases', sa.Column('idempotency_key', sa.String(64), nullable=True))
    op.create_index('uq_cases_owner_idempotency', 'cases', ['owner_id', 'idempotency_key'], unique=True)


def downgrade() -> None:
    op.drop_index('uq_cases_owner_idempotency', table_name='cases')
    with op.batch_alter_table('cases') as batch:  # batch: SQLite cannot drop columns in place
        batch.drop_column('idempotency_key')
        batch.drop_column('delete_reason')
