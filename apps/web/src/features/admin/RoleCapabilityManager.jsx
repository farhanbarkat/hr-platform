import { useState, useEffect, useMemo } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { PERMISSIONS } from '../../config/permissions.js';
import { useAuth } from '../../context/AuthContext.jsx'; // ✅ Imported useAuth to access refreshUser
import SearchableSelect from '../../components/SearchableSelect.jsx';

const BASE_ROLE_PERMISSIONS = {
  SUPER_ADMIN: ['*'],
  COMPANY_ADMIN: ['*'],
  HR: [
    'attendance.read',
    'leave.read',
    'leave.approve_hr',
    'payroll.read',
    'payroll.create',
    'payroll.run',
    'payroll.view_payslips',
    'employee.read',
    'employee.create',
    'employee.update',
    'company.read',
  ],
  MANAGER: [
    'attendance.view_team',
    'leave.view_team',
    'leave.approve_manager',
    'employee.read',
    'company.read',
  ],
  EMPLOYEE: [
    'attendance.record',
  ],
};

const PERMISSION_CATALOG = [
  {
    category: 'Attendance & Floor Supervision',
    permissions: [
      { key: PERMISSIONS.ATTENDANCE?.READ || 'attendance.read', label: 'View Company Attendance Ledger' },
      { key: PERMISSIONS.ATTENDANCE?.VIEW_TEAM || 'attendance.view_team', label: 'Shift Incharge Live Floor Telemetry' },
      { key: PERMISSIONS.ATTENDANCE.CHECK_IN, label: 'Self Punch-in Capability' },
      { key: PERMISSIONS.ATTENDANCE.CHECK_OUT, label: 'Self Punch-out Capability' },
      { key: PERMISSIONS.ATTENDANCE?.UPDATE || 'attendance.update', label: 'Manual Punch Correction & Override' },
      { key: PERMISSIONS.ATTENDANCE?.MARK_FOR_OTHERS || 'attendance.mark_for_others', label: 'Mark Attendance For Other Employees' },
      { key: PERMISSIONS.ATTENDANCE?.MANAGE_BIOMETRIC || 'attendance.manage_biometric', label: 'Manage Fingerprint Readers & Gate Devices' },
    ],
  },
  {
    category: 'Leave Governance & Approvals',
    permissions: [
      { key: PERMISSIONS.LEAVE?.READ || 'leave.read', label: 'Audit Company-wide Leave Ledger' },
      { key: PERMISSIONS.LEAVE?.VIEW_TEAM || 'leave.view_team', label: 'View Direct Team Submissions' },
      { key: PERMISSIONS.LEAVE?.APPROVE_MANAGER || 'leave.approve_manager', label: 'Stage 1: Line Manager Approval' },
      { key: PERMISSIONS.LEAVE?.APPROVE_HR || 'leave.approve_hr', label: 'Stage 2: HR Final Clearance & Quota Deduct' },
      { key: PERMISSIONS.LEAVE?.APPLY || 'leave.apply', label: 'Apply for Leave on Behalf of Staff' },
    ],
  },
  {
    category: 'Payroll & Financial Engine',
    permissions: [
      { key: PERMISSIONS.PAYROLL?.READ || 'payroll.read', label: 'View Monthly Compensation Summary' },
      { key: PERMISSIONS.PAYROLL?.CREATE || 'payroll.create', label: 'Initialize Monthly Payroll Run' },
      { key: PERMISSIONS.PAYROLL?.RUN || 'payroll.run', label: 'Execute Salary Calculation Orchestrator' },
      { key: PERMISSIONS.PAYROLL?.APPROVE || 'payroll.approve', label: 'Approve & Lock Disbursement Run' },
      { key: PERMISSIONS.PAYROLL?.VIEW_PAYSLIPS || 'payroll.view_payslips', label: 'Inspect Employee Salary Vouchers' },
    ],
  },
  {
    category: 'Workforce Directory & Onboarding',
    permissions: [
      { key: PERMISSIONS.EMPLOYEE?.READ || 'employee.read', label: 'Browse Workforce Directory' },
      { key: PERMISSIONS.EMPLOYEE?.CREATE || 'employee.create', label: 'Onboard Staff & Provision Auth Account' },
      { key: PERMISSIONS.EMPLOYEE?.UPDATE || 'employee.update', label: 'Modify Job Profile, Salary & Ranks' },
      { key: PERMISSIONS.EMPLOYEE?.DELETE || 'employee.delete', label: 'Offboard / Deactivate Employee' },
    ],
  },
  {
    category: 'Tenant Governance & Rostering',
    permissions: [
      { key: PERMISSIONS.DEPARTMENT.READ, label: 'View Departments & Shift Templates' },
      { key: PERMISSIONS.COMPANY?.CONFIGURE || 'company.configure', label: 'Manage Units, Shifts & Roster Policies' },
    ],
  },
];

const MODULE_LABELS = {
  PAYROLL: 'Payroll',
  LEAVE: 'Leave',
  EMPLOYEE: 'Employees',
  COMPANY: 'Settings',
  ATTENDANCE: 'Attendance',
  TASK: 'Tasks',
  FINANCE: 'Finance',
  DOCUMENT: 'Documents',
  SETTINGS: 'Settings',
  CALENDAR: 'Calendar',
  DEPARTMENT: 'Departments',
  TEAM: 'Teams',
  TASKS: 'Tasks',
};

const formatPermissionLabel = (permission) => permission
  .split('.')
  .slice(1)
  .join(' ')
  .replace(/_/g, ' ')
  .replace(/\b\w/g, (letter) => letter.toUpperCase());

