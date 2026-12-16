import asyncio
import json
import logging
import re
import time
import unicodedata
from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher
from urllib.parse import quote

import httpx
from sqlalchemy import update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database.connection import SessionLocal
from app.models.healthcare_facility import (
    HealthcareEnrichmentJob,
    HealthcareFacility,
    HealthcareFacilityFieldSource,
    HealthcareProviderSearchCache,
    HealthcareFacilitySource,
)


logger = logging.getLogger(__name__)

BED_LIVE_SEARCH_URL = "https://bed.live/api/v1/search"
BED_LIVE_FACILITIES_URL = "https://bed.live/api/v1/facilities"
BED_LIVE_ATTRIBUTION = (
    "Data from bed.live (bed.live) via OpenStreetMap (ODbL) and Wikidata (CC0)"
)
BED_LIVE_LICENSE_NOTICE = (
    "bed.live attribution is required; underlying source licenses may also apply."
)
OSM_LICENSE_NOTICE = (
    "Open Database License (ODbL); credit OpenStreetMap contributors."
)

ENRICHMENT_FIELDS = (
    "phone",
    "email",
    "address",
    "website",
    "opening_hours",
    "speciality",
)
BED_LIVE_FIELDS = ("phone", "email", "address", "website")
ENRICHMENT_CACHE_DAYS = 30
MAX_PENDING_JOBS = 25
MAX_JOBS_PER_SEARCH = 2
MAX_MATCH_DISTANCE_KM = 0.25
REVIEW_MATCH_DISTANCE_KM = 1.5
ACCEPTED_MATCH_CONFIDENCE = 0.95
BED_LIVE_USER_AGENT = "MedAI/1.0 (healthcare facility enrichment)"

_bed_live_lock = asyncio.Lock()
_provider_query_lock = asyncio.Lock()
_last_bed_live_request = 0.0
_background_worker_lock = asyncio.Lock()


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def normalize_facility_name(value: str | None) -> str:
    if not value:
        return ""
    normalized = unicodedata.normalize("NFKC", value).casefold()
    return re.sub(r"[^\w]+", " ", normalized, flags=re.UNICODE).strip()


def _valid_coordinate(value: object, minimum: float, maximum: float) -> float | None:
    if isinstance(value, bool):
        return None
    try:
        coordinate = float(value)
    except (TypeError, ValueError):
        return None
    if not minimum <= coordinate <= maximum:
        return None
    return coordinate


def _distance_km(
    latitude: float,
    longitude: float,
    other_latitude: float,
    other_longitude: float,
) -> float:
    from math import atan2, cos, radians, sin, sqrt

    earth_radius_km = 6371.0
    latitude_delta = radians(other_latitude - latitude)
    longitude_delta = radians(other_longitude - longitude)
    value = (
        sin(latitude_delta / 2) ** 2
        + cos(radians(latitude))
        * cos(radians(other_latitude))
        * sin(longitude_delta / 2) ** 2
    )
    return earth_radius_km * 2 * atan2(sqrt(value), sqrt(1 - value))


