import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { divIcon } from 'leaflet'
import { Circle, MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { Activity, ArrowLeft, ArrowUpRight, Clock3, Crosshair, ExternalLink, Hospital, List, LoaderCircle, Mail, Map as MapIcon, MapPin, Navigation, Phone, Search, Stethoscope } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { searchHealthcare, searchLocations, reverseGeocodeLocation, getHealthcareError, getLocationSearchError } from '../api/healthcare'
import { getBrowserLocation } from '../utils/geolocation'
import { AppShell } from './Dashboard'
import 'leaflet/dist/leaflet.css'
import './DoctorHospitalFinder.css'

const RADII = [
  { label: '1 km', value: 1000 },
  { label: '3 km', value: 3000 },
  { label: '5 km', value: 5000 },
  { label: '10 km', value: 10000 },
  { label: '20 km', value: 20000 },
]

const MAX_SEARCH_ACCURACY_METERS = 500

const CATEGORY_LABELS = {
  hospital: 'Hospital',
  clinic: 'Clinic',
  doctor: 'Doctor',
  doctors: 'Doctors',
  laboratory: 'Laboratory',
  diagnostic_centre: 'Diagnostic Centre',
  diagnostic_center: 'Diagnostic Center',
  healthcare: 'Healthcare',
}

function isValidCoordinate(value, minimum, maximum) {
  if (value === '' || value === null || value === undefined) return false
  const number = Number(value)
  return Number.isFinite(number) && number >= minimum && number <= maximum
}

function normalizeSpecialityName(value) {
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function extractSpecialities(places) {
  const available = new Map()
  places.forEach((place) => {
    if (typeof place.speciality !== 'string') return
    place.speciality.split(/[;,]/).forEach((value) => {
      const original = value.trim()
      if (original && !available.has(original.toLowerCase())) {
        available.set(original.toLowerCase(), original)
      }
    })
  })
  return [...available.values()].sort((first, second) => first.localeCompare(second))
}

function displayValue(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : 'Not Available'
}

function facilityKey(place) {
  return place.facility_id || `${place.osm_type || 'osm'}-${place.id}`
}

function getFieldSource(place, fieldName) {
  const sources = place.field_sources?.[fieldName]
  if (!Array.isArray(sources) || sources.length === 0) return null
  const value = place[fieldName]
  return sources.find((source) => source.value && source.value === value)
    || sources.find((source) => source.verification_status !== 'MISSING')
    || sources[0]
}

function isValidEmail(value) {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

function phoneHref(value) {
  if (typeof value !== 'string' || !/^\+?[\d\s().-]{5,}$/.test(value.trim())) return null
  const normalized = value.trim().replace(/[\s().-]/g, '')
  return `tel:${normalized}`
}

function websiteHref(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  const candidate = /^https?:\/\//i.test(value.trim()) ? value.trim() : `https://${value.trim()}`
  try {
    const url = new URL(candidate)
    return ['http:', 'https:'].includes(url.protocol) && url.hostname.includes('.')
      ? url.toString()
      : null
  } catch {
    return null
  }
}

function locationAddressSummary(address) {
  if (!address || typeof address !== 'object') return 'Address details not available'
  const parts = [
    address.suburb,
    address.neighbourhood,
    address.city_district,
    address.city || address.town || address.village,
    address.state,
    address.postcode,
  ].filter((part) => typeof part === 'string' && part.trim())
  return [...new Set(parts)].join(', ') || 'Address details not available'
}

function locationLabel(location) {
  if (!location) return 'Location not set'
  if (location.source === 'place') return location.displayName
  if (location.source === 'map') return location.displayName || 'Map-selected coordinates'
  if (location.source === 'coordinates') return 'Manually entered coordinates'
  return 'Browser location estimate'
}

function locationSearchSummary(location, radius) {
  if (!location) return 'Set or select a location to see nearby facilities'
  const coordinates = `${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}`
  const source = location.source === 'browser'
    ? `browser estimate ±${Math.round(location.accuracy)} m`
    : location.source === 'place'
      ? 'selected place'
      : location.source === 'map'
        ? 'map-selected location'
        : 'manually entered coordinates'
  const name = ['place', 'map'].includes(location.source) && location.displayName ? `${location.displayName} · ` : ''
  return `Within ${radius / 1000} km of ${name}${coordinates} · ${source}`
}

function categoryLabel(value) {
  const normalized = String(value || '').toLowerCase()
  return CATEGORY_LABELS[normalized] || (normalized ? normalizeSpecialityName(normalized) : 'Healthcare')
}

function categoryGroup(value) {
  const normalized = String(value || '').toLowerCase().trim().replace(/[\s-]+/g, '_')
  if (normalized === 'hospital') return 'hospital'
  if (normalized === 'clinic') return 'clinic'
  if (normalized === 'doctor' || normalized === 'doctors') return 'doctor'
  if (['laboratory', 'diagnostic_centre', 'diagnostic_center', 'medical_laboratory', 'medical_lab'].includes(normalized)) return 'diagnostic'
  return 'other'
}

function matchesCategory(place, filter) {
  return filter === 'all' || categoryGroup(place.category) === filter
}

function facilityName(place) {
  const name = typeof place.name === 'string' ? place.name.trim() : ''
  return name && name.toLowerCase() !== 'unnamed healthcare facility' ? name : 'Unnamed healthcare facility'
}

function hasListedName(place) {
  return typeof place.name === 'string'
    && place.name.trim()
    && place.name.trim().toLowerCase() !== 'unnamed healthcare facility'
}

function duplicateKey(place) {
  if (!hasListedName(place)
    || !isValidCoordinate(place.latitude, -90, 90)
    || !isValidCoordinate(place.longitude, -180, 180)) return null

  const normalize = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ')
  return JSON.stringify([
    normalize(place.name),
    normalize(place.category),
    Number(place.latitude),
    Number(place.longitude),
    normalize(place.address),
    normalize(place.speciality),
  ])
}

function removeExactDuplicates(places) {
  const seen = new Set()
  return places.filter((place) => {
    const key = duplicateKey(place)
    if (!key) return true
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function facilityIcon(category) {
  const group = categoryGroup(category)
  if (group === 'doctor') return Stethoscope
  if (group === 'diagnostic') return Activity
  return Hospital
}

function directionsUrl(place, location) {
  const params = new URLSearchParams({
    api: '1',
    destination: `${place.latitude},${place.longitude}`,
  })
  if (location) params.set('origin', `${location.latitude},${location.longitude}`)
  return `https://www.google.com/maps/dir/?${params.toString()}`
}

function FacilityMarker({ place, active, onSelect, location }) {
  const icon = useMemo(() => divIcon({
    className: `healthcare-map-marker${active ? ' active' : ''}`,
    html: '<span></span>',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  }), [active])

  return <Marker
    position={[place.latitude, place.longitude]}
    icon={icon}
    eventHandlers={{ click: () => onSelect(facilityKey(place)) }}
  >
    <Popup>
      <div className="finder-popup">
        <strong>{facilityName(place)}</strong>
        <span>{categoryLabel(place.category)} · {place.distance_km ?? '—'} km away</span>
        <p>{displayValue(place.address)}</p>
        <a href={directionsUrl(place, location)} target="_blank" rel="noreferrer">Get directions <ArrowUpRight size={13} /></a>
      </div>
    </Popup>
  </Marker>
}

function FocusMap({ place }) {
  const map = useMap()
  useEffect(() => {
    if (place) map.flyTo([place.latitude, place.longitude], Math.max(map.getZoom(), 15), { duration: 0.6 })
  }, [map, place])
  return null
}

function MapClickSelector({ onSelect }) {
  useMapEvents({
    click(event) {
      onSelect(event.latlng.lat, event.latlng.lng)
    },
  })
  return null
}

function HealthcareMap({ places, location, radius, selectedId, onSelect, onManualSelect }) {
  const selectedPlace = places.find((place) => facilityKey(place) === selectedId)
  const center = [location.latitude, location.longitude]
  return <MapContainer center={center} zoom={13} scrollWheelZoom className="healthcare-map">
    <TileLayer
      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
    />
    <MapClickSelector onSelect={onManualSelect} />
    <Marker
      position={[location.latitude, location.longitude]}
      draggable
      icon={divIcon({
        className: location.source === 'browser' ? 'user-location-marker' : 'selected-location-marker',
        html: '<span></span>',
        iconSize: [28, 36],
        iconAnchor: [14, 34],
      })}
      eventHandlers={{
        dragend(event) {
          const point = event.target.getLatLng()
          onManualSelect(point.lat, point.lng)
        },
      }}
    >
      <Popup>{locationLabel(location)}{Number.isFinite(location.accuracy) ? ` · ±${Math.round(location.accuracy)} m` : ''}</Popup>
    </Marker>
    <Circle
      center={[location.latitude, location.longitude]}
      radius={radius}
      pathOptions={{ color: '#2563eb', fillColor: '#60a5fa', fillOpacity: 0.1, weight: 2 }}
    />
    {places.filter((place) => isValidCoordinate(place.latitude, -90, 90) && isValidCoordinate(place.longitude, -180, 180)).map((place) =>
      <FacilityMarker key={facilityKey(place)} place={place} active={facilityKey(place) === selectedId} onSelect={onSelect} location={location} />,
    )}
    <RecenterMap location={location} />
    <FocusMap place={selectedPlace} />
  </MapContainer>
}

function RecenterMap({ location }) {
  const map = useMap()
  const { latitude, longitude } = location
  useEffect(() => {
    map.flyTo([latitude, longitude], map.getZoom(), { duration: 0.6 })
  }, [map, latitude, longitude])
  return null
}

function HealthcareResultCard({ place, location, selectedId, onFocus }) {
  const specialties = extractSpecialities([place])
  const FacilityIcon = facilityIcon(place.category)
  const website = websiteHref(place.website)
  const telephone = phoneHref(place.phone)
  const emailAvailable = isValidEmail(place.email)
  const sourceFields = [
    ['phone', 'Phone'],
    ['email', 'Email'],
    ['address', 'Address'],
    ['website', 'Website'],
    ['opening_hours', 'Opening hours'],
    ['speciality', 'Listed specialties'],
  ]
  return <article className={`healthcare-result-card facility-card-${categoryGroup(place.category)}${facilityKey(place) === selectedId ? ' selected' : ''}`} onClick={() => onFocus(place)}>
    <div className="facility-card-heading">
      <span className={`facility-category-icon category-${categoryGroup(place.category)}`}><FacilityIcon size={19} /></span>
      <div className="facility-card-title"><h3>{facilityName(place)}</h3>{!hasListedName(place) && <span className="facility-unnamed-label">Name not listed by source</span>}<span className={`facility-category-badge category-badge-${categoryGroup(place.category)}`}>{categoryLabel(place.category)}</span></div>
      <span className="facility-distance"><MapPin size={14} />{typeof place.distance_km === 'number' ? `${place.distance_km.toFixed(1)} km` : 'Not Available'}</span>
    </div>
    <div className="facility-specialties"><strong>Listed specialties</strong>{specialties.length
      ? <div className="facility-specialty-list">{specialties.map((value) => <span key={value}>{normalizeSpecialityName(value)}</span>)}</div>
      : <p>Not Available</p>}</div>
    <div className="facility-details">
      <div className="facility-detail"><span className="facility-detail-icon"><MapPin size={14} /></span><span className="facility-detail-copy"><small>Address</small><span>{displayValue(place.address) === 'Not Available' ? 'Address unavailable' : place.address.trim()}</span></span></div>
      <div className="facility-detail"><span className="facility-detail-icon"><Phone size={14} /></span><span className="facility-detail-copy"><small>Phone</small><span>{displayValue(place.phone) === 'Not Available' ? 'Phone number unavailable' : place.phone.trim()}</span></span></div>
      <div className="facility-detail"><span className="facility-detail-icon"><Mail size={14} /></span><span className="facility-detail-copy"><small>Email</small>{emailAvailable ? <a href={`mailto:${place.email.trim()}`} onClick={(event) => event.stopPropagation()}>{place.email.trim()}</a> : <span>Email unavailable</span>}</span></div>
      <div className="facility-detail"><span className="facility-detail-icon"><ExternalLink size={14} /></span><span className="facility-detail-copy"><small>Website</small>{website ? <a href={website} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>{place.website.trim()}</a> : <span>Website unavailable</span>}</span></div>
      <div className="facility-detail"><span className="facility-detail-icon"><Clock3 size={14} /></span><span className="facility-detail-copy"><small>Opening hours</small><span>{displayValue(place.opening_hours) === 'Not Available' ? 'Opening hours unavailable' : place.opening_hours.trim()}</span></span></div>
    </div>
    <div className="facility-card-actions">
      <button type="button" className="finder-map-button" onClick={(event) => { event.stopPropagation(); onFocus(place) }}><MapIcon size={15} /> View on map</button>
      <a className="finder-directions-button" href={directionsUrl(place, location)} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}><Navigation size={15} /> Get directions</a>
      {telephone && <a className="finder-contact-button" href={telephone} onClick={(event) => event.stopPropagation()}><Phone size={14} /> Call now</a>}
      {emailAvailable && <a className="finder-contact-button" href={`mailto:${place.email.trim()}`} onClick={(event) => event.stopPropagation()}><Mail size={14} /> Email</a>}
      {website && <a className="finder-contact-button" href={website} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}><ExternalLink size={14} /> Website</a>}
    </div>
    {place.enrichment_pending && <p className="facility-enrichment-pending" role="status">Checking a supplementary source in the background.</p>}
    <details className="facility-source-details" onClick={(event) => event.stopPropagation()}>
      <summary>Sources and verification</summary>
      <div className="facility-source-list">
        {sourceFields.map(([fieldName, label]) => {
          const sources = place.field_sources?.[fieldName] || []
          if (!sources.length) return <p key={fieldName}><strong>{label}:</strong> Source details unavailable.</p>
          return sources.map((source) => <p key={`${fieldName}-${source.source_name}-${source.source_record_id}`}>
            <strong>{label}:</strong> {source.verification_status === 'MISSING' ? 'Missing' : source.verification_status.toLowerCase()}
            {' · '}{source.source_name}
            {source.source_url && <> · <a href={source.source_url} target="_blank" rel="noreferrer">{source.source_record_id || 'Source record'} <ExternalLink size={11} /></a></>}
            {typeof source.matching_confidence === 'number' && <> · Match confidence {Math.round(source.matching_confidence * 100)}%</>}
          </p>)
        })}
        <p>Third-party matches are not independently verified. Existing OpenStreetMap values are not replaced by unverified data.</p>
      </div>
    </details>
  </article>
}

function DoctorHospitalFinder() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [location, setLocation] = useState(null)
  const [searchRequested, setSearchRequested] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [manualLatitude, setManualLatitude] = useState('')
  const [manualLongitude, setManualLongitude] = useState('')
  const [locationMessage, setLocationMessage] = useState('')
  const [locating, setLocating] = useState(false)
  const [placeQuery, setPlaceQuery] = useState('')
  const [geocodeResults, setGeocodeResults] = useState([])
  const [geocoding, setGeocoding] = useState(false)
  const [geocodeError, setGeocodeError] = useState('')
  const [geocodeNotice, setGeocodeNotice] = useState('')
  const [geocodeSubmitted, setGeocodeSubmitted] = useState(false)
  const [reverseGeocoding, setReverseGeocoding] = useState(false)
  const [reverseGeocodeError, setReverseGeocodeError] = useState('')
  const [radius, setRadius] = useState(5000)
  const [category, setCategory] = useState('all')
  const [speciality, setSpeciality] = useState('')
  const [places, setPlaces] = useState([])
  const [specialities, setSpecialities] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [view, setView] = useState('list')
  const [selectedId, setSelectedId] = useState(null)
  const [refresh, setRefresh] = useState(0)
  const reverseTimer = useRef(null)
  const reverseSequence = useRef(0)

  useEffect(() => () => {
    if (reverseTimer.current) window.clearTimeout(reverseTimer.current)
  }, [])

  const cancelReverseGeocode = () => {
    reverseSequence.current += 1
    if (reverseTimer.current) window.clearTimeout(reverseTimer.current)
    setReverseGeocoding(false)
    setReverseGeocodeError('')
  }

  const getCurrentLocation = () => {
    cancelReverseGeocode()
    setLocationMessage('')
    setLocation(null)
    setSearchRequested(false)
    setPlaces([])
    setSpecialities([])
    setTotal(0)
    setSelectedId(null)
    setError('')
    setManualLatitude('')
    setManualLongitude('')
    setLocating(true)
    getBrowserLocation()
      .then((browserLocation) => {
        setLocation({ ...browserLocation, source: 'browser' })
      })
      .catch((geoError) => {
        setLocationMessage(geoError.message)
        setManualOpen(true)
      })
      .finally(() => setLocating(false))
  }

  const handleManualMapSelect = useCallback((latitude, longitude) => {
    reverseSequence.current += 1
    const requestSequence = reverseSequence.current
    if (reverseTimer.current) window.clearTimeout(reverseTimer.current)
    setLocation({
      latitude,
      longitude,
      accuracy: null,
      manual: true,
      source: 'map',
      displayName: '',
    })
    setSearchRequested(false)
    setPlaces([])
    setTotal(0)
    setError('')
    setReverseGeocodeError('')
    setReverseGeocoding(true)
    reverseTimer.current = window.setTimeout(async () => {
      try {
        const result = await reverseGeocodeLocation(latitude, longitude)
        if (requestSequence !== reverseSequence.current) return
        if (result) {
          setLocation((current) => current?.source === 'map'
            && current.latitude === latitude
            && current.longitude === longitude
            ? { ...current, displayName: result.display_name, address: result.address }
            : current)
        } else {
          setReverseGeocodeError('No nearby address was found. The exact map coordinates are still selected.')
        }
      } catch (requestError) {
        if (requestSequence === reverseSequence.current) {
          setReverseGeocodeError(getLocationSearchError(requestError))
        }
      } finally {
        if (requestSequence === reverseSequence.current) setReverseGeocoding(false)
      }
    }, 500)
  }, [])

  const submitPlaceSearch = async (event) => {
    event.preventDefault()
    const query = placeQuery.trim()
    if (query.length < 2) {
      setGeocodeError('Enter at least two characters to search for a place.')
      setGeocodeNotice('')
      setGeocodeResults([])
      return
    }

    setGeocoding(true)
    setGeocodeError('')
    setGeocodeNotice('')
    setGeocodeResults([])
    setGeocodeSubmitted(true)
    try {
      const results = await searchLocations(query)
      setGeocodeResults(Array.isArray(results) ? results : [])
      if (!Array.isArray(results) || results.length === 0) {
        setGeocodeNotice('No matching places found in India. Try adding a district or state to your search.')
      }
    } catch (requestError) {
      setGeocodeError(getLocationSearchError(requestError))
    } finally {
      setGeocoding(false)
    }
  }

  const selectPlace = (place) => {
    cancelReverseGeocode()
    setLocation({
      latitude: place.latitude,
      longitude: place.longitude,
      accuracy: null,
      manual: true,
      source: 'place',
      displayName: place.display_name,
      address: place.address,
    })
    setSearchRequested(false)
    setPlaces([])
    setTotal(0)
    setSelectedId(null)
    setManualOpen(false)
    setLocationMessage('')
    setError('')
    setGeocodeNotice(`Selected ${place.display_name}`)
  }

  const applyManualLocation = (event) => {
    event.preventDefault()
    if (!isValidCoordinate(manualLatitude, -90, 90) || !isValidCoordinate(manualLongitude, -180, 180)) {
      setLocationMessage('Enter a valid latitude (-90 to 90) and longitude (-180 to 180).')
      return
    }
    cancelReverseGeocode()
    setLocation({
      latitude: Number(manualLatitude),
      longitude: Number(manualLongitude),
      accuracy: null,
      manual: true,
      source: 'coordinates',
    })
    setSearchRequested(false)
    setPlaces([])
    setTotal(0)
    setSelectedId(null)
    setLocationMessage('')
    setError('')
  }

  useEffect(() => {
    const locationIsAcceptable = location && (
      location.manual || location.accuracy <= MAX_SEARCH_ACCURACY_METERS
    )
    if (!locationIsAcceptable || !searchRequested) {
      setPlaces([])
      setTotal(0)
      setLoading(false)
      return undefined
    }
    let active = true
    setLoading(true)
    setError('')
    searchHealthcare({
      latitude: location.latitude,
      longitude: location.longitude,
      radius,
      category: ['hospital', 'clinic', 'doctor'].includes(category) ? category : 'all',
      speciality,
    })
      .then((response) => {
        if (!active) return
        const apiPlaces = Array.isArray(response.places) ? response.places : []
        const responsePlaces = removeExactDuplicates(apiPlaces).filter((place) => matchesCategory(place, category))
        setPlaces(responsePlaces)
        setTotal(responsePlaces.length)
        if (!speciality) setSpecialities(extractSpecialities(apiPlaces.filter((place) => matchesCategory(place, category))))
        setSelectedId((current) => responsePlaces.some((place) => facilityKey(place) === current) ? current : null)
      })
      .catch((requestError) => {
        if (active) {
          setPlaces([])
          setTotal(0)
          setError(getHealthcareError(requestError))
        }
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [location, radius, category, speciality, refresh, searchRequested])

  const sortedPlaces = useMemo(() => places, [places])
  const locationIsAcceptable = Boolean(location && (location.manual || location.accuracy <= MAX_SEARCH_ACCURACY_METERS))
  const signOut = async () => { await logout(); navigate('/login', { replace: true }) }
  const focusFacility = useCallback((place) => {
    setSelectedId(facilityKey(place))
    setView('map')
  }, [])
  const runHealthcareSearch = () => {
    if (!locationIsAcceptable) return
    setSearchRequested(true)
    setRefresh((value) => value + 1)
  }

  return <AppShell user={user} onLogout={signOut}>
    <div className="healthcare-finder">
      <div className="finder-breadcrumb"><Link to="/dashboard"><ArrowLeft size={15} /> Dashboard</Link><span>/</span><span>Healthcare Finder</span></div>
      <section className="finder-intro">
        <div><span className="finder-eyebrow"><Activity size={15} /> MEDAI CARE DIRECTORY</span><h1>Find Healthcare Near You</h1><p>Explore nearby hospitals, clinics, and doctors using location data from OpenStreetMap.</p></div>
        <div className="finder-intro-art" aria-hidden="true"><span><Crosshair size={24} /></span><i /><i /></div>
      </section>

      <div className={`finder-workspace view-${view}`}>
        <div className="finder-controls-column">
      <section className="finder-search-panel" aria-label="Search location and radius">
        <div className="finder-place-search">
          <div className="finder-place-search-heading"><MapPin size={17} /><div><strong>Search by place</strong><span>Find a city, area or locality without GPS permission.</span></div></div>
          <form className="finder-place-search-form" onSubmit={submitPlaceSearch}>
            <input
              type="search"
              value={placeQuery}
              onChange={(event) => setPlaceQuery(event.target.value)}
              placeholder="Enter city, area or locality"
              aria-label="Enter city, area or locality"
              maxLength={120}
            />
            <button type="submit" disabled={geocoding || placeQuery.trim().length < 2}>
              {geocoding ? <LoaderCircle className="finder-spinner" size={16} /> : <Search size={16} />}
              {geocoding ? 'Searching places…' : 'Search places'}
            </button>
          </form>
          {geocodeError && <p className="finder-place-search-error" role="alert">{geocodeError}</p>}
          {geocodeNotice && <p className="finder-place-search-notice" role="status">{geocodeNotice}</p>}
          {geocodeSubmitted && !geocoding && !geocodeError && geocodeResults.length > 0 && <div className="finder-place-results" aria-label="Matching places">
            <p>{geocodeResults.length === 1 ? 'One matching place' : `${geocodeResults.length} matching places`} · Select the correct result</p>
            {geocodeResults.map((place) => {
              const isSelected = location?.source === 'place'
                && location.latitude === place.latitude
                && location.longitude === place.longitude
              return <button type="button" className={`finder-place-result${isSelected ? ' selected' : ''}`} key={`${place.latitude}-${place.longitude}-${place.display_name}`} onClick={() => selectPlace(place)} aria-pressed={isSelected}>
                <span className="finder-place-result-icon"><MapPin size={16} /></span>
                <span className="finder-place-result-copy"><strong>{place.display_name}</strong><small>{locationAddressSummary(place.address)}</small><small>{place.latitude.toFixed(6)}, {place.longitude.toFixed(6)}</small></span>
                {isSelected && <span className="finder-place-selected">Selected</span>}
              </button>
            })}
          </div>}
        </div>
        <div className="finder-search-top">
          <div className="finder-current-location"><span className="finder-location-icon"><MapPin size={19} /></span><div><strong>{location ? locationLabel(location) : 'Location not set'}</strong><span>{location ? `${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}${Number.isFinite(location.accuracy) ? ` · Approx. ±${Math.round(location.accuracy)} m` : ''}` : 'Choose a place, use browser location, or enter coordinates.'}</span></div></div>
          <button type="button" className="finder-location-button" onClick={getCurrentLocation} disabled={locating}><Crosshair size={16} />{locating ? 'Getting location…' : 'Use my location'}</button>
        </div>
        <div className="finder-search-controls">
          <label className="finder-radius-field"><span>Search radius</span><select value={radius} onChange={(event) => setRadius(Number(event.target.value))}>{RADII.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
        </div>
        <button type="button" className="finder-search-button finder-find-nearby-button" disabled={!locationIsAcceptable || loading || locating} onClick={runHealthcareSearch}>
          {loading ? <LoaderCircle className="finder-spinner" size={18} /> : <Search size={18} />}
          {loading ? 'Searching nearby…' : 'Find Doctors & Hospitals Nearby'}
        </button>
        {location && !location.manual && Number.isFinite(location.accuracy) && <div className={`finder-location-accuracy ${location.accuracy < 100 ? 'good' : location.accuracy <= 500 ? 'moderate' : 'low'}`} role="status">
          <strong>{location.accuracy < 100 ? 'Good accuracy' : location.accuracy <= 500 ? 'Moderate accuracy' : 'Low accuracy'}</strong>
          <span>{location.accuracy < 100 ? 'Under 100 m' : location.accuracy <= 500 ? '100–500 m' : 'Over 500 m'} estimated accuracy. Accuracy is approximate and can vary by device and surroundings.</span>
          {location.accuracy > 500 && <span>For a better fix, retry or enter coordinates manually.</span>}
        </div>}
        {location && !location.manual && location.accuracy > MAX_SEARCH_ACCURACY_METERS && <div className="finder-location-warning" role="alert">
          <strong>Search paused: location accuracy is too low</strong>
          <span>MedAI will not search using this approximate location. Retry to get a better fix, or enter coordinates manually.</span>
          <button type="button" onClick={getCurrentLocation} disabled={locating}>{locating ? 'Getting location…' : 'Retry location'}</button>
        </div>}
        {locationMessage && <p className="finder-location-message" role="status">{locationMessage}</p>}
        {reverseGeocoding && <p className="finder-location-message" role="status">Looking up the selected map location…</p>}
        {reverseGeocodeError && <p className="finder-place-search-error" role="status">{reverseGeocodeError}</p>}
        <button type="button" className="finder-manual-toggle" onClick={() => setManualOpen((open) => !open)}>{manualOpen ? 'Hide manual coordinates' : 'Enter coordinates manually'}</button>
        {manualOpen && <form className="finder-manual-form" onSubmit={applyManualLocation}>
          <label>Manual latitude<input type="number" step="any" min="-90" max="90" value={manualLatitude} onChange={(event) => setManualLatitude(event.target.value)} /></label>
          <label>Manual longitude<input type="number" step="any" min="-180" max="180" value={manualLongitude} onChange={(event) => setManualLongitude(event.target.value)} /></label>
          <button type="submit" className="finder-manual-submit">Use these coordinates</button>
        </form>}
      </section>

      <section className="finder-results-section" aria-label="Healthcare search results">
        <div className="finder-filter-row">
          <div className="finder-category-filters" role="group" aria-label="Facility category">
            {[['all', 'All Healthcare'], ['hospital', 'Hospitals'], ['clinic', 'Clinics'], ['doctor', 'Individual Doctors'], ['diagnostic', 'Diagnostic Centres'], ['other', 'Other Healthcare Providers']].map(([value, label]) =>
              <button type="button" key={value} className={category === value ? 'active' : ''} aria-pressed={category === value} onClick={() => setCategory(value)}>{label}</button>,
            )}
          </div>
          <label className="finder-speciality-filter"><Stethoscope size={16} /><select aria-label="Filter by listed specialty" value={speciality} onChange={(event) => setSpeciality(event.target.value)} disabled={!specialities.length}>
            <option value="">All listed specialties</option>
            {specialities.map((value) => <option key={value} value={value}>{normalizeSpecialityName(value)}</option>)}
          </select></label>
        </div>

        <div className="finder-results-heading">
          <div><h2>Nearby healthcare</h2><p>{locationSearchSummary(location, radius)}{location && !locationIsAcceptable ? ' (search paused: accuracy exceeds 500 m)' : ''}</p></div>
          <div className="finder-results-actions"><span className="finder-result-count">{loading ? 'Searching…' : `${total} ${total === 1 ? 'result' : 'results'}`}</span><div className="finder-view-toggle" role="group" aria-label="Results view">
            <button type="button" className={view === 'list' ? 'active' : ''} aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={16} /> List</button>
            <button type="button" className={view === 'map' ? 'active' : ''} aria-pressed={view === 'map'} onClick={() => setView('map')}><MapIcon size={16} /> Map</button>
          </div></div>
        </div>

        {loading && <div className="finder-status-card" role="status"><LoaderCircle className="finder-spinner" size={23} /><strong>Finding healthcare near you</strong><span>Searching OpenStreetMap for nearby facilities…</span></div>}
        {!loading && error && <div className="finder-status-card finder-error-card" role="alert"><span className="finder-status-icon"><Activity size={19} /></span><strong>We couldn’t load nearby facilities</strong><span>{error}</span><button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button></div>}
        {!loading && !error && !location && <div className="finder-status-card"><span className="finder-status-icon"><MapPin size={19} /></span><strong>Choose a location to get started</strong><span>Allow location access or enter latitude and longitude to search.</span></div>}
        {!loading && !error && location && !locationIsAcceptable && <div className="finder-status-card finder-warning-card"><span className="finder-status-icon"><MapPin size={19} /></span><strong>Improve location accuracy before searching</strong><span>No healthcare search has been sent for this low-accuracy estimate. Retry location or provide coordinates manually.</span></div>}
        {!loading && !error && locationIsAcceptable && !searchRequested && <div className="finder-status-card finder-ready-card"><span className="finder-status-icon"><MapPin size={19} /></span><strong>Location selected</strong><span>Choose your filters, then find nearby healthcare to load facilities.</span></div>}
        {!loading && !error && locationIsAcceptable && searchRequested && !places.length && <div className="finder-status-card"><span className="finder-status-icon"><Hospital size={19} /></span><strong>No facilities found in this area</strong><span>Try a larger search radius or another location.</span></div>}

        {!loading && !error && places.length > 0 && <div className="finder-list-results">{sortedPlaces.map((place) => <HealthcareResultCard key={facilityKey(place)} place={place} location={location} selectedId={selectedId} onFocus={focusFacility} />)}</div>}
        <p className="finder-data-note"><Activity size={14} /> OpenStreetMap is the primary source. bed.live may provide supplementary, unverified values; source details are available on each card.</p>
      </section>
        </div>
        <section className="finder-map-panel" aria-label="Interactive location and facility map">
          <div className="finder-map-panel-heading">
            <div><span className="finder-map-kicker"><MapIcon size={14} /> LOCATION PICKER</span><h2>Choose a search point</h2><p>Click anywhere on the map or drag the pin. The circle shows your selected radius.</p></div>
            <span className="finder-map-radius">{radius / 1000} km radius</span>
          </div>
          {location
            ? <HealthcareMap places={sortedPlaces} location={location} radius={radius} selectedId={selectedId} onSelect={setSelectedId} onManualSelect={handleManualMapSelect} />
            : <div className="finder-map-uninitialized"><span><MapPin size={23} /></span><strong>Choose a place to open the map</strong><p>Search for a city or locality, use your browser location, or enter coordinates. You can then click the map or drag the pin to refine your search point.</p></div>}
          <div className="finder-map-legend"><span><i className="legend-location" />Selected search point</span><span><i className="legend-facility" />Healthcare facilities</span><span><i className="legend-radius" />Search radius</span></div>
        </section>
      </div>
    </div>
  </AppShell>
}

export default DoctorHospitalFinder
