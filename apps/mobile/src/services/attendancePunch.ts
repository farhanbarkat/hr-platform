import * as Location from 'expo-location';
import { ApiError, apiRequest } from './api';
import { formatPunchError } from './attendancePunchFormat.js';

export type PunchDirection = 'in' | 'out';
export { formatPunchError };

/**
 * One-tap GPS attendance punch. Location is requested only at tap time.
 * Server geofence failures already include distance in the API error message.
 */
export async function submitAttendancePunch(direction: PunchDirection): Promise<void> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (permission.status !== 'granted') {
    throw new Error('Allow location access while using OpsDeck to submit a GPS attendance punch.');
  }
  if (!(await Location.hasServicesEnabledAsync())) {
    throw new Error('Turn on device location services and try again.');
  }

  const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  try {
    await apiRequest(`/attendance/check-${direction}`, {
      method: 'POST',
      body: {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        [`check${direction === 'in' ? 'In' : 'Out'}Method`]: 'GPS',
      },
    });
  } catch (error) {
    if (error instanceof ApiError) {
      throw new Error(formatPunchError(error.message));
    }
    throw error;
  }
}
