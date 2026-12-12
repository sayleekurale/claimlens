from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Identity,
    Index,
    Numeric,
    Text,
    false,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from app.models.enums import ClaimStatus


class Claim(Base):
    __tablename__ = "claims"
    __table_args__ = (Index("ix_claims_status_filed_at", "status", "filed_at"),)

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    claim_number: Mapped[str] = mapped_column(Text, unique=True)
    policy_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("policies.id", ondelete="RESTRICT"), index=True
    )
    type: Mapped[str] = mapped_column(Text)
    amount_claimed: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    amount_approved: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    status: Mapped[ClaimStatus] = mapped_column(
        Enum(ClaimStatus, name="claim_status", values_callable=lambda e: [m.value for m in e])
    )
    incident_date: Mapped[date] = mapped_column(Date)
    filed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reviewed_by: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    is_synthetic: Mapped[bool] = mapped_column(Boolean, server_default=false())
