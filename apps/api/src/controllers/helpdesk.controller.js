import mongoose from 'mongoose';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { HelpdeskTicket } from '../models/helpdeskTicket.model.js';
import { TicketComment } from '../models/ticketComment.model.js';
import { User } from '../models/user.model.js';
import { CustomRole } from '../models/customRole.model.js';

async function userHasHelpdeskDuty(user) {
  if (isHelpdeskOperator(user)) return true;
  if (!user?.customRoleId) return false;
  const customRole = await CustomRole.findById(user.customRoleId).select('permissions').lean();
  const permissions = customRole?.permissions || [];
  return permissions.includes('helpdesk.update') || permissions.includes('helpdesk.read');
}

const isHelpdeskOperator = (user) => {
  const permissions = Array.isArray(user?.permissions) ? user.permissions : [];
  return ['SUPER_ADMIN', 'COMPANY_ADMIN', 'HR', 'HELPDESK'].includes(String(user?.role || '').toUpperCase())
    || permissions.includes('*')
    || permissions.includes('helpdesk.update')
    || permissions.includes('helpdesk.read');
};

/**
 * Helper: Generate Tenant-Scoped Unique Ticket Identifier
 */
const generateTicketNumber = () => {
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  return `HD-${Date.now().toString().slice(-6)}-${randomSuffix}`;
};

/**
 * 1. Raise a Ticket (Employee ESS Flow)
 */
export const raiseTicket = asyncHandler(async (req, res) => {
  const companyId = new mongoose.Types.ObjectId(req.companyId);
  const raisedBy = new mongoose.Types.ObjectId(req.user._id);
  const { title, description, category, priority, attachedRecord } = req.body;

  if (!title || !description || !category) {
    throw new ApiError(400, 'Title, description, and category are required to create a ticket.');
  }

  const validCategories = ['PAYROLL', 'ATTENDANCE', 'LEAVE', 'BENEFITS', 'GENERAL_HR', 'IT_SUPPORT'];
  const validPriorities = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
  const normalizedCategory = String(category).trim().toUpperCase();
  const normalizedPriority = String(priority || 'MEDIUM').trim().toUpperCase();
  if (!validCategories.includes(normalizedCategory)) {
    throw new ApiError(400, 'Choose a valid ticket category.');
  }
  if (!validPriorities.includes(normalizedPriority)) {
    throw new ApiError(400, 'Choose a valid ticket priority.');
  }

  const validRecordTypes = ['PAYSLIP', 'ATTENDANCE', 'LEAVE_REQUEST', 'LOAN', 'NONE'];
  if (attachedRecord?.recordType && !validRecordTypes.includes(attachedRecord.recordType)) {
    throw new ApiError(400, 'This ticket is linked to a record type that is not supported.');
  }

  const ticket = await HelpdeskTicket.create({
    companyId,
    ticketNumber: generateTicketNumber(),
    title: String(title).trim(),
    description: String(description).trim(),
    category: normalizedCategory,
    priority: normalizedPriority,
    raisedBy,
    attachedRecord: attachedRecord || { recordType: 'NONE' },
  });

  const populated = await HelpdeskTicket.findById(ticket._id)
    .populate('raisedBy', 'firstName lastName email role employeeId')
    .populate('assignedTo', 'firstName lastName email role employeeId');

  return res.status(201).json(
    new ApiResponse(201, populated, 'Helpdesk ticket raised successfully.')
  );
});

/**
 * 2. Get Employee's Raised Tickets (ESS View)
 */
export const getMyTickets = asyncHandler(async (req, res) => {
  const companyId = new mongoose.Types.ObjectId(req.companyId);
  const raisedBy = new mongoose.Types.ObjectId(req.user._id);
  const { status, category } = req.query;

  const query = { companyId, raisedBy };
  if (status) query.status = status;
  if (category) query.category = category;

  const tickets = await HelpdeskTicket.find(query)
    .populate('assignedTo', 'firstName lastName email role employeeId')
    .sort({ createdAt: -1 });

  return res.status(200).json(
    new ApiResponse(200, tickets, 'Employee tickets retrieved successfully.')
  );
});

