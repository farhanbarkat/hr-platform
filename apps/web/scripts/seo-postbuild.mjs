/**
 * Coolify/Docker-safe post-build (no Puppeteer/Chromium):
 * 1) Refresh sitemap.xml from public + blog URLs
 * 2) Emit static HTML shells under dist/<route>/index.html for crawlers
 *
 * No React execution, no network. Crawler copy lives outside #root.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, '..');
const distDir = path.join(webRoot, 'dist');

const { SITE_ORIGIN, DEFAULT_OG_IMAGE } = await import(
  pathToFileURL(path.join(webRoot, 'src/seo/siteConfig.js')).href
);
const { PUBLIC_SEO_ROUTES, BLOG_POSTS, PRERENDER_PATHS, getSeoForPath } = await import(
  pathToFileURL(path.join(webRoot, 'src/seo/publicRoutes.js')).href
);
const {
  organizationJsonLd,
  softwareApplicationJsonLd,
  breadcrumbJsonLd,
} = await import(
  pathToFileURL(path.join(webRoot, 'src/seo/structuredData.js')).href
);

if (!fs.existsSync(distDir)) {
  console.error('[seo-postbuild] dist/ missing — run vite build first');
  process.exit(1);
}

const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
const today = new Date().toISOString().slice(0, 10);

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function writeSitemap() {
  const urls = [
    ...PUBLIC_SEO_ROUTES.map((route) => ({ loc: route.path, lastmod: today })),
    ...BLOG_POSTS.map((post) => ({
      loc: `/blog/${post.slug}`,
      lastmod: post.date || today,
    })),
  ];

  const body = urls.map(({ loc, lastmod }) => {
    const href = loc === '/' ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${loc}`;
    return `  <url>\n    <loc>${href}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>`;
  }).join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
  fs.writeFileSync(path.join(distDir, 'sitemap.xml'), xml);
  console.log(`[seo-postbuild] sitemap.xml (${urls.length} urls)`);
}

function jsonLdForPath(meta) {
  const blocks = [organizationJsonLd(), softwareApplicationJsonLd()];
  if (meta.path && meta.path !== '/') {
    const crumbs = [{ name: 'Home', path: '/' }];
    if (meta.path.startsWith('/blog/')) {
      crumbs.push({ name: 'Blog', path: '/blog' });
      crumbs.push({ name: meta.h1 || meta.title, path: meta.path });
    } else {
      crumbs.push({ name: meta.h1 || meta.title, path: meta.path });
    }
    blocks.push(breadcrumbJsonLd(crumbs));
  }
  return blocks
    .map((item) => `<script type="application/ld+json">${JSON.stringify(item)}</script>`)
    .join('\n');
}

function injectHead(html, meta) {
  const canonical = meta.path === '/' ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${meta.path}`;
  const tags = `
    <title>${escapeHtml(meta.title)}</title>
    <meta name="description" content="${escapeHtml(meta.description)}" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="${canonical}" />
    <link rel="icon" href="/favicon.png" type="image/png" />
    <link rel="apple-touch-icon" href="/favicon.png" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="OpsDeck" />
    <meta property="og:title" content="${escapeHtml(meta.title)}" />
    <meta property="og:description" content="${escapeHtml(meta.description)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:image" content="${DEFAULT_OG_IMAGE}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(meta.title)}" />
    <meta name="twitter:description" content="${escapeHtml(meta.description)}" />
    <meta name="twitter:image" content="${DEFAULT_OG_IMAGE}" />
    ${jsonLdForPath(meta)}
  `;

  let next = html
    .replace(/<title>[\s\S]*?<\/title>/gi, '')
    .replace(/<meta\s+name="description"[^>]*>/gi, '')
    .replace(/<meta\s+name="robots"[^>]*>/gi, '')
    .replace(/<meta\s+name="twitter:[^"]+"[^>]*>/gi, '')
    .replace(/<meta\s+property="og:[^"]+"[^>]*>/gi, '')
    .replace(/<link\s+rel="canonical"[^>]*>/gi, '')
    .replace(/<link\s+rel="icon"[^>]*>/gi, '')
    .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, '');

  if (next.includes('</head>')) {
    return next.replace('</head>', `${tags}</head>`);
  }
  return next;
}

function prerenderBody(meta) {
  return `
  <div id="root"></div>
  <main data-opsdeck-prerender="true" style="font-family:system-ui,sans-serif;max-width:48rem;margin:2rem auto;padding:0 1rem;color:#16233B">
    <p style="font-size:0.75rem;letter-spacing:0.08em;text-transform:uppercase;color:#5B6573">OpsDeck</p>
    <h1 style="font-size:1.75rem;line-height:1.25;margin:0.75rem 0">${escapeHtml(meta.h1 || meta.title)}</h1>
    <p style="line-height:1.6;color:#2A3340">${escapeHtml(meta.description)}</p>
    <p style="margin-top:1.5rem;font-size:0.9rem;color:#5B6573">
      HR software Pakistan · payroll software Pakistan · attendance app Pakistan · HR software Lahore · EOBI payroll
    </p>
    <nav style="margin-top:1.5rem;display:flex;flex-wrap:wrap;gap:0.75rem;font-size:0.9rem">
      <a href="/">Home</a>
      <a href="/pricing">Pricing</a>
      <a href="/features/payroll">Payroll</a>
      <a href="/features/attendance">Attendance</a>
      <a href="/about">About</a>
      <a href="/contact">Contact</a>
      <a href="/blog">Blog</a>
    </nav>
  </main>`;
}

function writePrerenderedPages() {
  for (const routePath of PRERENDER_PATHS) {
    const meta = getSeoForPath(routePath);
    if (!meta) continue;

    let html = injectHead(indexHtml, meta);
    if (html.includes('<div id="root"></div>')) {
      html = html.replace('<div id="root"></div>', prerenderBody(meta));
    } else if (html.includes('<div id="root">')) {
      html = html.replace(/<div id="root">[\s\S]*?<\/div>/, prerenderBody(meta));
    }

    const outDir = routePath === '/'
      ? distDir
      : path.join(distDir, ...routePath.split('/').filter(Boolean));
    fs.mkdirSync(outDir, { recursive: true });
    const outFile = routePath === '/'
      ? path.join(distDir, 'index.html')
      : path.join(outDir, 'index.html');
    fs.writeFileSync(outFile, html);
  }
  console.log(`[seo-postbuild] prerendered ${PRERENDER_PATHS.length} HTML shells (no browser)`);
}

writeSitemap();
writePrerenderedPages();
console.log('[seo-postbuild] done');
