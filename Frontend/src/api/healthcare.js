import api from './axios'

export async function searchHealthcare({ latitude, longitude, radius, category, speciality }) {
  const response = await api.get('/healthcare/search', {
    params: {
      latitude,
      longitude,
      radius,
      category,
      ...(speciality ? { speciality } : {}),
    },
  })

  return response.data
}

export async function searchLocations(query) {
  const response = await api.get('/healthcare/geocode', {
    params: { q: query },
  })

  return response.data
}

export async function reverseGeocodeLocation(latitude, longitude) {
  const response = await api.get('/healthcare/geocode/reverse', {
    params: { latitude, longitude },
  })

  return response.data
}

export function getHealthcareError(error) {
  const detail = error.response?.data?.detail
  if (Array.isArray(detail)) return detail.map((item) => item.msg).join(', ')
  return detail || error.response?.data?.message || error.message || 'Unable to search healthcare facilities. Please try again.'
}

export function getLocationSearchError(error) {
  const detail = error.response?.data?.detail
  if (Array.isArray(detail)) return detail.map((item) => item.msg).join(', ')
  return detail || error.response?.data?.message || error.message || 'Unable to search for that location. Please try again.'
}
