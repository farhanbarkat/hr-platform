/**
 * Calculates great-circle distance between two coordinates in meters
 * using the Haversine Formula.
 */
export const calculateHaversineDistanceMeters = (lat1, lon1, lat2, lon2) => {
  const R = 6371e3; // Earth radius in meters
  const toRad = (deg) => (deg * Math.PI) / 180;

  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const deltaPhi = toRad(lat2 - lat1);
  const deltaLambda = toRad(lon2 - lon1);

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Math.round(R * c); // Returns distance in meters
};

/**
 * Validates whether given coordinates fall within company geofence
 */
export const validateGeofence = (userLat, userLng, company) => {
  if (userLat === undefined || userLng === undefined || userLat === null || userLng === null) {
    return {
      isValid: false,
      reason: 'Latitude and Longitude are required for GPS-based attendance.',
      distanceMeters: null,
    };
  }

  const lat = Number(userLat);
  const lng = Number(userLng);

  // Fixed: Validate against NaN and valid GPS coordinate ranges
  if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return {
      isValid: false,
      reason: 'Invalid GPS coordinates provided. Latitude must be between -90 and 90, and Longitude between -180 and 180.',
      distanceMeters: null,
    };
  }

  const officeLat = Number(company.worksiteLocation?.latitude);
  const officeLng = Number(company.worksiteLocation?.longitude);
  if (!Number.isFinite(officeLat) || !Number.isFinite(officeLng)) {
    return {
      isValid: false,
      reason: 'Office location is not configured. Ask HR to set the worksite before GPS attendance.',
      distanceMeters: null,
    };
  }
  const allowedRadius = Number(company.allowedRadiusMeters ?? 150);

  const distanceMeters = calculateHaversineDistanceMeters(
    lat,
    lng,
    officeLat,
    officeLng
  );

  if (distanceMeters > allowedRadius) {
    return {
      isValid: false,
      distanceMeters,
      allowedRadius,
      reason: `You are ${distanceMeters}m away from the office. Allowed radius is ${allowedRadius}m. Move closer to punch in.`,
    };
  }

  return {
    isValid: true,
    distanceMeters,
    allowedRadius,
  };
};