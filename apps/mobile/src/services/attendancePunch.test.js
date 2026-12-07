import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatPunchError } from './attendancePunchFormat.js';

describe('formatPunchError', () => {
  it('formats geofence distance for the home punch card', () => {
    const message = formatPunchError(
      'Geofence Validation Failed: You are 420m away from the office. Allowed radius is 150m. Move closer to punch in.'
    );
    assert.match(message, /420m/);
    assert.match(message, /150m/);
    assert.match(message, /Outside office geofence/i);
  });

  it('passes through non-geofence errors', () => {
    assert.equal(
      formatPunchError('Already checked in for today.'),
      'Already checked in for today.'
    );
  });
});
