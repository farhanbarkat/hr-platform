import { useEffect } from 'react';
import { absoluteUrl, DEFAULT_OG_IMAGE, SITE_NAME } from '../../seo/siteConfig.js';
import { getSeoForPath } from '../../seo/publicRoutes.js';

function upsertMeta(selector, attrs) {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = document.createElement('meta');
    document.head.appendChild(el);
  }
  Object.entries(attrs).forEach(([key, value]) => {
    if (value != null) el.setAttribute(key, value);
  });
  return el;
}

function upsertLink(rel, href, extra = {}) {
  let el = document.head.querySelector(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
  Object.entries(extra).forEach(([key, value]) => el.setAttribute(key, value));
}

/**
 * Per-route document head for public pages (index) and app pages (noindex).
 * DOM-based to avoid an extra runtime dependency in the Coolify/Windows monorepo install.
 */
export default function SeoHead({
  path,
  title,
  description,
  image = DEFAULT_OG_IMAGE,
  noindex = false,
  type = 'website',
}) {
  const fromRoute = path ? getSeoForPath(path) : null;
  const pageTitle = title || fromRoute?.title || `${SITE_NAME} — HR Software Pakistan`;
  const pageDescription =
    description
    || fromRoute?.description
    || 'OpsDeck helps Pakistan SMEs run HR, payroll and attendance in one connected workspace.';
  const canonical = absoluteUrl(path || fromRoute?.path || '/');
  const robots = noindex ? 'noindex, nofollow' : 'index, follow';

  useEffect(() => {
    document.title = pageTitle;
    document.documentElement.lang = 'en';

    upsertMeta('meta[name="description"]', { name: 'description', content: pageDescription });
    upsertMeta('meta[name="robots"]', { name: 'robots', content: robots });
    upsertMeta('meta[name="theme-color"]', { name: 'theme-color', content: '#F6F5F1' });

    upsertLink('canonical', canonical);
    upsertLink('icon', '/favicon.png', { type: 'image/png' });
    upsertLink('apple-touch-icon', '/favicon.png');

    upsertMeta('meta[property="og:site_name"]', { property: 'og:site_name', content: SITE_NAME });
    upsertMeta('meta[property="og:type"]', { property: 'og:type', content: type });
    upsertMeta('meta[property="og:title"]', { property: 'og:title', content: pageTitle });
    upsertMeta('meta[property="og:description"]', { property: 'og:description', content: pageDescription });
    upsertMeta('meta[property="og:url"]', { property: 'og:url', content: canonical });
    upsertMeta('meta[property="og:image"]', { property: 'og:image', content: image });
    upsertMeta('meta[property="og:image:width"]', { property: 'og:image:width', content: '1200' });
    upsertMeta('meta[property="og:image:height"]', { property: 'og:image:height', content: '630' });
    upsertMeta('meta[property="og:locale"]', { property: 'og:locale', content: 'en_PK' });

    upsertMeta('meta[name="twitter:card"]', { name: 'twitter:card', content: 'summary_large_image' });
    upsertMeta('meta[name="twitter:title"]', { name: 'twitter:title', content: pageTitle });
    upsertMeta('meta[name="twitter:description"]', { name: 'twitter:description', content: pageDescription });
    upsertMeta('meta[name="twitter:image"]', { name: 'twitter:image', content: image });
  }, [pageTitle, pageDescription, canonical, robots, image, type]);

  return null;
}
