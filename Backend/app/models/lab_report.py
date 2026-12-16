from sqlalchemy import Column,String,Integer,Text,Date,DateTime,ForeignKey
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship
from sqlalchemy import JSON


from app.database.connection import Base



class LabReport(Base):
    __tablename__ = "lab_reports"

    id = Column(Integer, primary_key=True, index=True)

    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True
    )

    original_filename = Column(String(255), nullable=False)

    file_path = Column(String(500), nullable=False)

    file_type = Column(String(20), nullable=False)

    report_date = Column(Date, nullable=True)

    extracted_text = Column(Text, nullable=True)

    processing_status = Column(
        String(30),
        default="uploaded",
        nullable=False
    )

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False
    )

    # Relationships
    user = relationship("User", back_populates="lab_reports")

    parameters = relationship(
        "LabParameter",
        back_populates="report",
        cascade="all, delete-orphan"
    )

    report_type = Column(String(100), nullable=True, index=True)
    summary = Column(Text, nullable=True)
    suggestions = Column(JSON, nullable=True)