# OpsDeck SEO notes (PR A)

**Canonical host:** `https://opsdeck.devstags.com` (no `www`).

## PR A

- Per-route `SeoHead` + `AppRouteSeo` (`noindex` on app/auth routes)
- `public/robots.txt` — only `Disallow: /api` (app paths stay crawlable for noindex discovery)
- `public/sitemap.xml`, `public/llms.txt`, `public/og/opsdeck-og.png`
- Real HTTP 404 via `public/404.html` + nginx `error_page` / `=404`
- App prefixes keep SPA fallback + `X-Robots-Tag: noindex, nofollow`

## Later PRs

- **B:** route lazy-loading + non-browser prerender (Docker-safe) + nginx static HTML prefer
- **C:** `/pricing`, `/features/*`, `/about`, `/contact`, `/blog` + JSON-LD/FAQ (no fake ratings)

## Search Console / Bing

Prefer DNS TXT verification. Optional meta placeholders are in `apps/web/index.html`.
