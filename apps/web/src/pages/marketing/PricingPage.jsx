import { Link } from 'react-router-dom';
import {
  CUSTOM_PRICE_PER_EMPLOYEE_PKR,
  getPlanDiscount,
  getPlanPricePerEmployee,
  LIST_PRICE_PER_EMPLOYEE_PKR,
  MODULE_CATALOG,
  PLAN_CONFIG,
} from '../../constants/modules.js';
import { HOME_FAQS } from '../../seo/faqContent.js';
import { FeaturePageShell, InfoTable, SimpleList } from './MarketingPrimitives.jsx';

const PLANS = [
  { id: 'STARTER', name: 'Starter' },
  { id: 'BUSINESS_PRO', name: 'Business Pro' },
  { id: 'ENTERPRISE', name: 'Enterprise' },
];

export default function PricingPage() {
  return (
    <FeaturePageShell
      path="/pricing"
      h1="OpsDeck pricing for Pakistan teams"
      geoAnswer="OpsDeck plans are priced per employee per month in PKR. Starter, Business Pro and Enterprise unlock more modules as you grow; teams with 100+ employees get a Custom Quote."
      breadcrumbs={[
        { name: 'Home', path: '/' },
        { name: 'Pricing', path: '/pricing' },
      ]}
      faqs={HOME_FAQS.filter((item) => item.question.includes('pricing') || item.question.includes('OpsDeck?'))}
    >
      <section aria-labelledby="plan-rates">
        <h2 id="plan-rates" className="text-xl font-semibold text-[#16233B]">Per-employee monthly rates</h2>
        <p className="mt-2 text-sm text-[#2A3340]">
          List rate is PKR {LIST_PRICE_PER_EMPLOYEE_PKR.toLocaleString('en-PK')} / employee / month. Paid plans show a discounted rate.
        </p>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {PLANS.map((plan) => {
            const config = PLAN_CONFIG[plan.id];
            const discount = getPlanDiscount(config);
            const price = getPlanPricePerEmployee(config);
            return (
              <article key={plan.id} className="rounded-xl border border-black/8 bg-white p-5">
                <h3 className="text-lg font-semibold">{plan.name}</h3>
                <p className="mt-3 text-3xl font-bold tracking-tight">
                  PKR {Number(price).toLocaleString('en-PK')}
                  <span className="ml-1 text-sm font-normal text-[#5B6573]">/ employee / month</span>
                </p>
                {discount && (
                  <p className="mt-2 text-xs font-semibold text-[#0070F3]">
                    ↓ {discount.percentOff}% OFF · save PKR {discount.perEmployeeSave.toLocaleString('en-PK')} / employee
                  </p>
                )}
                <p className="mt-3 text-sm text-[#2A3340]">{config.maxEmployees} employee seats</p>
                <ul className="mt-4 space-y-1 text-xs text-[#5B6573]">
                  {(config.enabledModules || []).map((key) => {
                    const mod = MODULE_CATALOG.find((item) => item.key === key);
                    return <li key={key}>• {mod?.name || key}</li>;
                  })}
                </ul>
              </article>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="custom-quote">
        <h2 id="custom-quote" className="text-xl font-semibold text-[#16233B]">Custom Quote (100+ employees)</h2>
        <p className="mt-2 text-sm text-[#2A3340]">
          For companies above 100 seats we quote personally. A starting estimate uses PKR {CUSTOM_PRICE_PER_EMPLOYEE_PKR.toLocaleString('en-PK')} / employee / month with modules configured for you.
        </p>
        <div className="mt-4">
          <InfoTable
            caption="Custom quote summary"
            rows={[
              ['Employee seats', '100+'],
              ['Pricing', 'Custom Quote via sales'],
              ['Modules', 'Configured for your company'],
            ]}
          />
        </div>
      </section>

      <section>
        <h2 className="text-xl font-semibold text-[#16233B]">What you get</h2>
        <div className="mt-4">
          <SimpleList
            items={[
              'Web workspace for HR and managers',
              'Android mobile app for everyday punch and leave',
              'Guided onboarding and human support on WhatsApp',
              'Clear module unlocks by plan — see feature pages for details',
            ]}
          />
        </div>
        <p className="mt-6 text-sm text-[#5B6573]">
          Prefer the visual plan cards? See them on the <Link className="underline" to="/#plans">home page plans section</Link>.
        </p>
      </section>
    </FeaturePageShell>
  );
}
