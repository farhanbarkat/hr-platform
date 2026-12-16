import { Link } from 'react-router-dom';
import SeoHead from '../components/seo/SeoHead.jsx';

export default function NotFoundPage() {
  return (
    <>
      <SeoHead
        path="/404"
        title="Page not found | OpsDeck"
        description="The page you requested is not available on OpsDeck."
        noindex
      />
      <main className="mx-auto flex min-h-[70vh] max-w-xl flex-col justify-center px-5 py-16 text-center">
        <p className="text-sm font-mono uppercase tracking-widest text-[#5B6573]">404</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#16233B]">Page not found</h1>
        <p className="mt-3 text-sm text-[#2A3340]">
          This URL is not part of the OpsDeck public site. Try the home page or sign in.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link to="/" className="rounded-full bg-[#16233B] px-4 py-2.5 text-sm font-medium text-white">
            Go home
          </Link>
          <Link to="/pricing" className="rounded-full border border-black/15 px-4 py-2.5 text-sm font-medium">
            Pricing
          </Link>
          <Link to="/contact" className="rounded-full border border-black/15 px-4 py-2.5 text-sm font-medium">
            Contact
          </Link>
        </div>
      </main>
    </>
  );
}
