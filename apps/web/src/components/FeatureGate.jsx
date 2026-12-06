import useModuleAccess from '../hooks/useModuleAccess.js';
import { apiClient } from '../lib/apiClient.js';

export default function FeatureGate({ moduleKey, title, children }) {
  const { hasModule, plan } = useModuleAccess();

  if (hasModule(moduleKey)) return children;

  const requestUpgrade = async () => {
    try {
      await apiClient.post('/companies/subscription/request-upgrade', {
        requestedPlan: 'BUSINESS_PRO',
        requestedModules: [moduleKey],
        message: `Upgrade request for ${moduleKey}`,
      });
      window.alert('Upgrade request submitted to billing support.');
    } catch (error) {
      window.alert(error.response?.data?.message || 'Unable to submit upgrade request.');
    }
  };

  return (
    <div className="min-h-[420px] flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-lg border border-[#EBEBEB] bg-white p-6 text-center shadow-sm">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#D3E5FF] text-[#0070F3] font-bold">LOCK</div>
        <span className="text-[10px] font-mono uppercase tracking-widest text-[#4D4D4D]">Module Locked</span>
        <h2 className="mt-1 text-lg font-bold text-[#171717]">{title}</h2>
        <p className="mt-2 text-xs leading-5 text-[#4D4D4D]">
          This feature is not included in your current {plan} plan. Upgrade or add this module to continue.
        </p>
        <button
          type="button"
          onClick={requestUpgrade}
          className="mt-4 rounded bg-[#0070F3] px-4 py-2 text-xs font-bold text-white hover:bg-[#0761D1]"
        >
          Request Plan Upgrade
        </button>
      </div>
    </div>
  );
}
