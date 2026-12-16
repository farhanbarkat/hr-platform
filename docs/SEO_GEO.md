# OpsDeck SEO notes (PR A)

**Canonical host:** `https://opsdeck.devstags.com` (no `www`).

## PR A

- Per-route `SeoHead` + `AppRouteSeo` (`noindex` on app/auth routes)
- `public/robots.txt` — only `Disallow: /api` (app paths stay crawlable for noindex discovery)
- `public/sitemap.xml`, `public/llms.txt`, `public/og/opsdeck-og.png`
- Real HTTP 404 via `public/404.html` + nginx `error_page` / `=404`
- App prefixes keep SPA fallback + `X-Robots-Tag: noindex, nofollow`

## PR B

- `React.lazy` route splitting + `manualChunks`
- `scripts/seo-postbuild.mjs` — **no Puppeteer**; writes sitemap + crawler HTML shells at build time (no network)
- Crawler copy lives **outside** `#root`; `main.jsx` hides it after boot (no hydration mismatch)
- nginx prefers `$uri/index.html` before HTTP 404

## Later

- **C:** `/pricing`, `/features/*`, `/about`, `/contact`, `/blog` + JSON-LD/FAQ (no fake ratings)

## Search Console / Bing

Prefer DNS TXT verification. Optional meta placeholders are in `apps/web/index.html`.
