import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  CalendarCheck2,
  Check,
  ChevronRight,
  ClipboardList,
  Clock3,
  LockKeyhole,
  Menu,
  MessageCircle,
  Smartphone,
  Sparkles,
  UsersRound,
  WalletCards,
  X,
} from 'lucide-react';
import { apiClient } from '../lib/apiClient.js';
import {
  CUSTOM_PRICE_PER_EMPLOYEE_PKR,
  getPlanDiscount,
  getPlanPricePerEmployee,
  MODULE_CATALOG,
  PLAN_CONFIG,
  PRODUCT_FEATURES,
} from '../constants/modules.js';
import { Link } from 'react-router-dom';
import SeoHead from '../components/seo/SeoHead.jsx';
import JsonLd from '../components/seo/JsonLd.jsx';
import {
  faqPageJsonLd,
  organizationJsonLd,
  softwareApplicationJsonLd,
} from '../seo/structuredData.js';
import { HOME_FAQS } from '../seo/faqContent.js';
import { FaqSection } from './marketing/MarketingPrimitives.jsx';
import './OpsDeckPremium.css';

const PLAN_CARDS = [
  {
    id: 'STARTER',
    name: 'Starter',
    description: 'Full OpsDeck module set for smaller teams, priced per employee.',
  },
  {
    id: 'BUSINESS_PRO',
    name: 'Business Pro',
    description: 'The same full module set, with more seats for growing teams.',
  },
  {
    id: 'ENTERPRISE',
    name: 'Enterprise',
    description: 'The same full module set, with the lowest per-employee rate.',
  },
  {
    id: 'CUSTOM_QUOTE',
    name: 'Custom Quote',
    description: 'Built for companies with 100+ employees. We price it with you.',
  },
];

const whatsappHref = (message) =>
  `https://wa.me/923415563050?text=${encodeURIComponent(message)}`;

const modulesForPlan = (planId, catalog) => {
  if (planId === 'CUSTOM_QUOTE') return MODULE_CATALOG;
  const keys = catalog[planId]?.enabledModules || PLAN_CONFIG[planId]?.enabledModules || [];
  return MODULE_CATALOG.filter((module) => keys.includes(module.key));
};

const FEATURE_GROUPS = [
  { group: 'People', copy: 'Records, letters, promotions, assets and exits in one directory.' },
  { group: 'Time', copy: 'GPS, kiosk, gate devices, corrections, leave and shifts.' },
  { group: 'Pay', copy: 'Payroll, tax slabs, expenses and loans with a clear approval path.' },
  { group: 'Workplace', copy: 'Calendar, tasks, helpdesk, chat and monthly reports.' },
  { group: 'Access', copy: 'Roles, delegation, the Android app and company setup.' },
].map((group) => ({
  ...group,
  items: PRODUCT_FEATURES.filter((feature) => feature.group === group.group),
}));

const PLAN_HIGHLIGHTS = [
  'Full module set included',
  'People, attendance, leave and shifts',
  'Payroll, expenses, loans and reports',
  'Web workspace and Android app',
];

const CUSTOM_PLAN_HIGHLIGHTS = [
  'Seats confirmed for your company',
  'Modules agreed on WhatsApp',
  'People, attendance, leave and payroll',
  'Web workspace and Android app',
];

