import { Suspense, useState } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { Menu, MessageCircle, X } from 'lucide-react';
import { WHATSAPP_URL } from '../../seo/siteConfig.js';
import RouteFallback from '../../components/RouteFallback.jsx';

const NAV = [
  { to: '/features/attendance', label: 'Attendance' },
  { to: '/features/payroll', label: 'Payroll' },
  { to: '/features/leave', label: 'Leave' },
  { to: '/features/mobile-app', label: 'Mobile' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/blog', label: 'Blog' },
  { to: '/about', label: 'About' },
  { to: '/contact', label: 'Contact' },
];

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
  const [open, setOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[#F6F5F1] text-[#16233B]">
      <header className="sticky top-0 z-40 border-b border-black/8 bg-[#F6F5F1]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5">
          <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight" onClick={() => setOpen(false)}>
            <BrandLogo />
          </Link>
          <nav className="hidden items-center gap-5 text-sm font-medium text-[#2A3340] lg:flex" aria-label="Marketing">
            {NAV.map((item) => (
              <Link key={item.to} to={item.to} className="hover:text-[#0070F3]">
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link to="/login" className="hidden rounded-full px-3 py-2 text-sm font-medium text-[#2A3340] sm:inline">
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
            <button
              type="button"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-black/10 lg:hidden"
              aria-label={open ? 'Close menu' : 'Open menu'}
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              {open ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
        {open ? (
          <nav className="border-t border-black/8 px-5 py-4 lg:hidden" aria-label="Mobile marketing">
            <div className="flex flex-col gap-1">
              {NAV.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-white"
                  onClick={() => setOpen(false)}
                >
                  {item.label}
                </Link>
              ))}
              <Link to="/login" className="rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-white" onClick={() => setOpen(false)}>
                Log in
              </Link>
            </div>
          </nav>
        ) : null}
      </header>

      <div className="border-b border-black/6 bg-white/60">
        <div className="mx-auto flex max-w-6xl gap-4 overflow-x-auto px-5 py-2 text-[10px] font-mono font-bold uppercase tracking-[0.16em] text-[#5B6573]">
          <span>People</span>
          <span aria-hidden="true">·</span>
          <span>Attendance</span>
          <span aria-hidden="true">·</span>
          <span>Payroll</span>
          <span aria-hidden="true">·</span>
          <span>Mobile</span>
          <span aria-hidden="true">·</span>
          <span>Pakistan SMEs</span>
        </div>
      </div>

      <Suspense fallback={<RouteFallback />}>
        <Outlet />
      </Suspense>

      <footer className="border-t border-black/8 bg-[#16233B] text-[#E8E6E1]">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-12 md:grid-cols-[1.4fr_1fr]">
          <div>
            <BrandLogo lazy className="h-8 w-auto brightness-0 invert" width={120} height={32} />
            <p className="mt-4 text-lg font-semibold">OpsDeck by DevStags</p>
            <p className="mt-2 max-w-md text-sm leading-6 text-[#B8B4AB]">
              HR, payroll & attendance software for Pakistan SMEs — clear PKR pricing, web + Android, human onboarding from Lahore.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <Link to="/pricing" className="hover:underline">Pricing</Link>
            <Link to="/features/payroll" className="hover:underline">Payroll</Link>
            <Link to="/features/attendance" className="hover:underline">Attendance</Link>
            <Link to="/blog" className="hover:underline">Blog</Link>
            <Link to="/about" className="hover:underline">About</Link>
            <Link to="/contact" className="hover:underline">Contact</Link>
            <Link to="/privacy" className="hover:underline">Privacy</Link>
            <Link to="/delete-account" className="hover:underline">Delete account</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
