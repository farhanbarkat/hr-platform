import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { BLOG_POSTS } from '../../seo/publicRoutes.js';
import { ContentPanel, FeaturePageShell, SectionOverline } from './MarketingPrimitives.jsx';

export default function BlogIndexPage() {
  return (
    <FeaturePageShell
      path="/blog"
      eyebrow="Blog / Guides"
      h1="OpsDeck blog"
      geoAnswer="Short, practical articles on HR software, payroll and attendance for Pakistani SMEs — written to help you choose and run tools like OpsDeck with less guesswork."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Blog', path: '/blog' },
      ]}
    >
      <ContentPanel overline="Latest" title="Guides for Pakistan SMEs">
        <ul className="mt-2 grid gap-4 md:grid-cols-2">
          {BLOG_POSTS.map((post) => (
            <li key={post.slug}>
              <Link
                to={`/blog/${post.slug}`}
                className="group flex h-full flex-col rounded-2xl border border-black/8 bg-[#F6F5F1] p-5 transition hover:border-[#16233B]/25 hover:bg-white hover:shadow-[0_16px_40px_rgba(22,35,59,0.08)]"
              >
                <SectionOverline>{post.date}</SectionOverline>
                <h3 className="mt-3 text-lg font-semibold text-[#16233B] group-hover:text-[#0070F3]">
                  {post.title}
                </h3>
                <p className="mt-3 flex-1 text-sm leading-6 text-[#2A3340]">{post.description}</p>
                <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-[#0070F3]">
                  Read article <ArrowUpRight size={14} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </ContentPanel>
    </FeaturePageShell>
  );
}
