import React, { useState, useEffect } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import {
  belongsToDepartment,
  departmentNameOf,
  fetchSquadDirectory,
} from './squadPeople.js';

export default function CreateTeamModal({ isOpen, onClose, onTeamCreated }) {
  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [formData, setFormData] = useState({
    name: '',
    departmentId: '',
    managerId: '',
    members: [],
  });
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    const fetchPrerequisites = async () => {
      try {
        setFetching(true);
        setError(null);

        const [directory, deptRes] = await Promise.all([
          fetchSquadDirectory(apiClient),
          apiClient.get('/departments').catch(() => ({ data: { data: [] } })),
        ]);

        if (isMounted) {
          const rawDepts = deptRes.data?.data?.departments || deptRes.data?.data || [];
          setEmployees(directory);
          setDepartments(Array.isArray(rawDepts) ? rawDepts : []);
        }
      } catch (err) {
        if (isMounted) {
          setError(err.response?.data?.message || 'The employee directory could not be loaded. Refresh the page and try again.');
        }
      } finally {
        if (isMounted) setFetching(false);
      }
    };

    fetchPrerequisites();
    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const visibleEmployees = employees.filter((employee) => belongsToDepartment(employee, formData.departmentId));
  const selectedDepartment = departments.find((department) => String(department._id) === String(formData.departmentId));

  const handleDepartmentChange = (departmentId) => {
    setFormData((prev) => {
      const nextEmployees = employees.filter((employee) => belongsToDepartment(employee, departmentId));
      const allowed = new Set(nextEmployees.map((employee) => String(employee._id)));
      return {
        ...prev,
        departmentId,
        managerId: allowed.has(String(prev.managerId)) ? prev.managerId : '',
        members: prev.members.filter((id) => allowed.has(String(id))),
      };
    });
  };

  const handleMemberToggle = (empId) => {
    setFormData((prev) => {
      const exists = prev.members.includes(empId);
      return {
        ...prev,
        members: exists
          ? prev.members.filter((id) => id !== empId)
          : [...prev.members, empId],
      };
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.managerId) {
      setError('Team name and Squad Lead / Manager are required.');
      return;
    }

    try {
      setLoading(true);
      setError(null);

      await apiClient.post('/teams', {
        name: formData.name.trim(),
        department: selectedDepartment?.name || 'General',
        managerId: formData.managerId,
        members: formData.members,
      });

      setFormData({
        name: '',
        departmentId: '',
        managerId: '',
        members: [],
      });

      if (onTeamCreated) onTeamCreated();
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'The team could not be created. Check the manager and members, then try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 select-none font-sans">
      <div className="bg-white border border-[#E4E7EC] rounded-lg shadow-xl w-full max-w-lg p-6 max-h-[90vh] flex flex-col">
        <div className="flex justify-between items-start pb-3 border-b border-[#E4E7EC]">
          <div>
            <span className="text-[9px] font-mono tracking-widest text-[#475467] uppercase font-bold">
              ORCHESTRATION // WORKFORCE
            </span>
            <h3 className="text-base font-serif font-bold text-[#101828]">
              Form New Team / Squad
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-[#475467] hover:text-[#101828] text-xl font-bold cursor-pointer"
          >
            &times;
          </button>
        </div>

        {error && (
          <div className="p-2.5 mt-3 bg-[#F7D4D6] border border-[#F7D4D6] text-[#EE0000] rounded text-xs font-mono">
            {error}
          </div>
        )}

        {fetching ? (
          <div className="py-12 text-center text-xs font-mono text-[#475467]">
            Loading directory workforce and departments...
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 mt-4 text-xs flex-1 overflow-y-auto pr-1">
            <div>
              <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
                Squad / Team Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Frontend Platform Squad"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full p-2 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
                  Department
                </label>
                <SearchableSelect
                  value={formData.departmentId}
                  onChange={(e) => handleDepartmentChange(e.target.value)}
                  className="w-full p-2 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF] bg-white"
                >
                  <option value="">All departments</option>
                  {departments.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.name}
                    </option>
                  ))}
                </SearchableSelect>
              </div>

              <div>
                <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
                  Squad Lead / Manager *
                </label>
                <SearchableSelect
                  value={formData.managerId}
                  onChange={(e) => setFormData({ ...formData, managerId: e.target.value })}
                  required
                  className="w-full p-2 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF] bg-white"
                >
                  <option value="">Assign Lead</option>
                  {visibleEmployees.map((emp) => (
                    <option key={emp._id} value={emp._id}>
                      {emp.firstName} {emp.lastName || ''} ({emp.designation || 'Staff'})
                    </option>
                  ))}
                </SearchableSelect>
              </div>
            </div>

            <div>
              <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
                Assign Members ({formData.members.length} selected)
              </label>
              <div className="border border-[#E4E7EC] rounded p-2 max-h-40 overflow-y-auto space-y-1.5 bg-[#F8FAFC]/50">
                {visibleEmployees.length === 0 ? (
                  <p className="text-[11px] text-[#475467] py-2 text-center">
                    {formData.departmentId
                      ? 'No active employees are in this department.'
                      : 'No active employees available in directory.'}
                  </p>
                ) : (
                  visibleEmployees
                    .filter((emp) => emp._id !== formData.managerId)
                    .map((emp) => {
                      const checked = formData.members.includes(emp._id);
                      return (
                        <label
                          key={emp._id}
                          className="flex items-center gap-2 p-1.5 rounded hover:bg-white cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleMemberToggle(emp._id)}
                            className="accent-[#1570EF]"
                          />
                          <span className="text-xs text-[#101828]">
                            {emp.firstName} {emp.lastName || ''}{' '}
                            <span className="text-[#475467] text-[10px] font-mono">
                              ({emp.designation || 'Member'}{departmentNameOf(emp) ? ` · ${departmentNameOf(emp)}` : ''})
                            </span>
                          </span>
                        </label>
                      );
                    })
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[#E4E7EC]">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 border border-[#E4E7EC] rounded text-[#475467] hover:bg-[#F8FAFC] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="px-4 py-1.5 bg-[#1570EF] hover:bg-[#175CD3] text-white font-mono font-bold rounded cursor-pointer transition-colors disabled:opacity-50"
              >
                {loading ? 'Creating...' : '+ Form Squad'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
