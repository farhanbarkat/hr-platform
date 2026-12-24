export type ApiEnvelope<T> = {
  statusCode: number;
  data: T;
  message: string;
  success: boolean;
};

export type SessionUser = {
  _id: string;
  name?: string;
  email: string;
  role: string;
  mustChangePassword?: boolean;
  profileComplete?: boolean;
  permissions?: string[];
  company?: {
    name?: string;
    logo?: string;
    defaultTimezone?: string;
    timezone?: string;
    currency?: string;
    enabledModules?: string[];
  } | null;
};

export type AttendanceRecord = {
  _id: string;
  date: string;
  status: string;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  totalWorkingMinutes?: number;
  workedMinutes?: number;
  workedHours?: number;
  lateMinutes?: number;
  earlyLeaveMinutes?: number;
  overtimeMinutes?: number;
  isLate?: boolean;
  isHalfDay?: boolean;
  locationMode?: string | null;
  source?: string | null;
  leaveType?: {
    name?: string;
    code?: string;
    isPaid?: boolean;
  } | null;
  dayType?: string | null;
};

export type MyAttendanceSummary = {
  totalWorkingDays: number;
  presentOnTimeDays: number;
  lateDays: number;
  totalLateMinutes: number;
  halfDays: number;
  absentDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  leaveDays?: number;
  weeklyOffDays: number;
  totalWorkedHours: number;
  totalWorkedMinutes?: number;
};

export type MyAttendancePayload = {
  month: number;
  year: number;
  timezone?: string;
  summary: MyAttendanceSummary;
  records: AttendanceRecord[];
};

export type AssignedTask = {
  _id: string;
  title: string;
  description?: string;
  priority?: string;
  status: string;
  deadline?: string | null;
  isOverdue?: boolean;
};

export type CalendarEvent = {
  _id: string;
  title: string;
  description?: string;
  type?: string;
  startDate: string;
  endDate: string;
  isAllDay?: boolean;
  location?: string;
  meetingLink?: string;
  linkLabel?: string;
};

export type EssDashboard = {
  profile: {
    employeeId: string;
    employeeCode?: string;
    name: string;
    email: string;
    designation?: string;
    department?: string;
  };
  attendance: {
    totalLoggedDays: number;
    presentDays: number;
    absentDays: number;
    lateDays: number;
    leaveDays?: number;
    halfDays: number;
    currentMonthRecords: AttendanceRecord[];
  };
  leaves: {
    balances: LeaveBalance[];
    recentRequests: LeaveRequest[];
  };
  payslips: Payslip[];
  tasks: {
    activeCount: number;
    overdueCount: number;
    items: AssignedTask[];
  };
};

export type LeaveType = {
  _id: string;
  name: string;
  code: string;
  isPaid: boolean;
  isActive: boolean;
};

export type LeaveTypeReference = string | {
  _id?: string;
  name?: string;
  code?: string;
};

export type LeaveBalance = {
  _id: string;
  leaveTypeId?: LeaveTypeReference;
  leaveType?: string;
  allotted?: number;
  used?: number;
  pending?: number;
  remaining?: number;
};

export type LeaveRequest = {
  _id: string;
  employeeId?: string | {
    firstName?: string;
    lastName?: string;
    employeeCode?: string;
  };
  leaveTypeId?: LeaveTypeReference;
  startDate: string;
  endDate: string;
  totalDays?: number;
  dayType?: string;
  reason?: string;
  status: string;
  createdAt?: string;
};

export type NotificationItem = {
  _id: string;
  title?: string;
  message?: string;
  body?: string;
  type?: string;
  isRead: boolean;
  createdAt: string;
};

export type Payslip = {
  _id: string;
  period?: {
    year?: number;
    month?: number;
  };
  payPeriodMonth?: number;
  payPeriodYear?: number;
  netPay?: number | string | { $numberDecimal?: string };
  status?: string;
};

export type LoginSession = {
  user?: SessionUser;
  accessToken?: string;
  refreshToken?: string;
  requires2FA?: boolean;
  isEnrolled?: boolean;
  challengeToken?: string;
};
