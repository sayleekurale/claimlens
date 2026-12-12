from decimal import Decimal

from sqlalchemy import BigInteger, Boolean, ForeignKey, Identity, Index, Numeric, SmallInteger, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class InsuredPerson(Base):
    __tablename__ = "insured_persons"
    __table_args__ = (Index("ix_insured_persons_region_smoker", "region", "smoker"),)

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    user_id: Mapped[int | None] = mapped_column(
        BigInteger, ForeignKey("users.id", ondelete="SET NULL"), index=True
    )
    age: Mapped[int] = mapped_column(SmallInteger)
    sex: Mapped[str] = mapped_column(Text)
    bmi: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    children: Mapped[int] = mapped_column(SmallInteger)
    smoker: Mapped[bool] = mapped_column(Boolean)
    region: Mapped[str] = mapped_column(Text)
    annual_charges: Mapped[Decimal] = mapped_column(Numeric(12, 2))
