import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, UsersRound } from 'lucide-react';
import { apiClient } from '../../lib/apiClient.js';
import {
  CUSTOM_PRICE_PER_EMPLOYEE_PKR,
  getPlanDiscount,
  getPlanPricePerEmployee,
  LIST_PRICE_PER_EMPLOYEE_PKR,
  MODULE_CATALOG,
  PLAN_CONFIG,
  PRODUCT_FEATURES,
} from '../../constants/modules.js';
import { HOME_FAQS } from '../../seo/faqContent.js';
import {
  ContentPanel,
  FeaturePageShell,
  InfoTable,
  SectionOverline,
  SimpleList,
} from './MarketingPrimitives.jsx';

const PLANS = [
  { id: 'STARTER', name: 'Starter', blurb: 'Full OpsDeck for smaller teams.' },
  { id: 'BUSINESS_PRO', name: 'Business Pro', blurb: 'Most popular seat band for growing companies.' },
  { id: 'ENTERPRISE', name: 'Enterprise', blurb: 'Best per-employee rate for larger headcount.' },
];

export default function PricingPage() {
  const [catalog, setCatalog] = useState(PLAN_CONFIG);

  useEffect(() => {
    let active = true;
    apiClient.get('/auth/plan-catalog')
      .then((response) => {
        const plans = response.data?.data?.plans || response.data?.plans;
        if (active && plans) setCatalog(plans);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  return (
    <FeaturePageShell
      path="/pricing"
      eyebrow="Pricing / PKR"
      h1="OpsDeck pricing for Pakistan teams"
      geoAnswer="Every plan includes the full module set. You only choose seats and the per-employee PKR rate — Starter, Business Pro, Enterprise, or a Custom Quote for 100+ employees."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Pricing', path: '/pricing' },
      ]}
      faqs={HOME_FAQS.filter((item) => item.question.includes('pricing') || item.question.includes('OpsDeck?'))}
    >
      <ContentPanel overline="Per-employee rates" title="Same product. Clear seat pricing.">
        <p className="text-sm leading-6 text-[#2A3340]">
          List rate is PKR {LIST_PRICE_PER_EMPLOYEE_PKR.toLocaleString('en-PK')} / employee / month.
          Paid tiers show a discounted rate. Modules do not unlock by upgrading — capacity and price do.
        </p>
        <div className="mt-8 grid gap-4 lg:grid-cols-3">
          {PLANS.map((plan) => {
            const config = catalog[plan.id] || PLAN_CONFIG[plan.id];
            const discount = getPlanDiscount(config);
            const price = getPlanPricePerEmployee(config);
            const featured = plan.id === 'BUSINESS_PRO';
            return (
              <article
                key={plan.id}
                className={`rounded-2xl border p-6 ${
                  featured
                    ? 'border-[#16233B] bg-[#16233B] text-white shadow-[0_20px_50px_rgba(22,35,59,0.28)]'
                    : 'border-black/8 bg-[#F6F5F1]'
                }`}
              >
                {featured ? (
                  <span className="rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-mono font-bold uppercase tracking-widest">
                    Most popular
                  </span>
                ) : (
                  <SectionOverline>Landing plan</SectionOverline>
                )}
                <h3 className="mt-3 text-xl font-semibold">{plan.name}</h3>
                <p className={`mt-2 text-sm ${featured ? 'text-[#C8D0DB]' : 'text-[#5B6573]'}`}>{plan.blurb}</p>
                <p className="mt-5 flex flex-wrap items-baseline gap-1.5">
                  <span className={`text-sm ${featured ? 'text-[#C8D0DB]' : 'text-[#5B6573]'}`}>PKR</span>
                  <span className="text-4xl font-bold tracking-tight">{Number(price).toLocaleString('en-PK')}</span>
                  <span className={`text-sm ${featured ? 'text-[#C8D0DB]' : 'text-[#5B6573]'}`}>/ employee / month</span>
                </p>
                {discount ? (
                  <p className={`mt-3 text-xs font-semibold ${featured ? 'text-[#9EC5FF]' : 'text-[#0070F3]'}`}>
                    ↓ {discount.percentOff}% OFF · save PKR {discount.perEmployeeSave.toLocaleString('en-PK')} / employee
                  </p>
                ) : null}
                <div className={`mt-4 inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold ${
                  featured ? 'border-white/20 bg-white/10' : 'border-black/10 bg-white'
                }`}>
                  <UsersRound size={14} />
                  {config.maxEmployees} employee seats
                </div>
                <ul className="mt-5 max-h-56 space-y-2 overflow-y-auto text-xs">
                  {MODULE_CATALOG.map((module) => (
                    <li key={module.key} className="flex gap-2">
                      <Check size={14} className={`mt-0.5 shrink-0 ${featured ? 'text-[#9EC5FF]' : 'text-[#0070F3]'}`} />
                      <span>
                        <strong className="block">{module.name}</strong>
                        <span className={featured ? 'text-[#A8B2C0]' : 'text-[#5B6573]'}>{module.blurb}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>
      </ContentPanel>

      <ContentPanel overline="100+ employees" title="Custom Quote">
        <p className="text-sm leading-6 text-[#2A3340]">
          For companies above 100 seats we quote personally. Starting estimate uses PKR{' '}
          {CUSTOM_PRICE_PER_EMPLOYEE_PKR.toLocaleString('en-PK')} / employee / month with the same full module set.
        </p>
        <div className="mt-5">
          <InfoTable
            caption="Custom quote summary"
            rows={[
              ['Employee seats', '100+'],
              ['Pricing', 'Custom Quote via sales / Super Admin assignment'],
              ['Modules', 'Full OpsDeck module set'],
            ]}
          />
        </div>
      </ContentPanel>

      <ContentPanel overline="Included everywhere" title="What you get on every plan">
        <SimpleList
          items={[
            'Web workspace for HR and managers',
            'Android mobile app for punch, leave and everyday HR',
            'Full module set: people, attendance, leave, payroll, tasks, helpdesk and more',
            ...PRODUCT_FEATURES.map((feature) => `${feature.name}: ${feature.blurb}`),
            'Guided onboarding and human support on WhatsApp',
          ]}
        />
        <p className="mt-6 text-sm text-[#5B6573]">
          Prefer the visual cards on the homepage? See the{' '}
          <Link className="font-semibold text-[#0070F3] underline" to="/#plans">plans section</Link>.
        </p>
      </ContentPanel>
    </FeaturePageShell>
  );
}