def score_bed_live_match(
    place: dict,
    candidate: dict,
) -> tuple[str | None, float, float | None]:
    place_name = normalize_facility_name(place.get("name"))
    candidate_name = normalize_facility_name(candidate.get("name"))
    if not place_name or not candidate_name:
        return None, 0.0, None

    latitude = _valid_coordinate(place.get("latitude"), -90, 90)
    longitude = _valid_coordinate(place.get("longitude"), -180, 180)
    candidate_latitude = _valid_coordinate(candidate.get("lat"), -90, 90)
    candidate_longitude = _valid_coordinate(candidate.get("lng"), -180, 180)
    if None in (latitude, longitude, candidate_latitude, candidate_longitude):
        return None, 0.0, None

    distance_km = _distance_km(
        latitude,
        longitude,
        candidate_latitude,
        candidate_longitude,
    )
    name_similarity = SequenceMatcher(
        None,
        place_name,
        candidate_name,
    ).ratio()

    place_city = normalize_facility_name(place.get("city"))
    candidate_city = normalize_facility_name(candidate.get("city"))
    city_conflict = bool(
        place_city and candidate_city and place_city != candidate_city
    )
    exact_name = place_name == candidate_name

    if (
        exact_name
        and not city_conflict
        and distance_km <= MAX_MATCH_DISTANCE_KM
    ):
        confidence = 0.99 - 0.04 * (
            distance_km / MAX_MATCH_DISTANCE_KM
        )
        return "MATCHED", round(confidence, 3), distance_km

    if name_similarity >= 0.78 and distance_km <= REVIEW_MATCH_DISTANCE_KM:
        proximity_score = max(0.0, 1 - distance_km / REVIEW_MATCH_DISTANCE_KM)
        confidence = 0.7 * name_similarity + 0.3 * proximity_score
        if city_conflict:
            confidence -= 0.2
        return "REVIEW", round(confidence, 3), distance_km

    return None, round(name_similarity, 3), distance_km


def _record_url(osm_type: str, osm_id: str) -> str:
    return f"https://www.openstreetmap.org/{osm_type}/{osm_id}"


def _upsert_field_source(
    db: Session,
    *,
    facility_id: int,
    field_name: str,
    field_value: str | None,
    source_name: str,
    source_record_id: str,
    source_url: str | None,
    license_text: str | None,
    verification_status: str,
    confidence: float | None = None,
) -> None:
    source = (
        db.query(HealthcareFacilityFieldSource)
        .filter_by(
            facility_id=facility_id,
            field_name=field_name,
            source_name=source_name,
            source_record_id=source_record_id,
        )
        .one_or_none()
    )
    if source is None:
        source = HealthcareFacilityFieldSource(
            facility_id=facility_id,
            field_name=field_name,
            source_name=source_name,
            source_record_id=source_record_id,
        )
        db.add(source)

    source.field_value = field_value
    source.source_url = source_url
    source.license = license_text
    source.verification_status = verification_status
    source.matching_confidence = confidence
    source.last_checked_at = _utcnow()


def _upsert_facility_source(
    db: Session,
    *,
    facility_id: int,
    source_name: str,
    source_record_id: str,
    source_url: str | None,
    license_text: str | None,
    match_status: str,
    confidence: float | None,
) -> None:
    source = (
        db.query(HealthcareFacilitySource)
        .filter_by(
            facility_id=facility_id,
            source_name=source_name,
            source_record_id=source_record_id,
        )
        .one_or_none()
    )
    if source is None:
        source = HealthcareFacilitySource(
            facility_id=facility_id,
            source_name=source_name,
            source_record_id=source_record_id,
        )
        db.add(source)

    source.source_url = source_url
    source.license = license_text
    source.match_status = match_status
    source.matching_confidence = confidence
    source.last_checked_at = _utcnow()


def _enqueue_facility(db: Session, facility: HealthcareFacility) -> bool:
    if not facility.name or facility.name.casefold() == "unnamed healthcare facility":
        return False

    now = _utcnow()
    latest_attempt = _as_utc(facility.last_enrichment_attempt_at)
    if latest_attempt and now - latest_attempt < timedelta(days=ENRICHMENT_CACHE_DAYS):
        job = (
            db.query(HealthcareEnrichmentJob)
            .filter_by(facility_id=facility.id, status="pending")
            .first()
        )
        return job is not None

    job = (
        db.query(HealthcareEnrichmentJob)
        .filter_by(facility_id=facility.id)
        .one_or_none()
    )
    if job is not None and job.status in ("pending", "running"):
        updated_at = _as_utc(job.updated_at)
        if (
            job.status == "running"
            and updated_at
            and now - updated_at > timedelta(minutes=10)
        ):
            job.status = "pending"
            job.available_at = now
        return True

    pending_count = (
        db.query(HealthcareEnrichmentJob)
        .filter(HealthcareEnrichmentJob.status.in_(("pending", "running")))
        .count()
    )
    if pending_count >= MAX_PENDING_JOBS:
        return False

    if job is None:
        job = HealthcareEnrichmentJob(
            facility_id=facility.id,
            status="pending",
            attempts=0,
            available_at=now,
        )
        db.add(job)
    else:
        job.status = "pending"
        job.attempts = 0
        job.last_error = None
        job.available_at = now
    return True


