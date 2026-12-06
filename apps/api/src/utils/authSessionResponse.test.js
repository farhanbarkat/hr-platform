import { describe, expect, it } from '@jest/globals';
import { buildAuthSessionPayload } from './authSessionResponse.js';

describe('buildAuthSessionPayload', () => {
  it('includes the rotating refresh token for the OpsDeck mobile client', () => {
    const req = { get: () => 'mobile' };
    const payload = { accessToken: 'access-token' };

    expect(buildAuthSessionPayload(req, payload, 'refresh-token')).toEqual({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
    });
  });

  it('keeps refresh tokens out of browser JSON responses', () => {
    const req = { get: () => 'web' };
    const payload = { accessToken: 'access-token' };

    expect(buildAuthSessionPayload(req, payload, 'refresh-token')).toBe(payload);
  });
});
