function createGeolocationError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function getPolicyError() {
  const policy = document.permissionsPolicy || document.featurePolicy
  if (typeof policy?.allowsFeature === 'function' && !policy.allowsFeature('geolocation')) {
    return createGeolocationError(
      'POLICY_BLOCKED',
      'This page is blocked from using location by its browser or embedding policy. Open MedAI directly, or ask the host page to allow geolocation.',
    )
  }
  return null
}

export function getBrowserLocation() {
  if (!window.isSecureContext) {
    return Promise.reject(createGeolocationError(
      'INSECURE_CONTEXT',
      'Browser location requires HTTPS or localhost. Open MedAI from a secure address.',
    ))
  }

  const policyError = getPolicyError()
  if (policyError) return Promise.reject(policyError)

  if (!navigator.geolocation) {
    return Promise.reject(createGeolocationError(
      'UNSUPPORTED',
      'This browser does not support location access. Enter coordinates manually.',
    ))
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracy: coords.accuracy,
        manual: false,
      }),
      (error) => {
        const messages = {
          1: [
            'PERMISSION_DENIED',
            'Location permission was denied. Allow location access in your browser settings or enter coordinates manually.',
          ],
          2: [
            'POSITION_UNAVAILABLE',
            'Your device could not determine a location. Check device location services, retry, or enter coordinates manually.',
          ],
          3: [
            'TIMEOUT',
            'Location lookup timed out. Retry in an area with a clearer location signal or enter coordinates manually.',
          ],
        }
        const [code, message] = messages[error.code] || [
          'UNKNOWN',
          'Unable to determine your location. Retry or enter coordinates manually.',
        ]
        reject(createGeolocationError(code, message))
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      },
    )
  })
}
