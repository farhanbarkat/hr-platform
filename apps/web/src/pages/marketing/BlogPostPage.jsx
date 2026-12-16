import { Link, useParams } from 'react-router-dom';
import { BLOG_POSTS } from '../../seo/publicRoutes.js';
import NotFoundPage from '../NotFoundPage.jsx';
import { FeaturePageShell, SimpleList } from './MarketingPrimitives.jsx';

const POST_BODIES = {
  'hr-software-pakistan-sme-guide': {
    intro:
      'Pakistani SMEs often run HR across Excel, WhatsApp and a biometric device that does not talk to payroll. The right HR software Pakistan teams choose should connect attendance, leave and people records without months of implementation.',
    points: [
      'Start with attendance and leave — the daily pain — then add payroll',
      'Prefer per-employee PKR pricing you can explain to finance',
      'Require a mobile app if you have field or multi-site staff',
      'Ask how EOBI-related employee data will stay organised',
    ],
  },
  'payroll-eobi-basics-pakistan': {
    intro:
      'Payroll software Pakistan companies adopt should keep salary structures next to employee profiles. EOBI payroll prep is easier when headcount, tenure and pay records live in one system instead of three folders.',
    points: [
      'Keep employee master data clean before every pay cycle',
      'Connect attendance and unpaid leave to payroll adjustments',
      'Use OpsDeck Enterprise (or Custom) when you need full payroll modules',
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
      h1={post.h1}
      geoAnswer={body.intro}
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Blog', path: '/blog' },
        { name: post.title, path: `/blog/${post.slug}` },
      ]}
    >
      <section>
        <h2 className="text-xl font-semibold text-[#16233B]">Key takeaways</h2>
        <div className="mt-4">
          <SimpleList items={body.points} />
        </div>
        <p className="mt-6 text-sm text-[#5B6573]">
          Published {post.date}. More posts on the <Link className="underline" to="/blog">blog index</Link>.
        </p>
      </section>
    </FeaturePageShell>
  );
}
