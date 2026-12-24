import React, { useState } from 'react';
import TaxSlabsDesk from './TaxSlabsDesk.jsx';
import TaxCertificatesDesk from './TaxCertificatesDesk.jsx';

export default function TaxWorkspaceDesk() {
  const [activeTab, setActiveTab] = useState('slabs'); // 'slabs' | 'certificates'

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#101828] pb-24">
      
      {/* Header Banner */}
      <div className="pb-4 border-b border-[#E4E7EC]">
        <span className="text-[10px] font-mono tracking-widest text-[#475467] uppercase font-semibold">
          STATUTORY COMPLIANCE & FISCAL WITHHOLDINGS // TAX DESK
        </span>
        <h1 className="text-2xl font-serif font-bold tracking-tight text-[#101828] mt-0.5">
          Income Tax & Certificates Enclave
        </h1>
        <p className="text-xs text-[#475467] mt-0.5">
          Configure progressive taxation brackets, simulate withholding deductions, and issue annual tax certificates.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-[#E4E7EC] gap-6 text-xs font-mono">
        <button
          onClick={() => setActiveTab('slabs')}
          className={`pb-2.5 transition-all cursor-pointer ${
            activeTab === 'slabs'
              ? 'border-b-2 border-[#1570EF] font-bold text-[#101828]'
              : 'text-[#475467] hover:text-[#101828]'
          }`}
        >
          PROGRESSIVE SLABS & ESTIMATOR
        </button>
        <button
          onClick={() => setActiveTab('certificates')}
          className={`pb-2.5 transition-all cursor-pointer ${
            activeTab === 'certificates'
              ? 'border-b-2 border-[#1570EF] font-bold text-[#101828]'
              : 'text-[#475467] hover:text-[#101828]'
          }`}
        >
          ANNUAL TAX CERTIFICATES REGISTRY
        </button>
      </div>

      {/* Tab Panels */}
      {activeTab === 'slabs' ? <TaxSlabsDesk /> : <TaxCertificatesDesk />}

    </div>
  );
}