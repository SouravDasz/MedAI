
from sqlalchemy import (
    Column,
    Integer,
    String,
    Float,
    Numeric,
    ForeignKey
)
from sqlalchemy.orm import relationship

from app.database.connection import Base


class LabParameter(Base):
    __tablename__ = "lab_parameters"

    id = Column(Integer, primary_key=True, index=True)

    report_id = Column(
        Integer,
        ForeignKey("lab_reports.id", ondelete="CASCADE"),
        nullable=False,
        index=True
    )

    parameter_name = Column(String(150), nullable=False)

    measured_value = Column(Numeric(12, 4), nullable=False)

    unit = Column(String(50), nullable=True)

    reference_min = Column(Numeric(12, 4), nullable=True)

    reference_max = Column(Numeric(12, 4), nullable=True)

    reference_range_text = Column(String(100), nullable=True)

    status = Column(
        String(20),
        default="unknown",
        nullable=False
    )

    extraction_confidence = Column(Float, nullable=True)

    # Relationship
    report = relationship(
        "LabReport",
        back_populates="parameters"
    )
