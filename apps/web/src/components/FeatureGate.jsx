import useModuleAccess from '../hooks/useModuleAccess.js';
import { apiClient } from '../lib/apiClient.js';

export default function FeatureGate({ moduleKey, title, children }) {
  const { hasModule, plan } = useModuleAccess();

  if (hasModule(moduleKey)) return children;

  const requestUpgrade = async () => {
    try {
      await apiClient.post('/companies/subscription/request-upgrade', {
        requestedPlan: 'CUSTOM_ADDON',
        requestedModules: [moduleKey],
        note: `Upgrade request for ${moduleKey}`,
      });
      window.alert('Upgrade request submitted to billing support.');
    } catch (error) {
      window.alert(error.response?.data?.message || 'Upgrade request could not be submitted. Check the details and try again.');
    }
  };

  return (
    <div className="min-h-[420px] flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-lg border border-[#E4E7EC] bg-white p-6 text-center shadow-sm">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#EFF4FF] text-[#1570EF] font-bold">LOCK</div>
        <span className="text-[10px] font-mono uppercase tracking-widest text-[#475467]">Module Locked</span>
        <h2 className="mt-1 text-lg font-bold text-[#101828]">{title}</h2>
        <p className="mt-2 text-xs leading-5 text-[#475467]">
          This feature is not included in your current {plan} plan. Upgrade or add this module to continue.
        </p>
        <button
          type="button"
          onClick={requestUpgrade}
          className="mt-4 rounded bg-[#1570EF] px-4 py-2 text-xs font-bold text-white hover:bg-[#175CD3]"
        >
          Request Plan Upgrade
        </button>
      </div>
    </div>
  );
}
