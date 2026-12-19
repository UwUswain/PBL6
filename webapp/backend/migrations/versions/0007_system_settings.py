"""system settings (one row): accept new AI jobs, upload limit, storage quota

Revision ID: 0007_system_settings
Revises: 0006_case_edit
Create Date: 2026-12-18
"""
from alembic import op
import sqlalchemy as sa


revision = '0007_system_settings'
down_revision = '0006_case_edit'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'system_settings',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('accept_jobs', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('max_upload_mb', sa.Integer(), nullable=False, server_default='600'),
        sa.Column('storage_quota_gb', sa.Integer(), nullable=True),
        sa.Column('version', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column('updated_by', sa.Uuid(), sa.ForeignKey('users.id'), nullable=True),
    )


def downgrade() -> None:
    op.drop_table('system_settings')
