/**
 * Indexable public marketing routes + SEO metadata.
 * Used by SeoHead, sitemap, and post-build prerender.
 */
export const PUBLIC_SEO_ROUTES = [
  {
    path: '/',
    title: 'HR Software Pakistan | OpsDeck Payroll & Attendance',
    description:
      'OpsDeck is HR, payroll and attendance software for Pakistan SMEs. Run people, biometric attendance, leave, payroll and operations in one place — web and mobile. Book a demo.',
    h1: 'HR, payroll and attendance software for Pakistan SMEs',
  },
  {
    path: '/pricing',
    title: 'OpsDeck Pricing | Per-Employee Plans in PKR',
    description:
      'Clear PKR pricing for OpsDeck HR software: Starter, Business Pro, Enterprise and Custom Quote for 100+ employees in Pakistan.',
    h1: 'OpsDeck pricing for Pakistan teams',
  },
  {
    path: '/features/payroll',
    title: 'Payroll Software Pakistan | EOBI-Ready OpsDeck',
    description:
      'Run payroll in Pakistan with OpsDeck: salary structures, tax, EOBI-ready workflows and payslip visibility for growing SMEs.',
    h1: 'Payroll software built for Pakistan companies',
  },
  {
    path: '/features/attendance',
    title: 'Attendance App Pakistan | GPS Punch | OpsDeck',
    description:
      'Track daily attendance in Pakistan with OpsDeck — mobile punch, GPS geofence options, and clear presence reports for HR.',
    h1: 'Attendance app for Pakistan workplaces',
  },
  {
    path: '/features/leave',
    title: 'Leave Management Software Pakistan | OpsDeck',
    description:
      'Manage leave balances, requests and approvals in OpsDeck. Simple leave software for HR teams across Pakistan SMEs.',
    h1: 'Leave management for Pakistani teams',
  },
  {
    path: '/features/mobile-app',
    title: 'OpsDeck Mobile App | Attendance & HR on Android',
    description:
      'OpsDeck mobile app lets employees punch attendance, request leave and stay connected — built for field and office teams in Pakistan.',
    h1: 'OpsDeck mobile app for everyday HR work',
  },
  {
    path: '/about',
    title: 'About OpsDeck | DevStags HR Platform Pakistan',
    description:
      'OpsDeck is built by DevStags in Pakistan to help SMEs run HR, payroll and attendance without scattered spreadsheets and chats.',
    h1: 'About OpsDeck and DevStags',
  },
  {
    path: '/contact',
    title: 'Contact OpsDeck | Demo & Sales Pakistan',
    description:
      'Contact OpsDeck for a product demo, pricing questions or onboarding help. WhatsApp and email support for Pakistan businesses.',
    h1: 'Contact OpsDeck',
  },
  {
    path: '/blog',
    title: 'OpsDeck Blog | HR & Payroll Tips for Pakistan',
    description:
      'Practical articles on HR software, payroll, attendance and people ops for Pakistani SMEs from the OpsDeck team.',
    h1: 'OpsDeck blog',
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

export const BLOG_POSTS = [
  {
    slug: 'hr-software-pakistan-sme-guide',
    title: 'HR Software in Pakistan: What SMEs Should Look For',
    description:
      'A practical guide for Pakistani SMEs choosing HR software — attendance, payroll, leave and mobile access without complexity.',
    date: '2026-04-01',
    h1: 'What Pakistani SMEs need from HR software',
  },
  {
    slug: 'payroll-eobi-basics-pakistan',
    title: 'Payroll & EOBI Basics for Growing Pakistan Companies',
    description:
      'Understand payroll workflows and EOBI-related people data needs when you move from spreadsheets to OpsDeck.',
    date: '2026-04-08',
    h1: 'Payroll and EOBI basics for Pakistan teams',
  },
];

export const getSeoForPath = (pathname) => {
  const clean = (pathname || '/').split('?')[0].replace(/\/$/, '') || '/';
  const exact = PUBLIC_SEO_ROUTES.find((route) => route.path === clean || (clean === '' && route.path === '/'));
  if (exact) return exact;

  if (clean.startsWith('/blog/')) {
    const slug = clean.replace('/blog/', '');
    const post = BLOG_POSTS.find((item) => item.slug === slug);
    if (post) {
      return {
        path: `/blog/${post.slug}`,
        title: `${post.title} | OpsDeck`,
        description: post.description,
        h1: post.h1,
      };
    }
  }

  return null;
};

/** Paths that should be prerendered as static HTML after Vite build. */
export const PRERENDER_PATHS = [
  ...PUBLIC_SEO_ROUTES.map((route) => route.path),
  ...BLOG_POSTS.map((post) => `/blog/${post.slug}`),
];