def cache_openstreetmap_facilities(
    db: Session,
    places: list[dict],
) -> tuple[list[dict], bool]:
    queued_any = False
    now = _utcnow()

    for place in places:
        osm_type = str(place.get("osm_type") or "node")
        osm_id = str(place.get("osm_id", place.get("id", "")))
        facility = (
            db.query(HealthcareFacility)
            .filter_by(osm_type=osm_type, osm_id=osm_id)
            .one_or_none()
        )
        if facility is None:
            facility = HealthcareFacility(
                osm_type=osm_type,
                osm_id=osm_id,
                latitude=place["latitude"],
                longitude=place["longitude"],
            )
            db.add(facility)
            db.flush()

        facility.name = place.get("name")
        facility.category = place.get("category")
        facility.latitude = place["latitude"]
        facility.longitude = place["longitude"]
        facility.city = place.get("city")
        facility.postcode = place.get("postcode")
        facility.address = place.get("address")
        facility.phone = place.get("phone")
        facility.email = place.get("email")
        facility.website = place.get("website")
        facility.opening_hours = place.get("opening_hours")
        facility.speciality = place.get("speciality")
        facility.last_seen_at = now

        osm_record_id = f"{osm_type}/{osm_id}"
        osm_url = _record_url(osm_type, osm_id)
        _upsert_facility_source(
            db,
            facility_id=facility.id,
            source_name="OpenStreetMap",
            source_record_id=osm_record_id,
            source_url=osm_url,
            license_text=OSM_LICENSE_NOTICE,
            match_status="PRIMARY",
            confidence=1.0,
        )
        for field_name in ENRICHMENT_FIELDS:
            value = place.get(field_name)
            value = value.strip() if isinstance(value, str) else None
            _upsert_field_source(
                db,
                facility_id=facility.id,
                field_name=field_name,
                field_value=value or None,
                source_name="OpenStreetMap",
                source_record_id=osm_record_id,
                source_url=osm_url,
                license_text=OSM_LICENSE_NOTICE,
                verification_status="UNVERIFIED" if value else "MISSING",
                confidence=1.0,
            )

        missing_enrichment = any(
            not (place.get(field_name) or "").strip()
            for field_name in BED_LIVE_FIELDS
        )
        if missing_enrichment:
            queued_any = _enqueue_facility(db, facility) or queued_any

        db.flush()
        place["facility_id"] = facility.id
        place["field_sources"] = _serialize_field_sources(db, facility.id)
        place["enrichment_pending"] = bool(
            db.query(HealthcareEnrichmentJob)
            .filter(
                HealthcareEnrichmentJob.facility_id == facility.id,
                HealthcareEnrichmentJob.status.in_(("pending", "running")),
            )
            .first()
        )
        apply_cached_supplementary_fields(place, db, facility.id)

    db.commit()
    return places, queued_any


def _serialize_field_sources(db: Session, facility_id: int) -> dict[str, list[dict]]:
    rows = (
        db.query(HealthcareFacilityFieldSource)
        .filter_by(facility_id=facility_id)
        .order_by(HealthcareFacilityFieldSource.source_name)
        .all()
    )
    serialized: dict[str, list[dict]] = {}
    for row in rows:
        serialized.setdefault(row.field_name, []).append(
            {
                "value": row.field_value,
                "source_name": row.source_name,
                "source_record_id": row.source_record_id,
                "source_url": row.source_url,
                "license": row.license,
                "verification_status": row.verification_status,
                "matching_confidence": row.matching_confidence,
                "last_checked_at": row.last_checked_at,
                "last_verified_at": row.last_verified_at,
            }
        )
    return serialized


