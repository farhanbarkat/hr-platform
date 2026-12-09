import { useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import {
  CUSTOM_PRICE_PER_EMPLOYEE_PKR,
  getPlanDiscount,
  MODULE_KEYS,
  PLAN_CONFIG,
} from '../../constants/modules.js';

export default function SubscriptionBilling() {
  const [data, setData] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [selectedAddonModules, setSelectedAddonModules] = useState([]);

  useEffect(() => {
    const timeout = window.setTimeout(async () => {
      try {
        const response = await apiClient.get('/companies/subscription');
        setData(response.data?.data || response.data);
      } catch (error) {
        setData({ error: error.response?.data?.message || 'Unable to load subscription.' });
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
        ...((requestedSeats ?? config?.maxEmployees) ? {
          requestedSeats: requestedSeats ?? config.maxEmployees,
        } : {}),
      });
      const pendingRequest = response.data?.data || response.data;
      setData((current) => ({ ...current, pendingRequest }));
      setSelectedAddonModules([]);
    } catch (error) {
      window.alert(error.response?.data?.message || 'Unable to submit upgrade request.');
    } finally {
      setSubmitting(false);
    }
  };

  if (data?.error) {
    return <div className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-700">{data.error}</div>;
  }
  if (!data) return <div className="p-6 text-xs font-mono text-[#4D4D4D]">Loading subscription...</div>;

  const company = data.company || {};
  const planConfig = data.planConfig || PLAN_CONFIG;
  const activeEmployees = data.activeEmployees || 0;
  const maxEmployees = data.maxEmployees ?? company.maxEmployees ?? company.maxSeats ?? planConfig.STARTER.maxEmployees;
  const seatPercent = Math.min(100, (activeEmployees / maxEmployees) * 100);
  const pendingRequest = data.pendingRequest;
  const activePlanLabel = company.subscriptionPlan === 'BUSINESS_PRO'
    ? 'Business Pro'
    : company.subscriptionPlan === 'CUSTOM'
      ? 'Custom'
      : company.subscriptionPlan || 'STARTER';
  const customMonthlyTotal = company.monthlyPricePkr
    ?? maxEmployees * CUSTOM_PRICE_PER_EMPLOYEE_PKR;

  return (
    <div className="space-y-5 pb-20">
      <div className="flex flex-wrap items-end justify-between border-b border-[#EBEBEB] pb-4">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-widest text-[#4D4D4D]">SaaS Billing</span>
          <h1 className="text-2xl font-serif font-bold text-[#171717]">Subscription & Modules</h1>
        </div>
        <span className="rounded border border-[#D3E5FF] bg-[#D3E5FF] px-3 py-1 text-xs font-bold text-[#0070F3]">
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
        <div className="rounded-lg border border-[#D3E5FF] bg-[#D3E5FF] p-4 text-xs text-[#0070F3]">
          <strong>Upgrade Request Pending Super Admin Approval</strong>
          <div className="mt-1 font-mono text-[10px]">
            {pendingRequest.currentPlan} → {pendingRequest.requestedPlan}
            {pendingRequest.requestedSeats ? ` · ${pendingRequest.requestedSeats} seats` : ''}
            {pendingRequest.requestedModules?.length ? ` · ${pendingRequest.requestedModules.join(', ')}` : ''}
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-lg border border-[#EBEBEB] bg-white p-4">
          <span className="text-[10px] font-mono uppercase text-[#4D4D4D]">Employee Seats</span>
          <div className="mt-2 flex justify-between text-sm font-bold text-[#171717]">
            <span>{activeEmployees} used</span><span>{maxEmployees} limit</span>
          </div>
          <div className="mt-3 h-2 rounded-full bg-[#EBEBEB] overflow-hidden">
            <div className="h-full bg-[#0070F3]" style={{ width: `${seatPercent}%` }} />
          </div>
          <p className="mt-2 text-xs text-[#4D4D4D]">{data.trialDaysRemaining} trial days remaining</p>
        </div>
        <div className="rounded-lg border border-[#EBEBEB] bg-white p-4 lg:col-span-2">
          <span className="text-[10px] font-mono uppercase text-[#4D4D4D]">Enabled Modules</span>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {MODULE_KEYS.map((key) => {
              const enabled = (company.enabledModules || []).includes(key);
              return (
                <span key={key} className={`rounded border px-2 py-1.5 text-[10px] font-mono ${enabled ? 'border-[#D3E5FF] bg-[#D3E5FF] text-[#0070F3]' : 'border-[#EBEBEB] bg-[#FAFAFA] text-[#4D4D4D]'}`}>
                  {enabled ? '✓' : '—'} {key}
                </span>
              );
            })}
          </div>
          {MODULE_KEYS.some((key) => !(company.enabledModules || []).includes(key)) && (
            <div className="mt-4 border-t border-[#EBEBEB] pt-3">
              <span className="text-[10px] font-mono uppercase text-[#4D4D4D]">Request Add-on Modules</span>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {MODULE_KEYS.filter((key) => !(company.enabledModules || []).includes(key)).map((key) => (
                  <label key={key} className="flex items-center gap-2 rounded border border-[#EBEBEB] px-2 py-1.5 text-[10px] font-mono">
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
                    {key}
                  </label>
                ))}
              </div>
              <button
                type="button"
                disabled={!selectedAddonModules.length || submitting || pendingRequest?.requestedPlan === 'CUSTOM_ADDON'}
                onClick={() => requestUpgrade('CUSTOM_ADDON', selectedAddonModules)}
                className="mt-3 rounded bg-[#171717] px-3 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:bg-[#EBEBEB]"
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
          return (
            <div key={plan} className={`rounded-lg border p-5 ${company.subscriptionPlan === plan ? 'border-[#0070F3] bg-[#D3E5FF]' : 'border-[#EBEBEB] bg-white'}`}>
              <span className="text-[10px] font-mono text-[#4D4D4D]">{config.maxEmployees.toLocaleString()} seats</span>
              <h3 className="mt-1 text-lg font-bold text-[#171717]">{plan === 'BUSINESS_PRO' ? 'Business Pro' : plan}</h3>
              <p className="mt-1 text-sm font-bold text-[#171717]">
                PKR {config.monthlyPricePkr.toLocaleString()} <span className="text-[10px] font-normal text-[#4D4D4D]">/ month after discount</span>
              </p>
              {discount && (
                <p className="mt-1 text-[10px] text-emerald-700">
                  PKR {discount.seatValue.toLocaleString()} seat value · save PKR {discount.discountAmount.toLocaleString()}
                </p>
              )}
              <p className="mt-1 text-[10px] text-[#4D4D4D]">{config.enabledModules.join(' · ')}</p>
              <button
                type="button"
                disabled={submitting || pendingRequest?.requestedPlan === plan || company.subscriptionPlan === plan}
                onClick={() => requestUpgrade(plan)}
                className="mt-4 w-full rounded bg-[#171717] px-3 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:bg-[#EBEBEB]"
              >
                {company.subscriptionPlan === plan
                  ? 'Current Active Plan'
                  : pendingRequest?.requestedPlan === plan
                    ? 'Request Pending'
                    : `Request ${plan === 'BUSINESS_PRO' ? 'Business Pro' : plan}`}
              </button>
            </div>
          );
        })}
        {company.subscriptionPlan === 'CUSTOM' && (
          <div className="rounded-lg border border-[#0070F3] bg-[#D3E5FF] p-5">
            <span className="text-[10px] font-mono text-[#0070F3]">
              {maxEmployees.toLocaleString()} custom seats · active
            </span>
            <h3 className="mt-1 text-lg font-bold text-[#171717]">Custom</h3>
            <p className="mt-1 text-sm font-bold text-[#171717]">
              PKR {Number(customMonthlyTotal).toLocaleString()} <span className="text-[10px] font-normal text-[#4D4D4D]">/ month</span>
            </p>
            <p className="mt-1 text-[10px] text-[#4D4D4D]">
              PKR {CUSTOM_PRICE_PER_EMPLOYEE_PKR} per employee / month
            </p>
            <p className="mt-2 text-[10px] text-[#4D4D4D]">
              {(company.enabledModules || []).join(' · ') || 'Modules to be configured by your platform administrator'}
            </p>
            <span className="mt-4 block rounded bg-[#0070F3] px-3 py-2 text-center text-xs font-bold text-white">
              Current Active Plan
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
