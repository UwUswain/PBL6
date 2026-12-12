"""model evaluation on labelled test sets

Revision ID: 0005_evaluations
Revises: 0004_patient_profile
Create Date: 2026-12-10
"""
from alembic import op
import sqlalchemy as sa


revision = '0005_evaluations'
down_revision = '0004_patient_profile'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('evaluation_sets',
    sa.Column('name', sa.String(length=64), nullable=False),
    sa.Column('label', sa.String(length=200), nullable=False),
    sa.Column('case_count', sa.Integer(), nullable=False),
    sa.PrimaryKeyConstraint('name')
    )
    op.create_table('evaluations',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('set_name', sa.String(length=64), nullable=False),
    sa.Column('model_name', sa.String(length=64), nullable=False),
    sa.Column('state', sa.String(length=16), nullable=False),
    sa.Column('total', sa.Integer(), nullable=False),
    sa.Column('checkpoints_used', sa.Integer(), nullable=False),
    sa.Column('checkpoints_total', sa.Integer(), nullable=False),
    sa.Column('cases', sa.JSON(), nullable=False),
    sa.Column('summary', sa.JSON(), nullable=True),
    sa.Column('error', sa.String(length=1000), nullable=True),
    sa.Column('created_by', sa.Uuid(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('started_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['created_by'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_evaluations_state'), 'evaluations', ['state'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_evaluations_state'), table_name='evaluations')
    op.drop_table('evaluations')
    op.drop_table('evaluation_sets')
