import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import { swaggerSpec } from './src/config/swagger.js';

import { enforceReadOnlyImpersonation } from './src/middlewares/readOnly.middleware.js';
import { errorHandler } from './src/middlewares/error.middleware.js';

// Routers Import
import authRouter from './src/routes/auth.routes.js';
import superAdminRouter from './src/routes/superAdmin.routes.js';
import superAdminAdvancedRouter from './src/routes/superAdminAdvanced.routes.js';
import departmentRouter from './src/routes/department.routes.js';
import roleOverrideRouter from './src/routes/roleCapabilityOverride.routes.js';
import companyRouter from './src/routes/company.routes.js';
import employeeRouter from './src/routes/employee.routes.js';
import documentRouter from './src/routes/document.routes.js';
import attendanceRouter from './src/routes/attendance.routes.js';
import leaveRoutes from './src/routes/leave.routes.js';
import salaryStructureRouter from './src/routes/salaryStructure.routes.js';
import salaryTypeRouter from './src/routes/salaryType.routes.js';
import payrollRoutes from './src/routes/payroll.routes.js';
import payslipRouter from './src/routes/payslip.routes.js';
import calendarRoutes from './src/routes/calendar.routes.js';
import taskRoutes from './src/routes/task.routes.js';
import essRouter from './src/routes/ess.routes.js';
import expenseClaimRouter from './src/routes/expenseClaim.routes.js';
import customRoleRouter from './src/routes/customRole.routes.js';
import announcementRouter from './src/routes/announcement.routes.js';
import notificationRouter from './src/routes/notification.routes.js';
import letterTemplateRouter from './src/routes/letterTemplate.routes.js';
import offboardingRouter from './src/routes/offboarding.routes.js';
import shiftRouter from './src/routes/shift.routes.js';
import shiftInchargeRouter from './src/routes/shiftIncharge.routes.js';
import shiftSwapRouter from './src/routes/shiftSwap.routes.js';
import taskAttachmentRouter from './src/routes/taskAttachment.routes.js';
import taskTimeLogRouter from './src/routes/taskTimeLog.routes.js';
import teamRouter from './src/routes/team.routes.js';
import loanRouter from './src/routes/loan.routes.js';
import taxSlabRouter from './src/routes/taxSlab.routes.js';
import taxCertificateRouter from './src/routes/taxCertificate.routes.js';
import helpdeskRouter from './src/routes/helpdesk.routes.js';
import chatRouter from './src/routes/chat.routes.js';
import promotionRouter from './src/routes/promotion.routes.js';
import monthlyTelemetryRouter from './src/routes/monthlyTelemetry.routes.js';

const app = express();

const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  process.env.FRONTEND_URL,
].filter(Boolean);

const corsOptions = {
  origin: function (origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Blocked by CORS policy'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'x-tenant-id'],
};

// 1. CORS MIDDLEWARE SABSE PEHLE HONA CHAHIYE:
app.use(cors(corsOptions));
app.options(/(.*)/, cors(corsOptions));

// 2. AB ROUTES LIKHEIN (Ab in sab par CORS headers lagenge):
app.get('/api/v1/health', (req, res) => {
  res.status(200).json({
    status: 'OPERATIONAL',
    nodeRegion: process.env.AWS_REGION || 'local',
    tlsStandard: 'TLS 1.3 / AES-256-GCM',
    timestamp: new Date().toISOString(),
  });
});

app.use(express.json({ limit: '16kb' }));
app.use(express.urlencoded({ extended: true, limit: '16kb' }));
app.use(express.static('public'));
app.use(cookieParser());

// Swagger UI Endpoint (Dev & Staging)
if (process.env.NODE_ENV !== 'production') {
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
  
  // Raw JSON spec (useful for frontend code-gen tools)
  app.get('/api-docs.json', (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.send(swaggerSpec);
  });
}

// Auth & Super Admin routes
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/super-admin', superAdminRouter);
app.use('/api/v1/super-admin/advanced', superAdminAdvancedRouter);

// Organization & Department routes
app.use('/api/v1/companies', companyRouter);
app.use('/api/v1/company', companyRouter);
app.use('/api/v1/departments', departmentRouter);
app.use('/api/v1/calendar', calendarRoutes);
app.use('/api/v1/role-overrides', roleOverrideRouter);
app.use('/api/v1/custom-roles', customRoleRouter);

// Protected tenant/company routes (with read-only guard applied)
app.use('/api/v1/employees', enforceReadOnlyImpersonation, employeeRouter);
app.use('/api/v1/documents', documentRouter);
app.use('/api/v1/attendance', attendanceRouter);
app.use('/api/v1/reports/monthly-telemetry', monthlyTelemetryRouter);
app.use('/api/v1/tasks', taskRoutes);

// Leaves & Salary types routes
app.use('/api/v1/leaves', leaveRoutes);
// The mobile app calls /leave/* (singular); serve the same routes there.
app.use('/api/v1/leave', leaveRoutes);
app.use('/api/v1/salary-structures', salaryStructureRouter);
app.use('/api/v1/salary-types', salaryTypeRouter);  

// Payroll & Payslips routes
app.use('/api/v1/payroll', payrollRoutes);
app.use('/api/v1/payslips', payslipRouter);

// ESS Portal routes
app.use('/api/v1/ess', essRouter);

// Expense Claims Route
app.use('/api/v1/expenses', expenseClaimRouter);

// Announcements & Notifications routes
app.use('/api/v1/announcements', announcementRouter);
app.use('/api/v1/notifications', notificationRouter);

// Letter Templates Route (TICKET-022B1)
app.use('/api/v1/letter-templates', letterTemplateRouter);

// Offboarding, Resignations & Exit Lifecycle (TICKET-022C)
app.use('/api/v1/offboarding', offboardingRouter);

// Shift Management & Scheduling (TICKET-023)
app.use('/api/v1/shifts', shiftRouter);

// Shift Incharge Real-Time Dashboard Route (TICKET-024)
app.use('/api/v1/shift-incharge', shiftInchargeRouter);

// Shift Swap Requests (TICKET-025)
app.use('/api/v1/shift-swaps', shiftSwapRouter);

// Task Attachments (TICKET-026)
app.use('/api/v1/task-attachments', taskAttachmentRouter);

// Task Time Tracking (TICKET-027)
app.use('/api/v1/task-time-logs', taskTimeLogRouter);

// Team Dashboards & Discussions (TICKET-028)
app.use('/api/v1/teams', teamRouter);

// Loan Management (TICKET-029)
app.use('/api/v1/loans', loanRouter);

// Tax Slabs & Progressive Calculation (TICKET-031)
app.use('/api/v1/tax-slabs', taxSlabRouter);

// Tax Certificate Routes (TICKET-032)
app.use('/api/v1/tax-certificates', taxCertificateRouter);

app.use('/api/v1/helpdesk', helpdeskRouter);

// Under your API v1 routes block:
app.use('/api/v1/chat', chatRouter);
app.use('/api/v1/promotions', promotionRouter);

// Global Error Handler
app.use(errorHandler); 


export default app;