def apply_cached_supplementary_fields(
    place: dict,
    db: Session,
    facility_id: int,
) -> None:
    for field_name in ENRICHMENT_FIELDS:
        if place.get(field_name):
            continue
        candidates = (
            db.query(HealthcareFacilityFieldSource)
            .filter_by(
                facility_id=facility_id,
                field_name=field_name,
                source_name="bed.live",
                verification_status="UNVERIFIED",
            )
            .order_by(HealthcareFacilityFieldSource.matching_confidence.desc())
            .all()
        )
        for candidate in candidates:
            if (
                candidate.field_value
                and (candidate.matching_confidence or 0)
                >= ACCEPTED_MATCH_CONFIDENCE
            ):
                place[field_name] = candidate.field_value
                break


def serialize_field_source(row: HealthcareFacilityFieldSource) -> dict:
    return {
        "value": row.field_value,
        "source_name": row.source_name,
        "source_record_id": row.source_record_id,
        "source_url": row.source_url,
        "license": row.license,
        "verification_status": row.verification_status,
        "matching_confidence": row.matching_confidence,
        "last_checked_at": row.last_checked_at,
        "last_verified_at": row.last_verified_at,
    }


def serialize_facility_source(row: HealthcareFacilitySource) -> dict:
    return {
        "source_name": row.source_name,
        "source_record_id": row.source_record_id,
        "source_url": row.source_url,
        "license": row.license,
        "match_status": row.match_status,
        "matching_confidence": row.matching_confidence,
        "last_checked_at": row.last_checked_at,
    }


def build_facility_details(
    db: Session,
    facility: HealthcareFacility,
) -> dict:
    job = (
        db.query(HealthcareEnrichmentJob)
        .filter_by(facility_id=facility.id)
        .one_or_none()
    )
    detail = {
        "facility_id": facility.id,
        "osm_type": facility.osm_type,
        "osm_id": facility.osm_id,
        "name": facility.name,
        "category": facility.category,
        "latitude": facility.latitude,
        "longitude": facility.longitude,
        "address": facility.address,
        "phone": facility.phone,
        "email": facility.email,
        "website": facility.website,
        "opening_hours": facility.opening_hours,
        "speciality": facility.speciality,
        "field_sources": _serialize_field_sources(db, facility.id),
        "sources": [
            serialize_facility_source(source)
            for source in db.query(HealthcareFacilitySource)
            .filter_by(facility_id=facility.id)
            .order_by(HealthcareFacilitySource.source_name)
            .all()
        ],
        "enrichment_status": job.status if job else None,
    }
    apply_cached_supplementary_fields(detail, db, facility.id)
    return detail


def get_facility_field_sources(
    db: Session,
    facility_id: int,
) -> list[dict]:
    rows = (
        db.query(HealthcareFacilityFieldSource)
        .filter_by(facility_id=facility_id)
        .order_by(
            HealthcareFacilityFieldSource.field_name,
            HealthcareFacilityFieldSource.source_name,
        )
        .all()
    )
    return [serialize_field_source(row) for row in rows]


