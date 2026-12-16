import asyncio
import logging
import time

import httpx


logger = logging.getLogger(__name__)

NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
NOMINATIM_HEADERS = {
    "User-Agent": "MedAI/0.1.0 (Healthcare Finder)",
    "Accept": "application/json",
}
CACHE_TTL_SECONDS = 24 * 60 * 60
MIN_REQUEST_INTERVAL_SECONDS = 1.0
MAX_CACHE_ENTRIES = 256

_cache: dict[str, tuple[float, list[dict]]] = {}
_reverse_cache: dict[str, tuple[float, dict | None]] = {}
_request_lock = asyncio.Lock()
_last_request_at = 0.0


def _normalize_query(query: str) -> str:
    return " ".join(query.casefold().split())


def _parse_result(item: dict) -> dict | None:
    display_name = item.get("display_name")
    try:
        latitude = float(item["lat"])
        longitude = float(item["lon"])
    except (KeyError, TypeError, ValueError):
        return None
    if (
        not isinstance(display_name, str)
        or not display_name.strip()
        or not -90 <= latitude <= 90
        or not -180 <= longitude <= 180
    ):
        return None
    address = item.get("address")
    address_details = {
        key: value
        for key, value in address.items()
        if isinstance(key, str) and isinstance(value, str)
    } if isinstance(address, dict) else {}
    return {
        "display_name": display_name,
        "latitude": latitude,
        "longitude": longitude,
        "address": address_details,
    }


def _parse_results(payload: list) -> list[dict]:
    return [
        result
        for item in payload
        if isinstance(item, dict)
        if (result := _parse_result(item)) is not None
    ]


async def search_locations(query: str) -> list[dict]:
    global _last_request_at

    cache_key = _normalize_query(query)
    cached = _cache.get(cache_key)
    if cached and time.monotonic() - cached[0] < CACHE_TTL_SECONDS:
        return cached[1]

    async with _request_lock:
        cached = _cache.get(cache_key)
        if cached and time.monotonic() - cached[0] < CACHE_TTL_SECONDS:
            return cached[1]

        wait_seconds = MIN_REQUEST_INTERVAL_SECONDS - (time.monotonic() - _last_request_at)
        if wait_seconds > 0:
            await asyncio.sleep(wait_seconds)

        async with httpx.AsyncClient(
            timeout=httpx.Timeout(10.0),
            headers=NOMINATIM_HEADERS,
            follow_redirects=True,
        ) as client:
            _last_request_at = time.monotonic()
            response = await client.get(
                NOMINATIM_URL,
                params={
                    "q": query.strip(),
                    "format": "jsonv2",
                    "addressdetails": 1,
                    "limit": 5,
                    "countrycodes": "in",
                    "accept-language": "en",
                },
            )
            response.raise_for_status()
            payload = response.json()

        if not isinstance(payload, list):
            raise ValueError("Geocoding provider returned an unexpected response.")
        results = _parse_results(payload)
        if len(_cache) >= MAX_CACHE_ENTRIES:
            oldest_key = min(_cache, key=lambda key: _cache[key][0])
            del _cache[oldest_key]
        _cache[cache_key] = (time.monotonic(), results)
        logger.info("Geocoding lookup returned %s India results.", len(results))
        return results


async def reverse_geocode(latitude: float, longitude: float) -> dict | None:
    global _last_request_at

    cache_key = f"{latitude:.6f},{longitude:.6f}"
    cached = _reverse_cache.get(cache_key)
    if cached and time.monotonic() - cached[0] < CACHE_TTL_SECONDS:
        return cached[1]

    async with _request_lock:
        cached = _reverse_cache.get(cache_key)
        if cached and time.monotonic() - cached[0] < CACHE_TTL_SECONDS:
            return cached[1]

        wait_seconds = MIN_REQUEST_INTERVAL_SECONDS - (time.monotonic() - _last_request_at)
        if wait_seconds > 0:
            await asyncio.sleep(wait_seconds)

        async with httpx.AsyncClient(
            timeout=httpx.Timeout(10.0),
            headers=NOMINATIM_HEADERS,
            follow_redirects=True,
        ) as client:
            _last_request_at = time.monotonic()
            response = await client.get(
                "https://nominatim.openstreetmap.org/reverse",
                params={
                    "lat": latitude,
                    "lon": longitude,
                    "format": "jsonv2",
                    "addressdetails": 1,
                    "zoom": 18,
                    "accept-language": "en",
                },
            )
            if response.status_code == 404:
                result = None
            else:
                response.raise_for_status()
                payload = response.json()
                result = _parse_result(payload) if isinstance(payload, dict) else None

        if len(_reverse_cache) >= MAX_CACHE_ENTRIES:
            oldest_key = min(_reverse_cache, key=lambda key: _reverse_cache[key][0])
            del _reverse_cache[oldest_key]
        _reverse_cache[cache_key] = (time.monotonic(), result)
        return result
