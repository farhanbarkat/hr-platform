import { Router } from 'express';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requirePermission } from '../middlewares/rbac.middleware.js';
import {
  createShiftTemplate,
  getShiftTemplates,
  updateShiftTemplate,
  assignShift,
  updateShiftAssignment,
  getShiftAssignments,
  getInchargeOverview,
  getRoster,
  bulkAssignRoster,
  overrideRosterDay,
  copyPreviousWeekRoster,
} from '../controllers/shift.controller.js';
import { requireModule } from '../middlewares/entitlement.middleware.js';

const router = Router();

router.use(verifyJWT, tenantMiddleware);
router.use(requireModule('SHIFTS_ROSTER'));

// Shift Templates Management (HR / Admin)
router.route('/templates')
  .post(requirePermission('calendar.manage'), createShiftTemplate)
  .get(getShiftTemplates);

router.route('/templates/:id')
  .patch(requirePermission('calendar.manage'), updateShiftTemplate);

// Shift Assignments (HR / Managers)
router.route('/assignments')
  .post(requirePermission('calendar.manage'), assignShift)
  .get(getShiftAssignments);

router.patch('/assignments/:id', requirePermission('calendar.manage'), updateShiftAssignment);
router.get('/incharge-overview', getInchargeOverview);

router.get('/roster', getRoster);
router.post('/roster/bulk-assign', bulkAssignRoster);
router.patch('/roster/day-override', overrideRosterDay);
router.post('/roster/copy-previous-week', copyPreviousWeekRoster);

export default router;