const describePermission = (key) => {
  const hints = {
    'attendance.read': 'View company attendance logs and daily summaries.',
    'attendance.view_team': 'See attendance for people you supervise.',
    'attendance.check_in': 'Record your own check-in from the app.',
    'attendance.check_out': 'Record your own check-out from the app.',
    'attendance.update': 'Correct or override punch records.',
    'attendance.mark_for_others': 'Mark check-in and check-out for another employee from the app or fingerprint kiosk.',
    'attendance.manage_biometric': 'Enroll fingerprints and register gate attendance devices.',
    'leave.read': 'Browse leave requests across the organization.',
    'leave.view_team': 'See leave requests from direct reports.',
    'leave.approve_manager': 'First-line approval on team leave requests.',
    'leave.approve_hr': 'Final HR approval and balance deduction.',
    'leave.apply': 'Submit leave on behalf of another employee.',
    'payroll.read': 'Open payroll runs and compensation summaries.',
    'payroll.create': 'Start a new monthly payroll run.',
    'payroll.run': 'Calculate salaries for a payroll period.',
    'payroll.approve': 'Lock a payroll run for disbursement.',
    'payroll.view_payslips': 'Open employee payslips and salary slips.',
    'employee.read': 'Search and open workforce profiles.',
    'employee.create': 'Hire staff and send login invites.',
    'employee.update': 'Edit job details, reporting lines and access.',
    'employee.delete': 'Deactivate or remove employee records.',
    'company.read': 'View org structure, shifts and policies.',
    'company.configure': 'Change company setup, shifts and policies.',
    'department.read': 'View department list and assignments.',
    'document.upload': 'Upload files to employee document folders.',
    'document.read': 'View stored HR documents.',
  };
  if (hints[key]) return hints[key];
  const [resource, action] = String(key).split('.');
  const actionText = (action || 'access').replace(/_/g, ' ');
  const resourceText = (resource || 'workspace').replace(/_/g, ' ');
  return `${actionText.charAt(0).toUpperCase()}${actionText.slice(1)} for ${resourceText}.`;
};

const enrichPermission = (perm) => ({
  ...perm,
  description: perm.description || describePermission(perm.key),
});

const enrichPermissionGroups = (groups) =>
  groups.map((group) => ({
    ...group,
    permissions: group.permissions.map(enrichPermission),
  }));

const PERMISSION_CATALOG_ENRICHED = enrichPermissionGroups(PERMISSION_CATALOG);

const normalizePermissionGroups = (modules) => {
  if (!modules || Array.isArray(modules)) return PERMISSION_CATALOG_ENRICHED;

  return enrichPermissionGroups(
    Object.entries(modules).map(([moduleKey, permissions]) => ({
      key: moduleKey,
      category: MODULE_LABELS[moduleKey] || moduleKey.replace(/_/g, ' '),
      permissions: Object.values(permissions || {}).map((permission) => ({
        key: permission,
        label: formatPermissionLabel(permission),
      })),
    })).filter((group) => group.permissions.length > 0)
  );
};

