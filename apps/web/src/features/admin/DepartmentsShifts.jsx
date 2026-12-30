import { useState, useEffect } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { PERMISSIONS } from '../../config/permissions.js';
import { zonedTodayIso } from '../../lib/localDate.js';
import ShiftFormModal from './ShiftFormModal.jsx';
import ShiftRosterPlanner from './ShiftRosterPlanner.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';

const EXITED_STATUSES = new Set(['TERMINATED', 'RESIGNED']);
const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const shiftKeyOf = (shift) => String(shift?.shiftId || shift?.name || '');
const isoDate = (value) => {
  if (!value) return '';
  const raw = String(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
};
const isActiveEmployee = (employee) => (
  !EXITED_STATUSES.has(String(employee?.employmentStatus || '').toUpperCase())
  && String(employee?.userId?.status || '').toLowerCase() !== 'disabled'
);
const personId = (value) => String(value?._id || value || '');
const managerIdsOf = (employee) => [employee?.managerId, employee?.reportingManagerId].map(personId).filter(Boolean);
const emptyShiftForm = () => ({
  name: '',
  startTime: '09:00',
  endTime: '18:00',
  gracePeriodOverride: 15,
  isNightShift: false,
  weeklyOffDays: [0],
  isFlexibleTiming: false,
  requiredWorkMinutes: 480,
  inchargeId: '',
});

async function fetchAllEmployees() {
  const collected = [];
  let page = 1;
  let total = Infinity;
  while (collected.length < total && page <= 20) {
    const response = await apiClient.get(`/employees?limit=100&page=${page}`);
    const raw = response.data?.data || {};
    const list = raw.employees || (Array.isArray(raw) ? raw : []);
    collected.push(...list);
    total = Number(raw.total || collected.length);
    if (!list.length) break;
    page += 1;
  }
  return collected;
}

export default function DepartmentsShifts() {
  const { user, isSuperAdmin, hasPermission } = useAuth();
  const companyToday = zonedTodayIso(user?.company?.defaultTimezone || user?.company?.timezone || 'Asia/Karachi');

  const [activeTab, setActiveTab] = useState('ROSTER'); // ROSTER | INCHARGES | PLANNER | SHIFTS | DEPARTMENTS
  const [selectedShiftKey, setSelectedShiftKey] = useState('');
  const [rosterDepartmentId, setRosterDepartmentId] = useState('');
  const [showAssignmentHistory, setShowAssignmentHistory] = useState(false);
  const [departments, setDepartments] = useState([]);
  const [departmentFilter, setDepartmentFilter] = useState('ACTIVE');
  const [assignmentFilter, setAssignmentFilter] = useState('ACTIVE');
  const [editingDepartment, setEditingDepartment] = useState(null);
  const [editingShift, setEditingShift] = useState(null);
  const [editingAssignment, setEditingAssignment] = useState(null);
  const [shifts, setShifts] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [inchargeOverview, setInchargeOverview] = useState([]);
  const [shiftOverview, setShiftOverview] = useState([]);
  const [companyTeams, setCompanyTeams] = useState([]);
  const [companyOffDays, setCompanyOffDays] = useState([0, 6]);
  const [inchargeSearch, setInchargeSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);

  // Modal States
  const [isDeptModalOpen, setIsDeptModalOpen] = useState(false);
  const [isShiftModalOpen, setIsShiftModalOpen] = useState(false);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Forms
  const [deptForm, setDeptForm] = useState({ name: '', code: '', description: '', headOfDepartment: '' });
  const [shiftForm, setShiftForm] = useState(emptyShiftForm());

  const [assignForm, setAssignForm] = useState({
    employeeId: '',
    shiftTemplateId: '',
    inchargeId: '',
    startDate: companyToday,
    endDate: '',
  });

  const canManageDepartments =
    isSuperAdmin ||
    user?.role === 'COMPANY_ADMIN' ||
    user?.role === 'ADMIN' ||
    hasPermission(PERMISSIONS.DEPARTMENT.CREATE) ||
    hasPermission(PERMISSIONS.DEPARTMENT.UPDATE) ||
    hasPermission(PERMISSIONS.DEPARTMENT.DELETE);

  const canManageShifts =
    isSuperAdmin ||
    user?.role === 'COMPANY_ADMIN' ||
    user?.role === 'ADMIN' ||
    hasPermission(PERMISSIONS.CALENDAR.MANAGE);

  const activeEmployees = employees.filter(isActiveEmployee);
  const activeShifts = shifts.filter((shift) => shift.isActive !== false);
  const visibleAssignments = assignments.filter((assignment) => {
    if (!isActiveEmployee(assignment.employeeId)) return false;
    if (assignmentFilter === 'ALL') return true;
    return assignmentFilter === 'ACTIVE'
      ? assignment.status === 'ACTIVE'
      : assignment.status !== 'ACTIVE';
  });
  const selectedShift = shiftOverview.find((shift) => shiftKeyOf(shift) === selectedShiftKey) || null;
  const selectedShiftEmployees = (selectedShift?.incharges || []).flatMap((group) => (
    (group.employees || []).map((employee) => ({
      ...employee,
      inchargeName: group.inchargeName,
    }))
  )).filter((employee) => !rosterDepartmentId || String(employee.departmentId || '') === String(rosterDepartmentId));

  const designatedInchargeIdForShift = (shiftTemplateId) => {
    const template = shifts.find((item) => personId(item._id) === personId(shiftTemplateId));
    const fromTemplate = personId(template?.inchargeId);
    if (fromTemplate) return fromTemplate;
    const overview = shiftOverview.find((item) => personId(item.shiftId) === personId(shiftTemplateId));
    return personId(overview?.designatedInchargeId) || '';
  };

  const inchargeIdsForShift = (shiftTemplateId) => {
    const designated = designatedInchargeIdForShift(shiftTemplateId);
    const shift = shiftOverview.find((item) => personId(item.shiftId) === personId(shiftTemplateId));
    return [...new Set([designated, ...(shift?.incharges || []).map((group) => personId(group.inchargeId))].filter(Boolean))];
  };

  const personLabel = (person) => `${person?.firstName || ''} ${person?.lastName || ''}`.trim() || 'Employee';

  const employeesWorkingShift = (shiftTemplateId) => {
    const shiftId = personId(shiftTemplateId);
    if (!shiftId) return [];
    const byId = new Map();
    const addPerson = (employee, extra = {}) => {
      const id = personId(employee?._id || employee?.employeeId);
      if (!id || byId.has(id)) return;
      if (employee && typeof employee === 'object' && employee.firstName && !isActiveEmployee(employee) && employee.employmentStatus) return;
      const fromDirectory = activeEmployees.find((item) => personId(item._id) === id);
      const source = fromDirectory || employee || {};
      byId.set(id, {
        _id: id,
        name: extra.name || personLabel(source),
        designation: extra.designation || source.designation || 'Staff',
        employeeCode: extra.employeeCode || source.employeeId || source.employeeCode || '',
        inchargeName: extra.inchargeName || '',
      });
    };

    const overview = shiftOverview.find((item) => personId(item.shiftId) === shiftId);
    for (const group of overview?.incharges || []) {
      for (const employee of group.employees || []) {
        addPerson(employee, {
          name: employee.name,
          designation: employee.designation,
          employeeCode: employee.employeeCode,
          inchargeName: group.inchargeName && group.inchargeName !== 'Direct admin oversight' ? group.inchargeName : '',
        });
      }
    }

    for (const assignment of assignments) {
      if (assignment.status !== 'ACTIVE') continue;
      if (personId(assignment.shiftTemplateId) !== shiftId) continue;
      if (!isActiveEmployee(assignment.employeeId)) continue;
      addPerson(assignment.employeeId, {
        inchargeName: assignment.inchargeId ? personLabel(assignment.inchargeId) : '',
      });
    }

    const assignedIds = new Set(
      assignments
        .filter((assignment) => assignment.status === 'ACTIVE')
        .map((assignment) => personId(assignment.employeeId))
        .filter(Boolean)
    );
    for (const employee of activeEmployees) {
      if (assignedIds.has(personId(employee._id))) continue;
      if (personId(employee.shiftId) !== shiftId) continue;
      addPerson(employee);
    }

    return [...byId.values()].sort((left, right) => left.name.localeCompare(right.name));
  };

  const inchargeDutyLabel = (employeeId) => {
    const id = personId(employeeId);
    if (!id) return '';
    const duties = shifts
      .filter((shift) => personId(shift.inchargeId) === id)
      .map((shift) => shift.name)
      .filter(Boolean);
    return duties.length ? `Incharge of ${duties.join(', ')}` : '';
  };

  const shiftFormEmployees = activeEmployees.map((employee) => ({
    ...employee,
    inchargeDuty: inchargeDutyLabel(employee._id),
  }));

  const inchargeOptionsFor = (employeeId, shiftTemplateId) => {
    const pinnedIds = [...new Set([...inchargeIdsForShift(shiftTemplateId), ...managerIdsOf(employees.find((item) => personId(item._id) === personId(employeeId)))])];
    const pinned = pinnedIds
      .map((id) => activeEmployees.find((employee) => personId(employee._id) === id))
      .filter(Boolean)
      .map((employee) => ({
        employee,
        label: inchargeIdsForShift(shiftTemplateId).includes(personId(employee._id))
          ? `${employee.firstName} ${employee.lastName} — Shift incharge`
          : `${employee.firstName} ${employee.lastName} — Manager`,
      }));
    const rest = activeEmployees
      .filter((employee) => !pinnedIds.includes(personId(employee._id)))
      .map((employee) => ({
        employee,
        label: `${employee.firstName} ${employee.lastName} — ${employee.designation || 'Supervisor'}`,
      }));
    return [...pinned, ...rest];
  };

  const fetchData = async () => {
    try {
      setLoading(true);
      const [deptRes, shiftRes, assignRes, empRes, inchargeRes, companyRes] = await Promise.allSettled([
        apiClient.get('/departments?includeInactive=true'),
        apiClient.get('/shifts/templates?includeInactive=true'),
        apiClient.get('/shifts/assignments?status=ALL'),
        fetchAllEmployees(),
        apiClient.get('/shifts/incharge-overview'),
        apiClient.get('/companies/me'),
      ]);

      if (deptRes.status === 'fulfilled') {
        const raw = deptRes.value.data?.data || deptRes.value.data || [];
        setDepartments(Array.isArray(raw) ? raw : (raw.departments || []));
      }
      if (shiftRes.status === 'fulfilled') {
        const raw = shiftRes.value.data?.data || shiftRes.value.data || [];
        const templates = raw.templates || (Array.isArray(raw) ? raw : []);
        setShifts(templates);
      }
      if (assignRes.status === 'fulfilled') {
        const raw = assignRes.value.data?.data || assignRes.value.data || [];
        const list = raw.assignments || (Array.isArray(raw) ? raw : []);
        setAssignments(list);
      }
      if (empRes.status === 'fulfilled') {
        setEmployees(empRes.value || []);
      }
      if (inchargeRes.status === 'fulfilled') {
        const raw = inchargeRes.value.data?.data || inchargeRes.value.data || {};
        setInchargeOverview(Array.isArray(raw.incharges) ? raw.incharges : []);
        setShiftOverview(Array.isArray(raw.shifts) ? raw.shifts : []);
        setCompanyTeams(Array.isArray(raw.teams) ? raw.teams : []);
      }
      if (companyRes.status === 'fulfilled') {
        const company = companyRes.value.data?.data || companyRes.value.data || {};
        const offs = company.settings?.weeklyOffDays;
        if (Array.isArray(offs) && offs.length) setCompanyOffDays(offs.map(Number));
      }
    } catch (err) {
      console.error('Roster data could not be loaded. Refresh the page and try again.', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleCreateDepartment = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setFeedback(null);
      await apiClient.post('/departments', {
        ...deptForm,
        headOfDepartment: deptForm.headOfDepartment || null,
      });
      setFeedback({ text: 'The department was created and is ready to use.', ok: true });
      setIsDeptModalOpen(false);
      setDeptForm({ name: '', code: '', description: '', headOfDepartment: '' });
      fetchData();
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'Department could not be created. Check the details and try again.',
        ok: false,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateDepartment = async (e) => {
    e.preventDefault();
    if (!editingDepartment) return;

    try {
      setSubmitting(true);
      setFeedback(null);
      await apiClient.put(`/departments/${editingDepartment._id}`, {
        name: deptForm.name.trim(),
        headEmployeeId: deptForm.headOfDepartment || null,
      });
      setFeedback({ text: 'The department details were saved.', ok: true });
      setIsDeptModalOpen(false);
      setEditingDepartment(null);
      setDeptForm({ name: '', code: '', description: '', headOfDepartment: '' });
      fetchData();
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'Department could not be updated. Check the details and try again.',
        ok: false,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeactivateDepartment = async (department) => {
    if (!window.confirm(`Deactivate ${department.name}? It will remain visible in the inactive list.`)) return;

    try {
      setSubmitting(true);
      setFeedback(null);
      await apiClient.patch(`/departments/${department._id}/deactivate`);
      setFeedback({ text: `${department.name} was deactivated and kept for historical records.`, ok: true });
      fetchData();
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'The department could not be deactivated. Move its employees first if needed.',
        ok: false,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openCreateDepartment = () => {
    setEditingDepartment(null);
    setDeptForm({ name: '', code: '', description: '', headOfDepartment: '' });
    setIsDeptModalOpen(true);
  };

  const openEditDepartment = (department) => {
    setEditingDepartment(department);
    setDeptForm({
      name: department.name || '',
      code: department.code || '',
      description: department.description || '',
      headOfDepartment: department.headOfDepartment?._id || department.headOfDepartment || '',
    });
    setIsDeptModalOpen(true);
  };

  const visibleDepartments = departments.filter((department) => {
    if (departmentFilter === 'ALL') return true;
    return departmentFilter === 'ACTIVE' ? department.isActive !== false : department.isActive === false;
  });

  const handleCreateShift = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setFeedback(null);
      const payload = {
        name: shiftForm.name.trim(),
        startTime: shiftForm.startTime,
        endTime: shiftForm.endTime,
        gracePeriodOverride: Number(shiftForm.gracePeriodOverride) || 0,
        isNightShift: Boolean(shiftForm.isNightShift),
        weeklyOffDays: shiftForm.weeklyOffDays,
        isFlexibleTiming: Boolean(shiftForm.isFlexibleTiming),
        requiredWorkMinutes: Number(shiftForm.requiredWorkMinutes) || 480,
        inchargeId: shiftForm.inchargeId || null,
      };

      await apiClient.post('/shifts/templates', payload);
      setFeedback({ text: 'The shift was created. Assign it to employees when you are ready.', ok: true });
      setIsShiftModalOpen(false);
      setEditingShift(null);
      setShiftForm({ ...emptyShiftForm(), weeklyOffDays: companyOffDays });
      fetchData();
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'The shift could not be created. Check the name and times, then try again.',
        ok: false,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveShift = async (e) => {
    if (!editingShift) return handleCreateShift(e);
    e.preventDefault();
    try {
      setSubmitting(true);
      setFeedback(null);
      await apiClient.patch(`/shifts/templates/${editingShift._id}`, {
        name: shiftForm.name.trim(),
        startTime: shiftForm.startTime,
        endTime: shiftForm.endTime,
        gracePeriodOverride: Number(shiftForm.gracePeriodOverride) || 0,
        isNightShift: Boolean(shiftForm.isNightShift),
        weeklyOffDays: shiftForm.weeklyOffDays,
        isFlexibleTiming: Boolean(shiftForm.isFlexibleTiming),
        requiredWorkMinutes: Number(shiftForm.requiredWorkMinutes) || 480,
        inchargeId: shiftForm.inchargeId || null,
      });
      setFeedback({ text: 'The shift details were saved.', ok: true });
      setIsShiftModalOpen(false);
      setEditingShift(null);
      setShiftForm({ ...emptyShiftForm(), weeklyOffDays: companyOffDays });
      fetchData();
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'Shift template could not be updated. Check the details and try again.',
        ok: false,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openCreateShift = () => {
    setEditingShift(null);
    setShiftForm({ ...emptyShiftForm(), weeklyOffDays: companyOffDays });
    setIsShiftModalOpen(true);
  };

  const openEditShift = (shift) => {
    setEditingShift(shift);
    setShiftForm({
      name: shift.name || '',
      startTime: shift.startTime || '09:00',
      endTime: shift.endTime || '18:00',
      gracePeriodOverride: shift.gracePeriodOverride ?? 15,
      isNightShift: Boolean(shift.isNightShift),
      weeklyOffDays: Array.isArray(shift.weeklyOffDays) ? shift.weeklyOffDays : [0],
      isFlexibleTiming: Boolean(shift.isFlexibleTiming),
      requiredWorkMinutes: shift.requiredWorkMinutes || 480,
      inchargeId: shift.inchargeId?._id || shift.inchargeId || '',
    });
    setIsShiftModalOpen(true);
  };

  const handleDeactivateShift = async (shift) => {
    if (!window.confirm(`Deactivate ${shift.name}? Existing history stays available, and new assignments will stop using it.`)) return;
    try {
      setSubmitting(true);
      setFeedback(null);
      await apiClient.patch(`/shifts/templates/${shift._id}`, { isActive: false });
      setFeedback({ text: `${shift.name} was deactivated.`, ok: true });
      fetchData();
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'The shift could not be deactivated. Reassign employees who still use it.',
        ok: false,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateAssignment = async (e) => {
    e.preventDefault();
    if (!editingAssignment) return;
    try {
      setSubmitting(true);
      setFeedback(null);
      await apiClient.patch(`/shifts/assignments/${editingAssignment._id}`, {
        inchargeId: assignForm.inchargeId || null,
        endDate: assignForm.endDate || null,
      });
      setFeedback({ text: 'Shift assignment updated.', ok: true });
      setEditingAssignment(null);
      fetchData();
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'Assignment could not be updated. Check the details and try again.',
        ok: false,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseAssignment = async (assignment) => {
    if (!window.confirm('End this shift assignment today?')) return;
    try {
      setSubmitting(true);
      setFeedback(null);
      await apiClient.patch(`/shifts/assignments/${assignment._id}`, {
        endDate: companyToday,
        status: 'COMPLETED',
      });
      setFeedback({ text: 'Shift assignment closed.', ok: true });
      fetchData();
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'The shift assignment could not be closed. Refresh the page and try again.',
        ok: false,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openEditAssignment = (assignment) => {
    setEditingAssignment(assignment);
    setAssignForm({
      employeeId: assignment.employeeId?._id || assignment.employeeId || '',
      shiftTemplateId: assignment.shiftTemplateId?._id || assignment.shiftTemplateId || '',
      inchargeId: assignment.inchargeId?._id || assignment.inchargeId || '',
      startDate: isoDate(assignment.startDate) || companyToday,
      endDate: isoDate(assignment.endDate),
    });
  };

  const handleAssignShift = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setFeedback(null);

      const payload = {
        employeeId: assignForm.employeeId,
        shiftTemplateId: assignForm.shiftTemplateId,
        startDate: assignForm.startDate,
        ...(assignForm.endDate ? { endDate: assignForm.endDate } : {}),
        ...(assignForm.inchargeId ? { inchargeId: assignForm.inchargeId } : {}),
      };

      await apiClient.post('/shifts/assignments', payload);
      setFeedback({ text: 'The shift and incharge were assigned.', ok: true });
      setIsAssignModalOpen(false);
      setAssignForm({
        employeeId: '',
        shiftTemplateId: '',
        inchargeId: '',
        startDate: companyToday,
        endDate: '',
      });
      fetchData();
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'The shift could not be assigned. Check the employee and dates, then try again.',
        ok: false,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#101828] pb-12">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E4E7EC] gap-4">
        <div>
          <span className="text-[10px] font-mono tracking-widest text-[#475467] uppercase font-semibold">
            ORGANIZATION ARCHITECTURE // ROTATIONS & SUPERVISION
          </span>
          <h1 className="text-2xl font-serif font-bold tracking-tight text-[#101828] mt-0.5">
            Shift Rostering & Department Structure
          </h1>
          <p className="text-xs text-[#475467] mt-0.5">
            Assign shifts to employees, nominate Shift Incharges, and manage operational templates.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
            {canManageShifts && (
              <>
            <button
              onClick={() => {
                setAssignForm({
                  employeeId: '',
                  shiftTemplateId: '',
                  inchargeId: '',
                  startDate: companyToday,
                  endDate: '',
                });
                setIsAssignModalOpen(true);
              }}
              className="px-3.5 py-1.5 bg-[#1570EF] hover:bg-[#1570EF] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs"
            >
              + ASSIGN SHIFT & INCHARGE
            </button>
            <button
              onClick={openCreateShift}
              className="px-3.5 py-1.5 bg-[#1570EF] hover:bg-[#175CD3] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs"
            >
              + CONFIGURE SHIFT
            </button>
              </>
            )}
            {canManageDepartments && (
            <button
              onClick={openCreateDepartment}
              className="px-3.5 py-1.5 bg-[#F8FAFC] hover:bg-[#EFF4FF] border border-[#E4E7EC] text-[#1570EF] text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs"
            >
              + NEW DEPARTMENT
            </button>
            )}
          </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div className={`p-3 text-xs font-mono rounded border ${
          feedback.ok
            ? 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]'
            : 'bg-[#F7D4D6] border-[#F7D4D6] text-[#EE0000]'
        }`}>
          {feedback.ok ? '✓ ' : '⚠️ '}
          {feedback.text}
        </div>
      )}

      {/* Tab Navigation */}
      <div className="flex gap-2 border-b border-[#E4E7EC]">
        <button
          onClick={() => {
            setActiveTab('ROSTER');
            setSelectedShiftKey('');
            setShowAssignmentHistory(false);
            setRosterDepartmentId('');
            fetchData();
          }}
          className={`pb-2.5 px-3 text-xs font-mono font-bold tracking-wider cursor-pointer border-b-2 transition-colors ${
            activeTab === 'ROSTER'
              ? 'border-[#1570EF] text-[#1570EF]'
              : 'border-transparent text-[#475467] hover:text-[#101828]'
          }`}
        >
          ACTIVE ROSTER & INCHARGES ({shiftOverview.length})
        </button>
        <button
          onClick={() => setActiveTab('INCHARGES')}
          className={`pb-2.5 px-3 text-xs font-mono font-bold tracking-wider cursor-pointer border-b-2 transition-colors ${
            activeTab === 'INCHARGES'
              ? 'border-[#1570EF] text-[#1570EF]'
              : 'border-transparent text-[#475467] hover:text-[#101828]'
          }`}
        >
          SQUAD TEAMS ({companyTeams.length})
        </button>
        <button
          onClick={() => setActiveTab('PLANNER')}
          className={`pb-2.5 px-3 text-xs font-mono font-bold tracking-wider cursor-pointer border-b-2 transition-colors ${
            activeTab === 'PLANNER'
              ? 'border-[#1570EF] text-[#1570EF]'
              : 'border-transparent text-[#475467] hover:text-[#101828]'
          }`}
        >
          SHIFT ROSTER PLANNER
        </button>
        <button
          onClick={() => setActiveTab('SHIFTS')}
          className={`pb-2.5 px-3 text-xs font-mono font-bold tracking-wider cursor-pointer border-b-2 transition-colors ${
            activeTab === 'SHIFTS'
              ? 'border-[#1570EF] text-[#1570EF]'
              : 'border-transparent text-[#475467] hover:text-[#101828]'
          }`}
        >
          SHIFT TEMPLATES ({shifts.length})
        </button>
        <button
          onClick={() => setActiveTab('DEPARTMENTS')}
          className={`pb-2.5 px-3 text-xs font-mono font-bold tracking-wider cursor-pointer border-b-2 transition-colors ${
            activeTab === 'DEPARTMENTS'
              ? 'border-[#1570EF] text-[#1570EF]'
              : 'border-transparent text-[#475467] hover:text-[#101828]'
          }`}
        >
          DEPARTMENTS ({departments.length})
        </button>
      </div>

      {activeTab === 'PLANNER' && <ShiftRosterPlanner onRosterSaved={fetchData} />}

      {activeTab === 'INCHARGES' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-lg border border-[#E4E7EC] bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#101828]">Team Hub squads</h2>
              <p className="text-[11px] text-[#475467]">Squad lead is not the reporting manager or the shift incharge. Shift staffing and incharge lists stay on Active Roster & Incharges.</p>
            </div>
            <input
              value={inchargeSearch}
              onChange={(event) => setInchargeSearch(event.target.value)}
              placeholder="Search squad, squad lead, incharge, or employee..."
              className="w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs sm:max-w-xs"
            />
          </div>
          {loading ? (
            <div className="rounded-lg border border-[#E4E7EC] bg-white p-8 text-center text-xs font-mono text-[#475467]">Loading squad teams...</div>
          ) : (
            <>
              <div className="rounded-lg border border-[#E4E7EC] bg-white p-4">
                <h3 className="text-xs font-bold text-[#101828]">Shift incharge groups</h3>
                <p className="mt-1 text-[11px] text-[#475467]">These groups come from Active Roster incharges, not Team Hub squad leads.</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {inchargeOverview.map((group) => (
                    <div key={String(group.inchargeId?._id || group.inchargeId || group.inchargeName)} className="rounded border border-[#E4E7EC] bg-[#F8FAFC] px-3 py-2">
                      <div className="text-xs font-bold text-[#101828]">{group.inchargeName || 'Unassigned incharge'}</div>
                      <div className="text-[10px] font-mono text-[#475467]">{group.employeeCount ?? (group.employees || []).length} people supervised</div>
                    </div>
                  ))}
                  {!inchargeOverview.length && (
                    <p className="text-[11px] text-[#475467]">No shift incharge groups on today's roster.</p>
                  )}
                </div>
              </div>
              {companyTeams.filter((team) => {
                const term = inchargeSearch.trim().toLowerCase();
                if (!term) return true;
                return [team.name, team.managerName, ...(team.members || []).map((member) => `${member.name} ${member.shiftName}`)].join(' ').toLowerCase().includes(term);
              }).map((team) => (
                <div key={team._id} className="overflow-hidden rounded-lg border border-[#E4E7EC] bg-white shadow-2xs">
                  <div className="border-b border-[#E4E7EC] bg-[#F8FAFC] px-4 py-3">
                    <div className="text-sm font-bold text-[#101828]">{team.name}</div>
                    <div className="text-[10px] font-mono text-[#475467]">Squad lead: {team.managerName} · {(team.members || []).length} members</div>
                  </div>
                  <div className="grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3">
                    {(team.members || []).map((member) => (
                      <div key={member.employeeId} className="rounded border border-[#E4E7EC] bg-[#F8FAFC] px-3 py-2">
                        <div className="text-xs font-bold text-[#101828]">{member.name}</div>
                        <div className="text-[10px] font-mono text-[#475467]">{member.shiftName}{member.shiftTime ? ` · ${member.shiftTime}` : ''}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {!companyTeams.length && (
                <div className="rounded-lg border border-[#E4E7EC] bg-white p-8 text-center text-xs text-[#475467]">
                  No Team Hub squads yet. Shift incharges are listed above and on Active Roster & Incharges.
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Tab 1: Live Shift Assignments & Incharges */}
      {activeTab === 'ROSTER' && !showAssignmentHistory && !selectedShift && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-lg border border-[#E4E7EC] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#101828]">Shifts on the active roster</h2>
              <p className="text-[11px] text-[#475467]">Open a shift to see who is working it, who the incharge is, and filter that list by department.</p>
            </div>
            <button type="button" onClick={() => setShowAssignmentHistory(true)} className="rounded border border-[#E4E7EC] px-3 py-2 text-[10px] font-mono font-bold text-[#1570EF]">
              ASSIGNMENT HISTORY
            </button>
          </div>
          {loading ? (
            <div className="rounded-lg border border-[#E4E7EC] bg-white p-8 text-center text-xs font-mono text-[#475467]">Loading shifts...</div>
          ) : shiftOverview.length === 0 ? (
            <div className="rounded-lg border border-[#E4E7EC] bg-white p-8 text-center text-xs text-[#475467]">
              Create a shift template, then assign employees with + ASSIGN SHIFT & INCHARGE.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {shiftOverview.map((shift) => (
                <button
                  key={shiftKeyOf(shift)}
                  type="button"
                  onClick={() => {
                    setSelectedShiftKey(shiftKeyOf(shift));
                    setRosterDepartmentId('');
                  }}
                  className="rounded-lg border border-[#E4E7EC] bg-white p-4 text-left shadow-2xs hover:border-[#1570EF]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-[#101828]">{shift.name}</div>
                      <div className="mt-1 font-mono text-xs text-[#1570EF]">{shift.startTime || '--:--'} → {shift.endTime || '--:--'}</div>
                    </div>
                    <span className="rounded bg-[#EFF4FF] px-2 py-1 text-[10px] font-mono font-bold text-[#1570EF]">
                      {shift.isNightShift ? 'NIGHT' : 'REGULAR'}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] text-[#475467]">
                    <div>Grace: {shift.gracePeriodOverride != null ? `${shift.gracePeriodOverride} mins` : 'Company default'}</div>
                    <div>Weekly off: {(shift.weeklyOffDays || []).map((day) => WEEKDAY_LABELS[day]).join(', ') || 'Company weekend'}</div>
                    <div>Incharge: {shift.cardInchargeName || shift.designatedInchargeName || (shift.incharges || []).map((group) => group.inchargeName).filter(Boolean).join(', ') || 'Not assigned'}</div>
                    <div>{shift.employeeCount || 0} {shift.employeeCount === 1 ? 'employee' : 'employees'}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'ROSTER' && !showAssignmentHistory && selectedShift && (
        <div className="space-y-4">
          <div className="rounded-lg border border-[#E4E7EC] bg-white p-4">
            <button type="button" onClick={() => setSelectedShiftKey('')} className="text-[10px] font-mono font-bold text-[#1570EF]">
              ← ALL SHIFTS
            </button>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="text-lg font-bold text-[#101828]">{selectedShift.name}</h2>
                <p className="mt-1 font-mono text-xs text-[#1570EF]">{selectedShift.startTime || '--:--'} → {selectedShift.endTime || '--:--'}</p>
                <p className="mt-2 text-[11px] text-[#475467]">
                  {selectedShift.isNightShift ? 'Night shift' : 'Regular shift'}
                  {' · '}
                  Grace {selectedShift.gracePeriodOverride != null ? `${selectedShift.gracePeriodOverride} mins` : 'company default'}
                  {' · '}
                  Weekly off {(selectedShift.weeklyOffDays || []).map((day) => WEEKDAY_LABELS[day]).join(', ') || 'company weekend'}
                  {selectedShift.isFlexibleTiming ? ` · Flexible ${selectedShift.requiredWorkMinutes || 0} mins` : ''}
                </p>
                <p className="mt-3 text-sm font-bold text-[#101828]">
                  Incharge: {selectedShift.cardInchargeName || selectedShift.designatedInchargeName || (selectedShift.incharges || []).map((group) => group.inchargeName).filter(Boolean).join(', ') || 'Not assigned'}
                </p>
                <p className="mt-1 text-[11px] text-[#475467]">Employees working this shift</p>
              </div>
              <SearchableSelect
                value={rosterDepartmentId}
                onChange={(event) => setRosterDepartmentId(event.target.value)}
                className="rounded border border-[#E4E7EC] bg-white px-3 py-2 text-xs"
              >
                <option value="">All departments</option>
                {departments.filter((department) => department.isActive !== false).map((department) => (
                  <option key={department._id} value={department._id}>{department.name}</option>
                ))}
              </SearchableSelect>
            </div>
          </div>
          <div className="overflow-hidden rounded-lg border border-[#E4E7EC] bg-white">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E7EC] bg-[#F8FAFC] text-[10px] font-mono uppercase tracking-wider text-[#475467]">
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Incharge</th>
                  <th className="py-3 px-4">From</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F4F7] text-xs">
                {selectedShiftEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center font-mono text-xs text-[#475467]">
                      {rosterDepartmentId ? 'No employees from this department are on this shift.' : 'No employees are on this shift yet.'}
                    </td>
                  </tr>
                ) : selectedShiftEmployees.map((employee) => {
                  const assignment = assignments.find((item) => String(item._id) === String(employee.assignmentId));
                  return (
                    <tr key={employee.assignmentId || employee.employeeId}>
                      <td className="py-3 px-4">
                        <div className="font-bold text-[#101828]">{employee.name}</div>
                        <div className="text-[10px] font-mono text-[#475467]">{employee.designation} · {employee.employeeCode || 'ID'}</div>
                      </td>
                      <td className="py-3 px-4 text-[#475467]">{employee.departmentName || 'No department'}</td>
                      <td className="py-3 px-4 text-[#475467]">{employee.inchargeName || 'Direct admin oversight'}</td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#475467]">{isoDate(employee.startDate) || '—'}</td>
                      <td className="py-3 px-4 text-right">
                        {canManageShifts && assignment && (
                          <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => openEditAssignment(assignment)} className="text-[10px] font-mono font-bold text-[#1570EF] hover:underline">EDIT</button>
                            <button type="button" onClick={() => handleCloseAssignment(assignment)} className="text-[10px] font-mono font-bold text-[#EE0000] hover:underline">END</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'ROSTER' && showAssignmentHistory && (
        <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden shadow-2xs">
          <div className="flex items-center justify-between gap-2 border-b border-[#E4E7EC] bg-[#F8FAFC] p-3">
            <button type="button" onClick={() => setShowAssignmentHistory(false)} className="text-[10px] font-mono font-bold text-[#1570EF]">
              ← SHIFTS
            </button>
            <div className="flex items-center gap-1">
            {[
              ['ACTIVE', 'Active'],
              ['HISTORY', 'History'],
              ['ALL', 'All'],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setAssignmentFilter(value)}
                className={`px-3 py-1.5 text-[10px] font-mono font-bold uppercase ${
                  assignmentFilter === value ? 'bg-[#101828] text-white' : 'text-[#475467]'
                }`}
              >
                {label}
              </button>
            ))}
            </div>
          </div>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4E7EC] bg-[#F8FAFC] text-[10px] font-mono uppercase tracking-wider text-[#475467]">
                <th className="py-3 px-4">Allocated Employee</th>
                <th className="py-3 px-4">Assigned Shift</th>
                <th className="py-3 px-4">Designated Shift Incharge</th>
                <th className="py-3 px-4">Effective Timeline</th>
                <th className="py-3 px-4 text-right">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F4F7] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center font-mono text-xs text-[#475467]">
                    Loading shift roster assignments...
                  </td>
                </tr>
              ) : visibleAssignments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center font-mono text-xs text-[#475467]">
                    No shift allocations recorded. Click "+ ASSIGN SHIFT & INCHARGE" to allocate personnel.
                  </td>
                </tr>
              ) : (
                visibleAssignments.map((item) => {
                  const emp = item.employeeId;
                  const shift = item.shiftTemplateId;
                  const incharge = item.inchargeId;

                  return (
                    <tr key={item._id} className="hover:bg-[#F8FAFC]/60 transition-colors">
                      {/* Employee Info */}
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[#101828]">
                          {emp ? `${emp.firstName || ''} ${emp.lastName || ''}`.trim() : 'Staff Member'}
                        </div>
                        <div className="text-[10px] font-mono text-[#475467]">
                          {emp?.designation || 'Staff'} • {emp?.employeeId || emp?.employeeCode || 'ID'}
                        </div>
                      </td>

                      {/* Shift Timing */}
                      <td className="py-3.5 px-4">
                        <span className="font-bold font-mono text-[#1570EF]">
                          {shift?.name || 'Assigned Shift'}
                        </span>
                        <div className="text-[10px] font-mono text-[#475467]">
                          {shift?.startTime} &rarr; {shift?.endTime}
                        </div>
                      </td>

                      {/* Incharge / Supervisor */}
                      <td className="py-3.5 px-4">
                        {incharge ? (
                          <div className="flex items-center gap-1.5">
                            <span className={`w-1.5 h-1.5 rounded-full ${isActiveEmployee(incharge) ? 'bg-[#1570EF]' : 'bg-[#EE0000]'}`}></span>
                            <div>
                              <div className="font-bold text-xs text-[#101828]">
                                {incharge.firstName} {incharge.lastName}
                              </div>
                              <div className="text-[9px] font-mono text-[#1570EF]">
                                {isActiveEmployee(incharge) ? (incharge.designation || 'Supervisor') : 'Incharge left — reassign'}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <span className="text-[10px] font-mono text-[#667085] italic">
                            Direct Admin Oversight
                          </span>
                        )}
                      </td>

                      {/* Timeline */}
                      <td className="py-3.5 px-4 font-mono text-[11px] text-[#475467]">
                        <div>From: {isoDate(item.startDate) || '—'}</div>
                        <div className="text-[10px] text-[#667085]">
                          {item.endDate ? `To: ${isoDate(item.endDate)}` : 'Continuous Schedule'}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4 text-right">
                        <span className={`inline-block px-2 py-0.5 text-[9px] font-mono rounded font-bold uppercase ${
                          item.status === 'ACTIVE'
                            ? 'bg-[#EFF4FF] text-[#1570EF] border border-[#EFF4FF]'
                            : 'bg-[#EFF4FF] text-[#1570EF] border border-[#E4E7EC]'
                        }`}>
                          {item.status || 'ACTIVE'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {canManageShifts && item.status === 'ACTIVE' && (
                          <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => openEditAssignment(item)} className="text-[10px] font-mono font-bold text-[#1570EF] hover:underline">
                              EDIT
                            </button>
                            <button type="button" onClick={() => handleCloseAssignment(item)} className="text-[10px] font-mono font-bold text-[#EE0000] hover:underline">
                              END
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 2: Shifts Templates */}
      {activeTab === 'SHIFTS' && (
        <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden shadow-2xs">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4E7EC] bg-[#F8FAFC] text-[10px] font-mono uppercase tracking-wider text-[#475467]">
                <th className="py-3 px-4">Shift Name</th>
                <th className="py-3 px-4">Timing Window</th>
                <th className="py-3 px-4">Incharge</th>
                <th className="py-3 px-4">Grace Override</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F4F7] text-xs">
              {shifts.map((s) => (
                <tr key={s._id} className="hover:bg-[#F8FAFC]/60 transition-colors">
                  <td className="py-3.5 px-4 font-bold text-[#101828]">
                    {s.name}
                    <div className="mt-1 flex flex-wrap gap-1">
                      {(s.weeklyOffDays || [0]).map((day) => (
                        <span key={day} className="rounded-full bg-[#EFF4FF] px-1.5 py-0.5 text-[9px] font-mono text-[#1570EF]">
                          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day]}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 font-mono font-semibold text-[#1570EF]">{s.startTime} &rarr; {s.endTime}</td>
                  <td className="py-3.5 px-4 text-[#475467]">
                    {s.inchargeId ? `${s.inchargeId.firstName || ''} ${s.inchargeId.lastName || ''}`.trim() || 'Assigned' : 'Not assigned'}
                  </td>
                  <td className="py-3.5 px-4 font-mono text-[#475467]">
                    {s.gracePeriodOverride !== null && s.gracePeriodOverride !== undefined ? `${s.gracePeriodOverride} mins` : 'Default (15m)'}
                  </td>
                  <td className="py-3.5 px-4 font-mono text-[10px]">
                    {s.isNightShift ? (
                      <span className="px-1.5 py-0.5 bg-[#101828] text-[#667085] rounded">NIGHT</span>
                    ) : (
                      <span className="px-1.5 py-0.5 bg-[#EFF4FF] text-[#1570EF] rounded">REGULAR</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="inline-block px-2 py-0.5 text-[9px] font-mono rounded font-bold bg-[#EFF4FF] text-[#1570EF] border border-[#EFF4FF]">
                      {s.isActive ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    {canManageShifts && (
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => openEditShift(s)} className="text-[10px] font-mono font-bold text-[#1570EF] hover:underline">
                          EDIT
                        </button>
                        {s.isActive !== false && (
                          <button type="button" onClick={() => handleDeactivateShift(s)} className="text-[10px] font-mono font-bold text-[#EE0000] hover:underline">
                            DEACTIVATE
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 3: Departments */}
      {activeTab === 'DEPARTMENTS' && (
        <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden shadow-2xs">
          <div className="flex flex-col gap-3 border-b border-[#E4E7EC] bg-[#F8FAFC] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#101828]">Department Directory</h2>
              <p className="text-[11px] text-[#475467]">Inactive departments remain available for historical references.</p>
            </div>
            <div className="flex items-center gap-1 rounded border border-[#E4E7EC] bg-white p-1">
              {[
                ['ACTIVE', 'Active'],
                ['INACTIVE', 'Inactive'],
                ['ALL', 'All'],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setDepartmentFilter(value)}
                  className={`px-3 py-1.5 text-[10px] font-mono font-bold uppercase tracking-wide ${
                    departmentFilter === value ? 'bg-[#101828] text-white' : 'text-[#475467] hover:bg-[#F8FAFC]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4E7EC] bg-[#F8FAFC] text-[10px] font-mono uppercase tracking-wider text-[#475467]">
                <th className="py-3 px-4">Department Name</th>
                <th className="py-3 px-4">Unit Code</th>
                <th className="py-3 px-4">Head of Department</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F4F7] text-xs">
              {visibleDepartments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center font-mono text-xs text-[#475467]">
                    No {departmentFilter.toLowerCase()} departments found.
                  </td>
                </tr>
              ) : visibleDepartments.map((dept) => (
                <tr key={dept._id} className="hover:bg-[#F8FAFC]/60 transition-colors">
                  <td className="py-3.5 px-4 font-bold text-[#101828]">{dept.name}</td>
                  <td className="py-3.5 px-4 font-mono font-semibold text-[#1570EF]">{dept.code || 'DEPT'}</td>
                  <td className="py-3.5 px-4 text-[#475467]">
                    {dept.headOfDepartment
                      ? `${dept.headOfDepartment.firstName || ''} ${dept.headOfDepartment.lastName || ''}`.trim()
                      : 'Not assigned'}
                  </td>
                  <td className="py-3.5 px-4">
                    <span className={`inline-block px-2 py-0.5 text-[9px] font-mono rounded font-bold border ${
                      dept.isActive === false
                        ? 'bg-[#F7D4D6] text-[#EE0000] border-[#F7D4D6]'
                        : 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]'
                    }`}>
                      {dept.isActive === false ? 'INACTIVE' : 'ACTIVE'}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <div className="flex justify-end gap-2">
                      {canManageDepartments && (
                      <button
                        type="button"
                        onClick={() => openEditDepartment(dept)}
                        className="text-[10px] font-mono font-bold text-[#1570EF] hover:underline"
                      >
                        EDIT
                      </button>
                      )}
                      {canManageDepartments && dept.isActive !== false && (
                        <button
                          type="button"
                          onClick={() => handleDeactivateDepartment(dept)}
                          disabled={submitting}
                          className="text-[10px] font-mono font-bold text-[#EE0000] hover:underline disabled:opacity-50"
                        >
                          DEACTIVATE
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal 1: Assign Shift & Incharge */}
      {isAssignModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white border border-[#E4E7EC] rounded-lg shadow-xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E4E7EC] flex justify-between items-center bg-[#F8FAFC]">
              <div>
                <span className="text-[9px] font-mono uppercase tracking-wider text-[#475467] font-bold">ROSTER ALLOCATION</span>
                <h2 className="text-sm font-bold text-[#101828]">Assign Shift & Nominate Incharge</h2>
              </div>
              <button
                onClick={() => setIsAssignModalOpen(false)}
                className="text-[#475467] hover:text-[#101828] text-lg font-mono leading-none cursor-pointer"
              >
                &times;
              </button>
            </div>
            <form onSubmit={handleAssignShift} className="p-5 space-y-4 text-xs">
              
              {/* Select Employee */}
              <div>
                <label className="block text-[10px] font-mono uppercase text-[#475467] font-semibold mb-1">
                  Target Employee *
                </label>
                <SearchableSelect
                  required
                  value={assignForm.employeeId}
                  onChange={(e) => {
                    const employeeId = e.target.value;
                    const defaultInchargeId = designatedInchargeIdForShift(assignForm.shiftTemplateId)
                      || managerIdsOf(activeEmployees.find((item) => personId(item._id) === personId(employeeId)))[0]
                      || '';
                    setAssignForm({
                      ...assignForm,
                      employeeId,
                      inchargeId: assignForm.inchargeId || defaultInchargeId,
                    });
                  }}
                  className="w-full px-3 py-2 border border-[#E4E7EC] rounded focus:outline-none focus:border-[#1570EF] bg-[#F8FAFC]/30 font-sans text-xs"
                >
                  <option value="">Select Employee...</option>
                  {activeEmployees.map((emp) => (
                    <option key={emp._id} value={emp._id}>
                      {emp.firstName} {emp.lastName} ({emp.designation || 'Staff'} - {emp.employeeId || emp.employeeCode})
                    </option>
                  ))}
                </SearchableSelect>
              </div>

              {/* Select Shift Template */}
              <div>
                <label className="block text-[10px] font-mono uppercase text-[#475467] font-semibold mb-1">
                  Shift Schedule *
                </label>
                <SearchableSelect
                  required
                  value={assignForm.shiftTemplateId}
                  onChange={(e) => {
                    const shiftTemplateId = e.target.value;
                    setAssignForm({
                      ...assignForm,
                      shiftTemplateId,
                      inchargeId: designatedInchargeIdForShift(shiftTemplateId) || '',
                    });
                  }}
                  className="w-full px-3 py-2 border border-[#E4E7EC] rounded focus:outline-none focus:border-[#1570EF] bg-[#F8FAFC]/30 font-sans text-xs"
                >
                  <option value="">Select Shift Schedule...</option>
                  {activeShifts.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name} ({s.startTime} - {s.endTime})
                    </option>
                  ))}
                </SearchableSelect>
              </div>

              {/* Nominate Shift Incharge / Line Supervisor */}
              <div>
                <label className="block text-[10px] font-mono uppercase text-[#475467] font-semibold mb-1">
                  Designated Shift Incharge / Supervisor
                </label>
                <SearchableSelect
                  value={assignForm.inchargeId}
                  onChange={(e) => setAssignForm({ ...assignForm, inchargeId: e.target.value })}
                  className="w-full px-3 py-2 border border-[#E4E7EC] rounded focus:outline-none focus:border-[#1570EF] bg-[#F8FAFC]/30 font-sans text-xs"
                >
                  <option value="">Direct Admin Oversight (No Incharge)</option>
                  {inchargeOptionsFor(assignForm.employeeId, assignForm.shiftTemplateId).map(({ employee, label }) => (
                    <option key={employee._id} value={employee._id}>
                      {label}
                    </option>
                  ))}
                </SearchableSelect>
                <span className="text-[9px] text-[#475467] font-mono block mt-0.5">
                  The incharge will get real-time live monitoring of this employee on their dashboard.
                </span>
              </div>

              {/* Date Bounds */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-mono uppercase text-[#475467] font-semibold mb-1">
                    Start Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={assignForm.startDate}
                    onChange={(e) => setAssignForm({ ...assignForm, startDate: e.target.value })}
                    className="w-full px-3 py-2 border border-[#E4E7EC] rounded focus:outline-none focus:border-[#1570EF] bg-[#F8FAFC]/30 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase text-[#475467] font-semibold mb-1">
                    End Date (Optional)
                  </label>
                  <input
                    type="date"
                    min={assignForm.startDate}
                    value={assignForm.endDate}
                    onChange={(e) => setAssignForm({ ...assignForm, endDate: e.target.value })}
                    className="w-full px-3 py-2 border border-[#E4E7EC] rounded focus:outline-none focus:border-[#1570EF] bg-[#F8FAFC]/30 font-mono"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-[#E4E7EC] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAssignModalOpen(false)}
                  className="px-4 py-2 bg-white border border-[#E4E7EC] hover:bg-[#F8FAFC] text-xs font-mono rounded cursor-pointer"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-[#1570EF] hover:bg-[#1570EF] text-white text-xs font-mono font-bold rounded cursor-pointer disabled:opacity-50"
                >
                  {submitting ? 'ALLOCATING...' : 'CONFIRM ASSIGNMENT'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ShiftFormModal
        isOpen={isShiftModalOpen}
        form={shiftForm}
        onChange={setShiftForm}
        onClose={() => {
          setIsShiftModalOpen(false);
          setEditingShift(null);
          setShiftForm({ ...emptyShiftForm(), weeklyOffDays: companyOffDays });
        }}
        onSubmit={handleSaveShift}
        submitting={submitting}
        employees={shiftFormEmployees}
        assignedEmployees={editingShift ? employeesWorkingShift(editingShift._id) : []}
        currentInchargeName={
          shiftForm.inchargeId
            ? (
              (typeof editingShift?.inchargeId === 'object' && personId(editingShift.inchargeId) === personId(shiftForm.inchargeId)
                ? personLabel(editingShift.inchargeId)
                : '')
              || personLabel(activeEmployees.find((employee) => personId(employee._id) === personId(shiftForm.inchargeId)))
            )
            : ''
        }
        showAssignedEmployees={Boolean(editingShift)}
        title={editingShift ? 'Edit Shift Template' : 'Configure Shift Template'}
        submitLabel={editingShift ? 'SAVE CHANGES' : 'SAVE SHIFT TEMPLATE'}
      />

      {editingAssignment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form onSubmit={handleUpdateAssignment} className="w-full max-w-md space-y-4 rounded-lg border border-[#E4E7EC] bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#101828]">Update Shift Incharge</h2>
              <button type="button" onClick={() => setEditingAssignment(null)} className="text-lg text-[#475467]">&times;</button>
            </div>
            <label className="block text-[10px] font-mono uppercase text-[#475467] font-semibold">
              Designated Shift Incharge
              <SearchableSelect
                value={assignForm.inchargeId}
                onChange={(e) => setAssignForm({ ...assignForm, inchargeId: e.target.value })}
                className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs"
              >
                <option value="">Direct Admin Oversight (No Incharge)</option>
                {inchargeOptionsFor(assignForm.employeeId, assignForm.shiftTemplateId).map(({ employee, label }) => (
                  <option key={employee._id} value={employee._id}>
                    {label}
                  </option>
                ))}
              </SearchableSelect>
            </label>
            <label className="block text-[10px] font-mono uppercase text-[#475467] font-semibold">
              End Date
              <input
                type="date"
                min={assignForm.startDate}
                value={assignForm.endDate}
                onChange={(e) => setAssignForm({ ...assignForm, endDate: e.target.value })}
                className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 font-mono text-xs"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingAssignment(null)} className="rounded border border-[#E4E7EC] px-4 py-2 text-xs">CANCEL</button>
              <button type="submit" disabled={submitting} className="rounded bg-[#1570EF] px-4 py-2 font-mono text-xs font-bold text-white disabled:opacity-50">
                {submitting ? 'SAVING...' : 'SAVE ASSIGNMENT'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal 3: Create Department */}
      {isDeptModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white border border-[#E4E7EC] rounded-lg shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E4E7EC] flex justify-between items-center bg-[#F8FAFC]">
              <h2 className="text-sm font-bold text-[#101828]">
                {editingDepartment ? 'Edit Department' : 'Provision Department'}
              </h2>
              <button
                onClick={() => setIsDeptModalOpen(false)}
                className="text-[#475467] hover:text-[#101828] text-lg font-mono leading-none cursor-pointer"
              >
                &times;
              </button>
            </div>
            <form onSubmit={editingDepartment ? handleUpdateDepartment : handleCreateDepartment} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block text-[10px] font-mono uppercase text-[#475467] font-semibold mb-1">
                  Department Name *
                </label>
                <input
                  type="text"
                  required
                  value={deptForm.name}
                  onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                  placeholder="e.g. Quality Assurance"
                  className="w-full px-3 py-2 border border-[#E4E7EC] rounded focus:outline-none focus:border-[#1570EF] bg-[#F8FAFC]/30 font-sans"
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase text-[#475467] font-semibold mb-1">
                  Department Code *
                </label>
                <input
                  type="text"
                  required
                  value={deptForm.code}
                  onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value.toUpperCase() })}
                  placeholder="e.g. QA"
                  className="w-full px-3 py-2 border border-[#E4E7EC] rounded focus:outline-none focus:border-[#1570EF] bg-[#F8FAFC]/30 font-mono"
                  disabled={Boolean(editingDepartment)}
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase text-[#475467] font-semibold mb-1">
                  Head of Department (Optional)
                </label>
                <SearchableSelect
                  value={deptForm.headOfDepartment}
                  onChange={(e) => setDeptForm({ ...deptForm, headOfDepartment: e.target.value })}
                  className="w-full px-3 py-2 border border-[#E4E7EC] rounded focus:outline-none focus:border-[#1570EF] bg-[#F8FAFC]/30 font-sans text-xs"
                >
                  <option value="">No head assigned</option>
                  {activeEmployees.map((employee) => (
                    <option key={employee._id} value={employee._id}>
                      {employee.firstName} {employee.lastName} ({employee.designation || 'Employee'})
                    </option>
                  ))}
                </SearchableSelect>
              </div>

              <div>
                <label className="block text-[10px] font-mono uppercase text-[#475467] font-semibold mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={deptForm.description}
                  onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })}
                  placeholder="Operational scope of this department..."
                  className="w-full px-3 py-2 border border-[#E4E7EC] rounded focus:outline-none focus:border-[#1570EF] bg-[#F8FAFC]/30 font-sans"
                />
              </div>

              <div className="pt-3 border-t border-[#E4E7EC] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsDeptModalOpen(false)}
                  className="px-4 py-2 bg-white border border-[#E4E7EC] hover:bg-[#F8FAFC] text-xs font-mono rounded cursor-pointer"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white text-xs font-mono font-bold rounded cursor-pointer disabled:opacity-50"
                >
                  {submitting ? 'SAVING...' : editingDepartment ? 'SAVE DEPARTMENT' : 'CREATE DEPARTMENT'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}