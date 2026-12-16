import { Link } from 'react-router-dom';
import { BLOG_POSTS } from '../../seo/publicRoutes.js';
import { FeaturePageShell } from './MarketingPrimitives.jsx';

export default function BlogIndexPage() {
  return (
    <FeaturePageShell
      path="/blog"
      h1="OpsDeck blog"
      geoAnswer="Short, practical articles on HR software, payroll and attendance for Pakistani SMEs — written to help you choose and run tools like OpsDeck with less guesswork."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Blog', path: '/blog' },
      ]}
    >
      <section aria-labelledby="posts">
        <h2 id="posts" className="text-xl font-semibold text-[#16233B]">Latest posts</h2>
        <ul className="mt-6 space-y-4">
          {BLOG_POSTS.map((post) => (
            <li key={post.slug} className="rounded-xl border border-black/8 bg-white p-5">
              <p className="text-xs font-mono uppercase tracking-wide text-[#5B6573]">{post.date}</p>
              <h3 className="mt-2 text-lg font-semibold">
                <Link className="hover:underline" to={`/blog/${post.slug}`}>{post.title}</Link>
              </h3>
              <p className="mt-2 text-sm text-[#2A3340]">{post.description}</p>
            </li>
          ))}
        </ul>
      </section>
    </FeaturePageShell>
  );
}
