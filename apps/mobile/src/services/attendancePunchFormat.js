export function formatPunchError(message) {
  const text = String(message || '').trim();
  if (!text) return 'Attendance punch failed.';

  const geofenceMatch = text.match(/you are\s+(\d+)\s*m\s+away.*?allowed radius is\s+(\d+)\s*m/i);
  if (geofenceMatch) {
    const distance = geofenceMatch[1];
    const radius = geofenceMatch[2];
    return `Outside office geofence: you are ${distance}m away (allowed ${radius}m). Move closer and try again.`;
  }
  return text.replace(/^Geofence Validation Failed:\s*/i, '');
}
