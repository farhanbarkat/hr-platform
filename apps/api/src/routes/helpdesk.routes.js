import { Router } from 'express';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requirePermission } from '../middlewares/rbac.middleware.js';
import {
  raiseTicket,
  getMyTickets,
  getTriageQueue,
  getTicketDetails,
  updateTicketTriage,
  addTicketComment,
  getHelpdeskAgents,
} from '../controllers/helpdesk.controller.js';
import { requireModule } from '../middlewares/entitlement.middleware.js';

const router = Router();

router.use(verifyJWT, tenantMiddleware);
router.use(requireModule('HELPDESK'));

// Employee ESS Routes
router.post('/raise', raiseTicket);
router.get('/my-tickets', getMyTickets);

// HR / Admin Triage Routes must precede the dynamic ticket route.
router.get(
  '/queue/triage',
  requirePermission('helpdesk.read'),
  getTriageQueue
);
router.get('/tickets', requirePermission('helpdesk.read'), getTriageQueue);
router.get('/agents', requirePermission('helpdesk.read'), getHelpdeskAgents);
router.patch(
  '/:ticketId/triage',
  requirePermission('helpdesk.update'),
  updateTicketTriage
);
router.patch(
  '/tickets/:ticketId/assign',
  requirePermission('helpdesk.update'),
  updateTicketTriage
);
router.patch(
  '/tickets/:ticketId/status',
  requirePermission('helpdesk.update'),
  updateTicketTriage
);

// Shared / Collaborative Thread Routes
router.get('/:ticketId', getTicketDetails);
router.post('/:ticketId/comments', addTicketComment);
router.post('/tickets/:ticketId/comments', requirePermission('helpdesk.comment'), addTicketComment);

export default router;