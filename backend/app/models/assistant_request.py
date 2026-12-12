from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, Identity, Index, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class AssistantRequest(Base):
    """One accepted question to the policy assistant, kept to enforce its rate limits.

    Rows older than the longest limit window are deleted on later writes.
    """

    __tablename__ = "assistant_requests"
    __table_args__ = (
        # Per-user rolling window; also serves as the index on the user_id foreign key.
        Index("ix_assistant_requests_user_id_created_at", "user_id", "created_at"),
        # Global daily count and the cleanup delete.
        Index("ix_assistant_requests_created_at", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
