import { useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import {
  CUSTOM_PRICE_PER_EMPLOYEE_PKR,
  formatModuleList,
  getModuleMeta,
  getPlanDiscount,
  getPlanLabel,
  MODULE_KEYS,
  PLAN_CONFIG,
} from '../../constants/modules.js';

export default function SubscriptionBilling() {
  const [data, setData] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [selectedAddonModules, setSelectedAddonModules] = useState([]);
  const [supportForm, setSupportForm] = useState({ subject: '', description: '', category: 'TECHNICAL', priority: 'MEDIUM' });
  const [supportNotice, setSupportNotice] = useState('');
  const [supportError, setSupportError] = useState('');

  useEffect(() => {
    const timeout = window.setTimeout(async () => {
      try {
        const response = await apiClient.get('/companies/subscription');
        setData(response.data?.data || response.data);
      } catch (error) {
        setData({ error: error.response?.data?.message || 'Subscription could not be loaded. Refresh the page and try again.' });
      }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, []);

  const requestUpgrade = async (plan, requestedModules, requestedSeats) => {
    const config = (data?.planConfig || PLAN_CONFIG)[plan];
    setSubmitting(true);
    try {
      const response = await apiClient.post('/companies/subscription/request-upgrade', {
        requestedPlan: plan,
        requestedModules: requestedModules || config?.enabledModules || [],
        note: `Upgrade request for ${plan}`,
        ...((requestedSeats ?? config?.maxEmployees) ? {
          requestedSeats: requestedSeats ?? config.maxEmployees,
        } : {}),
      });
      const pendingRequest = response.data?.data || response.data;
      setData((current) => ({ ...current, pendingRequest }));
      setSelectedAddonModules([]);
    } catch (error) {
      window.alert(error.response?.data?.message || 'Upgrade request could not be submitted. Check the details and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (data?.error) {
    return <div className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-700">{data.error}</div>;
  }
  if (!data) return <div className="p-6 text-xs font-mono text-[#475467]">Loading subscription...</div>;

  const company = data.company || {};
  const planConfig = data.planConfig || PLAN_CONFIG;
  const activeEmployees = data.activeEmployees || 0;
  const maxEmployees = data.maxEmployees ?? company.maxEmployees ?? company.maxSeats ?? planConfig.STARTER.maxEmployees;
  const seatPercent = Math.min(100, (activeEmployees / maxEmployees) * 100);
  const pendingRequest = data.pendingRequest;
  const activePlanLabel = getPlanLabel(company.subscriptionPlan);
  const enabledModules = company.enabledModules || [];
  const missingModules = MODULE_KEYS.filter((key) => !enabledModules.includes(key));
  const monthlyPrice = company.monthlyPricePkr
    ?? (company.subscriptionPlan === 'CUSTOM'
      ? maxEmployees * CUSTOM_PRICE_PER_EMPLOYEE_PKR
      : planConfig[company.subscriptionPlan]?.monthlyPricePkr);

  return (
    <div className="space-y-5 pb-20">
      <div className="flex flex-wrap items-end justify-between border-b border-[#E4E7EC] pb-4">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-widest text-[#475467]">SaaS Billing</span>
          <h1 className="text-2xl font-serif font-bold text-[#101828]">Subscription & Modules</h1>
        </div>
        <span className="rounded border border-[#EFF4FF] bg-[#EFF4FF] px-3 py-1 text-xs font-bold text-[#1570EF]">
          {activePlanLabel} / {company.subscriptionStatus || 'TRIAL'}
        </span>
      </div>

      {(data.trialExpired || data.trialExpiredNotice) && (
        <div className="rounded-lg border border-[#F7D4D6] bg-[#F7D4D6] p-4 text-xs text-[#EE0000]" role="alert">
          <strong>Trial ended</strong>
          <p className="mt-1">
            {data.trialExpiredNotice
              || 'Your free trial has ended. The workspace is paused until a paid plan is activated.'}
          </p>
        </div>
      )}

      {pendingRequest && (
        <div className="rounded-lg border border-[#EFF4FF] bg-[#EFF4FF] p-4 text-xs text-[#1570EF]">
          <strong>Upgrade Request Pending Super Admin Approval</strong>
          <div className="mt-1 text-[11px]">
            {getPlanLabel(pendingRequest.currentPlan)} → {getPlanLabel(pendingRequest.requestedPlan)}
            {pendingRequest.requestedSeats ? ` · ${pendingRequest.requestedSeats} seats` : ''}
            {pendingRequest.requestedModules?.length ? ` · ${formatModuleList(pendingRequest.requestedModules).join(', ')}` : ''}
          </div>
        </div>
      )}

      <div className="rounded-lg border border-[#1570EF] bg-[#EFF4FF] p-5">
        <span className="text-[10px] font-mono uppercase text-[#1570EF]">Current subscription</span>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-[#101828]">{activePlanLabel}</h2>
            <p className="mt-1 text-xs text-[#475467]">
              {company.subscriptionStatus || 'TRIAL'}
              {monthlyPrice != null ? ` · PKR ${Number(monthlyPrice).toLocaleString()} / month` : ''}
              {` · ${maxEmployees} seats`}
            </p>
          </div>
          <p className="text-xs font-bold text-[#101828]">
            {enabledModules.length} of {MODULE_KEYS.length} modules on
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-lg border border-[#E4E7EC] bg-white p-4">
          <span className="text-[10px] font-mono uppercase text-[#475467]">Employee Seats</span>
          <div className="mt-2 flex justify-between text-sm font-bold text-[#101828]">
            <span>{activeEmployees} used</span><span>{maxEmployees} limit</span>
          </div>
          <div className="mt-3 h-2 rounded-full bg-[#E4E7EC] overflow-hidden">
            <div className="h-full bg-[#1570EF]" style={{ width: `${seatPercent}%` }} />
          </div>
          <p className="mt-2 text-xs text-[#475467]">{data.trialDaysRemaining} trial days remaining</p>
        </div>
        <div className="rounded-lg border border-[#E4E7EC] bg-white p-4 lg:col-span-2">
          <span className="text-[10px] font-mono uppercase text-[#475467]">Modules on this plan</span>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {MODULE_KEYS.map((key) => {
              const meta = getModuleMeta(key);
              const enabled = enabledModules.includes(key);
              return (
                <div key={key} className={`rounded border px-3 py-2 ${enabled ? 'border-[#EFF4FF] bg-[#EFF4FF]' : 'border-[#E4E7EC] bg-[#F8FAFC]'}`}>
                  <div className={`text-xs font-bold ${enabled ? 'text-[#1570EF]' : 'text-[#475467]'}`}>
                    {enabled ? 'On' : 'Off'} · {meta.name}
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#475467]">{meta.blurb}</p>
                </div>
              );
            })}
          </div>
          {missingModules.length > 0 && (
            <div className="mt-4 border-t border-[#E4E7EC] pt-3">
              <span className="text-[10px] font-mono uppercase text-[#475467]">Request Add-on Modules</span>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {missingModules.map((key) => (
                  <label key={key} className="flex items-center gap-2 rounded border border-[#E4E7EC] px-2 py-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={selectedAddonModules.includes(key)}
                      disabled={pendingRequest?.requestedPlan === 'CUSTOM_ADDON'}
                      onChange={(event) => setSelectedAddonModules((current) => (
                        event.target.checked
                          ? [...current, key]
                          : current.filter((module) => module !== key)
                      ))}
                    />
                    {getModuleMeta(key).name}
                  </label>
                ))}
              </div>
              <button
                type="button"
                disabled={!selectedAddonModules.length || submitting || pendingRequest?.requestedPlan === 'CUSTOM_ADDON'}
                onClick={() => requestUpgrade('CUSTOM_ADDON', selectedAddonModules)}
                className="mt-3 rounded bg-[#101828] px-3 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:bg-[#E4E7EC]"
              >
                Request Selected Add-ons
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {Object.entries(planConfig).map(([plan, config]) => {
          const discount = getPlanDiscount(config);
          const planModules = config.enabledModules || [];
          return (
            <div key={plan} className={`rounded-lg border p-5 ${company.subscriptionPlan === plan ? 'border-[#1570EF] bg-[#EFF4FF]' : 'border-[#E4E7EC] bg-white'}`}>
              <span className="text-[10px] font-mono text-[#475467]">{config.maxEmployees.toLocaleString()} seats</span>
              <h3 className="mt-1 text-lg font-bold text-[#101828]">{getPlanLabel(plan)}</h3>
              <p className="mt-1 text-sm font-bold text-[#101828]">
                PKR {config.monthlyPricePkr.toLocaleString()} <span className="text-[10px] font-normal text-[#475467]">/ month after discount</span>
              </p>
              {discount && (
                <p className="mt-1 text-[10px] text-emerald-700">
                  PKR {discount.seatValue.toLocaleString()} seat value · save PKR {discount.discountAmount.toLocaleString()}
                </p>
              )}
              <p className="mt-2 text-[11px] text-[#475467]">
                {planModules.length === MODULE_KEYS.length ? 'Full module set' : `${planModules.length} modules`}
                {': '}
                {formatModuleList(planModules).join(', ')}
              </p>
              <button
                type="button"
                disabled={submitting || pendingRequest?.requestedPlan === plan || company.subscriptionPlan === plan}
                onClick={() => requestUpgrade(plan)}
                className="mt-4 w-full rounded bg-[#101828] px-3 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:bg-[#E4E7EC]"
              >
                {company.subscriptionPlan === plan
                  ? 'Current Active Plan'
                  : pendingRequest?.requestedPlan === plan
                    ? 'Request Pending'
                    : `Request ${getPlanLabel(plan)}`}
              </button>
            </div>
          );
        })}
        {company.subscriptionPlan === 'CUSTOM' && (
          <div className="rounded-lg border border-[#1570EF] bg-[#EFF4FF] p-5">
            <span className="text-[10px] font-mono text-[#1570EF]">
              {maxEmployees.toLocaleString()} custom seats · active
            </span>
            <h3 className="mt-1 text-lg font-bold text-[#101828]">Custom</h3>
            <p className="mt-1 text-sm font-bold text-[#101828]">
              PKR {Number(monthlyPrice).toLocaleString()} <span className="text-[10px] font-normal text-[#475467]">/ month</span>
            </p>
            <p className="mt-1 text-[10px] text-[#475467]">
              PKR {CUSTOM_PRICE_PER_EMPLOYEE_PKR} per employee / month
            </p>
            <p className="mt-2 text-[11px] text-[#475467]">
              {formatModuleList(enabledModules).join(', ') || 'Modules to be configured by your platform administrator'}
            </p>
            <span className="mt-4 block rounded bg-[#1570EF] px-3 py-2 text-center text-xs font-bold text-white">
              Current Active Plan
            </span>
          </div>
        )}
      </div>

      <section className="rounded-lg border border-[#E4E7EC] bg-white p-5">
        <h2 className="text-sm font-bold text-[#101828]">Contact OpsDeck support</h2>
        <p className="mt-1 text-xs text-[#475467]">Billing, access, or product issues go to the platform support desk.</p>
        <form
          className="mt-3 grid gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            setSupportError('');
            setSupportNotice('');
            try {
              await apiClient.post('/companies/support-tickets', supportForm);
              setSupportNotice('Support ticket sent.');
              setSupportForm({ subject: '', description: '', category: 'TECHNICAL', priority: 'MEDIUM' });
            } catch (error) {
              setSupportError(error.response?.data?.message || 'The support ticket could not be sent. Check the message and try again.');
            }
          }}
        >
          <input
            required
            value={supportForm.subject}
            onChange={(event) => setSupportForm({ ...supportForm, subject: event.target.value })}
            placeholder="Subject"
            className="rounded border border-[#E4E7EC] p-2 text-sm"
          />
          <textarea
            required
            rows={3}
            value={supportForm.description}
            onChange={(event) => setSupportForm({ ...supportForm, description: event.target.value })}
            placeholder="Describe the issue"
            className="rounded border border-[#E4E7EC] p-2 text-sm"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <SearchableSelect value={supportForm.category} onChange={(event) => setSupportForm({ ...supportForm, category: event.target.value })} className="rounded border border-[#E4E7EC] p-2 text-sm">
              <option value="BILLING">Billing</option>
              <option value="TECHNICAL">Technical</option>
              <option value="FEATURE_REQUEST">Feature request</option>
              <option value="ACCOUNT">Account</option>
              <option value="OTHER">Other</option>
            </SearchableSelect>
            <SearchableSelect value={supportForm.priority} onChange={(event) => setSupportForm({ ...supportForm, priority: event.target.value })} className="rounded border border-[#E4E7EC] p-2 text-sm">
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
              <option value="CRITICAL">Critical</option>
            </SearchableSelect>
          </div>
          {supportError && <p className="text-xs text-red-700">{supportError}</p>}
          {supportNotice && <p className="text-xs text-emerald-700">{supportNotice}</p>}
          <button type="submit" className="w-fit rounded bg-[#101828] px-3 py-2 text-xs font-bold text-white">Send ticket</button>
        </form>
      </section>
    </div>
  );
}