function ProductPreview() {
  return (
    <div className="ops-preview-wrap" aria-label="Illustrative OpsDeck workspace preview">
      <div className="ops-preview-note">
        <span className="ops-preview-note-dot" />
        SAMPLE WORKSPACE / ILLUSTRATIVE DATA
      </div>
      <div className="ops-preview-halo" />
      <div className="ops-preview">
        <div className="ops-preview-chrome">
          <div className="ops-window-controls" aria-hidden="true"><i /><i /><i /></div>
          <div className="ops-preview-brand"><span>O</span> OPSDECK <b>/</b> WORKSPACE</div>
          <span className="ops-preview-demo"><span /> DEMO VIEW</span>
        </div>
        <div className="ops-preview-body">
          <aside className="ops-preview-rail" aria-hidden="true">
            <span className="ops-rail-active"><UsersRound size={16} /></span>
            <span><CalendarCheck2 size={16} /></span>
            <span><WalletCards size={16} /></span>
            <span><ClipboardList size={16} /></span>
            <span><Smartphone size={16} /></span>
          </aside>
          <div className="ops-preview-content">
            <div className="ops-preview-topline">
              <div>
                <span className="ops-overline">MONDAY, 12 MAY / TEAM OVERVIEW</span>
                <h2>Good morning, Ayesha <Sparkles size={12} aria-hidden="true" /></h2>
                <p>Your people, in a clearer picture — web and mobile.</p>
              </div>
              <div className="ops-preview-avatar" aria-label="Ayesha">A</div>
            </div>

            <div className="ops-preview-summary">
              <div className="ops-preview-summary-item">
                <span><UsersRound size={13} /> TEAM MEMBERS</span>
                <strong>42</strong>
                <small><i /> Employee records</small>
              </div>
              <div className="ops-preview-summary-item">
                <span><Clock3 size={13} /> PRESENT TODAY</span>
                <strong>38<em> / 42</em></strong>
                <small>Attendance overview</small>
              </div>
              <div className="ops-preview-summary-item">
                <span><Smartphone size={13} /> MOBILE PUNCH</span>
                <strong>31</strong>
                <small>App check-ins today</small>
              </div>
            </div>

            <div className="ops-preview-panels">
              <div className="ops-preview-chart-panel">
                <div className="ops-preview-panel-heading">
                  <div><span className="ops-overline">THIS WEEK</span><h3>Attendance rhythm</h3></div>
                  <span className="ops-chart-period">WEEKLY <ChevronRight size={12} /></span>
                </div>
                <div className="ops-chart" aria-label="Illustrative weekly attendance chart">
                  {[48, 71, 58, 88, 66, 94, 76].map((height, index) => (
                    <div className="ops-chart-column" key={height + index}>
                      <span style={{ '--bar-height': `${height}%` }} />
                      <small>{['M', 'T', 'W', 'T', 'F', 'S', 'S'][index]}</small>
                    </div>
                  ))}
                </div>
                <div className="ops-chart-foot"><span><i /> Attendance</span><span>Illustrative view</span></div>
              </div>

              <div className="ops-preview-queue-panel">
                <div className="ops-preview-panel-heading">
                  <div><span className="ops-overline">UP NEXT</span><h3>Work queue</h3></div>
                  <span className="ops-queue-count">03</span>
                </div>
                <div className="ops-preview-task">
                  <span className="ops-task-icon ops-task-icon-amber"><CalendarCheck2 size={14} /></span>
                  <span><strong>Leave requests</strong><small>Review team requests</small></span>
                  <ArrowRight size={14} className="ops-task-arrow" />
                </div>
                <div className="ops-preview-task">
                  <span className="ops-task-icon ops-task-icon-green"><WalletCards size={14} /></span>
                  <span><strong>Payroll workspace</strong><small>Compensation records</small></span>
                  <ArrowRight size={14} className="ops-task-arrow" />
                </div>
                <div className="ops-preview-task">
                  <span className="ops-task-icon ops-task-icon-amber"><Smartphone size={14} /></span>
                  <span><strong>Mobile app</strong><small>Punch, leave, team updates</small></span>
                  <ArrowRight size={14} className="ops-task-arrow" />
                </div>
              </div>
            </div>

            <div className="ops-preview-bottom">
              <div className="ops-preview-avatars" aria-hidden="true"><i>SA</i><i>HM</i><i>AK</i><i>+39</i></div>
              <span>TEAM ACTIVITY <b>Updated just now</b></span>
              <span className="ops-preview-open">VIEW TEAM <ArrowUpRight size={12} /></span>
            </div>
          </div>
        </div>
      </div>
      <div className="ops-preview-float ops-preview-float-left">
        <span className="ops-float-icon"><Activity size={17} /></span>
        <span><strong>Attendance</strong><small>Clear at a glance</small></span>
      </div>
      <div className="ops-preview-float ops-preview-float-right">
        <span className="ops-float-icon ops-float-icon-gold"><Smartphone size={16} /></span>
        <span><strong>Web + mobile app</strong><small>People / Time / Pay</small></span>
      </div>
    </div>
  );
}

