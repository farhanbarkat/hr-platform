import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Check, MessageCircle } from 'lucide-react';
import SeoHead from '../../components/seo/SeoHead.jsx';
import JsonLd from '../../components/seo/JsonLd.jsx';
import {
  breadcrumbJsonLd,
  faqPageJsonLd,
  organizationJsonLd,
  softwareApplicationJsonLd,
} from '../../seo/structuredData.js';
import { WHATSAPP_URL } from '../../seo/siteConfig.js';

export function FaqSection({ faqs, title = 'Frequently asked questions' }) {
  if (!faqs?.length) return null;
  return (
    <section className="mx-auto max-w-3xl px-5 py-14" aria-labelledby="faq-heading">
      <h2 id="faq-heading" className="text-2xl font-semibold tracking-tight text-[#16233B]">
        {title}
      </h2>
      <div className="mt-6 space-y-4">
        {faqs.map((item) => (
          <details key={item.question} className="rounded-xl border border-black/8 bg-white p-4 open:shadow-sm">
            <summary className="cursor-pointer list-none font-semibold text-[#16233B]">
              {item.question}
            </summary>
            <p className="mt-3 text-sm leading-6 text-[#2A3340]">{item.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function GeoAnswer({ children }) {
  return (
    <p className="mt-4 max-w-3xl text-base leading-7 text-[#2A3340] md:text-lg">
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
      <main className="mx-auto max-w-6xl px-5 py-12">
        {breadcrumbs?.length > 0 && (
          <nav className="mb-4 text-xs text-[#5B6573]" aria-label="Breadcrumb">
            {breadcrumbs.map((crumb, index) => (
              <span key={crumb.path}>
                {index > 0 && <span className="mx-1.5">/</span>}
                <Link to={crumb.path} className="hover:underline">{crumb.name}</Link>
              </span>
            ))}
          </nav>
        )}
        <h1 className="max-w-3xl text-3xl font-bold tracking-tight text-[#16233B] md:text-4xl">{h1}</h1>
        <GeoAnswer>{geoAnswer}</GeoAnswer>
        <div className="mt-6">
          <a
            href={WHATSAPP_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-full bg-[#16233B] px-4 py-2.5 text-sm font-medium text-white"
          >
            <MessageCircle size={16} /> Talk on WhatsApp
          </a>
        </div>
        <div className="mt-10 space-y-8">{children}</div>
      </main>
      <FaqSection faqs={faqs} />
    </>
  );
}

export function SimpleList({ items }) {
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item} className="flex gap-2 text-sm leading-6 text-[#2A3340]">
          <Check size={16} className="mt-1 shrink-0 text-[#0070F3]" aria-hidden="true" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

export function InfoTable({ rows, caption }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-black/8 bg-white">
      <table className="min-w-full text-left text-sm">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label} className="border-b border-black/6 last:border-0">
              <th scope="row" className="whitespace-nowrap px-4 py-3 font-semibold text-[#16233B]">{label}</th>
              <td className="px-4 py-3 text-[#2A3340]">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
