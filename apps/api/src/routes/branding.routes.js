import { Router } from 'express';
import { getCompanyLogo } from '../controllers/branding.controller.js';

const router = Router();

router.get('/:companyId/logo', getCompanyLogo);

export default router;