function PlanInterestModal({ plan, catalog, onClose }) {
  const included = useMemo(() => modulesForPlan(plan.id, catalog), [plan.id, catalog]);
  const isCustomQuote = plan.id === 'CUSTOM_QUOTE';
  const [selected, setSelected] = useState(() => included.map((module) => module.key));

  const toggle = (key) => {
    if (!isCustomQuote) return;
    setSelected((current) => (
      current.includes(key)
        ? current.filter((item) => item !== key)
        : [...current, key]
    ));
  };

  const selectAll = () => setSelected(included.map((module) => module.key));
  const clearAll = () => setSelected([]);

  const selectedNames = included
    .filter((module) => selected.includes(module.key))
    .map((module) => module.name);

  const seatsLabel = isCustomQuote
    ? '100+ employees'
    : `${(catalog[plan.id] || PLAN_CONFIG[plan.id])?.maxEmployees || 0} employee seats`;

  const message = isCustomQuote
    ? `Hi OpsDeck, we have 100+ employees and want a Custom Quote.\n\nModules we want:\n- ${selectedNames.join('\n- ') || 'Please advise'}`
    : `Hi OpsDeck, I'm interested in the ${plan.name} plan (${seatsLabel}). Every paid plan includes the full module set. Please help us get started.`;

  return (
    <div className="ops-plan-modal" role="dialog" aria-modal="true" aria-labelledby="ops-plan-modal-title">
      <button type="button" className="ops-plan-modal-backdrop" aria-label="Close" onClick={onClose} />
      <div className="ops-plan-modal-panel">
        <header className="ops-plan-modal-header">
          <div>
            <span className="ops-overline">{isCustomQuote ? 'CUSTOM QUOTE' : 'FULL MODULE SET'}</span>
            <h3 id="ops-plan-modal-title">Ask about {plan.name}</h3>
            <p>
              {isCustomQuote
                ? 'Tell us which modules you need. We will confirm seats, price, and setup on WhatsApp.'
                : 'Starter, Business Pro and Enterprise include the same modules. Seats and the per-employee rate change by plan.'}
            </p>
          </div>
          <button type="button" className="ops-plan-modal-close" onClick={onClose} aria-label="Close dialog">
            <X size={18} />
          </button>
        </header>

        {isCustomQuote && (
          <div className="ops-plan-modal-actions">
            <button type="button" onClick={selectAll}>Select all</button>
            <button type="button" onClick={clearAll}>Clear</button>
            <span>{selected.length} selected</span>
          </div>
        )}

        <div className="ops-plan-modal-grid">
          {included.map((module) => {
            const isOn = selected.includes(module.key);
            return (
              <button
                key={module.key}
                type="button"
                className={`ops-plan-modal-module${isOn ? ' is-selected' : ''}`}
                onClick={() => toggle(module.key)}
                aria-pressed={isOn}
                disabled={!isCustomQuote}
              >
                <span className="ops-plan-modal-check" aria-hidden="true">
                  {isOn ? <Check size={14} /> : null}
                </span>
                <span>
                  <strong>{module.name}</strong>
                  <small>{module.blurb}</small>
                </span>
              </button>
            );
          })}
        </div>

        <footer className="ops-plan-modal-footer">
          <p>We reply on WhatsApp and help you set up the workspace.</p>
          <a
            className="ops-button ops-button-dark"
            href={whatsappHref(message)}
            target="_blank"
            rel="noreferrer"
          >
            <MessageCircle size={16} /> Send on WhatsApp <ArrowUpRight size={16} />
          </a>
        </footer>
      </div>
    </div>
  );
}

