import * as Location from 'expo-location';
import { ApiError, apiRequest } from './api';
import { formatPunchError } from './attendancePunchFormat.js';

export type PunchDirection = 'in' | 'out';
export { formatPunchError };

async function optionalGps() {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') return null;
    if (!(await Location.hasServicesEnabledAsync())) return null;
    const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    return {
      lat: position.coords.latitude,
      lng: position.coords.longitude,
    };
  } catch {
    return null;
  }
}

/**
 * Punch with GPS when the phone can provide it.
 * Remote employees can punch without coordinates; the API enforces the office rule.
 */
export async function submitAttendancePunch(direction: PunchDirection): Promise<void> {
  const gps = await optionalGps();
  try {
    await apiRequest(`/attendance/check-${direction}`, {
      method: 'POST',
      body: {
        ...(gps || {}),
        [`check${direction === 'in' ? 'In' : 'Out'}Method`]: gps ? 'GPS' : 'MANUAL',
      },
    });
  } catch (error) {
    if (error instanceof ApiError) {
      throw new Error(formatPunchError(error.message));
    }
    throw error;
  }
}
