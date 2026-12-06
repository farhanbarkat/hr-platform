import { useAuth } from '../context/AuthContext.jsx';

export default function useModuleAccess() {
  const { user } = useAuth();
  const company = user?.company || {};
  const enabledModules = Array.isArray(company.enabledModules)
    ? company.enabledModules
    : [];

  return {
    hasModule: (key) => {
      if (String(user?.role || '').toUpperCase() === 'SUPER_ADMIN') return true;
      return enabledModules.includes(key);
    },
    plan: company.subscriptionPlan || 'STARTER',
    status: company.subscriptionStatus || 'TRIAL',
    enabledModules,
  };
}
