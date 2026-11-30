"""add reply metrics and conversation pipeline tags

Revision ID: 9a4c2d7e1b30
Revises: 3b1e5c8a9f0d
Create Date: 2026-12-01

"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = '9a4c2d7e1b30'
down_revision: str | Sequence[str] | None = '3b1e5c8a9f0d'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    for col in ('llm_model', 'stt_provider', 'tts_provider', 'turn_detector'):
        op.add_column('conversations', sa.Column(col, sa.String(), nullable=True))
    op.create_table(
        'reply_metrics',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('conversation_id', sa.UUID(), nullable=False),
        sa.Column('turn', sa.Integer(), nullable=False),
        sa.Column('total', sa.Float(), nullable=True),
        sa.Column('stt', sa.Float(), nullable=True),
        sa.Column('eot', sa.Float(), nullable=True),
        sa.Column('llm', sa.Float(), nullable=True),
        sa.Column('tts', sa.Float(), nullable=True),
        sa.Column('input_tokens', sa.Integer(), nullable=False),
        sa.Column('output_tokens', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['conversation_id'], ['conversations.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_reply_metrics_conversation_id'), 'reply_metrics', ['conversation_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_reply_metrics_conversation_id'), table_name='reply_metrics')
    op.drop_table('reply_metrics')
    for col in ('turn_detector', 'tts_provider', 'stt_provider', 'llm_model'):
        op.drop_column('conversations', col)
