import { useEffect, useState } from 'react';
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
  Sparkles,
  UsersRound,
  WalletCards,
  X,
} from 'lucide-react';
import { apiClient } from '../lib/apiClient.js';
import {
  CUSTOM_PRICE_PER_EMPLOYEE_PKR,
  getPlanDiscount,
  PLAN_CONFIG,
} from '../constants/modules.js';
import './OpsDeckPremium.css';

const PLAN_CARDS = [
  { id: 'STARTER', name: 'Starter', description: 'The essentials for a growing team.' },
  { id: 'BUSINESS_PRO', name: 'Business Pro', description: 'More room for connected operations.' },
  { id: 'ENTERPRISE', name: 'Enterprise', description: 'The full toolkit for larger teams.' },
];

const MODULE_NAMES = {
  CORE_HR: 'People records',
  ATTENDANCE: 'Attendance',
  LEAVES: 'Leave management',
  EVENTS: 'Events',
  SHIFTS_ROSTER: 'Shifts & roster',
  TASKS: 'Tasks',
  HELPDESK: 'Helpdesk',
  EXPENSES: 'Expenses',
  LOANS_ADVANCES: 'Loans & advances',
  PAYROLL: 'Payroll',
  REPORTS: 'Reports',
};

const whatsappHref = (message) =>
  `https://wa.me/923415563050?text=${encodeURIComponent(message)}`;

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
          </aside>
          <div className="ops-preview-content">
            <div className="ops-preview-topline">
              <div>
                <span className="ops-overline">MONDAY, 12 MAY / TEAM OVERVIEW</span>
                <h2>Good morning, Ayesha <Sparkles size={12} aria-hidden="true" /></h2>
                <p>Your people, in a clearer picture.</p>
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
                <span><CalendarCheck2 size={13} /> NEEDS REVIEW</span>
                <strong>03</strong>
                <small>Leave requests</small>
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
        <span className="ops-float-icon ops-float-icon-gold"><Sparkles size={16} /></span>
        <span><strong>One calm workspace</strong><small>People / Time / Pay</small></span>
      </div>
    </div>
  );
}

function PlanCard({ plan, catalog }) {
  const config = catalog[plan.id] || PLAN_CONFIG[plan.id];
  const modules = (config.enabledModules || []).map((module) => MODULE_NAMES[module] || module);
  const discount = getPlanDiscount(config);
  const message = `Hi OpsDeck, I'd like to learn about the ${plan.name} plan for my company.`;

  return (
    <article className={`ops-plan-card${plan.id === 'BUSINESS_PRO' ? ' ops-plan-featured' : ''}`}>
      {plan.id === 'BUSINESS_PRO' && <span className="ops-plan-tag">GROWING TEAMS</span>}
      <div className="ops-plan-heading">
        <div>
          <span className="ops-overline">OPSDECK / {String(PLAN_CARDS.indexOf(plan) + 1).padStart(2, '0')}</span>
          <h3>{plan.name}</h3>
        </div>
        <span className="ops-plan-seat-mark"><UsersRound size={14} /></span>
      </div>
      <p className="ops-plan-description">{plan.description}</p>
      <div className="ops-plan-price">
        <span>PKR</span>
        <strong>{Number(config.monthlyPricePkr || 0).toLocaleString('en-PK')}</strong>
        <small>/ month</small>
      </div>
      {discount && (
        <div className="ops-plan-discount">
          <del>PKR {discount.seatValue.toLocaleString('en-PK')}</del>
          <span>Save PKR {discount.discountAmount.toLocaleString('en-PK')}</span>
        </div>
      )}
      <div className="ops-plan-limit">
        <span>{Number(config.maxEmployees || 0).toLocaleString('en-PK')}</span> employee seats
      </div>
      <div className="ops-plan-divider" />
      <span className="ops-overline">INCLUDED MODULES</span>
      <ul className="ops-plan-modules">
        {modules.map((module) => (
          <li key={module}><Check size={14} /> {module}</li>
        ))}
      </ul>
      <a
        className={`ops-plan-cta${plan.id === 'BUSINESS_PRO' ? ' ops-plan-cta-featured' : ''}`}
        href={whatsappHref(message)}
        target="_blank"
        rel="noreferrer"
      >
        Ask about {plan.name} <ArrowUpRight size={16} />
      </a>
    </article>
  );
}