function PlanCard({ plan, catalog, index, onAsk }) {
  const isCustomQuote = plan.id === 'CUSTOM_QUOTE';
  const config = isCustomQuote ? null : (catalog[plan.id] || PLAN_CONFIG[plan.id]);
  const discount = config ? getPlanDiscount(config) : null;
  const pricePerEmployee = config ? getPlanPricePerEmployee(config) : null;
  const seats = config ? Number(config.maxEmployees || 0) : null;
  const monthlyPrice = config
    ? Number(config.monthlyPricePkr || (Number(pricePerEmployee || 0) * seats) || 0)
    : null;
  const highlights = isCustomQuote ? CUSTOM_PLAN_HIGHLIGHTS : PLAN_HIGHLIGHTS;
  return (
    <article className={`ops-plan-card${plan.id === 'BUSINESS_PRO' ? ' ops-plan-featured' : ''}${isCustomQuote ? ' ops-plan-custom-quote' : ''}`}>
      {plan.id === 'BUSINESS_PRO' && <span className="ops-plan-tag">MOST POPULAR</span>}
      <div className="ops-plan-heading">
        <div>
          <span className="ops-overline">OPSDECK / {String(index + 1).padStart(2, '0')}</span>
          <h3>{plan.name}</h3>
        </div>
        <span className="ops-plan-seat-mark"><UsersRound size={14} /></span>
      </div>
      <p className="ops-plan-description">{plan.description}</p>

      {isCustomQuote ? (
        <div className="ops-plan-price ops-plan-price-custom">
          <strong>Custom Quote</strong>
          <small>Priced for your company size</small>
        </div>
      ) : (
        <div className="ops-plan-price-block">
          <div className="ops-plan-price">
            <span>PKR</span>
            <strong>{Number(pricePerEmployee || 0).toLocaleString('en-PK')}</strong>
            <small>/ employee / month</small>
          </div>
          <p className="ops-plan-monthly">
            PKR {Number(monthlyPrice || 0).toLocaleString('en-PK')} / month for {seats.toLocaleString('en-PK')} seats
          </p>
          {discount && (
            <div className="ops-plan-save-row">
              <span className="ops-plan-off-badge">↓ {discount.percentOff}% OFF</span>
              <span className="ops-plan-save-copy">
                Save PKR {discount.perEmployeeSave.toLocaleString('en-PK')} / employee
                {' · '}
                PKR {discount.discountAmount.toLocaleString('en-PK')} / month
              </span>
            </div>
          )}
        </div>
      )}

      <div className={`ops-plan-seat-badge${plan.id === 'BUSINESS_PRO' ? ' ops-plan-seat-badge-featured' : ''}`}>
        <UsersRound size={15} aria-hidden="true" />
        <strong>
          {isCustomQuote ? '100+ Employees' : `${seats.toLocaleString('en-PK')} Employee Seats`}
        </strong>
      </div>

      <div className="ops-plan-divider" />
      <span className="ops-overline">INCLUDED IN THIS PLAN</span>
      <ul className="ops-plan-modules">
        {highlights.map((item) => (
          <li key={item}>
            <Check size={14} aria-hidden="true" />
            <span>
              <strong>{item}</strong>
            </span>
          </li>
        ))}
      </ul>

      <button
        type="button"
        className={`ops-plan-cta${plan.id === 'BUSINESS_PRO' ? ' ops-plan-cta-featured' : ''}${isCustomQuote ? ' ops-plan-cta-outline' : ''}`}
        onClick={() => onAsk(plan)}
      >
        {isCustomQuote ? <>Contact Sales <ArrowUpRight size={16} /></> : <>Ask about {plan.name} <ArrowUpRight size={16} /></>}
      </button>
    </article>
  );
}

