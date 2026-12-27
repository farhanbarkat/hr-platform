import { Router } from 'express';
import { getEssDashboard } from '../controllers/ess.controller.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requireModule } from '../middlewares/entitlement.middleware.js';

const router = Router();

router.use(verifyJWT);
router.use(tenantMiddleware);
router.use(requireModule('CORE_HR'));

// Aggregated ESS Dashboard (Single fast call for mobile & web ESS)
router.get('/dashboard', getEssDashboard);

export default router;