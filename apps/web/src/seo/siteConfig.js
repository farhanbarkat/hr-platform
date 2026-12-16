/** Canonical public site host — keep in sync with Coolify domain. */
export const SITE_ORIGIN = 'https://opsdeck.devstags.com';
export const SITE_NAME = 'OpsDeck';
export const ORG_NAME = 'DevStags';
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/og/opsdeck-og.png`;
export const TWITTER_HANDLE = '@opsdeck';
export const CONTACT_EMAIL = 'hello@devstags.com';
export const WHATSAPP_URL = 'https://wa.me/923415563050';
export const LOGO_URL = `${SITE_ORIGIN}/opsdeck-logo-transparent.png`;

export const absoluteUrl = (path = '/') => {
  if (!path || path === '/') return `${SITE_ORIGIN}/`;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${SITE_ORIGIN}${normalized}`;
};
