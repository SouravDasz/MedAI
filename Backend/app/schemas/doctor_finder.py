
from datetime import datetime
from pydantic import BaseModel, Field
from typing import Optional


class HealthcareFieldSourceResponse(BaseModel):
    value: str | None = None
    source_name: str
    source_record_id: str | None = None
    source_url: str | None = None
    license: str | None = None
    verification_status: str
    matching_confidence: float | None = None
    last_checked_at: datetime | None = None
    last_verified_at: datetime | None = None


class HealthcareSourceResponse(BaseModel):
    source_name: str
    source_record_id: str
    source_url: str | None = None
    license: str | None = None
    match_status: str
    matching_confidence: float | None = None
    last_checked_at: datetime | None = None


class PlaceResponse(BaseModel):
    id: int
    name: str
    category: str
    distance_km: float

    latitude: float
    longitude: float

    address: Optional[str] = None
    phone: Optional[str] = None
    website: Optional[str] = None
    opening_hours: Optional[str] = None
    speciality: Optional[str] = None
    facility_id: int | None = None
    osm_type: str | None = None
    osm_id: str | None = None
    field_sources: dict[str, list[HealthcareFieldSourceResponse]] = Field(
        default_factory=dict,
    )
    enrichment_pending: bool = False


class HealthcareFacilityDetailsResponse(BaseModel):
    facility_id: int
    osm_type: str
    osm_id: str
    name: str | None = None
    category: str | None = None
    latitude: float
    longitude: float
    address: str | None = None
    phone: str | None = None
    email: str | None = None
    website: str | None = None
    opening_hours: str | None = None
    speciality: str | None = None
    field_sources: dict[str, list[HealthcareFieldSourceResponse]] = Field(
        default_factory=dict,
    )
    sources: list[HealthcareSourceResponse] = Field(default_factory=list)
    enrichment_status: str | None = None

class HealthcareSearchResponse(BaseModel):
    total: int
    radius_km: float
    category: str
    places: list[PlaceResponse]


class GeocodingResultResponse(BaseModel):
    display_name: str
    latitude: float
    longitude: float
    address: dict[str, str] = Field(default_factory=dict)