export default function OpsDeckLandingPage() {
  const [planCatalog, setPlanCatalog] = useState(PLAN_CONFIG);
  const [catalogError, setCatalogError] = useState('');
  const [customEmployeeCount, setCustomEmployeeCount] = useState('10');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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

  const customSeats = Number(customEmployeeCount);
  const customSeatsValid = Number.isInteger(customSeats) && customSeats >= 1 && customSeats <= 10000;
  const customMonthlyTotal = customSeatsValid ? customSeats * CUSTOM_PRICE_PER_EMPLOYEE_PKR : 0;
  const customPlanMessage = `Hi OpsDeck, I'm interested in a Custom plan for ${customSeats} employees at an estimated PKR ${customMonthlyTotal.toLocaleString('en-PK')} per month. Please help me choose modules and get started.`;

  return (
    <main className="ops-landing">
      <a className="ops-skip-link" href="#main-content">Skip to content</a>
      <div className="ops-stage" id="top">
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
            <a href="#capabilities" onClick={() => setMobileMenuOpen(false)}>Platform</a>
            <a href="#plans" onClick={() => setMobileMenuOpen(false)}>Plans</a>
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

        <section className="ops-hero" aria-labelledby="hero-title">
          <div className="ops-hero-copy" id="main-content" tabIndex="-1">
            <div className="ops-kicker"><span /> PEOPLE OPERATIONS, CONNECTED</div>
            <h1 id="hero-title">Your people work,<br />in one clear place.</h1>
            <p className="ops-hero-description">
              Run employee records, attendance, payroll and everyday team operations from one connected workspace. Less chasing. A clearer view of what needs attention.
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
              <span><Check size={13} /> Plans in PKR</span>
              <span><Check size={13} /> Real human support</span>
            </div>
          </div>
          <ProductPreview />
        </section>
      </div>

      <section className="ops-strip" aria-label="Platform overview">
        <span>ONE WORKSPACE FOR EVERYDAY OPERATIONS</span>
        <div><span>PEOPLE</span><i /> <span>ATTENDANCE</span><i /> <span>PAYROLL</span><i /> <span>OPERATIONS</span></div>
      </section>

      <section id="how-it-works" className="ops-section ops-how">
        <div className="ops-section-intro">
          <span className="ops-section-number">01 / THE EVERYDAY</span>
          <h2>Get out of the follow-up business.</h2>
          <p>When employee details, time, requests and payroll live in separate places, routine work turns into detective work. OpsDeck brings the day-to-day back into view.</p>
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
            <p>Bring attendance, leave and shift workflows into the same operational picture.</p>
          </article>
          <article>
            <span className="ops-step-index">03</span>
            <WalletCards size={21} />
            <h3>Move payroll work forward.</h3>
            <p>Keep compensation records and related work connected to your employee data.</p>
          </article>
        </div>
      </section>

      <section id="capabilities" className="ops-capabilities">
        <div className="ops-capabilities-heading">
          <span className="ops-section-number">02 / ONE COMMAND DECK</span>
          <h2>Useful tools.<br /><em>Connected work.</em></h2>
          <p>Start with the workflows your team needs. Unlock more as your operations grow.</p>
          <a className="ops-text-link" href="#plans">Compare plans <ArrowRight size={15} /></a>
        </div>
        <div className="ops-capabilities-list">
          <article>
            <span className="ops-capability-icon"><UsersRound size={19} /></span>
            <div><span className="ops-overline">01 / PEOPLE</span><h3>Employee records & access</h3><p>Keep workforce information organized, with role-based access for the people who use it.</p></div>
            <span className="ops-capability-count">CORE HR</span>
          </article>
          <article>
            <span className="ops-capability-icon"><CalendarCheck2 size={19} /></span>
            <div><span className="ops-overline">02 / TIME</span><h3>Attendance, leave & shifts</h3><p>Bring time tracking, leave requests, events and team schedules into everyday workflows.</p></div>
            <span className="ops-capability-count">TIME</span>
          </article>
          <article>
            <span className="ops-capability-icon"><WalletCards size={19} /></span>
            <div><span className="ops-overline">03 / PAY</span><h3>Payroll & compensation</h3><p>Manage compensation information and payroll workflows alongside your people records.</p></div>
            <span className="ops-capability-count">PAYROLL</span>
          </article>
          <article>
            <span className="ops-capability-icon"><ClipboardList size={19} /></span>
            <div><span className="ops-overline">04 / OPERATIONS</span><h3>Tasks, expenses & helpdesk</h3><p>Give routine requests and team operations a clear place to land and move forward.</p></div>
            <span className="ops-capability-count">OPS</span>
          </article>
        </div>
      </section>

      <section className="ops-approach">
        <div className="ops-approach-stamp"><LockKeyhole size={18} /><span>BUILT FOR<br />REAL TEAMS</span></div>
        <div className="ops-approach-copy">
          <span className="ops-section-number">03 / A BETTER WAY TO START</span>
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
            <h2>Room to grow.<br /><em>No pricing maze.</em></h2>
          </div>
          <p>Clear monthly plans in PKR. Not sure which fits? We can walk through your team size and needs together.</p>
        </div>
        {catalogError && <p className="ops-catalog-notice" role="status">{catalogError}</p>}
        <div className="ops-plans-grid">
          {PLAN_CARDS.map((plan) => (
            <PlanCard key={plan.id} plan={plan} catalog={planCatalog} />
          ))}
        </div>
        <article className="ops-custom-plan">
          <div className="ops-custom-plan-copy">
            <span className="ops-section-number">A PLAN THAT FITS YOUR TEAM</span>
            <h3>Only need a few seats?<br /><em>Make it your own.</em></h3>
            <p>
              Choose the employee capacity that suits your company. Custom plans are PKR {CUSTOM_PRICE_PER_EMPLOYEE_PKR.toLocaleString('en-PK')} per employee, per month, with modules configured for your needs.
            </p>
            <span className="ops-custom-plan-note"><Check size={14} /> No need to pay for a larger seat tier</span>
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
              {customSeatsValid ? `PKR ${CUSTOM_PRICE_PER_EMPLOYEE_PKR.toLocaleString('en-PK')} per employee / month` : 'Enter a whole number from 1 to 10,000.'}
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
          <img src="/opsdeck-logo-transparent.png" alt="OpsDeck" className="ops-brand-logo" />
        </a>
        <span>PEOPLE, PAYROLL & OPERATIONS / ONE COMMAND DECK</span>
        <div>
          <a href="/login">Sign in</a>
          <a href="/privacy">Privacy</a>
          <a href="/delete-account">Delete account</a>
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
    </main>
  );
}
