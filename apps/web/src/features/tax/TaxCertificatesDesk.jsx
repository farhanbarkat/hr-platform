import React, { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';

export default function TaxCertificatesDesk() {
  const { user } = useAuth();

  const [certificates, setCertificates] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState('');
  const [selectedTaxYear, setSelectedTaxYear] = useState('2026-2027');
  const [feedback, setFeedback] = useState(null);

  // 1. Fetch Existing Certificates
  const fetchCertificates = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiClient.get('/tax-certificates');
      setCertificates(res.data?.data || []);
    } catch (err) {
      console.warn('Certificates could not be loaded. Refresh the page and try again.', err);
    } finally {
      setLoading(false);
    }
  }, []);

  // 2. Fetch Employees for Generation Modal
  const fetchEmployees = useCallback(async () => {
    try {
      const res = await apiClient.get('/employees').catch(() => ({ data: { data: [] } }));
      const list = res.data?.data?.employees || res.data?.data || [];
      setEmployees(Array.isArray(list) ? list : []);
    } catch (err) {
      console.warn('Employees fetch error:', err);
    }
  }, []);

  useEffect(() => {
    fetchCertificates();
    fetchEmployees();
  }, [fetchCertificates, fetchEmployees]);

  // 3. Request Certificate Generation (BullMQ Queue)
  const handleRequestCertificate = async (e) => {
    e.preventDefault();
    try {
      setGenerating(true);
      setFeedback(null);

      await apiClient.post('/tax-certificates/generate', {
        employeeId: selectedEmployee || undefined,
        taxYear: selectedTaxYear,
      });

      setFeedback({
        text: 'Tax certificate generation queued in background. It will be ready shortly.',
        ok: true,
      });

      fetchCertificates();
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'The tax certificate could not be generated. Try again in a moment.',
        ok: false,
      });
    } finally {
      setGenerating(false);
    }
  };

  // 4. Download Certificate
  const handleDownload = async (certId) => {
    try {
      const res = await apiClient.get(`/tax-certificates/${certId}/download`, { responseType: 'blob' });
      const blob = res.data instanceof Blob ? res.data : new Blob([res.data], { type: 'application/pdf' });
      if (blob.type && blob.type.includes('application/json')) {
        const text = await blob.text();
        const parsed = JSON.parse(text);
        throw new Error(parsed.message || 'Certificate file is not ready yet.');
      }
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank');
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'Certificate file is still processing.',
        ok: false,
      });
    }
  };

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

      {/* Generation Bar */}
      <div className="bg-white p-4 rounded-lg border border-[#E4E7EC] shadow-2xs">
        <h3 className="text-sm font-bold text-[#101828]">Generate Statutory Annual Tax Certificate</h3>
        <p className="text-xs text-[#475467] mt-0.5">
          Dispatches asynchronous PDF compiler aggregating monthly payslips, taxable income, and withholdings.
        </p>

        <form onSubmit={handleRequestCertificate} className="flex flex-wrap items-center gap-3 mt-4 text-xs font-mono">
          <SearchableSelect
            value={selectedEmployee}
            onChange={(e) => setSelectedEmployee(e.target.value)}
            className="p-2 border border-[#E4E7EC] rounded outline-none bg-white text-[#101828] min-w-[200px]"
          >
            <option value="">Current User / Self</option>
            {employees.map((emp) => (
              <option key={emp._id} value={emp._id}>
                {emp.firstName} {emp.lastName || ''} ({emp.employeeCode || 'EMP'})
              </option>
            ))}
          </SearchableSelect>

          <SearchableSelect
            value={selectedTaxYear}
            onChange={(e) => setSelectedTaxYear(e.target.value)}
            className="p-2 border border-[#E4E7EC] rounded outline-none bg-white text-[#101828]"
          >
            <option value="2025-2026">Tax Year 2025-2026</option>
            <option value="2026-2027">Tax Year 2026-2027</option>
            <option value="2027-2028">Tax Year 2027-2028</option>
          </SearchableSelect>

          <button
            type="submit"
            disabled={generating}
            className="px-4 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white font-bold rounded cursor-pointer transition-colors shadow-2xs disabled:opacity-50"
          >
            {generating ? 'Queueing Worker...' : '⚡ Generate Certificate'}
          </button>
        </form>
      </div>

      {/* Certificates Archive Table */}
      <div className="bg-white rounded-lg border border-[#E4E7EC] shadow-2xs overflow-hidden">
        <div className="p-4 border-b border-[#E4E7EC] bg-[#F8FAFC]">
          <span className="text-[9.5px] font-mono uppercase text-[#475467] font-bold">
            CERTIFICATE REGISTRY & ATTESTATIONS
          </span>
          <h3 className="text-sm font-bold text-[#101828] mt-0.5">Compiled Annual Certificates</h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-[#F8FAFC] border-b border-[#E4E7EC] text-[10px] text-[#475467] uppercase">
              <tr>
                <th className="py-2.5 px-4">Employee</th>
                <th className="py-2.5 px-3">Tax Year</th>
                <th className="py-2.5 px-3">Certificate Number</th>
                <th className="py-2.5 px-3">Tax Deducted</th>
                <th className="py-2.5 px-3">Job Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F4F7]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#475467]">
                    Loading certificate queue...
                  </td>
                </tr>
              ) : certificates.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[#475467]">
                    No tax certificates compiled yet.
                  </td>
                </tr>
              ) : (
                certificates.map((cert) => {
                  const emp = cert.employeeId || {};
                  const taxPaid = parseFloat(cert.totalTaxPaid?.toString() || 0);

                  return (
                    <tr key={cert._id} className="hover:bg-[#F8FAFC]/60 transition-colors">
                      <td className="py-3 px-4 font-sans font-bold text-[#101828]">
                        {emp.firstName ? `${emp.firstName} ${emp.lastName || ''}` : 'Employee'}
                      </td>
                      <td className="py-3 px-3 text-[#475467]">{cert.taxYear}</td>
                      <td className="py-3 px-3 font-semibold text-[#1570EF]">
                        {cert.certificateNumber || 'Processing...'}
                      </td>
                      <td className="py-3 px-3 font-bold text-[#101828]">
                        {taxPaid.toLocaleString()} PKR
                      </td>
                      <td className="py-3 px-3">
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded border ${
                          cert.status === 'COMPLETED'
                            ? 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]'
                            : cert.status === 'FAILED'
                            ? 'bg-[#F7D4D6] text-[#EE0000] border-[#F7D4D6]'
                            : 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]'
                        }`}>
                          {cert.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {cert.status === 'COMPLETED' ? (
                          <button
                            onClick={() => handleDownload(cert._id)}
                            className="px-2.5 py-1 bg-white hover:bg-[#F8FAFC] border border-[#E4E7EC] text-[#101828] rounded text-[10px] font-bold cursor-pointer"
                          >
                            PDF ↓
                          </button>
                        ) : (
                          <span className="text-[10px] text-[#475467]">Queued</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}