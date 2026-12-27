import { Employee } from '../models/employee.model.js';
import { User } from '../models/user.model.js';
import { NotificationService } from './notification.service.js';
import { companyToday, findActiveDelegation } from './approvalDelegation.service.js';
import { managerIdOf } from './teamScope.service.js';
import { emitApprovalChange } from '../sockets/realtime.js';

async function userIdForEmployee(employee) {
  if (!employee) return null;
  if (employee.userId) return employee.userId;
  const user = await User.findOne({ email: employee.email, companyId: employee.companyId }).select('_id').lean();
  return user?._id || null;
}

async function notifyUser({ companyId, userId, email, name, title, message, category = 'SYSTEM' }) {
  if (!userId && !email) return;
  await NotificationService.sendNotification({
    companyId,
    recipientId: userId,
    title,
    message,
    category,
    channels: email ? ['IN_APP', 'EMAIL'] : ['IN_APP'],
    emailDetails: email ? { to: email, subject: title, text: `Hello ${name || ''},\n\n${message}` } : null,
  });
}

export async function notifyEmployee(companyId, employeeId, title, message, category = 'SYSTEM') {
  emitApprovalChange(companyId, { category, title });
  const employee = await Employee.findOne({ _id: employeeId, companyId }).select('userId email firstName companyId').lean();
  if (!employee) return;
  await notifyUser({
    companyId,
    userId: await userIdForEmployee(employee),
    email: employee.email,
    name: employee.firstName,
    title,
    message,
    category,
  });
}

export async function notifyManagerAndDelegate(companyId, employee, title, message, category = 'SYSTEM') {
  emitApprovalChange(companyId, { category, title });
  const managerId = managerIdOf(employee);
  const recipients = [];
  if (managerId) {
    const manager = await Employee.findOne({ _id: managerId, companyId }).select('userId email firstName companyId').lean();
    if (manager) recipients.push(manager);
    const today = await companyToday(companyId);
    const delegation = await findActiveDelegation(companyId, managerId, today);
    if (delegation) {
      const delegate = await Employee.findOne({ _id: delegation.delegateEmployeeId, companyId })
        .select('userId email firstName companyId')
        .lean();
      if (delegate) recipients.push(delegate);
    }
  }
  if (!recipients.length) {
    await notifyHr(companyId, title, message, category);
    return;
  }
  for (const person of recipients) {
    await notifyUser({
      companyId,
      userId: await userIdForEmployee(person),
      email: person.email,
      name: person.firstName,
      title,
      message,
      category,
    });
  }
}

export async function notifyHr(companyId, title, message, category = 'SYSTEM') {
  emitApprovalChange(companyId, { category, title });
  let users = await User.find({ companyId, role: 'HR', status: 'active' }).select('_id email firstName').lean();
  if (!users.length) {
    users = await User.find({ companyId, role: 'COMPANY_ADMIN', status: 'active' }).select('_id email firstName').lean();
  }
  for (const user of users) {
    await notifyUser({
      companyId,
      userId: user._id,
      email: user.email,
      name: user.firstName,
      title,
      message,
      category,
    });
  }
}
