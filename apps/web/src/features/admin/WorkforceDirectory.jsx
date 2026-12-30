import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import EmployeeDocumentsPanel from '../employees/EmployeeDocumentsPanel.jsx';
import { EditPersonWizard, HireEmployeeWizard } from '../employees/hire/index.js';
import ReassignManagerModal from './ReassignManagerModal.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';

export default function WorkforceDirectory() {
  const { isSuperAdmin, user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [employeeSalaryInfo, setEmployeeSalaryInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [salaryLoading, setSalaryLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('ALL');
  const [shiftFilter, setShiftFilter] = useState('ALL');
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [savingEmployee, setSavingEmployee] = useState(false);
  const [editForm, setEditForm] = useState(null);
  const [isHireOpen, setIsHireOpen] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [importFeedback, setImportFeedback] = useState('');
  const [editPersonEmployee, setEditPersonEmployee] = useState(null);
  const [resendingInvite, setResendingInvite] = useState(false);
  const [inviteFeedback, setInviteFeedback] = useState('');
  const [documentsEmployee, setDocumentsEmployee] = useState(null);
  const [reassignModal, setReassignModal] = useState(null);
  const [reassignFeedback, setReassignFeedback] = useState('');
  const [resetting2FA, setResetting2FA] = useState(false);

  const managementRoles = ['COMPANY_ADMIN', 'ADMIN', 'HR', 'HR_MANAGER'];
  const isEmployeeManager = managementRoles.includes(
    String(user?.role || '').toUpperCase()
  );
  const canManage = isSuperAdmin || isEmployeeManager;
  const canReassignManager = ['COMPANY_ADMIN', 'HR'].includes(
    String(user?.role || '').toUpperCase()
  );

  const canEditEmployee = isSuperAdmin || isEmployeeManager;
  // The Company Admin is top-level: a reporting manager is optional for them.
  const isTopLevelAdmin =
    String(selectedEmployee?.userId?.role || selectedEmployee?.role || '').toUpperCase() === 'COMPANY_ADMIN';

  const fetchEmployees = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({ limit: '200' });
      if (departmentFilter !== 'ALL')
        params.set('department', departmentFilter);
      const res = await apiClient.get(`/employees?${params.toString()}`);
      if (!res?.data) throw new Error('Access denied or data unavailable');
      const raw = res.data?.data || res.data || [];
      const list = Array.isArray(raw) ? raw : raw.employees || [];
      setEmployees(list);
    } catch (err) {
      console.error('Workforce records could not be loaded. Refresh the page and try again.', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchDepartments = async () => {
    try {
      const deptRes = await apiClient.get('/departments');
      const deptList = deptRes.data?.data || deptRes.data || [];
      setDepartments(Array.isArray(deptList) ? deptList : []);
    } catch {
      console.warn('Departments could not be loaded. Refresh the page and try again.');
    }
  };

  useEffect(() => {
    const timeout = setTimeout(() => {
      fetchEmployees();
      fetchDepartments();
    }, 0);
    return () => clearTimeout(timeout);
  }, [departmentFilter]);

  // Deep link: /company-admin/employees?employeeId=...
  useEffect(() => {
    const deepId = searchParams.get('employeeId');
    if (!deepId || loading) return;
    const match = employees.find((emp) => String(emp._id) === String(deepId));
    if (match) {
      setEditPersonEmployee(match);
      const next = new URLSearchParams(searchParams);
      next.delete('employeeId');
      setSearchParams(next, { replace: true });
    }
  }, [loading, employees, searchParams, setSearchParams]);

  // 👈 Fetch active salary when an employee profile is opened
  const fetchEmployeeActiveSalary = async (empId) => {
    try {
      setSalaryLoading(true);
      const res = await apiClient.get(
        `/salary-structures/employee/${empId}/active`
      );
      const payload = res.data?.data || res.data || null;
      setEmployeeSalaryInfo(payload);
    } catch {
      setEmployeeSalaryInfo(null);
    } finally {
      setSalaryLoading(false);
    }
  };

  const openEmployee = async (employee) => {
    try {
      setDetailLoading(true);
      setDetailError('');
      setInviteFeedback('');
      setEmployeeSalaryInfo(null);
      const response = await apiClient.get(`/employees/${employee._id}`);
      const payload = response.data?.data || response.data || {};
      const profile = payload.employee || employee;
      setSelectedEmployee({
        ...profile,
        // keep the role from the directory row if the profile has no populated user
        userId: profile.userId?.role ? profile.userId : employee.userId || profile.userId,
        directReports: payload.directReports || [],
      });

      // Fetch active salary data in parallel
      fetchEmployeeActiveSalary(employee._id);

      setEditForm({
        firstName: profile.firstName || '',
        lastName: profile.lastName || '',
        email: profile.email || '',
        phone: profile.phone || '',
        cnic: profile.cnic || '',
        designation: profile.designation || '',
        departmentId:
          profile.departmentId?._id ||
          profile.department?._id ||
          profile.departmentId ||
          '',
        managerId: profile.managerId?._id || profile.managerId || '',
        employmentStatus: profile.employmentStatus || 'ACTIVE',
        excludeFromPayroll: !!profile.excludeFromPayroll,
        allowRemoteAttendance: !!profile.allowRemoteAttendance,
        workMode: profile.workMode || 'ON_SITE',
        remoteAccessUntil: profile.remoteAccessUntil
          ? String(profile.remoteAccessUntil).slice(0, 10)
          : '',
        dateOfJoining: profile.dateOfJoining
          ? String(profile.dateOfJoining).slice(0, 10)
          : '',
      });
    } catch (err) {
      setDetailError(
        err.response?.data?.message || 'Employee profile could not be loaded. Refresh the page and try again.'
      );
    } finally {
      setDetailLoading(false);
    }
  };

  const closeEmployee = () => {
    setSelectedEmployee(null);
    setEditForm(null);
    setEmployeeSalaryInfo(null);
    setDetailError('');
    setInviteFeedback('');
  };

  const handleEmployeeSave = async (event) => {
    event.preventDefault();
    if (!selectedEmployee || !editForm) return;
    const inactiveStatuses = ['TERMINATED', 'RESIGNED', 'INACTIVE'];
    if (
      canReassignManager &&
      inactiveStatuses.includes(editForm.employmentStatus) &&
      !inactiveStatuses.includes(selectedEmployee.employmentStatus) &&
      selectedEmployee.directReports?.length > 0
    ) {
      setReassignModal({ oldManagerId: selectedEmployee._id });
      setDetailError('This manager still has active direct reports. Reassign them before deactivation.');
      return;
    }

    try {
      setSavingEmployee(true);
      setDetailError('');
      // Empty selects mean "none": send null, never "" (a top-level Company
      // Admin has no reporting manager and may have no department).
      const response = await apiClient.put(
        `/employees/${selectedEmployee._id}`,
        {
          ...editForm,
          managerId: editForm.managerId || null,
          department: editForm.departmentId || null,
          departmentId: editForm.departmentId || null,
          allowRemoteAttendance: !!editForm.allowRemoteAttendance,
          workMode: editForm.workMode || 'ON_SITE',
          remoteAccessUntil: editForm.remoteAccessUntil || null,
        }
      );
      const updated = response.data?.data || response.data;
      setInviteFeedback(response.data?.message || 'Employee profile saved.');
      setSelectedEmployee((current) => ({ ...current, ...updated }));
      setEmployees((current) =>
        current.map((employee) =>
          employee._id === selectedEmployee._id
            ? { ...employee, ...updated }
            : employee
        )
      );
    } catch (err) {
      setDetailError(
        err.response?.data?.message || 'Employee profile could not be saved. Check the details and try again.'
      );
    } finally {
      setSavingEmployee(false);
    }
  };

  const handleResendInvite = async () => {
    if (!selectedEmployee?._id) return;
    try {
      setResendingInvite(true);
      setInviteFeedback('');
      setDetailError('');
      const res = await apiClient.post(`/employees/${selectedEmployee._id}/invite/resend`);
      const sent = res.data?.data?.emailSent !== false;
      setInviteFeedback(
        sent
          ? 'Invite email resent.'
          : (res.data?.message || 'Invite renewed, but email could not be sent. Copy the invite link instead.')
      );
    } catch (err) {
      setDetailError(err.response?.data?.message || 'The invite could not be resent. Check the employee email and try again.');
    } finally {
      setResendingInvite(false);
    }
  };

  const handleAdminReset2FA = async () => {
    const loginUserId =
      selectedEmployee?.userId?._id ||
      selectedEmployee?.userId ||
      selectedEmployee?.user?._id;
    if (!loginUserId) {
      setDetailError('This person has no linked login account.');
      return;
    }
    const reason = window.prompt(
      'Reason for resetting two-factor authentication (required for audit log):'
    );
    if (!reason || reason.trim().length < 5) {
      setDetailError('A reset reason of at least 5 characters is required.');
      return;
    }
    try {
      setResetting2FA(true);
      setDetailError('');
      setInviteFeedback('');
      await apiClient.post(`/auth/2fa/admin-reset/${loginUserId}`, {
        reason: reason.trim(),
      });
      setInviteFeedback('2FA reset. The user must enroll again on next login if policy requires it.');
    } catch (err) {
      setDetailError(err.response?.data?.message || 'Two-factor authentication could not be reset. Try again.');
    } finally {
      setResetting2FA(false);
    }
  };

  const shiftLabel = (emp) => {
    const shift = emp.currentShift;
    if (!shift?.name) return 'Shift not assigned';
    const hours = shift.startTime && shift.endTime ? ` · ${shift.startTime}–${shift.endTime}` : '';
    if (shift.isDayOff) {
      return shift.name && shift.name !== 'Day Off' ? `Day off · ${shift.name}` : 'Day off';
    }
    return `${shift.name}${hours}`;
  };

  const shiftOptions = [...new Set(
    employees
      .map((emp) => emp.currentShift?.name)
      .filter(Boolean)
  )].sort((left, right) => left.localeCompare(right));

  const filteredEmployees = employees.filter((emp) => {
    const term = search.toLowerCase();
    const fullName =
      `${emp.firstName || ''} ${emp.lastName || ''}`.toLowerCase();
    const email = (emp.email || '').toLowerCase();
    const designation = (emp.designation || emp.jobTitle || '').toLowerCase();
    const dept = (
      emp.department?.name ||
      emp.departmentId?.name ||
      ''
    ).toLowerCase();
    const shift = `${emp.currentShift?.name || ''} ${shiftLabel(emp)}`.toLowerCase();
    const employeeDepartment =
      emp.department?._id || emp.departmentId?._id || emp.departmentId;
    const matchesSearch = !term
      || fullName.includes(term)
      || email.includes(term)
      || designation.includes(term)
      || dept.includes(term)
      || shift.includes(term);
    const matchesDepartment = departmentFilter === 'ALL' || employeeDepartment === departmentFilter;
    const matchesShift = shiftFilter === 'ALL' || emp.currentShift?.name === shiftFilter;
    return matchesSearch && matchesDepartment && matchesShift;
  });

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#101828] pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E4E7EC] gap-4">
        <div>
          <span className="text-xs font-medium text-[#667085]">
            People
          </span>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-[#101828]">
            Workforce Directory
          </h1>
          <p className="text-xs text-[#475467] mt-0.5">
            Employees, HR and managers.{' '}
            <span className="font-mono font-bold text-[#1570EF]">
              {employees.length}
            </span>{' '}
            people. Company owners stay out of this list.
          </p>
        </div>

        {canManage && (
          <div className="flex flex-wrap gap-2 self-start sm:self-auto">
            {canReassignManager && (
              <button
                onClick={() => setReassignModal({ oldManagerId: '' })}
                className="rounded border border-[#E4E7EC] bg-[#F8FAFC] px-4 py-2 text-xs font-mono font-bold text-[#1570EF] transition-colors hover:bg-[#EFF4FF]"
              >
                REASSIGN MANAGER
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                const response = await apiClient.get('/employees/bulk-import/template', { responseType: 'blob' });
                const url = URL.createObjectURL(response.data);
                const link = document.createElement('a');
                link.href = url;
                link.download = 'employees-template.xlsx';
                link.click();
                URL.revokeObjectURL(url);
              }}
              className="rounded border border-[#E4E7EC] bg-[#F8FAFC] px-4 py-2 text-xs font-mono font-bold text-[#1570EF] transition-colors hover:bg-[#EFF4FF]"
            >
              DOWNLOAD IMPORT TEMPLATE
            </button>
            <label className="rounded border border-[#E4E7EC] bg-white px-4 py-2 text-xs font-mono font-bold text-[#101828] cursor-pointer">
              {importBusy ? 'IMPORTING…' : 'IMPORT EMPLOYEES'}
              <input
                type="file"
                accept=".csv,.xlsx"
                className="hidden"
                disabled={importBusy}
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) return;
                  setImportBusy(true);
                  setImportFeedback('');
                  try {
                    const form = new FormData();
                    form.append('file', file);
                    const response = await apiClient.post('/employees/bulk-import', form);
                    const payload = response.data?.data || {};
                    if (payload.isBackgroundJob && payload.jobId) {
                      setImportFeedback(`Import started for ${payload.totalRows} rows. Refresh in a minute.`);
                    } else {
                      setImportFeedback(response.data?.message || `Imported ${payload.summary?.successfulCount || 0} employees.`);
                      fetchEmployees();
                    }
                  } catch (importError) {
                    setImportFeedback(importError.response?.data?.message || 'Employees could not be imported. Check the file columns and try again.');
                  } finally {
                    setImportBusy(false);
                  }
                }}
              />
            </label>
            <button
              onClick={() => setIsHireOpen(true)}
              className="rounded bg-[#1570EF] px-4 py-2 text-xs font-mono font-bold text-white transition-colors hover:bg-[#175CD3]"
            >
              + HIRE EMPLOYEE
            </button>
          </div>
        )}
      </div>

      {importFeedback && (
        <div className="rounded border border-[#EFF4FF] bg-[#EFF4FF] p-3 text-xs font-mono text-[#1570EF]">
          {importFeedback}
        </div>
      )}

      {reassignFeedback && (
        <div className="rounded border border-[#EFF4FF] bg-[#EFF4FF] p-3 text-xs font-mono text-[#1570EF]">
          {reassignFeedback}
        </div>
      )}

      {/* Filter Ribbon */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg p-3 flex items-center justify-between gap-4 shadow-2xs">
        <div className="flex-1 max-w-md">
          <input
            type="text"
            placeholder="Search by name, email, designation, or shift..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full px-3 py-1.5 border border-[#E4E7EC] rounded text-xs focus:outline-none focus:border-[#1570EF] bg-[#F8FAFC]/50 font-sans"
          />
        </div>
        <SearchableSelect
          value={departmentFilter}
          onChange={(event) => setDepartmentFilter(event.target.value)}
          className="min-w-44 px-3 py-1.5 border border-[#E4E7EC] rounded text-xs bg-white text-[#101828] focus:outline-none focus:border-[#1570EF]"
          aria-label="Filter employees by department"
        >
          <option value="ALL">All departments</option>
          {departments.map((department) => (
            <option
              key={department._id || department.id}
              value={department._id || department.id}
            >
              {department.name}
            </option>
          ))}
        </SearchableSelect>
        <SearchableSelect
          value={shiftFilter}
          onChange={(event) => setShiftFilter(event.target.value)}
          className="min-w-44 px-3 py-1.5 border border-[#E4E7EC] rounded text-xs bg-white text-[#101828] focus:outline-none focus:border-[#1570EF]"
          aria-label="Filter employees by shift"
        >
          <option value="ALL">All shifts</option>
          {shiftOptions.map((shiftName) => (
            <option key={shiftName} value={shiftName}>
              {shiftName}
            </option>
          ))}
        </SearchableSelect>
        <span className="text-[11px] font-mono text-[#475467]">
          Showing {filteredEmployees.length} of {employees.length}
        </span>
      </div>

      {/* Directory Table */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-x-auto shadow-2xs">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#E4E7EC] bg-[#F8FAFC] text-[10px] font-mono uppercase tracking-wider text-[#475467]">
              <th className="py-3 px-4">Staff Member</th>
              <th className="py-3 px-4">Designation / Role</th>
              <th className="py-3 px-4">Department</th>
              <th className="py-3 px-4">Today's shift</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2F4F7] text-xs">
            {loading ? (
              <tr>
                <td
                  colSpan={6}
                  className="py-8 text-center font-mono text-xs text-[#475467]"
                >
                  Querying workforce directory...
                </td>
              </tr>
            ) : filteredEmployees.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="py-8 text-center font-mono text-xs text-[#475467]"
                >
                  No workforce records found.
                </td>
              </tr>
            ) : (
              filteredEmployees.map((emp) => (
                <tr
                  key={emp._id}
                  className="hover:bg-[#F8FAFC]/60 transition-colors cursor-pointer"
                  onClick={() => openEmployee(emp)}
                >
                  <td className="py-3.5 px-4">
                    <div className="font-bold text-[#101828]">
                      {emp.firstName} {emp.lastName}
                    </div>
                    <div className="text-[10px] font-mono text-[#475467]">
                      {emp.email}
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="font-medium text-[#101828]">
                      {emp.designation || emp.jobTitle || 'Operational Staff'}
                    </span>
                    <span className="block text-[9px] font-mono text-[#1570EF]">
                      Role: {emp.userId?.role || emp.role || 'EMPLOYEE'}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-[#475467]">
                    {emp.department?.name ||
                      emp.departmentId?.name ||
                      'General Operations'}
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="font-medium text-[#101828]">{emp.currentShift?.name || 'Shift not assigned'}</span>
                    <span className="block text-[10px] font-mono text-[#475467]">
                      {emp.currentShift?.isDayOff
                        ? 'Day off today'
                        : (emp.currentShift?.startTime && emp.currentShift?.endTime
                          ? `${emp.currentShift.startTime}–${emp.currentShift.endTime}`
                          : 'Hours not set')}
                    </span>
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="inline-block px-2 py-0.5 text-[9px] font-mono rounded font-bold bg-[#EFF4FF] text-[#1570EF] border border-[#EFF4FF]">
                      {emp.employmentStatus || 'ACTIVE'}
                    </span>
                    {(emp.allowRemoteAttendance
                      || (emp.remoteAccessUntil && new Date(emp.remoteAccessUntil) >= new Date(new Date().toDateString()))
                      || emp.workMode === 'REMOTE'
                      || emp.workMode === 'HYBRID') && (
                      <span
                        className="ml-1 inline-block px-2 py-0.5 text-[9px] font-mono rounded font-bold bg-[#E8F5E9] text-[#0F766E] border border-[#A7F3D0]"
                        title="Authorized to punch outside office geofence"
                      >
                        REMOTE / WFH
                      </span>
                    )}
                    {emp.userId?.status === 'invited' && (
                      <span className="ml-1 inline-block px-2 py-0.5 text-[9px] font-mono rounded font-bold bg-amber-50 text-amber-800 border border-amber-200" title="Invite email sent; waiting for them to activate">
                        INVITE PENDING
                      </span>
                    )}
                    {emp.userId?.status === 'active' && emp.isProfileComplete === false && (
                      <span className="ml-1 inline-block px-2 py-0.5 text-[9px] font-mono rounded font-bold bg-amber-50 text-amber-800 border border-amber-200" title="Signed in but has not completed their profile yet">
                        PROFILE PENDING
                      </span>
                    )}
                    {emp.userId?.status === 'disabled' && (
                      <span className="ml-1 inline-block px-2 py-0.5 text-[9px] font-mono rounded font-bold bg-red-50 text-red-700 border border-red-200" title="Login disabled">
                        LOGIN OFF
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-right space-x-2">
                    <button
                      onClick={(event) => {
                        event.stopPropagation();
                        openEmployee(emp);
                      }}
                      className="px-2.5 py-1 bg-[#101828] hover:bg-[#101828] text-white text-[10px] font-mono font-bold rounded cursor-pointer transition-colors"
                    >
                      VIEW PROFILE
                    </button>
                    <button
                      onClick={(event) => {
                        event.stopPropagation();
                        setDocumentsEmployee(emp);
                      }}
                      className="px-2.5 py-1 bg-[#F8FAFC] hover:bg-[#EFF4FF] border border-[#E4E7EC] text-[#1570EF] text-[10px] font-mono font-bold rounded cursor-pointer transition-colors"
                      title="Manage employee documents"
                    >
                      DOCUMENTS
                    </button>
                    <button
                      onClick={() =>
                        navigate('/company-admin/roles-capabilities')
                      }
                      className="px-2.5 py-1 bg-[#F8FAFC] hover:bg-[#EFF4FF] border border-[#E4E7EC] text-[#1570EF] text-[10px] font-mono font-bold rounded cursor-pointer transition-colors"
                      title="Delegate custom powers"
                    >
                      DELEGATE POWERS &rarr;
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <HireEmployeeWizard
        isOpen={isHireOpen}
        onClose={() => setIsHireOpen(false)}
        onSuccess={() => {
          fetchEmployees();
          fetchDepartments();
        }}
      />

      <EditPersonWizard
        isOpen={Boolean(editPersonEmployee)}
        employee={editPersonEmployee}
        onClose={() => setEditPersonEmployee(null)}
        onSuccess={(updated) => {
          fetchEmployees();
          if (updated?._id && selectedEmployee?._id === updated._id) {
            openEmployee(updated);
          }
        }}
      />

      {selectedEmployee && editForm && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-[#E4E7EC] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E4E7EC] bg-[#F8FAFC] px-6 py-4">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#475467]">
                  Employee Profile // {selectedEmployee.employeeId || 'PROFILE'}
                </span>
                <h2 className="mt-1 text-xl font-serif font-bold text-[#101828]">
                  {selectedEmployee.firstName} {selectedEmployee.lastName}
                </h2>
                <p className="mt-1 text-[11px] font-mono text-[#475467]">
                  Today's shift: {shiftLabel(selectedEmployee)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {canEditEmployee && (
                  <button
                    type="button"
                    onClick={() => setEditPersonEmployee(selectedEmployee)}
                    className="rounded bg-[#1570EF] px-3 py-1.5 text-[10px] font-mono font-bold text-white hover:bg-[#175CD3]"
                  >
                    EDIT PERSON
                  </button>
                )}
                {canManage && selectedEmployee.userId?.status === 'invited' && (
                  <button
                    type="button"
                    disabled={resendingInvite}
                    onClick={handleResendInvite}
                    className="rounded border border-amber-200 bg-amber-50 px-3 py-1.5 text-[10px] font-mono font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                  >
                    {resendingInvite ? 'SENDING…' : 'RESEND INVITE'}
                  </button>
                )}
                {canManage && (selectedEmployee.userId?._id || selectedEmployee.userId) && (
                  <button
                    type="button"
                    disabled={resetting2FA}
                    onClick={() => { void handleAdminReset2FA(); }}
                    className="rounded border border-[#E4E7EC] bg-white px-3 py-1.5 text-[10px] font-mono font-bold text-[#101828] hover:bg-[#F8FAFC] disabled:opacity-50"
                  >
                    {resetting2FA ? 'RESETTING…' : 'RESET 2FA'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeEmployee}
                  className="p-1 text-xl text-[#475467] hover:text-[#101828]"
                >
                  &times;
                </button>
              </div>
            </div>

            {detailLoading ? (
              <div className="p-10 text-center text-xs font-mono text-[#475467]">
                Loading employee profile...
              </div>
            ) : (
              <form onSubmit={handleEmployeeSave} className="space-y-5 p-6">
                {detailError && (
                  <div className="rounded border border-[#F7D4D6] bg-[#F7D4D6] p-3 text-xs text-[#EE0000]">
                    {detailError}
                  </div>
                )}
                {inviteFeedback && (
                  <div className="rounded border border-[#EFF4FF] bg-[#EFF4FF] p-3 text-xs font-mono text-[#1570EF]">
                    {inviteFeedback}
                  </div>
                )}

                {/* 👈 Active Salary Section Inside Employee Profile Modal */}
                <div className="rounded-lg border border-[#EFF4FF] bg-[#EFF4FF] p-4 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-mono font-bold text-[#1570EF] uppercase tracking-wider block">
                      CURRENT ACTIVE SALARY & STRUCTURE
                    </span>
                    {salaryLoading ? (
                      <span className="text-xs font-mono text-[#475467] mt-1 block">
                        Loading salary info...
                      </span>
                    ) : employeeSalaryInfo ? (
                      <div className="mt-1 text-xs text-[#101828]">
                        <span className="font-bold font-mono text-sm text-[#1570EF]">
                          Basic Pay: {employeeSalaryInfo.currency || 'PKR'}{' '}
                          {employeeSalaryInfo.basicPay?.$numberDecimal ||
                            employeeSalaryInfo.basicPay ||
                            '—'}
                        </span>
                        <div className="text-[11px] text-[#475467] mt-0.5">
                          Allowances:{' '}
                          {(employeeSalaryInfo.allowances || [])
                            .map(
                              (a) =>
                                `${a.name}: ${a.amount?.$numberDecimal || a.amount}`
                            )
                            .join(', ') || 'None'}
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs text-[#475467] mt-1 block">
                        No active salary structure assigned yet.
                      </span>
                    )}
                  </div>
                  {canManage && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      closeEmployee();

                      
                      navigate('/company-admin/salary-structures');
                    }}
                    className="px-3 py-1.5 bg-[#1570EF] hover:bg-[#175CD3] text-white text-[10px] font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs"
                  >
                    MANAGE SALARY &rarr;
                  </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_280px]">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {[
                      ['firstName', 'First name'],
                      ['lastName', 'Last name'],
                      ['email', 'Corporate email'],
                      ['cnic', 'CNIC'],
                      ['phone', 'Phone'],
                      ['designation', 'Designation'],
                      ['dateOfJoining', 'Date of joining'],
                    ].map(([field, label]) => (
                      <label
                        key={field}
                        className="text-[10px] font-mono font-bold uppercase text-[#475467]"
                      >
                        {label}
                        <input
                          type={
                            field === 'dateOfJoining'
                              ? 'date'
                              : field === 'email'
                                ? 'email'
                                : 'text'
                          }
                          value={editForm[field] || ''}
                          disabled={!canEditEmployee}
                          onChange={(event) =>
                            setEditForm((current) => ({
                              ...current,
                              [field]: event.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded border border-[#E4E7EC] bg-white px-3 py-2 text-xs font-sans normal-case text-[#101828] outline-none focus:border-[#1570EF] disabled:bg-[#F2F4F7] disabled:text-[#475467]"
                        />
                      </label>
                    ))}
                    {canEditEmployee ? (
                      <p className="sm:col-span-2 text-[10px] font-sans normal-case text-[#475467]">
                        If the invite went to the wrong email, correct it here and save. A pending invite is sent again to the new address. After they have signed in, they use the corrected email.
                      </p>
                    ) : null}
                    <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
                      Department
                      <SearchableSelect
                        value={editForm.departmentId}
                        disabled={!canEditEmployee}
                        onChange={(event) =>
                          setEditForm((current) => ({
                            ...current,
                            departmentId: event.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded border border-[#E4E7EC] bg-white px-3 py-2 text-xs font-sans normal-case text-[#101828] outline-none focus:border-[#1570EF] disabled:bg-[#F2F4F7] disabled:text-[#475467]"
                      >
                        <option value="">Unassigned</option>
                        {departments.map((department) => (
                          <option
                            key={department._id || department.id}
                            value={department._id || department.id}
                          >
                            {department.name}
                          </option>
                        ))}
                      </SearchableSelect>
                    </label>
                    <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
                      {isTopLevelAdmin ? 'Reporting manager (optional)' : 'Manager'}
                      <SearchableSelect
                        value={editForm.managerId}
                        disabled={!canEditEmployee}
                        onChange={(event) =>
                          setEditForm((current) => ({
                            ...current,
                            managerId: event.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded border border-[#E4E7EC] bg-white px-3 py-2 text-xs font-sans normal-case text-[#101828] outline-none focus:border-[#1570EF] disabled:bg-[#F2F4F7] disabled:text-[#475467]"
                      >
                        <option value="">
                          {isTopLevelAdmin ? 'None (Top-Level Company Admin)' : 'No manager'}
                        </option>
                        {employees
                          .filter(
                            (employee) => employee._id !== selectedEmployee._id
                          )
                          .map((employee) => (
                            <option key={employee._id} value={employee._id}>
                              {employee.firstName} {employee.lastName}
                              {employee.designation
                                ? ` (${employee.designation})`
                                : ''}
                            </option>
                          ))}
                      </SearchableSelect>
                    </label>
                    <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
                      Employment status
                      <SearchableSelect
                        value={editForm.employmentStatus}
                        disabled={!canEditEmployee}
                        onChange={(event) =>
                          setEditForm((current) => ({
                            ...current,
                            employmentStatus: event.target.value,
                          }))
                        }
                        className="mt-1 w-full rounded border border-[#E4E7EC] bg-white px-3 py-2 text-xs font-sans normal-case text-[#101828] outline-none focus:border-[#1570EF] disabled:bg-[#F2F4F7] disabled:text-[#475467]"
                      >
                        {[
                          'ACTIVE',
                          'PROBATION',
                          'ON_LEAVE',
                          'RESIGNED',
                          'TERMINATED',
                        ].map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </SearchableSelect>
                    </label>
                    <label className="flex items-start gap-2 rounded border border-[#E4E7EC] bg-white p-3 text-xs text-[#101828]">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={!!editForm.excludeFromPayroll}
                        disabled={!canEditEmployee}
                        onChange={(event) =>
                          setEditForm((current) => ({
                            ...current,
                            excludeFromPayroll: event.target.checked,
                          }))
                        }
                      />
                      <span>
                        <span className="block font-semibold">Exclude from payroll</span>
                        <span className="block text-[11px] text-[#475467]">
                          No payslip is generated and a missing salary will not block payroll (e.g. owner or external contractor). Attendance and leave still work.
                        </span>
                      </span>
                    </label>
                    <div className="rounded border border-[#EFF4FF] bg-[#F8FBFF] p-3 space-y-3">
                      <p className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#1570EF]">
                        Remote / Work From Anywhere
                      </p>
                      <label className="flex items-start gap-2 text-xs text-[#101828]">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={!!editForm.allowRemoteAttendance}
                          disabled={!canEditEmployee}
                          onChange={(event) =>
                            setEditForm((current) => ({
                              ...current,
                              allowRemoteAttendance: event.target.checked,
                            }))
                          }
                        />
                        <span>
                          <span className="block font-semibold">Allow remote attendance</span>
                          <span className="block text-[11px] text-[#475467]">
                            Permanent geofence bypass — employee can punch from any location.
                          </span>
                        </span>
                      </label>
                      <label className="block text-[10px] font-mono font-bold uppercase text-[#475467]">
                        Work mode
                        <SearchableSelect
                          value={editForm.workMode || 'ON_SITE'}
                          disabled={!canEditEmployee}
                          onChange={(event) =>
                            setEditForm((current) => ({
                              ...current,
                              workMode: event.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded border border-[#E4E7EC] bg-white px-3 py-2 text-xs font-sans normal-case text-[#101828] outline-none focus:border-[#1570EF] disabled:bg-[#F2F4F7]"
                        >
                          <option value="ON_SITE">On-Site</option>
                          <option value="HYBRID">Hybrid</option>
                          <option value="REMOTE">Remote</option>
                        </SearchableSelect>
                      </label>
                      <label className="block text-[10px] font-mono font-bold uppercase text-[#475467]">
                        Allow remote until (optional)
                        <input
                          type="date"
                          value={editForm.remoteAccessUntil || ''}
                          disabled={!canEditEmployee}
                          onChange={(event) =>
                            setEditForm((current) => ({
                              ...current,
                              remoteAccessUntil: event.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded border border-[#E4E7EC] bg-white px-3 py-2 text-xs font-sans normal-case text-[#101828] outline-none focus:border-[#1570EF] disabled:bg-[#F2F4F7]"
                        />
                        <span className="mt-1 block text-[11px] font-sans normal-case font-normal text-[#475467]">
                          Temporary WFH/field access. Leave blank for none. Permanent toggle above still applies after this date.
                        </span>
                      </label>
                    </div>
                    {canReassignManager &&
                      !isTopLevelAdmin &&
                      !['RESIGNED', 'TERMINATED'].includes(selectedEmployee.employmentStatus) && (
                        <button
                          type="button"
                          onClick={() => navigate(`/company-admin/offboarding?employeeId=${selectedEmployee._id}`)}
                          className="w-full rounded border border-[#F7D4D6] bg-white px-3 py-2 text-left text-xs font-semibold text-[#EE0000] hover:bg-[#FDF2F3]"
                        >
                          Initiate exit / offboarding →
                          <span className="block text-[11px] font-normal text-[#475467]">
                            Start a resignation or termination with clearance and a Full & Final payslip.
                          </span>
                        </button>
                      )}
                  </div>
                  <aside className="rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-4">
                    <h3 className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">
                      Org relationship
                    </h3>
                    <p className="mt-3 text-xs text-[#475467]">Manager</p>
                    <p className="font-bold text-[#101828]">
                      {selectedEmployee.managerId
                        ? `${selectedEmployee.managerId.firstName || ''} ${selectedEmployee.managerId.lastName || ''}`
                        : 'No manager assigned'}
                    </p>
                    <p className="mt-4 text-xs text-[#475467]">
                      Direct reports
                    </p>
                    <p className="font-mono text-2xl font-bold text-[#1570EF]">
                      {selectedEmployee.directReports.length}
                    </p>
                    <div className="mt-3 space-y-1 text-xs text-[#475467]">
                      {selectedEmployee.directReports
                        .slice(0, 5)
                        .map((report) => (
                          <p key={report._id}>
                            {report.firstName} {report.lastName}
                          </p>
                        ))}
                    </div>
                  </aside>
                </div>
                <div className="flex justify-end gap-2 border-t border-[#E4E7EC] pt-4">
                  <button
                    type="button"
                    onClick={closeEmployee}
                    className="rounded border border-[#E4E7EC] bg-white px-4 py-2 text-xs font-mono font-bold text-[#101828]"
                  >
                    CLOSE
                  </button>
                  {canEditEmployee && (
                    <button
                      type="submit"
                      disabled={savingEmployee}
                      className="rounded bg-[#1570EF] px-4 py-2 text-xs font-mono font-bold text-white disabled:opacity-50"
                    >
                      {savingEmployee ? 'SAVING...' : 'SAVE PROFILE'}
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {documentsEmployee && (
        <EmployeeDocumentsPanel
          employee={documentsEmployee}
          onClose={() => setDocumentsEmployee(null)}
        />
      )}

      {reassignModal && (
        <ReassignManagerModal
          employees={employees}
          initialOldManagerId={reassignModal.oldManagerId}
          onClose={() => setReassignModal(null)}
          onComplete={async (message) => {
            setReassignModal(null);
            setReassignFeedback(message);
            await fetchEmployees();
            if (selectedEmployee) {
              const refreshed = employees.find((employee) => employee._id === selectedEmployee._id);
              if (refreshed) await openEmployee(refreshed);
            }
          }}
        />
      )}
    </div>
  );
}