/**
 * 3. HR Queue / Triage View (Filtered by Status, Category, Priority, Assignee)
 */
export const getTriageQueue = asyncHandler(async (req, res) => {
  const companyId = new mongoose.Types.ObjectId(req.companyId);
  const { status, category, priority, assignedTo, page = 1, limit = 100 } = req.query;

  const query = { companyId };
  if (status) query.status = status;
  if (category) query.category = category;
  if (priority) query.priority = priority;
  if (assignedTo && mongoose.Types.ObjectId.isValid(assignedTo)) {
    query.assignedTo = new mongoose.Types.ObjectId(assignedTo);
  }

  const skip = (parseInt(page, 10) - 1) * parseInt(limit, 10);

  const [tickets, total] = await Promise.all([
    HelpdeskTicket.find(query)
      .populate('raisedBy', 'firstName lastName email role employeeId')
      .populate('assignedTo', 'firstName lastName email role employeeId')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit, 10)),
    HelpdeskTicket.countDocuments(query),
  ]);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        tickets,
        pagination: {
          total,
          page: parseInt(page, 10),
          pages: Math.ceil(total / parseInt(limit, 10)) || 1,
          limit: parseInt(limit, 10),
        },
      },
      'Helpdesk triage queue retrieved.'
    )
  );
});

/**
 * 4. Get Ticket Details by ID
 */
export const getTicketDetails = asyncHandler(async (req, res) => {
  const companyId = new mongoose.Types.ObjectId(req.companyId);
  const { ticketId } = req.params;
  const user = req.user;

  if (!mongoose.Types.ObjectId.isValid(ticketId)) {
    throw new ApiError(400, 'This ticket could not be opened. Refresh the page and try again.');
  }

  const ticket = await HelpdeskTicket.findOne({
    _id: new mongoose.Types.ObjectId(ticketId),
    companyId,
  })
    .populate('raisedBy', 'email role')
    .populate('assignedTo', 'email role');

  if (!ticket) {
    throw new ApiError(404, 'Ticket not found.');
  }

  const isRaiser = ticket.raisedBy._id.toString() === user._id.toString();
  const isAssigned = ticket.assignedTo?._id.toString() === user._id.toString();
  const isPrivileged = isHelpdeskOperator(user);

  if (!isRaiser && !isAssigned && !isPrivileged) {
    throw new ApiError(403, 'Unauthorized to view this ticket.');
  }

  const commentQuery = {
    companyId,
    ticketId: new mongoose.Types.ObjectId(ticketId),
  };
  if (!isPrivileged && !isAssigned) {
    commentQuery.isInternalNote = false;
  }

  const comments = await TicketComment.find(commentQuery)
    .populate('authorId', 'firstName lastName email role employeeId')
    .sort({ createdAt: 1 });

  return res.status(200).json(
    new ApiResponse(200, { ticket, comments }, 'Ticket details and thread retrieved.')
  );
});

/**
 * 5. Triage Update: Assign, Change Status, or Add Resolution (HR/Admin Only)
 */