export default function RoleCapabilityManager() {
  const { user: currentUser, refreshUser } = useAuth(); // ✅ Extract refreshUser

  // Navigation View: 'EMPLOYEE_POWERS' | 'CUSTOM_ROLE_TEMPLATES'
  const [activeTab, setActiveTab] = useState('EMPLOYEE_POWERS');

  // Common State
  const [employees, setEmployees] = useState([]);
  const [customRoles, setCustomRoles] = useState([]);
  const [starterTemplates, setStarterTemplates] = useState([]);
  const [permissionGroups, setPermissionGroups] = useState(PERMISSION_CATALOG_ENRICHED);
  const [roleDefaults, setRoleDefaults] = useState(BASE_ROLE_PERMISSIONS);
  const [delegations, setDelegations] = useState([]);
  const [delegationForm, setDelegationForm] = useState({
    delegatorEmployeeId: '',
    delegateEmployeeId: '',
    startDate: '',
    endDate: '',
    note: '',
  });
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [searchQuery, setSearchQuery] = useState('');

  // Individual Overrides State
  const [jobTitle, setJobTitle] = useState('');
  const [reason, setReason] = useState('Delegated operational authority by Company Admin');
  const [assignedCustomRoleId, setAssignedCustomRoleId] = useState('');
  const [grantedPermissions, setGrantedPermissions] = useState(new Set());
  const [removedPermissions, setRemovedPermissions] = useState(new Set());

  // Custom Role Template Builder State
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [editingRoleId, setEditingRoleId] = useState(null);
  const [roleForm, setRoleForm] = useState({
    name: '',
    description: '',
    basedOnSystemRole: 'EMPLOYEE',
    permissions: [],
  });
  const [templateStartMode, setTemplateStartMode] = useState('BLANK');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  const resetRoleForm = () => {
    setEditingRoleId(null);
    setRoleForm({
      name: '',
      description: '',
      basedOnSystemRole: 'EMPLOYEE',
      permissions: [],
    });
    setTemplateStartMode('BLANK');
    setSelectedTemplateId('');
  };

  const closeRoleModal = () => {
    setIsRoleModalOpen(false);
    resetRoleForm();
  };

  // 1. Load Employees, Overrides, and Custom Roles
  const loadData = async (preserveSelectedId = null) => {
    try {
      setLoading(true);
      const [empRes, overridesRes, customRolesRes, templatesRes, catalogRes, delegationRes] = await Promise.allSettled([
        apiClient.get('/employees?limit=200'),
        apiClient.get('/role-overrides'),
        apiClient.get('/custom-roles?scope=custom'),
        apiClient.get('/custom-roles?scope=templates'),
        apiClient.get('/custom-roles/permissions-catalog'),
        apiClient.get('/approval-delegations'),
      ]);

      let empList = [];
      if (empRes.status === 'fulfilled') {
        const raw = empRes.value.data;
        empList = Array.isArray(raw) ? raw : raw?.data?.employees || raw?.data || raw?.employees || [];
      }

      let overrideList = [];
      if (overridesRes.status === 'fulfilled') {
        const raw = overridesRes.value.data;
        overrideList = Array.isArray(raw) ? raw : raw?.data?.overrides || raw?.data || raw?.overrides || [];
      }

      if (customRolesRes.status === 'fulfilled') {
        const roles = customRolesRes.value.data?.data || customRolesRes.value.data || [];
        setCustomRoles(Array.isArray(roles) ? roles : []);
      }

      if (templatesRes.status === 'fulfilled') {
        const templates = templatesRes.value.data?.data || templatesRes.value.data || [];
        setStarterTemplates(Array.isArray(templates) ? templates : []);
      }

      if (catalogRes.status === 'fulfilled') {
        const catalog = catalogRes.value.data?.data || catalogRes.value.data || {};
        setPermissionGroups(normalizePermissionGroups(catalog.modules));
        if (catalog.defaultTemplates) setRoleDefaults(catalog.defaultTemplates);
      }

      if (delegationRes.status === 'fulfilled') {
        const rows = delegationRes.value.data?.data || [];
        setDelegations(Array.isArray(rows) ? rows : []);
      }

      const merged = (empList || []).map((emp) => {
        const ov = (overrideList || []).find((o) => {
          const overrideEmpId = o.employeeId?._id || o.employeeId;
          return overrideEmpId?.toString() === emp._id?.toString();
        });
        return {
          ...emp,
          override: ov || null,
        };
      });

      setEmployees(merged);

      const targetId = preserveSelectedId || selectedEmployee?._id;
      if (targetId) {
        const found = merged.find((e) => e._id?.toString() === targetId?.toString());
        if (found) selectUser(found);
      } else if (merged.length > 0) {
        selectUser(merged[0]);
      }
    } catch (err) {
      console.error('Data load exception:', err);
      setFeedback({ type: 'error', text: 'Employee directory and custom roles could not be loaded. Refresh the page and try again.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timeout = window.setTimeout(() => loadData(), 0);
    return () => window.clearTimeout(timeout);
  }, []);

  // When an employee is selected from directory
  function selectUser(emp) {
    setSelectedEmployee(emp);
    setJobTitle(emp.jobTitle || emp.override?.jobTitle || emp.designation || '');
    setReason(emp.override?.reason || 'Delegated operational authority by Company Admin');
    setAssignedCustomRoleId(emp.customRoleId?._id || emp.customRoleId || '');

    setGrantedPermissions(new Set(emp.override?.grantedPermissions || []));
    setRemovedPermissions(new Set(emp.override?.removedPermissions || []));
  }

  // Base role permission check
  const isBaseInherited = (permKey) => {
    if (!selectedEmployee) return false;
    const role = (selectedEmployee.role || selectedEmployee.userId?.role || 'EMPLOYEE').toUpperCase();
    const rolePerms = roleDefaults[role] || BASE_ROLE_PERMISSIONS[role] || [];
    return rolePerms.includes('*') || rolePerms.includes(permKey);
  };

  // Custom role template permission check
  const isCustomRoleInherited = (permKey) => {
    if (!assignedCustomRoleId) return false;
    const matchedRole = customRoles.find((r) => r._id === assignedCustomRoleId);
    return matchedRole?.permissions?.includes(permKey) || false;
  };

  // Effective permission check
  const isPermissionActive = (permKey) => {
    if (removedPermissions.has(permKey)) return false;
    if (grantedPermissions.has(permKey)) return true;
    if (isCustomRoleInherited(permKey)) return true;
    return isBaseInherited(permKey);
  };

  // Toggle permission
  const handleTogglePermission = (permKey) => {
    const inherited = isBaseInherited(permKey) || isCustomRoleInherited(permKey);
    const newGranted = new Set(grantedPermissions);
    const newRemoved = new Set(removedPermissions);

    if (inherited) {
      if (newRemoved.has(permKey)) {
        newRemoved.delete(permKey);
      } else {
        newRemoved.add(permKey);
      }
    } else {
      if (newGranted.has(permKey)) {
        newGranted.delete(permKey);
      } else {
        newGranted.add(permKey);
      }
    }

    setGrantedPermissions(newGranted);
    setRemovedPermissions(newRemoved);
  };

  // Toggle group
  const handleToggleGroup = (groupPermissions) => {
    const allKeys = groupPermissions.map((p) => p.key);
    const allCurrentlyActive = allKeys.every((k) => isPermissionActive(k));

    const newGranted = new Set(grantedPermissions);
    const newRemoved = new Set(removedPermissions);

    allKeys.forEach((key) => {
      const inherited = isBaseInherited(key) || isCustomRoleInherited(key);
      if (allCurrentlyActive) {
        if (inherited) newRemoved.add(key);
        newGranted.delete(key);
      } else {
        if (inherited) newRemoved.delete(key);
        else newGranted.add(key);
      }
    });

    setGrantedPermissions(newGranted);
    setRemovedPermissions(newRemoved);
  };

  // 2. Save Employee Overrides & Assign Custom Role
  const handleSaveOverrides = async () => {
    if (!selectedEmployee) return;

    try {
      setSaving(true);
      setFeedback({ type: '', text: '' });

      const grantedArray = Array.from(grantedPermissions);
      const removedArray = Array.from(removedPermissions);
      const trimmedTitle = jobTitle.trim();
      const trimmedReason = reason.trim();

      // Parallel execute: Update Role Override & Assign Custom Role
      await Promise.all([
        apiClient.put(`/role-overrides/${selectedEmployee._id}`, {
          grantedPermissions: grantedArray,
          removedPermissions: removedArray,
          jobTitle: trimmedTitle,
          reason: trimmedReason,
        }),
        apiClient.post('/custom-roles/assign', {
          employeeId: selectedEmployee._id,
          customRoleId: assignedCustomRoleId || null,
        }),
      ]);

      setFeedback({
        type: 'success',
        text: `Access was saved for ${selectedEmployee.firstName} ${selectedEmployee.lastName}!`,
      });

      // ✅ If the admin is updating their own permissions, refresh session context immediately
      if (currentUser?._id === selectedEmployee._id || currentUser?.employeeId === selectedEmployee._id) {
        await refreshUser();
      }

      loadData(selectedEmployee._id);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Role capabilities could not be saved. Check the details and try again.',
      });
    } finally {
      setSaving(false);
    }
  };

  // 3. Create or Edit Custom Role Template
  const handleSaveCustomRoleTemplate = async (e) => {
    e.preventDefault();
    if (!roleForm.name.trim() || roleForm.permissions.length === 0) {
      alert('Role name and at least one permission are required.');
      return;
    }

    try {
      setSaving(true);
      if (editingRoleId) {
        await apiClient.put(`/custom-roles/${editingRoleId}`, roleForm);
        setFeedback({ type: 'success', text: `Custom role '${roleForm.name}' was saved.` });
      } else {
        await apiClient.post('/custom-roles', roleForm);
        setFeedback({ type: 'success', text: `Custom role '${roleForm.name}' was created.` });
      }

      setIsRoleModalOpen(false);
      resetRoleForm();
      loadData(selectedEmployee?._id);
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Custom role could not be saved. Check the details and try again.' });
    } finally {
      setSaving(false);
    }
  };


  const selectedRole = customRoles.find(
    (role) => role._id === (selectedEmployee?.customRoleId?._id || selectedEmployee?.customRoleId)
  );
  const nextRole = customRoles.find((role) => role._id === assignedCustomRoleId);
  const previousPermissions = new Set(selectedRole?.permissions || []);
  const nextPermissions = new Set(nextRole?.permissions || []);
  const addedRolePermissions = [...nextPermissions].filter((permission) => !previousPermissions.has(permission));
  const removedRolePermissions = [...previousPermissions].filter((permission) => !nextPermissions.has(permission));

  const filteredEmployees = useMemo(() => {
    if (!searchQuery.trim()) return employees;
    const q = searchQuery.toLowerCase();
    return employees.filter(
      (e) =>
        e.firstName?.toLowerCase().includes(q) ||
        e.lastName?.toLowerCase().includes(q) ||
        e.email?.toLowerCase().includes(q) ||
        e.designation?.toLowerCase().includes(q) ||
        e.jobTitle?.toLowerCase().includes(q) ||
        e.employeeCode?.toLowerCase().includes(q)
    );
  }, [employees, searchQuery]);

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#101828] pb-24">
      {/* Top Banner Feedback */}
      {feedback.text && (
        <div
          className={`p-3 rounded text-xs font-mono flex items-center justify-between ${
            feedback.type === 'success'
              ? 'bg-[#EFF4FF] border border-[#EFF4FF] text-[#1570EF]'
              : 'bg-[#F7D4D6] border border-[#F7D4D6] text-[#EE0000]'
          }`}
        >
          <span>{feedback.type === 'success' ? '✓' : '⚠️'} {feedback.text}</span>
          <button onClick={() => setFeedback({ type: '', text: '' })} className="cursor-pointer font-bold">✕</button>
        </div>
      )}

      {/* Screen Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E4E7EC] gap-4">
        <div>
          <span className="text-[10px] font-mono tracking-widest text-[#475467] uppercase font-semibold">
            TENANT GOVERNANCE // RBAC BUNDLES & CAPABILITIES
          </span>
          <h1 className="text-2xl font-serif font-bold tracking-tight text-[#101828] mt-0.5">
            Role Delegation & Custom Role Engine
          </h1>
          <p className="text-xs text-[#475467] mt-0.5 max-w-2xl">
            Create composite custom roles (e.g. HOD, Shift Incharge), assign them to personnel, or configure explicit permission overrides.
          </p>
        </div>

        {/* Tab Switcher & Modal Trigger */}
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            onClick={() => setActiveTab('EMPLOYEE_POWERS')}
            className={`px-3.5 py-1.5 text-xs font-mono font-bold rounded cursor-pointer transition-colors ${
              activeTab === 'EMPLOYEE_POWERS'
                ? 'bg-[#101828] text-white'
                : 'bg-white border border-[#E4E7EC] text-[#475467] hover:bg-[#F8FAFC]'
            }`}
          >
            Staff Overrides & Assignment
          </button>
          <button
            onClick={() => setActiveTab('CUSTOM_ROLE_TEMPLATES')}
            className={`px-3.5 py-1.5 text-xs font-mono font-bold rounded cursor-pointer transition-colors ${
              activeTab === 'CUSTOM_ROLE_TEMPLATES'
                ? 'bg-[#101828] text-white'
                : 'bg-white border border-[#E4E7EC] text-[#475467] hover:bg-[#F8FAFC]'
            }`}
          >
            Custom Role Templates ({customRoles.length})
          </button>
          <button
            onClick={() => setActiveTab('APPROVAL_DELEGATION')}
            className={`px-3.5 py-1.5 text-xs font-mono font-bold rounded cursor-pointer transition-colors ${
              activeTab === 'APPROVAL_DELEGATION'
                ? 'bg-[#101828] text-white'
                : 'bg-white border border-[#E4E7EC] text-[#475467] hover:bg-[#F8FAFC]'
            }`}
          >
            Approval Delegation
          </button>
          <button
            onClick={() => {
              resetRoleForm();
              setIsRoleModalOpen(true);
            }}
            className="px-3.5 py-1.5 bg-[#1570EF] hover:bg-[#175CD3] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs"
          >
            + New Role Template
          </button>
        </div>
      </div>

      {/* VIEW 1: STAFF DIRECTORY & PERMISSION OVERRIDES */}
      {activeTab === 'EMPLOYEE_POWERS' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Staff Directory */}
          <div className="lg:col-span-4 bg-white rounded-lg border border-[#E4E7EC] p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-[#F2F4F7]">
              <h2 className="text-xs font-bold text-[#101828] uppercase tracking-wider font-mono">
                STAFF DIRECTORY ({filteredEmployees.length})
              </h2>
            </div>

            <input
              type="text"
              placeholder="Search by name, email, code..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full px-3 py-1.5 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs font-mono outline-none focus:border-[#1570EF]"
            />

            <div className="divide-y divide-[#F2F4F7] max-h-[580px] overflow-y-auto pr-1">
              {loading ? (
                <div className="py-8 text-center text-xs font-mono text-[#475467]">
                  Loading staff directory...
                </div>
              ) : filteredEmployees.length === 0 ? (
                <div className="py-8 text-center text-xs font-mono text-[#475467]">
                  No personnel found matching search.
                </div>
              ) : (
                filteredEmployees.map((emp) => {
                  const isSelected = selectedEmployee?._id?.toString() === emp._id?.toString();
                  const grantedCount = emp.override?.grantedPermissions?.length || 0;
                  const revokedCount = emp.override?.removedPermissions?.length || 0;
                  const customRoleName = customRoles.find(
                    (r) => r._id === (emp.customRoleId?._id || emp.customRoleId)
                  )?.name;

                  return (
                    <div
                      key={emp._id}
                      onClick={() => selectUser(emp)}
                      className={`p-3 rounded cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-[#EFF4FF] border-l-4 border-[#1570EF]'
                          : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#101828]">
                          {emp.firstName} {emp.lastName}
                        </span>
                        <div className="flex items-center gap-1">
                          {customRoleName && (
                            <span className="text-[9px] font-mono px-1.5 py-0.5 bg-[#EFF4FF] text-[#1570EF] border border-[#E4E7EC] rounded font-bold">
                              {customRoleName}
                            </span>
                          )}
                          {grantedCount > 0 && (
                            <span className="text-[9px] font-mono px-1.5 py-0.5 bg-[#EFF4FF] text-[#1570EF] border border-[#EFF4FF] rounded font-bold">
                              +{grantedCount} Powers
                            </span>
                          )}
                          {revokedCount > 0 && (
                            <span className="text-[9px] font-mono px-1.5 py-0.5 bg-[#F7D4D6] text-[#EE0000] border border-[#F7D4D6] rounded font-bold">
                              -{revokedCount}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-[11px] text-[#475467] truncate">{emp.email}</div>
                      <div className="text-[10px] font-mono text-[#1570EF] mt-1 flex justify-between">
                        <span className="truncate">{emp.jobTitle || emp.override?.jobTitle || emp.designation || 'Staff'}</span>
                        <span className="text-[#475467] shrink-0">{emp.role || 'EMPLOYEE'}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Column: Permission Matrix & Role Selection */}
          <div className="lg:col-span-8 bg-white rounded-lg border border-[#E4E7EC] p-6 shadow-xs space-y-6">
            {selectedEmployee ? (
              <>
                {/* Selected User Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#F2F4F7] gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-bold text-[#101828]">
                        {selectedEmployee.firstName} {selectedEmployee.lastName}
                      </h2>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#F8FAFC] border border-[#E4E7EC] text-[#475467] uppercase font-semibold">
                        Base: {selectedEmployee.role || selectedEmployee.userId?.role || 'EMPLOYEE'}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 mt-1.5 text-[11px] font-mono">
                      <span className="text-[#101828]">
                        Active Powers: <b>{permissionGroups.flatMap((g) => g.permissions).filter((p) => isPermissionActive(p.key)).length}</b>
                      </span>
                      <span className="text-[#1570EF]">
                        Extra Granted: <b>+{grantedPermissions.size}</b>
                      </span>
                      <span className="text-[#EE0000]">
                        Revoked: <b>-{removedPermissions.size}</b>
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleSaveOverrides}
                    disabled={saving}
                    className="px-4 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white text-xs font-mono font-bold rounded shadow-xs uppercase tracking-wider cursor-pointer disabled:opacity-50"
                  >
                    {saving ? 'SAVING POWERS...' : 'SAVE CAPABILITIES'}
                  </button>
                </div>

                <div className="rounded border border-[#E4E7EC] bg-[#F8FAFC] p-4">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">
                      WHAT WILL CHANGE FOR THIS EMPLOYEE
                    </h3>
                    <span className="text-[10px] font-mono text-[#475467]">
                      {assignedCustomRoleId === (selectedRole?._id || '') && addedRolePermissions.length === 0 && removedRolePermissions.length === 0
                        ? 'No pending role change'
                        : 'Pending assignment'}
                    </span>
                  </div>
                  <p className="text-xs text-[#101828] mt-2">
                    {assignedCustomRoleId
                      ? `${nextRole?.name || 'Selected role'} will add its extra duties on top of the employee's system role.`
                      : selectedRole
                        ? `${selectedRole.name} will be removed. The employee will keep their system role and any remaining grants or denials.`
                        : 'The employee will keep their system role defaults.'}
                  </p>
                  {(addedRolePermissions.length > 0 || removedRolePermissions.length > 0) && (
                    <p className="text-[11px] text-[#475467] mt-1">
                      {addedRolePermissions.length > 0 && `Adds ${addedRolePermissions.length} permission${addedRolePermissions.length === 1 ? '' : 's'}`}
                      {addedRolePermissions.length > 0 && removedRolePermissions.length > 0 ? ' and ' : ''}
                      {removedRolePermissions.length > 0 && `removes ${removedRolePermissions.length} permission${removedRolePermissions.length === 1 ? '' : 's'}`}.
                    </p>
                  )}
                </div>

                {/* 1. Custom Role Selector & Designation Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 bg-[#F8FAFC] rounded border border-[#E4E7EC]">
                  {/* Attach Custom Role Dropdown */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-mono uppercase font-bold text-[#475467]">
                      ATTACH CUSTOM ROLE TEMPLATE
                    </label>
                    <SearchableSelect
                      value={assignedCustomRoleId}
                      onChange={(e) => setAssignedCustomRoleId(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white border border-[#E4E7EC] rounded text-xs font-mono outline-none focus:border-[#1570EF]"
                    >
                      <option value="">None (Standard Role Defaults)</option>
                      {customRoles.filter((r) => r.isActive !== false || r._id === assignedCustomRoleId).map((r) => (
                        <option key={r._id} value={r._id}>
                          {r.name} ({r.permissions?.length || 0} Powers){r.isActive === false ? ' · inactive' : ''}
                        </option>
                      ))}
                    </SearchableSelect>
                    <span className="text-[9px] text-[#475467] block">
                      Inherits predefined bundle of authorities.
                    </span>
                  </div>

                  {/* Badge Job Title */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-mono uppercase font-bold text-[#475467]">
                      BADGE DESIGNATION / TITLE
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Floor 1 Supervisor"
                      value={jobTitle}
                      onChange={(e) => setJobTitle(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-[#E4E7EC] rounded text-xs font-mono outline-none focus:border-[#1570EF]"
                    />
                    <span className="text-[9px] text-[#475467] block">
                      Displays on live telemetry desk & reports.
                    </span>
                  </div>

                  {/* Justification */}
                  <div className="space-y-1">
                    <label className="text-[10px] font-mono uppercase font-bold text-[#475467]">
                      DELEGATION REASON
                    </label>
                    <input
                      type="text"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-[#E4E7EC] rounded text-xs outline-none focus:border-[#1570EF]"
                    />
                    <span className="text-[9px] text-[#475467] block">
                      Compliance audit trail logging.
                    </span>
                  </div>
                </div>

                {/* 2. Permission Checklist Matrix */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#475467]">
                      POWER & PERMISSIONS MATRIX
                    </h3>
                    <div className="flex items-center gap-4 text-[10.5px] font-mono">
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-[#475467]"></span> Base
                      </span>
                      <span className="flex items-center gap-1.5 text-[#1570EF]">
                        <span className="w-2 h-2 rounded-full bg-[#1570EF]"></span> Custom Role
                      </span>
                      <span className="flex items-center gap-1.5 text-[#1570EF]">
                        <span className="w-2 h-2 rounded-full bg-[#1570EF]"></span> Added
                      </span>
                      <span className="flex items-center gap-1.5 text-[#EE0000]">
                        <span className="w-2 h-2 rounded-full bg-[#EE0000]"></span> Revoked
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {permissionGroups.map((group) => {
                      const allKeys = group.permissions.map((p) => p.key);
                      const activeCount = allKeys.filter((k) => isPermissionActive(k)).length;
                      const isAllSelected = activeCount === allKeys.length;

                      return (
                        <div key={group.category} className="p-4 rounded border border-[#F2F4F7] bg-[#F8FAFC] space-y-3 shadow-2xs">
                          <div className="flex items-center justify-between pb-1 border-b border-[#E4E7EC]">
                            <span className="text-xs font-bold text-[#101828]">
                              {group.category}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleToggleGroup(group.permissions)}
                              className="text-[9.5px] font-mono text-[#1570EF] hover:underline cursor-pointer"
                            >
                              {isAllSelected ? 'Deselect All' : 'Select All'} ({activeCount}/{allKeys.length})
                            </button>
                          </div>

                          <div className="space-y-2.5">
                            {group.permissions.map((perm) => {
                              const isChecked = isPermissionActive(perm.key);
                              const baseHasIt = isBaseInherited(perm.key);
                              const customRoleHasIt = isCustomRoleInherited(perm.key);
                              const isCustomGranted = grantedPermissions.has(perm.key);
                              const isRevoked = removedPermissions.has(perm.key);

                              return (
                                <label
                                  key={perm.key}
                                  className={`flex items-start gap-2.5 p-2 rounded border transition-colors cursor-pointer ${
                                    isChecked
                                      ? isCustomGranted
                                        ? 'bg-[#EFF4FF]/60 border-[#EFF4FF]'
                                        : 'bg-white border-[#E4E7EC]'
                                      : isRevoked
                                      ? 'bg-[#F7D4D6]/40 border-[#F7D4D6]'
                                      : 'bg-transparent border-transparent opacity-60'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => handleTogglePermission(perm.key)}
                                    className="mt-0.5 accent-[#1570EF] cursor-pointer"
                                  />
                                  <div className="leading-tight flex-1">
                                    <div className="flex items-center justify-between">
                                      <span className="font-medium text-xs text-[#101828]">
                                        {perm.label}
                                      </span>

                                      {/* Status Badges */}
                                      {isRevoked ? (
                                        <span className="text-[8.5px] font-mono px-1.5 py-0.2 rounded bg-[#F7D4D6] text-[#EE0000] font-bold">
                                          REVOKED
                                        </span>
                                      ) : isCustomGranted ? (
                                        <span className="text-[8.5px] font-mono px-1.5 py-0.2 rounded bg-[#EFF4FF] text-[#1570EF] font-bold">
                                          +GRANTED
                                        </span>
                                      ) : customRoleHasIt ? (
                                        <span className="text-[8.5px] font-mono px-1.5 py-0.2 rounded bg-[#EFF4FF] text-[#1570EF] border border-[#E4E7EC] font-bold">
                                          ROLE BUNDLE
                                        </span>
                                      ) : baseHasIt ? (
                                        <span className="text-[8.5px] font-mono px-1.5 py-0.2 rounded bg-[#F8FAFC] border border-[#E4E7EC] text-[#475467]">
                                          BASE ROLE
                                        </span>
                                      ) : null}
                                    </div>
                                    {perm.description ? (
                                      <span className="block text-[10px] text-[#475467] mt-0.5 leading-snug">
                                        {perm.description}
                                      </span>
                                    ) : null}
                                    <span className="block text-[9.5px] font-mono text-[#667085] mt-0.5">
                                      {perm.key}
                                    </span>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <div className="p-12 text-center text-xs text-[#475467] font-mono">
                Select an employee from the staff directory to configure custom role bundles or overrides.
              </div>
            )}
          </div>
        </div>
      )}

      {/* VIEW 2: CUSTOM ROLE TEMPLATES CATALOG */}
      {activeTab === 'CUSTOM_ROLE_TEMPLATES' && (
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-6 shadow-2xs space-y-4">
          <div className="flex justify-between items-center pb-3 border-b border-[#F2F4F7]">
            <div>
              <h3 className="text-sm font-bold text-[#101828] font-serif">
                Configured Company Role Templates ({customRoles.length})
              </h3>
              <p className="text-xs text-[#475467]">
                Templates can be attached to any staff member in the staff directory tab.
              </p>
            </div>
          </div>

          {customRoles.length === 0 ? (
            <div className="py-12 text-center text-xs font-mono text-[#475467]">
              No custom roles created yet. Click '+ New Role Template' at the top to configure one.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {customRoles.map((r) => (
                <div key={r._id} className="p-4 rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] space-y-2 flex flex-col justify-between">
                  <div>
                    <div className="flex justify-between items-start">
                      <span className="font-bold text-sm text-[#101828]">{r.name}</span>
                      <span className="text-[9.5px] font-mono px-2 py-0.5 rounded bg-[#EFF4FF] text-[#1570EF] border border-[#EFF4FF] font-bold">
                        Custom Role
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-[#475467]">
                      <span>{r.assignedUserCount || 0} assigned users</span>
                      <span>{r.permissions?.length || 0} permissions</span>
                    </div>
                    {r.description && (
                      <p className="text-xs text-[#475467] mt-1 line-clamp-2">{r.description}</p>
                    )}
                    <div className="flex flex-wrap gap-1 mt-3">
                      {r.permissions?.slice(0, 4).map((p) => (
                        <span key={p} className="text-[9px] font-mono px-1.5 py-0.5 bg-white border border-[#E4E7EC] rounded text-[#475467]">
                          {p}
                        </span>
                      ))}
                      {r.permissions?.length > 4 && (
                        <span className="text-[9px] font-mono text-[#1570EF] self-center">
                          +{r.permissions.length - 4} more
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#E4E7EC]/60 flex justify-end gap-3">
                    <button
                      onClick={() => {
                        setEditingRoleId(r._id);
                        setTemplateStartMode('BLANK');
                        setSelectedTemplateId('');
                        setRoleForm({
                          name: r.name,
                          description: r.description || '',
                          basedOnSystemRole: r.basedOnSystemRole || 'EMPLOYEE',
                          permissions: r.permissions || [],
                        });
                        setIsRoleModalOpen(true);
                      }}
                      className="text-xs font-mono font-bold text-[#1570EF] hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      onClick={async () => {
                        if (!window.confirm(`Delete custom role '${r.name}'?`)) return;
                        try {
                          await apiClient.delete(`/custom-roles/${r._id}`);
                          setFeedback({ type: 'success', text: `Custom role '${r.name}' was deleted.` });
                          loadData(selectedEmployee?._id);
                        } catch (err) {
                          setFeedback({ type: 'error', text: err.response?.data?.message || 'Custom role could not be deleted. Refresh the page and try again.' });
                        }
                      }}
                      className="text-xs font-mono font-bold text-[#EE0000] hover:underline cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL: CREATE / EDIT CUSTOM ROLE TEMPLATE */}
      {isRoleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 font-sans">
          <div className="bg-white border border-[#E4E7EC] rounded-lg shadow-xl w-full max-w-2xl p-6 max-h-[90vh] flex flex-col">
            <div className="flex justify-between items-start pb-3 border-b border-[#E4E7EC]">
              <h3 className="text-base font-bold text-[#101828]">
                {editingRoleId ? 'Edit Custom Role Template' : 'Create Custom Role Template'}
              </h3>
              <button onClick={closeRoleModal} className="text-lg font-bold text-[#475467] hover:text-[#101828] cursor-pointer">&times;</button>
            </div>

            <form onSubmit={handleSaveCustomRoleTemplate} className="space-y-4 mt-4 text-xs flex-1 overflow-y-auto pr-1">
              {!editingRoleId && (
                <div className="space-y-2 rounded border border-[#E4E7EC] bg-[#F8FAFC] p-3">
                  <label className="text-[10px] font-mono uppercase text-[#475467] font-bold">Start a new role</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className={`cursor-pointer rounded border p-2.5 ${templateStartMode === 'BLANK' ? 'border-[#1570EF] bg-white' : 'border-[#E4E7EC]'}`}>
                      <input
                        type="radio"
                        name="roleStart"
                        checked={templateStartMode === 'BLANK'}
                        onChange={() => {
                          setTemplateStartMode('BLANK');
                          setSelectedTemplateId('');
                          setRoleForm((current) => ({ ...current, permissions: [] }));
                        }}
                        className="mr-2 accent-[#1570EF]"
                      />
                      <strong>Blank Role (Start from Scratch)</strong>
                    </label>
                    <label className={`cursor-pointer rounded border p-2.5 ${templateStartMode === 'TEMPLATE' ? 'border-[#1570EF] bg-white' : 'border-[#E4E7EC]'}`}>
                      <input
                        type="radio"
                        name="roleStart"
                        checked={templateStartMode === 'TEMPLATE'}
                        onChange={() => setTemplateStartMode('TEMPLATE')}
                        className="mr-2 accent-[#1570EF]"
                      />
                      <strong>Load Starter Template</strong>
                    </label>
                  </div>
                  {templateStartMode === 'TEMPLATE' && (
                    <SearchableSelect
                      value={selectedTemplateId}
                      onChange={(event) => {
                        const templateId = event.target.value;
                        setSelectedTemplateId(templateId);
                        const template = starterTemplates.find((item) => item._id === templateId);
                        if (template) {
                          setRoleForm((current) => ({
                            ...current,
                            description: current.description || template.description,
                            basedOnSystemRole: template.basedOnSystemRole || 'EMPLOYEE',
                            permissions: [...template.permissions],
                          }));
                        }
                      }}
                      className="w-full rounded border border-[#E4E7EC] p-2"
                    >
                      <option value="">Select a system starter template</option>
                      {starterTemplates.map((template) => (
                        <option key={template._id} value={template._id}>
                          {template.name}
                        </option>
                      ))}
                    </SearchableSelect>
                  )}
                </div>
              )}
              <div>
                <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1 font-bold">
                  Role Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Head of Department (HOD) / Shift Incharge"
                  value={roleForm.name}
                  onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })}
                  className="w-full p-2 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF]"
                />
              </div>

              <div>
                <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1 font-bold">
                  Description
                </label>
                <textarea
                  rows="2"
                  placeholder="Operational scope of this role bundle..."
                  value={roleForm.description}
                  onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })}
                  className="w-full p-2 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF]"
                />
              </div>

              {/* Permission Checklist Selection */}
              <div>
                <div className="flex justify-between items-center mb-1.5">
                  <label className="text-[10px] font-mono uppercase text-[#475467] font-bold">
                    Assign Permissions Bundle ({roleForm.permissions.length} Selected)
                  </label>
                </div>
                <div className="space-y-3 max-h-[360px] overflow-y-auto p-2.5 border border-[#E4E7EC] rounded bg-[#F8FAFC]">
                  {permissionGroups.map((group) => (
                    <fieldset key={group.key || group.category} className="bg-white border border-[#F2F4F7] rounded p-2.5">
                      <legend className="px-1 text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">{group.category}</legend>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                        {group.permissions.map((perm) => (
                          <label key={perm.key} className="flex items-center gap-2 p-1.5 border border-[#F2F4F7] rounded cursor-pointer hover:border-[#1570EF]">
                            <input
                              type="checkbox"
                              checked={roleForm.permissions.includes(perm.key)}
                              onChange={() => {
                                const exists = roleForm.permissions.includes(perm.key);
                                setRoleForm({
                                  ...roleForm,
                                  permissions: exists
                                    ? roleForm.permissions.filter((p) => p !== perm.key)
                                    : [...roleForm.permissions, perm.key],
                                });
                              }}
                              className="accent-[#1570EF]"
                            />
                            <div className="truncate">
                              <span className="block font-bold text-[11px] text-[#101828]">{perm.label}</span>
                              {perm.description ? (
                                <span className="block text-[10px] text-[#475467] leading-snug">{perm.description}</span>
                              ) : null}
                              <span className="block font-mono text-[9px] text-[#667085]">{perm.key}</span>
                            </div>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E4E7EC]">
                <button
                  type="button"
                  onClick={closeRoleModal}
                  className="px-3.5 py-1.5 border border-[#E4E7EC] rounded text-[#475467]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-1.5 bg-[#1570EF] hover:bg-[#175CD3] text-white font-mono font-bold rounded cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Role Template'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activeTab === 'APPROVAL_DELEGATION' && (
        <div className="space-y-4">
          <form
            className="grid gap-3 rounded-lg border border-[#E4E7EC] bg-white p-4 sm:grid-cols-2"
            onSubmit={async (event) => {
              event.preventDefault();
              try {
                setSaving(true);
                setFeedback({ type: '', text: '' });
                await apiClient.post('/approval-delegations', delegationForm);
                setDelegationForm({ delegatorEmployeeId: '', delegateEmployeeId: '', startDate: '', endDate: '', note: '' });
                setFeedback({ type: 'success', text: 'Approval delegation saved. The substitute can approve that manager’s pending leave, expenses, loans, overtime, shift swaps, and attendance corrections on those dates.' });
                loadData(selectedEmployee?._id);
              } catch (err) {
                setFeedback({ type: 'error', text: err.response?.data?.message || 'The delegation could not be saved. Check the people and dates, then try again.' });
              } finally {
                setSaving(false);
              }
            }}
          >
            <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
              Manager who is away
              <SearchableSelect required value={delegationForm.delegatorEmployeeId} onChange={(event) => setDelegationForm((current) => ({ ...current, delegatorEmployeeId: event.target.value }))} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs">
                <option value="">Choose manager</option>
                {employees.map((employee) => (
                  <option key={employee._id} value={employee._id}>{employee.firstName} {employee.lastName}</option>
                ))}
              </SearchableSelect>
            </label>
            <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
              Substitute approver
              <SearchableSelect required value={delegationForm.delegateEmployeeId} onChange={(event) => setDelegationForm((current) => ({ ...current, delegateEmployeeId: event.target.value }))} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs">
                <option value="">Choose substitute</option>
                {employees.map((employee) => (
                  <option key={employee._id} value={employee._id}>{employee.firstName} {employee.lastName}</option>
                ))}
              </SearchableSelect>
            </label>
            <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
              From
              <input type="date" required value={delegationForm.startDate} onChange={(event) => setDelegationForm((current) => ({ ...current, startDate: event.target.value }))} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs" />
            </label>
            <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
              To
              <input type="date" required value={delegationForm.endDate} onChange={(event) => setDelegationForm((current) => ({ ...current, endDate: event.target.value }))} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs" />
            </label>
            <label className="text-[10px] font-mono font-bold uppercase text-[#475467] sm:col-span-2">
              Note
              <input value={delegationForm.note} onChange={(event) => setDelegationForm((current) => ({ ...current, note: event.target.value }))} className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs" />
            </label>
            <button type="submit" disabled={saving} className="rounded bg-[#1570EF] px-4 py-2 text-xs font-mono font-bold text-white disabled:opacity-50 sm:col-span-2">
              Save delegation
            </button>
          </form>
          <div className="rounded-lg border border-[#E4E7EC] bg-white p-4 space-y-2">
            {delegations.length === 0 ? <p className="text-xs text-[#475467]">No approval delegations yet.</p> : null}
            {delegations.map((row) => (
              <div key={row._id} className="flex items-center justify-between gap-3 rounded border border-[#E4E7EC] px-3 py-2 text-xs">
                <span>
                  {(row.delegatorEmployeeId?.firstName || '')} {(row.delegatorEmployeeId?.lastName || '')} → {(row.delegateEmployeeId?.firstName || '')} {(row.delegateEmployeeId?.lastName || '')} · {row.startDate} to {row.endDate} · {row.status}
                  {row.activeToday ? ' · active today' : ''}
                </span>
                {row.status === 'ACTIVE' ? (
                  <button
                    type="button"
                    className="font-mono text-[10px] font-bold text-[#EE0000]"
                    onClick={async () => {
                      try {
                        await apiClient.patch(`/approval-delegations/${row._id}/cancel`);
                        loadData(selectedEmployee?._id);
                      } catch (err) {
                        setFeedback({ type: 'error', text: err.response?.data?.message || 'The delegation could not be cancelled. Refresh the page and try again.' });
                      }
                    }}
                  >
                    Cancel
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}