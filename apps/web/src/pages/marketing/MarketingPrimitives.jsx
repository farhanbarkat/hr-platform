import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Check, MessageCircle } from 'lucide-react';
import SeoHead from '../../components/seo/SeoHead.jsx';
import JsonLd from '../../components/seo/JsonLd.jsx';
import {
  breadcrumbJsonLd,
  faqPageJsonLd,
  organizationJsonLd,
  softwareApplicationJsonLd,
} from '../../seo/structuredData.js';
import { WHATSAPP_URL } from '../../seo/siteConfig.js';

export function SectionOverline({ children }) {
  return (
    <p className="text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-[#0070F3]">
      {children}
    </p>
  );
}

export function FaqSection({ faqs, title = 'Frequently asked questions', variant = 'marketing' }) {
  if (!faqs?.length) return null;
  if (variant === 'landing') {
    return (
      <section id="faq" className="ops-faq" aria-labelledby="faq-heading">
        <div className="ops-faq-inner">
          <span className="ops-section-number">06 / FAQ</span>
          <h2 id="faq-heading">{title}</h2>
          <div className="ops-faq-list">
            {faqs.map((item) => (
              <details key={item.question} className="ops-faq-item">
                <summary>
                  <span>{item.question}</span>
                  <span aria-hidden="true">+</span>
                </summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    );
  }
  return (
    <section className="border-t border-black/8 bg-[#F6F5F1]" aria-labelledby="faq-heading">
      <div className="mx-auto max-w-3xl px-5 py-16">
        <SectionOverline>FAQ</SectionOverline>
        <h2 id="faq-heading" className="mt-3 text-2xl font-semibold tracking-tight text-[#16233B] md:text-3xl">
          {title}
        </h2>
        <div className="mt-8 space-y-3">
          {faqs.map((item) => (
            <details
              key={item.question}
              className="group rounded-2xl border border-black/8 bg-white px-5 py-4 open:border-[#16233B]/20 open:shadow-[0_12px_40px_rgba(22,35,59,0.06)]"
            >
              <summary className="cursor-pointer list-none font-semibold text-[#16233B] marker:content-none [&::-webkit-details-marker]:hidden">
                <span className="flex items-center justify-between gap-4">
                  {item.question}
                  <span className="text-lg text-[#0070F3] transition group-open:rotate-45">+</span>
                </span>
              </summary>
              <p className="mt-3 text-sm leading-7 text-[#2A3340]">{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function GeoAnswer({ children }) {
  return (
    <p className="mt-5 max-w-2xl text-base leading-8 text-[#2A3340] md:text-lg">
      {children}
    </p>
  );
}

export function FeaturePageShell({
  path,
  title,
  description,
  h1,
  geoAnswer,
  breadcrumbs,
  faqs,
  eyebrow = 'OpsDeck',
  children,
}) {
  const jsonLd = useMemo(
    () => [
      organizationJsonLd(),
      softwareApplicationJsonLd(),
      breadcrumbs?.length ? breadcrumbJsonLd(breadcrumbs) : null,
      faqs?.length ? faqPageJsonLd(faqs) : null,
    ],
    [breadcrumbs, faqs],
  );

  return (
    <>
      <SeoHead path={path} title={title} description={description} />
      <JsonLd data={jsonLd} />
      <section className="relative overflow-hidden border-b border-black/8 bg-[#16233B] text-[#F6F5F1]">
        <div
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            background:
              'radial-gradient(ellipse 80% 60% at 10% 0%, rgba(0,112,243,0.35), transparent 55%), radial-gradient(ellipse 50% 40% at 90% 20%, rgba(246,245,241,0.08), transparent 50%)',
          }}
        />
        <div className="relative mx-auto max-w-6xl px-5 py-14 md:py-20">
          {breadcrumbs?.length > 0 && (
            <nav className="mb-6 text-xs text-[#B8C0CC]" aria-label="Breadcrumb">
              {breadcrumbs.map((crumb, index) => (
                <span key={crumb.path}>
                  {index > 0 && <span className="mx-1.5 text-[#5B6573]">/</span>}
                  <Link to={crumb.path} className="hover:text-white hover:underline">
                    {crumb.name}
                  </Link>
                </span>
              ))}
            </nav>
          )}
          <SectionOverline>
            <span className="text-[#7EB6FF]">{eyebrow}</span>
          </SectionOverline>
          <h1 className="mt-4 max-w-3xl text-3xl font-bold tracking-tight md:text-5xl md:leading-[1.1]">
            {h1}
          </h1>
          <GeoAnswer>
            <span className="text-[#D5DBE4]">{geoAnswer}</span>
          </GeoAnswer>
          <div className="mt-8 flex flex-wrap gap-3">
            <a
              href={WHATSAPP_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#16233B]"
            >
              <MessageCircle size={16} /> Talk on WhatsApp
            </a>
            <Link
              to="/pricing"
              className="inline-flex items-center gap-2 rounded-full border border-white/25 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/10"
            >
              View pricing <ArrowUpRight size={16} />
            </Link>
          </div>
        </div>
      </section>
      <main className="mx-auto max-w-6xl px-5 py-12 md:py-16">
        <div className="space-y-10">{children}</div>
      </main>
      <FaqSection faqs={faqs} />
    </>
  );
}

export function SimpleList({ items }) {
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item} className="flex gap-3 text-sm leading-7 text-[#2A3340]">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#D3E5FF] text-[#0070F3]">
            <Check size={12} aria-hidden="true" />
          </span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

export function InfoTable({ rows, caption }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-black/8 bg-white shadow-[0_12px_40px_rgba(22,35,59,0.04)]">
      <table className="min-w-full text-left text-sm">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label} className="border-b border-black/6 last:border-0">
              <th scope="row" className="whitespace-nowrap bg-[#F6F5F1]/80 px-5 py-3.5 font-semibold text-[#16233B]">
                {label}
              </th>
              <td className="px-5 py-3.5 text-[#2A3340]">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function HighlightCards({ items }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {items.map((item) => (
        <article
          key={item.title}
          className="rounded-2xl border border-black/8 bg-white p-5 shadow-[0_12px_40px_rgba(22,35,59,0.04)]"
        >
          {item.icon ? (
            <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#D3E5FF] text-[#0070F3]">
              {item.icon}
            </div>
          ) : null}
          <h3 className="text-base font-semibold text-[#16233B]">{item.title}</h3>
          <p className="mt-2 text-sm leading-6 text-[#2A3340]">{item.body}</p>
        </article>
      ))}
    </div>
  );
}

export function ContentPanel({ overline, title, children }) {
  return (
    <section className="rounded-2xl border border-black/8 bg-white p-6 md:p-8 shadow-[0_12px_40px_rgba(22,35,59,0.04)]">
      {overline ? <SectionOverline>{overline}</SectionOverline> : null}
      {title ? (
        <h2 className={`text-xl font-semibold tracking-tight text-[#16233B] md:text-2xl ${overline ? 'mt-3' : ''}`}>
          {title}
        </h2>
      ) : null}
      <div className={title || overline ? 'mt-5' : ''}>{children}</div>
    </section>
  );
}
