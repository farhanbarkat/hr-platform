export const buildAuthSessionPayload = (req, payload, refreshToken) => {
  const isMobileClient = String(req.get('x-opsdeck-client') || '').toLowerCase() === 'mobile';

  return isMobileClient ? { ...payload, refreshToken } : payload;
};
