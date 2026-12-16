import { Link, useParams } from 'react-router-dom';
import { BLOG_POSTS } from '../../seo/publicRoutes.js';
import NotFoundPage from '../NotFoundPage.jsx';
import { ContentPanel, FeaturePageShell, SimpleList } from './MarketingPrimitives.jsx';

const POST_BODIES = {
  'hr-software-pakistan-sme-guide': {
    intro:
      'Pakistani SMEs often run HR across Excel, WhatsApp and a biometric device that does not talk to payroll. The right HR software Pakistan teams choose should connect attendance, leave and people records without months of implementation.',
    points: [
      'Start with attendance and leave — the daily pain — then add payroll',
      'Prefer per-employee PKR pricing you can explain to finance',
      'Require a mobile app if you have field or multi-site staff',
      'Ask how EOBI-related employee data will stay organised',
      'Look for the full module set on every plan — not features locked behind upgrades',
    ],
  },
  'payroll-eobi-basics-pakistan': {
    intro:
      'Payroll software Pakistan companies adopt should keep salary structures next to employee profiles. EOBI payroll prep is easier when headcount, tenure and pay records live in one system instead of three folders.',
    points: [
      'Keep employee master data clean before every pay cycle',
      'Connect attendance and unpaid leave to payroll adjustments',
      'OpsDeck includes payroll in the full module set on every plan',
      'Treat OpsDeck as the operational system of record; filings stay with your advisors',
    ],
  },
};

export default function BlogPostPage() {
  const { slug } = useParams();
  const post = BLOG_POSTS.find((item) => item.slug === slug);
  if (!post) return <NotFoundPage />;

  const body = POST_BODIES[slug] || { intro: post.description, points: [] };

  return (
    <FeaturePageShell
      path={`/blog/${post.slug}`}
      title={`${post.title} | OpsDeck`}
      description={post.description}
      eyebrow={`Blog / ${post.date}`}
      h1={post.h1}
      geoAnswer={body.intro}
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Blog', path: '/blog' },
        { name: post.title, path: `/blog/${post.slug}` },
      ]}
    >
      <ContentPanel overline="Takeaways" title="What to remember">
        <SimpleList items={body.points} />
        <p className="mt-6 text-sm text-[#5B6573]">
          Published {post.date}. More posts on the{' '}
          <Link className="font-semibold text-[#0070F3] underline" to="/blog">blog index</Link>.
        </p>
      </ContentPanel>
    </FeaturePageShell>
  );
}