export const updateTicketTriage = asyncHandler(async (req, res) => {
  const companyId = new mongoose.Types.ObjectId(req.companyId);
  const { ticketId } = req.params;
  const { status, assignedTo, priority, resolutionNotes } = req.body;

  if (!mongoose.Types.ObjectId.isValid(ticketId)) {
    throw new ApiError(400, 'This ticket could not be opened. Refresh the page and try again.');
  }

  const ticket = await HelpdeskTicket.findOne({
    _id: new mongoose.Types.ObjectId(ticketId),
    companyId,
  });

  if (!ticket) {
    throw new ApiError(404, 'Ticket not found.');
  }

  if (Object.prototype.hasOwnProperty.call(req.body, 'assignedTo')) {
    if (!assignedTo) {
      ticket.assignedTo = null;
    } else {
    if (!mongoose.Types.ObjectId.isValid(assignedTo)) {
      throw new ApiError(400, 'Choose a helpdesk agent from the list.');
    }
    const assignee = await User.findOne({
      _id: new mongoose.Types.ObjectId(assignedTo),
      companyId,
    });
    if (!assignee) {
      throw new ApiError(404, 'Assigned user does not exist in your company.');
    }
    if (!(await userHasHelpdeskDuty(assignee))) {
      throw new ApiError(400, 'Assign this ticket to Help Desk, HR, Company Admin, or someone with helpdesk duty.');
    }
    ticket.assignedTo = new mongoose.Types.ObjectId(assignedTo);
    }
  }

  if (status) {
    const validStatuses = ['OPEN', 'IN_PROGRESS', 'WAITING_ON_USER', 'RESOLVED', 'CLOSED'];
    if (!validStatuses.includes(status)) {
      throw new ApiError(400, 'Choose a valid ticket status.');
    }
    ticket.status = status;
    if (status === 'RESOLVED' || status === 'CLOSED') {
      ticket.resolvedAt = new Date();
    }
  }

  if (priority) {
    ticket.priority = priority;
  }

  if (resolutionNotes !== undefined) {
    ticket.resolutionNotes = resolutionNotes;
  }

  await ticket.save();

  const populated = await HelpdeskTicket.findById(ticket._id)
    .populate('raisedBy', 'firstName lastName email role employeeId')
    .populate('assignedTo', 'firstName lastName email role employeeId');

  return res.status(200).json(
    new ApiResponse(200, populated, 'Ticket updated successfully.')
  );
});

/**
 * 6. Add Comment to Ticket Thread
 */
export const addTicketComment = asyncHandler(async (req, res) => {
  const companyId = new mongoose.Types.ObjectId(req.companyId);
  const { ticketId } = req.params;
  const authorId = new mongoose.Types.ObjectId(req.user._id);
  const { body, isInternalNote = false } = req.body;

  if (!body || !body.trim()) {
    throw new ApiError(400, 'Comment body is required.');
  }

  if (!mongoose.Types.ObjectId.isValid(ticketId)) {
    throw new ApiError(400, 'This ticket could not be opened. Refresh the page and try again.');
  }

  const ticket = await HelpdeskTicket.findOne({
    _id: new mongoose.Types.ObjectId(ticketId),
    companyId,
  });

  if (!ticket) {
    throw new ApiError(404, 'Ticket not found.');
  }

  const isRaiser = ticket.raisedBy.toString() === authorId.toString();
  const isAssigned = ticket.assignedTo?.toString() === authorId.toString();
  const isPrivileged = isHelpdeskOperator(req.user);

  if (!isRaiser && !isAssigned && !isPrivileged) {
    throw new ApiError(403, 'Unauthorized to comment on this ticket.');
  }

  const internalFlag = isPrivileged ? Boolean(isInternalNote) : false;

  const comment = await TicketComment.create({
    companyId,
    ticketId: new mongoose.Types.ObjectId(ticketId),
    authorId,
    body: body.trim(),
    isInternalNote: internalFlag,
  });

  const populated = await TicketComment.findById(comment._id)
    .populate('authorId', 'firstName lastName email role employeeId');

  return res.status(201).json(
    new ApiResponse(201, populated, 'Comment added to ticket.')
  );
});

export const getHelpdeskAgents = asyncHandler(async (req, res) => {
  const users = await User.find({
    companyId: req.companyId,
    status: { $ne: 'disabled' },
  })
    .select('firstName lastName email role employeeId customRoleId')
    .populate('employeeId', 'firstName lastName employeeId departmentId')
    .sort({ firstName: 1, lastName: 1 })
    .lean();
  const agents = [];
  for (const user of users) {
    if (await userHasHelpdeskDuty(user)) agents.push(user);
  }

  return res.status(200).json(
    new ApiResponse(200, agents, 'Helpdesk agent directory retrieved.')
  );
});