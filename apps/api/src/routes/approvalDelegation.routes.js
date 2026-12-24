import { Router } from 'express';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import {
  cancelDelegation,
  createDelegation,
  listDelegationColleagues,
  listDelegations,
} from '../controllers/approvalDelegation.controller.js';

const router = Router();
router.use(verifyJWT);
router.use(tenantMiddleware);
router.get('/colleagues', listDelegationColleagues);
router.get('/', listDelegations);
router.post('/', createDelegation);
router.patch('/:id/cancel', cancelDelegation);

export default router;
