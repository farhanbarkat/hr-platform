import { useLocation } from 'react-router-dom';
import SeoHead from './SeoHead.jsx';
import { getSeoForPath } from '../../seo/publicRoutes.js';

const ALWAYS_NOINDEX_PREFIXES = [
  '/login',
  '/signup',
  '/onboarding',
  '/complete-profile',
  '/change-password',
  '/accept-invite',
  '/forgot-password',
  '/reset-password',
  '/company-admin',
  '/super-admin',
  '/employee',
  '/helpdesk',
  '/shift-incharge',
  '/admin',
  '/dev',
];

export default function AppRouteSeo() {
  const { pathname } = useLocation();
  const clean = pathname.replace(/\/$/, '') || '/';
  const publicMeta = getSeoForPath(clean === '' ? '/' : clean);
  const noindex = !publicMeta || ALWAYS_NOINDEX_PREFIXES.some((prefix) => (
    clean === prefix || clean.startsWith(`${prefix}/`)
  ));

  if (publicMeta) {
    return (
      <SeoHead
        path={publicMeta.path}
        title={publicMeta.title}
        description={publicMeta.description}
        noindex={false}
      />
    );
  }

  return (
    <SeoHead
      path={clean}
      title="OpsDeck Workspace"
      description="OpsDeck secure workspace. Sign in to continue."
      noindex={noindex}
    />
  );
}
