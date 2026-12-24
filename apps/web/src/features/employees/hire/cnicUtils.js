import { localTodayIso } from '../../../lib/localDate.js';

const PK_CNIC_RE = /^(\d{5})-?(\d{7})-?(\d)$/;

export const normalizePkCnic = (value) => {
  const raw = String(value || '').trim().replace(/\s/g, '');
  const match = raw.match(PK_CNIC_RE);
  if (!match) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
};

export const isValidPkCnic = (value) => Boolean(normalizePkCnic(value));

export const emptyHireForm = () => ({
  firstName: '',
  lastName: '',
  email: '',
  cnic: '',
  phone: '',
  employeeId: `EMP-${Math.floor(1000 + Math.random() * 9000)}`,
  dateOfJoining: localTodayIso(),
  designation: '',
  departmentId: '',
  managerId: '',
  role: 'EMPLOYEE',
  customRoleId: '',
  shiftId: '',
  workMode: 'ON_SITE',
  allowRemoteAttendance: false,
  remoteAccessUntil: '',
  basicSalary: '',
  salaryTypeId: '',
  allowances: [],
  excludeFromPayroll: false,
});