export default function OpsDeckLandingPage() {
  const [planCatalog, setPlanCatalog] = useState(PLAN_CONFIG);
  const [catalogError, setCatalogError] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [customEmployeeCount, setCustomEmployeeCount] = useState('10');
  const [interestPlan, setInterestPlan] = useState(null);

  useEffect(() => {
    let active = true;

    apiClient.get('/auth/plan-catalog')
      .then((response) => {
        const payload = response.data?.data || response.data;
        if (!payload?.plans) throw new Error('Plan catalog is missing');
        if (active) setPlanCatalog(payload.plans);
      })
      .catch(() => {
        if (active) setCatalogError('Standard prices are shown; please confirm current pricing with us.');
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!interestPlan) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setInterestPlan(null);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [interestPlan]);

  const customSeats = Number(customEmployeeCount);
  const customSeatsValid = Number.isInteger(customSeats) && customSeats >= 1 && customSeats <= 10000;
  const customMonthlyTotal = customSeatsValid ? customSeats * CUSTOM_PRICE_PER_EMPLOYEE_PKR : 0;
  const customPlanMessage = `Hi OpsDeck, I'm interested in a custom plan for ${customSeats} employees at about PKR ${customMonthlyTotal.toLocaleString('en-PK')} per month. Please confirm seats, modules and setup.`;

  return (
    <main className="ops-landing" id="top">
      <SeoHead path="/" />
      <JsonLd data={[organizationJsonLd(), softwareApplicationJsonLd(), faqPageJsonLd(HOME_FAQS)]} />
      <a className="ops-skip-link" href="#main-content">Skip to content</a>
      <header className="ops-header">
        <a className="ops-brand" href="#top" aria-label="OpsDeck home">
          <img src="/opsdeck-logo-transparent.png" alt="OpsDeck" className="ops-brand-logo" />
        </a>
        <nav
          id="landing-navigation"
          className={`ops-nav${mobileMenuOpen ? ' ops-nav-open' : ''}`}
          aria-label="Main navigation"
        >
          <a href="#how-it-works" onClick={() => setMobileMenuOpen(false)}>How it works</a>
          <a href="#product-features" onClick={() => setMobileMenuOpen(false)}>Features</a>
          <a href="#plans" onClick={() => setMobileMenuOpen(false)}>Plans</a>
          <Link to="/features/attendance" onClick={() => setMobileMenuOpen(false)}>Attendance</Link>
          <Link to="/pricing" onClick={() => setMobileMenuOpen(false)}>Pricing</Link>
          <Link to="/blog" onClick={() => setMobileMenuOpen(false)}>Blog</Link>
          <Link to="/contact" onClick={() => setMobileMenuOpen(false)}>Contact</Link>
        </nav>
        <div className="ops-header-actions">
          <a className="ops-signin" href="/login">Log in</a>
          <a
            className="ops-button ops-button-dark ops-header-cta"
            href={whatsappHref('Hi OpsDeck, I would like to book a product demo.')}
            target="_blank"
            rel="noreferrer"
          >
            Talk to us
          </a>
        </div>
        <button
          type="button"
          className="ops-menu-toggle"
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileMenuOpen}
          aria-controls="landing-navigation"
          onClick={() => setMobileMenuOpen((open) => !open)}
        >
          {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </header>
      <div className="ops-stage">
        <section className="ops-hero" aria-labelledby="hero-title">
          <div className="ops-hero-copy" id="main-content" tabIndex="-1">
            <div className="ops-kicker"><span /> PEOPLE OPERATIONS, CONNECTED</div>
            <h1 id="hero-title">Your people work,<br />in one clear place.</h1>
            <p className="ops-hero-description">
              Run employee records, GPS and biometric attendance, leave, payroll and everyday team operations from one workspace — on the web and the OpsDeck mobile app.
            </p>
            <div className="ops-hero-actions">
              <a
                className="ops-button ops-button-brass"
                href={whatsappHref('Hi OpsDeck, I would like to see how the platform could work for my team.')}
                target="_blank"
                rel="noreferrer"
              >
                Book a personal demo <ArrowUpRight size={16} />
              </a>
              <a className="ops-button ops-button-light" href="#plans">Explore plans <ArrowDown size={15} /></a>
            </div>
            <div className="ops-hero-notes">
              <span><Check size={13} /> Guided onboarding</span>
              <span><Check size={13} /> Per-employee PKR pricing</span>
              <span><Check size={13} /> Web + mobile app</span>
            </div>
          </div>
          <ProductPreview />
        </section>
      </div>

      <section className="ops-strip" aria-label="Platform overview">
        <span>ONE WORKSPACE FOR EVERYDAY OPERATIONS</span>
        <div><span>PEOPLE</span><i /> <span>ATTENDANCE</span><i /> <span>PAYROLL</span><i /> <span>MOBILE</span><i /> <span>OPERATIONS</span></div>
      </section>

      <section id="how-it-works" className="ops-section ops-how">
        <div className="ops-section-intro">
          <span className="ops-section-number">01 / THE EVERYDAY</span>
          <h2>Stop chasing updates across chats and files.</h2>
          <p>When employee details, attendance, leave and payroll live in different places, simple work becomes slow. OpsDeck keeps it together so your team can move faster.</p>
        </div>
        <div className="ops-how-grid">
          <article>
            <span className="ops-step-index">01</span>
            <UsersRound size={21} />
            <h3>Keep people details together.</h3>
            <p>Give your team one organized place for employee records and workplace information.</p>
          </article>
          <article>
            <span className="ops-step-index">02</span>
            <Clock3 size={21} />
            <h3>Make time easier to track.</h3>
            <p>Bring attendance, leave, GPS punch, fingerprint kiosk, and shifts into the same picture — including mobile.</p>
          </article>
          <article>
            <span className="ops-step-index">03</span>
            <WalletCards size={21} />
            <h3>Move payroll work forward.</h3>
            <p>Keep salary structures, tax slabs, payslips, loans and expenses connected to employee data.</p>
          </article>
        </div>
      </section>

      <section id="product-features" className="ops-section ops-product-features">
        <div className="ops-section-intro">
          <span className="ops-section-number">02 / FEATURES</span>
          <h2>Every feature your team needs,<br /><em>on every paid plan.</em></h2>
          <p>People, time, pay, workplace and access tools sit in one product. Starter, Business Pro and Enterprise include the same set. Seats and price change as you grow.</p>
        </div>
        <div className="ops-feature-groups">
          {FEATURE_GROUPS.map((group) => (
            <article key={group.group}>
              <h3>{group.group}</h3>
              <p className="ops-feature-group-copy">{group.copy}</p>
              <ul>
                {group.items.map((feature) => (
                  <li key={feature.name}>
                    <strong>{feature.name}</strong>
                    <span>{feature.blurb}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <section className="ops-approach">
        <div className="ops-approach-stamp"><LockKeyhole size={18} /><span>BUILT FOR<br />REAL TEAMS</span></div>
        <div className="ops-approach-copy">
          <span className="ops-section-number">03 / SETUP</span>
          <h2>People-first software.<br /><em>Human-first setup.</em></h2>
          <p>Choosing HR software should not mean figuring everything out alone. Talk through your team, see the product, and get help setting up a workspace that fits.</p>
        </div>
        <a
          className="ops-button ops-button-outline"
          href={whatsappHref('Hi OpsDeck, I would like to discuss onboarding for my team.')}
          target="_blank"
          rel="noreferrer"
        >
          <MessageCircle size={16} /> Talk through your setup <ArrowUpRight size={16} />
        </a>
      </section>

      <section id="plans" className="ops-section ops-pricing">
        <div className="ops-pricing-heading">
          <div>
            <span className="ops-section-number">04 / STRAIGHTFORWARD PLANS</span>
            <h2>Clear plans.<br /><em>Clear savings.</em></h2>
          </div>
          <p>Pay per employee in PKR. Starter, Business Pro and Enterprise include the full module set — seats and per-employee price change as you grow.</p>
        </div>
        {catalogError && <p className="ops-catalog-notice" role="status">{catalogError}</p>}

        <div className="ops-plans-grid ops-plans-grid-four">
          {PLAN_CARDS.map((plan, index) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              catalog={planCatalog}
              index={index}
              onAsk={setInterestPlan}
            />
          ))}
        </div>

        <article className="ops-custom-plan">
          <div className="ops-custom-plan-copy">
            <span className="ops-section-number">A PLAN THAT FITS YOUR TEAM</span>
            <h3>Need a different seat count?<br /><em>Estimate it here.</em></h3>
            <p>
              Custom plans are PKR {CUSTOM_PRICE_PER_EMPLOYEE_PKR.toLocaleString('en-PK')} per employee, per month. We confirm seats, modules and setup with you on WhatsApp.
            </p>
            <span className="ops-custom-plan-note"><Check size={14} /> No need to jump to a larger published seat tier</span>
          </div>
          <div className="ops-custom-plan-estimator">
            <label htmlFor="custom-seat-count">HOW MANY EMPLOYEE SEATS?</label>
            <div className="ops-custom-plan-input">
              <input
                id="custom-seat-count"
                type="number"
                min="1"
                max="10000"
                step="1"
                inputMode="numeric"
                value={customEmployeeCount}
                onChange={(event) => setCustomEmployeeCount(event.target.value)}
                aria-describedby="custom-seat-hint custom-seat-total"
              />
              <span>employees</span>
            </div>
            <small id="custom-seat-hint">
              {customSeatsValid
                ? `PKR ${CUSTOM_PRICE_PER_EMPLOYEE_PKR.toLocaleString('en-PK')} per employee / month`
                : 'Enter a whole number from 1 to 10,000.'}
            </small>
            <div className="ops-custom-plan-total" id="custom-seat-total" aria-live="polite">
              <span>ESTIMATED MONTHLY TOTAL</span>
              <strong>{customSeatsValid ? `PKR ${customMonthlyTotal.toLocaleString('en-PK')}` : '—'}</strong>
            </div>
            <a
              className={`ops-button ops-button-dark${customSeatsValid ? '' : ' ops-custom-plan-cta-disabled'}`}
              href={customSeatsValid ? whatsappHref(customPlanMessage) : '#custom-seat-count'}
              onClick={(event) => {
                if (!customSeatsValid) event.preventDefault();
              }}
              aria-disabled={!customSeatsValid}
              target="_blank"
              rel="noreferrer"
            >
              <MessageCircle size={16} /> Request this custom plan <ArrowUpRight size={16} />
            </a>
            <span className="ops-custom-plan-footnote">We’ll confirm your setup and module access on WhatsApp.</span>
          </div>
        </article>

        <div className="ops-founding-offer">
          <div>
            <span className="ops-section-number">EARLY ACCESS / FOUNDING CUSTOMER OFFER</span>
            <h3>Be one of the first teams we set up.</h3>
            <p>Ask us about launch pricing and hands-on onboarding. We’ll talk through your needs before you commit.</p>
          </div>
          <a
            className="ops-button ops-button-dark"
            href={whatsappHref('Hi OpsDeck, please tell me about the founding customer offer and onboarding.')}
            target="_blank"
            rel="noreferrer"
          >
            Ask about the offer <ArrowUpRight size={16} />
          </a>
        </div>
      </section>

      <section id="modules" className="ops-section ops-modules">
        <div className="ops-section-intro">
          <span className="ops-section-number">05 / MODULES</span>
          <h2>The full module set,<br /><em>explained simply.</em></h2>
          <p>These 11 modules are included on Starter, Business Pro and Enterprise. You choose seats and the per-employee PKR rate.</p>
        </div>
        <ul className="ops-module-list">
          {MODULE_CATALOG.map((module) => (
            <li key={module.key}>
              <strong>{module.name}</strong>
              <span>{module.blurb}</span>
            </li>
          ))}
        </ul>
      </section>

      <FaqSection faqs={HOME_FAQS} title="Frequently asked questions" variant="landing" />

      <section className="ops-final-cta">
        <span className="ops-section-number">YOUR NEXT STEP / A CONVERSATION</span>
        <h2>See if OpsDeck fits<br /><em>the way your team works.</em></h2>
        <p>No complicated sales process. Just a real conversation about your people operations.</p>
        <a
          className="ops-button ops-button-brass"
          href={whatsappHref('Hi OpsDeck, I would like to book a demo for my company.')}
          target="_blank"
          rel="noreferrer"
        >
          <MessageCircle size={17} /> Start on WhatsApp <ArrowUpRight size={16} />
        </a>
      </section>

      <footer className="ops-footer">
        <a className="ops-brand" href="#top" aria-label="OpsDeck home">
          <picture>
            <source srcSet="/opsdeck-logo-transparent.webp" type="image/webp" />
            <img src="/opsdeck-logo-transparent.png" alt="OpsDeck" className="ops-brand-logo" width={140} height={36} decoding="async" loading="lazy" />
          </picture>
        </a>
        <span>PEOPLE, PAYROLL & OPERATIONS / WEB + MOBILE</span>
        <div>
          <Link to="/login">Sign in</Link>
          <Link to="/pricing">Pricing</Link>
          <Link to="/about">About</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/delete-account">Delete account</Link>
          <a href={whatsappHref('Hi OpsDeck, I have a question about the platform.')} target="_blank" rel="noreferrer">WhatsApp: 0341 556 3050</a>
        </div>
      </footer>

      <a
        className="ops-floating-whatsapp"
        href={whatsappHref('Hi OpsDeck, I have a question about the platform.')}
        target="_blank"
        rel="noreferrer"
        aria-label="Chat with OpsDeck on WhatsApp at 0341 556 3050"
      >
        <MessageCircle size={19} /><span>WhatsApp us</span>
      </a>

      {interestPlan && (
        <PlanInterestModal
          plan={interestPlan}
          catalog={planCatalog}
          onClose={() => setInterestPlan(null)}
        />
      )}
    </main>
  );
}
