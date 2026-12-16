
from math import radians, sin, cos, sqrt, atan2
import logging

import httpx


logger = logging.getLogger(__name__)


OVERPASS_SERVERS = [
    "https://ovp.dresel.systems/api-as/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.vk.com/osm/tools/overpass/api/interpreter",
]


HEADERS = {
    "User-Agent": "MedAI/0.1.0 (Healthcare Finder)",
    "Accept": "application/json",
}


def calculate_distance_km(
    lat1: float,
    lon1: float,
    lat2: float,
    lon2: float,
) -> float:
    """Calculate geographical distance using Haversine formula."""

    earth_radius = 6371.0

    d_lat = radians(lat2 - lat1)
    d_lon = radians(lon2 - lon1)

    a = (
        sin(d_lat / 2) ** 2
        + cos(radians(lat1))
        * cos(radians(lat2))
        * sin(d_lon / 2) ** 2
    )

    c = 2 * atan2(sqrt(a), sqrt(1 - a))

    return round(earth_radius * c, 2)


def extract_speciality(tags: dict) -> str | None:
    """
    Extract medical specialization from OpenStreetMap tags.
    """

    speciality = (
        tags.get("healthcare:speciality")
        or tags.get("healthcare:specialty")
        or tags.get("speciality")
        or tags.get("specialty")
    )

    if not isinstance(speciality, str) or not speciality.strip():
        return None

    return speciality.replace(";", ", ")


async def search_nearby_places(
    latitude: float,
    longitude: float,
    radius: int = 5000,
):
    """
    Search nearby hospitals, clinics and doctors
    using OpenStreetMap Overpass API.
    """


    query = f"""
    [out:json][timeout:25];

    (
        // Hospitals, clinics and doctor offices
        nwr(around:{radius},{latitude},{longitude})
            ["amenity"~"hospital|clinic|doctors"];

        nwr(around:{radius},{latitude},{longitude})
            ["healthcare"~"hospital|clinic|doctor"];

        // Any healthcare location with specialty information
        nwr(around:{radius},{latitude},{longitude})
            ["healthcare:speciality"];

        nwr(around:{radius},{latitude},{longitude})
            ["healthcare:specialty"];
    );

    out center tags;
    """


    data = None
    last_error = None

    # Try alternative Overpass servers
    async with httpx.AsyncClient(
        timeout=httpx.Timeout(35.0),
        headers=HEADERS,
        follow_redirects=True,
    ) as client:

        for server in OVERPASS_SERVERS:
            try:
                logger.info(
                    "Trying Overpass server: %s",
                    server,
                )

                response = await client.post(
                    server,
                    data={"data": query},
                )

                response.raise_for_status()

                data = response.json()

                logger.info(
                    "Successfully retrieved data from %s",
                    server,
                )

                break

            except httpx.HTTPStatusError as e:
                last_error = e

                logger.warning(
                    "Overpass server failed: %s | Status: %s",
                    server,
                    e.response.status_code,
                )

            except (httpx.RequestError, ValueError) as e:
                last_error = e

                logger.warning(
                    "Overpass connection/response error: %s | %s",
                    server,
                    str(e),
                )

    # If all servers fail
    if data is None:

        if last_error:
            raise last_error

        raise RuntimeError(
            "All Overpass servers failed."
        )

    places = []

    # Process healthcare locations
    for element in data.get("elements", []):

        tags = element.get("tags", {})

        coordinates = element.get("center", element)

        lat = coordinates.get("lat")
        lon = coordinates.get("lon")

        if lat is None or lon is None:
            continue

        # Extract address
        address_parts = [
            tags.get("addr:housename"),
            tags.get("addr:housenumber"),
            tags.get("addr:street"),
            tags.get("addr:place"),
            tags.get("addr:neighbourhood"),
            tags.get("addr:suburb"),
            tags.get("addr:city"),
            tags.get("addr:postcode"),
            tags.get("addr:state"),
        ]

        address = ", ".join(
            part for part in address_parts if part
        )

        # Extract medical specialization
        speciality = extract_speciality(tags)

        # Build place response
        place = {
            "id": element["id"],
            "osm_type": element.get("type", "node"),
            "osm_id": str(element["id"]),

            "name": tags.get(
                "name",
                "Unnamed healthcare facility",
            ),

            "category": (
                tags.get("healthcare")
                or tags.get("amenity")
                or "healthcare"
            ),

            "speciality": speciality,

            "distance_km": calculate_distance_km(
                latitude,
                longitude,
                lat,
                lon,
            ),

            "latitude": lat,
            "longitude": lon,

            "address": address or None,
            "city": tags.get("addr:city"),
            "postcode": tags.get("addr:postcode"),

            "phone": (
                tags.get("phone")
                or tags.get("contact:phone")
                or tags.get("mobile")
                or tags.get("contact:mobile")
            ),

            "email": (
                tags.get("email")
                or tags.get("contact:email")
            ),

            "website": (
                tags.get("website")
                or tags.get("contact:website")
            ),

            "opening_hours": tags.get(
                "opening_hours"
            ),
        }

        places.append(place)

    # Sort nearest healthcare facilities first
    places.sort(
        key=lambda place: place["distance_km"]
    )

    logger.info(
        "Found %s healthcare locations within %s meters.",
        len(places),
        radius,
    )

    return places
