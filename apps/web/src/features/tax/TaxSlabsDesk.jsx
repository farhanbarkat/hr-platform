import React, { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../lib/apiClient.js';

export default function TaxSlabsDesk() {
  const [activeConfig, setActiveConfig] = useState(null);
  const [presets, setPresets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [applyingPreset, setApplyingPreset] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Simulation State
  const [simulationGross, setSimulationGross] = useState(150000);
  const [simulationResult, setSimulationResult] = useState(null);
  const [simulating, setSimulating] = useState(false);

  // 1. Fetch Current Slabs & Presets
  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const [slabsRes, presetsRes] = await Promise.all([
        apiClient.get('/tax-slabs').catch(() => ({ data: { data: {} } })),
        apiClient.get('/tax-slabs/presets').catch(() => ({ data: { data: [] } })),
      ]);

      const slabData = slabsRes.data?.data?.slabs || [];
      setActiveConfig(slabData.length > 0 ? slabData[0] : null);
      setPresets(presetsRes.data?.data || []);
    } catch (err) {
      console.warn('Tax configuration could not be loaded. Refresh the page and try again.', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // 2. Apply Built-in Preset
  const handleApplyPreset = async (countryCode) => {
    if (!window.confirm(`Apply standard tax preset for ${countryCode}? Existing configuration will be archived.`)) return;
    try {
      setApplyingPreset(true);
      setFeedback(null);
      const res = await apiClient.post('/tax-slabs/apply-preset', {
        country: countryCode,
        force: true,
      });
      setFeedback({ text: res.data?.message || 'The tax preset was applied. Review the slabs before running payroll.', ok: true });
      fetchData();
    } catch (err) {
      setFeedback({ text: err.response?.data?.message || 'The tax preset could not be applied. Try again.', ok: false });
    } finally {
      setApplyingPreset(false);
    }
  };

  // 3. Trigger Progressive Tax Simulation
  const handleSimulate = async (e) => {
    if (e) e.preventDefault();
    if (!simulationGross || simulationGross <= 0) return;

    try {
      setSimulating(true);
      const res = await apiClient.post('/tax-slabs/simulate', {
        monthlyGross: Number(simulationGross),
      });
      setSimulationResult(res.data?.data || null);
    } catch (err) {
      console.warn('Simulation error:', err);
    } finally {
      setSimulating(false);
    }
  };

  useEffect(() => {
    if (activeConfig) {
      handleSimulate();
    }
  }, [activeConfig]);

  return (
    <div className="space-y-6 font-sans text-[#101828] select-none">
      
      {/* Feedback Banner */}
      {feedback && (
        <div className={`p-3 rounded text-xs font-mono border ${
          feedback.ok ? 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]' : 'bg-[#F7D4D6] border-[#F7D4D6] text-[#EE0000]'
        }`}>
          {feedback.text}
        </div>
      )}

      {/* Top Presets Ribbon */}
      <div className="bg-white p-4 rounded-lg border border-[#E4E7EC] shadow-2xs flex flex-col sm:flex-row justify-between sm:items-center gap-3">
        <div>
          <span className="text-[9.5px] font-mono uppercase tracking-wider text-[#475467] font-bold">
            STATUTORY TAX PRESETS
          </span>
          <h3 className="text-sm font-bold text-[#101828] mt-0.5">Built-in Regional Tax Brackets</h3>
          <p className="text-xs text-[#475467]">Pre-configured progressive income tax formulas according to statutory labor codes.</p>
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => handleApplyPreset('PK')}
            disabled={applyingPreset}
            className="px-3 py-1.5 bg-[#F8FAFC] hover:bg-[#EFF4FF] border border-[#E4E7EC] text-xs font-mono font-bold text-[#1570EF] rounded cursor-pointer transition-colors shadow-2xs disabled:opacity-50"
          >
            🇵🇰 FBR Pakistan Slabs
          </button>
        </div>
      </div>

      {/* Main Grid: Active Slabs vs Simulator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* Active Slabs Table */}
        <div className="lg:col-span-7 bg-white rounded-lg border border-[#E4E7EC] shadow-2xs overflow-hidden">
          <div className="p-4 border-b border-[#E4E7EC] flex justify-between items-center bg-[#F8FAFC]">
            <div>
              <span className="text-[9.5px] font-mono uppercase text-[#475467] font-bold">
                ENFORCED SCHEDULE ({activeConfig?.taxYear || '2026-2027'})
              </span>
              <h3 className="text-sm font-bold text-[#101828] mt-0.5">
                Progressive Salary Slabs ({activeConfig?.country || 'PK'})
              </h3>
            </div>
            <span className="px-2 py-0.5 bg-[#EFF4FF] border border-[#EFF4FF] text-[#1570EF] text-[9.5px] font-mono font-bold rounded">
              ACTIVE
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-[#F8FAFC] border-b border-[#E4E7EC] text-[10px] text-[#475467] uppercase">
                <tr>
                  <th className="py-2.5 px-4">Bracket Range (PKR)</th>
                  <th className="py-2.5 px-3">Base Tax</th>
                  <th className="py-2.5 px-3 text-right">Marginal Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F4F7]">
                {loading ? (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-[#475467]">
                      Loading tax slab schedule...
                    </td>
                  </tr>
                ) : !activeConfig || !activeConfig.slabs || activeConfig.slabs.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-[#475467]">
                      No active tax brackets found. Apply a regional preset above.
                    </td>
                  </tr>
                ) : (
                  activeConfig.slabs.map((bracket, idx) => (
                    <tr key={idx} className="hover:bg-[#F8FAFC]/60 transition-colors">
                      <td className="py-3 px-4 text-[#101828]">
                        {bracket.minIncome.toLocaleString()} &rarr;{' '}
                        {bracket.maxIncome ? `${bracket.maxIncome.toLocaleString()} PKR` : 'Above'}
                      </td>
                      <td className="py-3 px-3 text-[#475467]">
                        {bracket.fixedAmount > 0 ? `${bracket.fixedAmount.toLocaleString()} PKR` : '0 PKR'}
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-[#1570EF]">
                        {bracket.rate}%
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Real-Time Tax Simulation Engine */}
        <div className="lg:col-span-5 bg-white rounded-lg border border-[#E4E7EC] p-5 shadow-2xs space-y-4">
          <div>
            <span className="text-[9.5px] font-mono uppercase tracking-wider text-[#475467] font-bold">
              ESTIMATOR WORKBENCH
            </span>
            <h3 className="text-sm font-bold text-[#101828] mt-0.5">Simulate Progressive Tax</h3>
            <p className="text-xs text-[#475467]">Verify monthly withholding deductions against current progressive brackets.</p>
          </div>

          <form onSubmit={handleSimulate} className="space-y-3 text-xs">
            <div>
              <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
                Monthly Gross Compensation (PKR)
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min="0"
                  step="1000"
                  value={simulationGross}
                  onChange={(e) => setSimulationGross(e.target.value)}
                  className="w-full p-2 border border-[#E4E7EC] rounded outline-none font-mono text-xs focus:border-[#1570EF]"
                />
                <button
                  type="submit"
                  disabled={simulating}
                  className="px-3.5 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white font-mono font-bold rounded cursor-pointer shrink-0 disabled:opacity-50"
                >
                  {simulating ? '...' : 'Compute'}
                </button>
              </div>
            </div>
          </form>

          {simulationResult && (
            <div className="pt-3 border-t border-[#E4E7EC] space-y-3 font-mono">
              <div className="grid grid-cols-2 gap-2 bg-[#F8FAFC] p-3 rounded border border-[#E4E7EC]">
                <div>
                  <span className="text-[9.5px] text-[#475467] block uppercase">Monthly Tax</span>
                  <span className="text-base font-bold text-[#EE0000]">
                    {Math.round(simulationResult.monthlyTax || simulationResult.taxPerMonth || 0).toLocaleString()} PKR
                  </span>
                </div>
                <div>
                  <span className="text-[9.5px] text-[#475467] block uppercase">Annual Tax</span>
                  <span className="text-base font-bold text-[#101828]">
                    {Math.round(simulationResult.annualTax || simulationResult.taxPerYear || 0).toLocaleString()} PKR
                  </span>
                </div>
              </div>

              <div className="p-3 bg-[#EFF4FF] border border-[#EFF4FF] rounded flex justify-between items-center text-xs">
                <span className="text-[#1570EF] font-bold">Estimated Net In-Hand:</span>
                <span className="text-sm font-bold text-[#1570EF]">
                  {Math.round((Number(simulationGross) || 0) - (simulationResult.monthlyTax || simulationResult.taxPerMonth || 0)).toLocaleString()} PKR
                </span>
              </div>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}