async def _bed_live_get(
    client: httpx.AsyncClient,
    params: dict,
) -> dict:
    global _last_bed_live_request

    async with _bed_live_lock:
        for attempt in range(3):
            wait_seconds = 1.05 - (time.monotonic() - _last_bed_live_request)
            if wait_seconds > 0:
                await asyncio.sleep(wait_seconds)

            try:
                response = await client.get(BED_LIVE_SEARCH_URL, params=params)
                _last_bed_live_request = time.monotonic()
                if response.status_code == 429 or response.status_code >= 500:
                    response.raise_for_status()
                response.raise_for_status()
                payload = response.json()
                if not isinstance(payload, dict):
                    raise ValueError("bed.live returned an invalid response.")
                return payload
            except httpx.HTTPStatusError as error:
                if (
                    attempt == 2
                    or (
                        error.response.status_code != 429
                        and error.response.status_code < 500
                    )
                ):
                    raise
                await asyncio.sleep(0.5 * (2**attempt))
            except httpx.RequestError:
                if attempt == 2:
                    raise
                await asyncio.sleep(0.5 * (2**attempt))

    raise httpx.RequestError("bed.live request retries were exhausted.")


async def _fetch_bed_live(name: str) -> list[dict]:
    async with httpx.AsyncClient(
        timeout=httpx.Timeout(8.0),
        follow_redirects=True,
        headers={
            "User-Agent": BED_LIVE_USER_AGENT,
            "Accept": "application/json",
        },
    ) as client:
        payload = await _bed_live_get(
            client,
            {"q": name, "country": "IN", "limit": 10},
        )

    records = payload.get("data")
    if payload.get("ok") is not True or not isinstance(records, list):
        raise ValueError("bed.live returned an invalid facility list.")
    return [_minimal_candidate(record) for record in records if isinstance(record, dict)]


def _minimal_candidate(record: dict) -> dict:
    candidate = {
        key: record.get(key)
        for key in ("facility_id", "name", "city", "state")
        if isinstance(record.get(key), str)
    }
    for key, minimum, maximum in (
        ("lat", -90, 90),
        ("lng", -180, 180),
    ):
        value = _valid_coordinate(record.get(key), minimum, maximum)
        if value is not None:
            candidate[key] = value
    for key in BED_LIVE_FIELDS:
        value = record.get(key)
        if isinstance(value, str) and value.strip():
            candidate[key] = value.strip()
    return candidate


async def _search_bed_live(db: Session, name: str) -> list[dict]:
    query_key = normalize_facility_name(name)
    if not query_key:
        return []

    async with _provider_query_lock:
        now = _utcnow()
        cached = (
            db.query(HealthcareProviderSearchCache)
            .filter_by(
                source_name="bed.live",
                query_key=query_key,
                country_code="IN",
            )
            .one_or_none()
        )
        if cached and _as_utc(cached.expires_at) and _as_utc(cached.expires_at) > now:
            try:
                cached_candidates = json.loads(cached.response_json)
            except json.JSONDecodeError as error:
                logger.warning(
                    "Ignoring malformed bed.live cache for query %s: %s",
                    query_key,
                    error,
                )
            else:
                if isinstance(cached_candidates, list):
                    return [
                        candidate
                        for candidate in cached_candidates
                        if isinstance(candidate, dict)
                    ]

        candidates = await _fetch_bed_live(name)
        cache_value = json.dumps(candidates, ensure_ascii=True)
        expires_at = now + timedelta(days=ENRICHMENT_CACHE_DAYS)
        if cached is None:
            cached = HealthcareProviderSearchCache(
                source_name="bed.live",
                query_key=query_key,
                country_code="IN",
                response_json=cache_value,
                checked_at=now,
                expires_at=expires_at,
            )
            db.add(cached)
        else:
            cached.response_json = cache_value
            cached.checked_at = now
            cached.expires_at = expires_at
        db.commit()
        return candidates


