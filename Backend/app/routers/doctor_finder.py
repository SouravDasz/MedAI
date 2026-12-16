
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
import httpx
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.healthcare_facility import HealthcareFacility
from app.services.places_service import search_nearby_places
from app.services.geocoding_service import reverse_geocode, search_locations
from app.schemas.doctor_finder import (
    GeocodingResultResponse,
    HealthcareFacilityDetailsResponse,
    HealthcareFieldSourceResponse,
    HealthcareSearchResponse,
)
from app.services.healthcare_enrichment import (
    build_facility_details,
    cache_openstreetmap_facilities,
    get_facility_field_sources,
    process_pending_enrichment,
)


router = APIRouter(
    prefix="/healthcare",
    tags=["Healthcare Finder"],
)


@router.get(
    "/geocode",
    response_model=list[GeocodingResultResponse],
)
async def geocode_location(
    q: str = Query(..., min_length=2, max_length=120),
):
    query = q.strip()
    if len(query) < 2:
        raise HTTPException(
            status_code=422,
            detail="Enter at least two characters to search for a place.",
        )
    try:
        return await search_locations(query)
    except httpx.HTTPStatusError as error:
        if error.response.status_code == 429:
            raise HTTPException(
                status_code=503,
                detail="Location search is temporarily rate-limited. Please try again shortly.",
            ) from error
        raise HTTPException(
            status_code=502,
            detail="Location search provider returned an error.",
        ) from error
    except httpx.RequestError as error:
        raise HTTPException(
            status_code=503,
            detail="Unable to connect to the location search provider.",
        ) from error
    except ValueError as error:
        raise HTTPException(
            status_code=502,
            detail="Location search provider returned an invalid response.",
        ) from error


@router.get(
    "/geocode/reverse",
    response_model=GeocodingResultResponse | None,
)
async def reverse_geocode_location(
    latitude: float = Query(..., ge=-90, le=90),
    longitude: float = Query(..., ge=-180, le=180),
):
    try:
        return await reverse_geocode(latitude, longitude)
    except httpx.HTTPStatusError as error:
        raise HTTPException(
            status_code=502,
            detail="Location lookup provider returned an error.",
        ) from error
    except httpx.RequestError as error:
        raise HTTPException(
            status_code=503,
            detail="Unable to connect to the location lookup provider.",
        ) from error
    except ValueError as error:
        raise HTTPException(
            status_code=502,
            detail="Location lookup provider returned an invalid response.",
        ) from error


@router.get(
    "/facilities/{facility_id}",
    response_model=HealthcareFacilityDetailsResponse,
)
def get_healthcare_facility(
    facility_id: int,
    db: Session = Depends(get_db),
):
    facility = db.query(HealthcareFacility).filter_by(id=facility_id).one_or_none()
    if facility is None:
        raise HTTPException(status_code=404, detail="Healthcare facility not found.")
    return build_facility_details(db, facility)


@router.get(
    "/facilities/{facility_id}/sources",
    response_model=list[HealthcareFieldSourceResponse],
)
def get_healthcare_facility_sources(
    facility_id: int,
    db: Session = Depends(get_db),
):
    facility_exists = (
        db.query(HealthcareFacility.id)
        .filter_by(id=facility_id)
        .first()
    )
    if facility_exists is None:
        raise HTTPException(status_code=404, detail="Healthcare facility not found.")
    return get_facility_field_sources(db, facility_id)


def normalize_speciality(value: str) -> str:
    """Normalize specialty names for comparison."""
    return value.lower().strip().replace("_", " ").replace("-", " ")


@router.get(
    "/search",
    response_model=HealthcareSearchResponse,
)
async def search_healthcare(
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    latitude: float = Query(..., ge=-90, le=90),
    longitude: float = Query(..., ge=-180, le=180),
    radius: int = Query(default=5000, ge=500, le=20000),

    category: str = Query(
        default="all",
        description="Filter: all, hospital, clinic, doctor",
    ),

    speciality: str | None = Query(
        default=None,
        description="Medical specialty, e.g. neurology, cardiology, dermatology",
    ),
):

    allowed_categories = [
        "all",
        "hospital",
        "clinic",
        "doctor",
    ]

    category = category.lower()

    if category not in allowed_categories:
        raise HTTPException(
            status_code=400,
            detail="Invalid category.",
        )

    try:
        places = await search_nearby_places(
            latitude=latitude,
            longitude=longitude,
            radius=radius,
        )

        # Filter by category
        if category != "all":

            category_mapping = {
                "hospital": ["hospital"],
                "clinic": ["clinic"],
                "doctor": ["doctor", "doctors"],
            }

            accepted_values = category_mapping[category]

            places = [
                place
                for place in places
                if place["category"].lower() in accepted_values
            ]

        # Filter by medical specialty
        if speciality:

            requested_speciality = normalize_speciality(
                speciality
            )

            places = [
                place
                for place in places
                if place.get("speciality")
                and any(
                    normalize_speciality(item) == requested_speciality
                    for item in place["speciality"].replace(";", ",").split(",")
                )
            ]

        places, enrichment_queued = cache_openstreetmap_facilities(db, places)
        if enrichment_queued:
            background_tasks.add_task(process_pending_enrichment)

        return {
            "total": len(places),
            "radius_km": radius / 1000,
            "category": category,
            "places": places,
        }

    except httpx.HTTPStatusError:
        raise HTTPException(
            status_code=502,
            detail="Healthcare data provider returned an error.",
        )

    except httpx.RequestError:
        raise HTTPException(
            status_code=503,
            detail="Unable to connect to healthcare data provider.",
        )
