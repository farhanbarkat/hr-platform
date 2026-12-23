import { Router } from 'express';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { assignAsset, listAssets, returnAsset } from '../controllers/employeeAsset.controller.js';

const router = Router();
router.use(verifyJWT, tenantMiddleware);
router.get('/', listAssets);
router.post('/', assignAsset);
router.patch('/:id/return', returnAsset);

export default router;