def _store_candidate(
    db: Session,
    facility: HealthcareFacility,
    candidate: dict,
    match_status: str,
    confidence: float,
) -> None:
    record_id = candidate.get("facility_id")
    if not isinstance(record_id, str) or not record_id.strip():
        return

    record_id = record_id.strip()
    source_url = f"{BED_LIVE_FACILITIES_URL}/{quote(record_id, safe='')}"
    _upsert_facility_source(
        db,
        facility_id=facility.id,
        source_name="bed.live",
        source_record_id=record_id,
        source_url=source_url,
        license_text=BED_LIVE_LICENSE_NOTICE,
        match_status=match_status,
        confidence=confidence,
    )

    if match_status != "MATCHED" or confidence < ACCEPTED_MATCH_CONFIDENCE:
        return

    for field_name in BED_LIVE_FIELDS:
        raw_value = candidate.get(field_name)
        value = raw_value.strip() if isinstance(raw_value, str) else None
        if not value:
            continue
        _upsert_field_source(
            db,
            facility_id=facility.id,
            field_name=field_name,
            field_value=value,
            source_name="bed.live",
            source_record_id=record_id,
            source_url=source_url,
            license_text=BED_LIVE_ATTRIBUTION,
            verification_status="UNVERIFIED",
            confidence=confidence,
        )


def _claim_next_job(db: Session) -> int | None:
    now = _utcnow()
    job = (
        db.query(HealthcareEnrichmentJob)
        .filter(
            HealthcareEnrichmentJob.status == "pending",
            HealthcareEnrichmentJob.available_at <= now,
        )
        .order_by(HealthcareEnrichmentJob.created_at)
        .first()
    )
    if job is None:
        return None

    updated = (
        db.query(HealthcareEnrichmentJob)
        .filter_by(id=job.id, status="pending")
        .update(
            {"status": "running", "updated_at": now},
            synchronize_session=False,
        )
    )
    db.commit()
    return job.id if updated == 1 else None


def _record_job_failure(db: Session, job_id: int, error: Exception) -> None:
    job = db.query(HealthcareEnrichmentJob).filter_by(id=job_id).one_or_none()
    if job is None:
        return
    job.attempts += 1
    job.last_error = str(error)[:1000]
    job.updated_at = _utcnow()
    facility = (
        db.query(HealthcareFacility)
        .filter_by(id=job.facility_id)
        .one_or_none()
    )
    if facility:
        facility.last_enrichment_attempt_at = _utcnow()
    if job.attempts >= 3:
        job.status = "failed"
        job.available_at = _utcnow() + timedelta(days=7)
    else:
        job.status = "pending"
        job.available_at = _utcnow() + timedelta(seconds=30 * (2 ** job.attempts))
    db.commit()


async def _process_job(job_id: int) -> None:
    db = SessionLocal()
    try:
        job = db.query(HealthcareEnrichmentJob).filter_by(id=job_id).one_or_none()
        facility = (
            db.query(HealthcareFacility)
            .filter_by(id=job.facility_id)
            .one_or_none()
            if job
            else None
        )
        if job is None or facility is None:
            return

        try:
            candidates = await _search_bed_live(db, facility.name or "")
            for candidate in candidates:
                status, confidence, _ = score_bed_live_match(
                    {
                        "name": facility.name,
                        "latitude": facility.latitude,
                        "longitude": facility.longitude,
                        "city": facility.city,
                    },
                    candidate,
                )
                if status:
                    _store_candidate(
                        db,
                        facility,
                        candidate,
                        status,
                        confidence,
                    )
            facility.last_enrichment_attempt_at = _utcnow()
            job.status = "complete"
            job.last_error = None
            job.updated_at = _utcnow()
            db.commit()
        except (httpx.HTTPError, ValueError) as error:
            db.rollback()
            _record_job_failure(db, job_id, error)
            logger.warning(
                "Healthcare enrichment failed for facility %s: %s",
                job_id,
                error,
            )
        except SQLAlchemyError:
            db.rollback()
            raise
    finally:
        db.close()


async def process_pending_enrichment(max_jobs: int = MAX_JOBS_PER_SEARCH) -> None:
    async with _background_worker_lock:
        processed = 0
        while processed < max_jobs:
            db = SessionLocal()
            try:
                job_id = _claim_next_job(db)
            finally:
                db.close()
            if job_id is None:
                break
            await _process_job(job_id)
            processed += 1
