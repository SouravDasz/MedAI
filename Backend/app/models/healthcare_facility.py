from sqlalchemy import (
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.database.connection import Base


class HealthcareFacility(Base):
    __tablename__ = "healthcare_facilities"
    __table_args__ = (
        UniqueConstraint(
            "osm_type",
            "osm_id",
            name="uq_healthcare_facility_osm_identity",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    osm_type = Column(String(16), nullable=False)
    osm_id = Column(String(32), nullable=False)
    name = Column(String(255), nullable=True)
    category = Column(String(100), nullable=True)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    city = Column(String(120), nullable=True)
    postcode = Column(String(20), nullable=True)
    address = Column(Text, nullable=True)
    phone = Column(String(120), nullable=True)
    email = Column(String(255), nullable=True)
    website = Column(String(500), nullable=True)
    opening_hours = Column(Text, nullable=True)
    speciality = Column(Text, nullable=True)
    last_seen_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    last_enrichment_attempt_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    field_sources = relationship(
        "HealthcareFacilityFieldSource",
        back_populates="facility",
        cascade="all, delete-orphan",
    )
    sources = relationship(
        "HealthcareFacilitySource",
        back_populates="facility",
        cascade="all, delete-orphan",
    )
    enrichment_job = relationship(
        "HealthcareEnrichmentJob",
        back_populates="facility",
        cascade="all, delete-orphan",
        uselist=False,
    )


class HealthcareFacilitySource(Base):
    __tablename__ = "healthcare_facility_sources"
    __table_args__ = (
        UniqueConstraint(
            "facility_id",
            "source_name",
            "source_record_id",
            name="uq_healthcare_facility_source_record",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    facility_id = Column(
        Integer,
        ForeignKey("healthcare_facilities.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    source_name = Column(String(80), nullable=False)
    source_record_id = Column(String(255), nullable=False)
    source_url = Column(Text, nullable=True)
    license = Column(Text, nullable=True)
    match_status = Column(String(24), nullable=False)
    matching_confidence = Column(Float, nullable=True)
    last_checked_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    facility = relationship("HealthcareFacility", back_populates="sources")


class HealthcareFacilityFieldSource(Base):
    __tablename__ = "healthcare_facility_field_sources"
    __table_args__ = (
        UniqueConstraint(
            "facility_id",
            "field_name",
            "source_name",
            "source_record_id",
            name="uq_healthcare_field_source",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    facility_id = Column(
        Integer,
        ForeignKey("healthcare_facilities.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    field_name = Column(String(40), nullable=False, index=True)
    field_value = Column(Text, nullable=True)
    source_name = Column(String(80), nullable=False)
    source_record_id = Column(String(255), nullable=False)
    source_url = Column(Text, nullable=True)
    license = Column(Text, nullable=True)
    verification_status = Column(String(24), nullable=False)
    matching_confidence = Column(Float, nullable=True)
    last_checked_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    last_verified_at = Column(DateTime(timezone=True), nullable=True)

    facility = relationship("HealthcareFacility", back_populates="field_sources")


class HealthcareEnrichmentJob(Base):
    __tablename__ = "healthcare_enrichment_jobs"
    __table_args__ = (
        UniqueConstraint(
            "facility_id",
            name="uq_healthcare_enrichment_job_facility",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    facility_id = Column(
        Integer,
        ForeignKey("healthcare_facilities.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    status = Column(String(20), nullable=False, default="pending")
    attempts = Column(Integer, nullable=False, default=0)
    last_error = Column(Text, nullable=True)
    available_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    facility = relationship("HealthcareFacility", back_populates="enrichment_job")


class HealthcareProviderSearchCache(Base):
    __tablename__ = "healthcare_provider_search_cache"
    __table_args__ = (
        UniqueConstraint(
            "source_name",
            "query_key",
            "country_code",
            name="uq_healthcare_provider_query",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    source_name = Column(String(80), nullable=False)
    query_key = Column(String(255), nullable=False)
    country_code = Column(String(2), nullable=False)
    response_json = Column(Text, nullable=False)
    checked_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    expires_at = Column(DateTime(timezone=True), nullable=False)
