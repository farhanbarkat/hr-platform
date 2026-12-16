/**
 * Indexable public routes + SEO metadata (PR A: existing pages only).
 * Extended in later PRs when new marketing URLs ship.
 */
export const PUBLIC_SEO_ROUTES = [
  {
    path: '/',
    title: 'HR Software Pakistan | OpsDeck Payroll & Attendance',
    description:
      'OpsDeck is HR, payroll and attendance software for Pakistan SMEs. Run people ops in one place — web and mobile. Book a demo.',
    h1: 'HR, payroll and attendance software for Pakistan SMEs',
  },
  {
    path: '/privacy',
    title: 'Privacy Policy | OpsDeck',
    description:
      'How OpsDeck collects and uses account, attendance, leave and payroll data for employer workspaces in Pakistan.',
    h1: 'Privacy Policy',
  },
  {
    path: '/delete-account',
    title: 'Delete Account | OpsDeck',
    description:
      'How to request deletion of your OpsDeck account and related personal data from the mobile app or this page.',
    h1: 'Delete your OpsDeck account',
  },
];

export const getSeoForPath = (pathname) => {
  const clean = (pathname || '/').split('?')[0].replace(/\/$/, '') || '/';
  return PUBLIC_SEO_ROUTES.find((route) => route.path === clean) || null;
};

/** Paths written as static HTML by scripts/seo-postbuild.mjs (no network). */
export const PRERENDER_PATHS = PUBLIC_SEO_ROUTES.map((route) => route.path);
