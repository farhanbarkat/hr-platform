import { Suspense } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { MessageCircle } from 'lucide-react';
import { WHATSAPP_URL } from '../../seo/siteConfig.js';
import RouteFallback from '../../components/RouteFallback.jsx';

function BrandLogo({ className = 'h-8 w-auto', width = 120, height = 32, lazy = false }) {
  return (
    <picture>
      <source srcSet="/opsdeck-logo-transparent.webp" type="image/webp" />
      <img
        src="/opsdeck-logo-transparent.png"
        alt="OpsDeck"
        width={width}
        height={height}
        className={className}
        decoding="async"
        loading={lazy ? 'lazy' : 'eager'}
      />
    </picture>
  );
}

export default function MarketingLayout() {
  return (
    <div className="min-h-screen bg-[#F6F5F1] text-[#16233B]">
      <header className="border-b border-black/8 bg-[#F6F5F1]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4">
          <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <BrandLogo />
          </Link>
          <nav className="hidden items-center gap-5 text-sm font-medium text-[#2A3340] md:flex" aria-label="Marketing">
            <Link to="/features/attendance">Attendance</Link>
            <Link to="/features/payroll">Payroll</Link>
            <Link to="/features/leave">Leave</Link>
            <Link to="/features/mobile-app">Mobile</Link>
            <Link to="/pricing">Pricing</Link>
            <Link to="/blog">Blog</Link>
            <Link to="/about">About</Link>
            <Link to="/contact">Contact</Link>
          </nav>
          <div className="flex items-center gap-2">
            <Link to="/login" className="rounded-full px-3 py-2 text-sm font-medium text-[#2A3340]">
              Log in
            </Link>
            <a
              href={WHATSAPP_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#16233B] px-3 py-2 text-sm font-medium text-white"
            >
              <MessageCircle size={14} /> Demo
            </a>
          </div>
        </div>
      </header>

      <Suspense fallback={<RouteFallback />}>
        <Outlet />
      </Suspense>

      <footer className="border-t border-black/8 bg-[#16233B] text-[#E8E6E1]">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-10 md:flex-row md:items-center md:justify-between">
          <div>
            <BrandLogo lazy className="h-8 w-auto brightness-0 invert" width={120} height={32} />
            <p className="mt-3 font-semibold">OpsDeck by DevStags</p>
            <p className="mt-1 text-sm text-[#B8B4AB]">HR, payroll & attendance software for Pakistan SMEs · Lahore</p>
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <Link to="/pricing">Pricing</Link>
            <Link to="/privacy">Privacy</Link>
            <Link to="/delete-account">Delete account</Link>
            <Link to="/contact">Contact</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
