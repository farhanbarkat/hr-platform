import { Router } from 'express';
import { deviceHandshake, deviceHeartbeat, devicePush } from '../controllers/iclock.controller.js';

const router = Router();

router.get('/cdata', deviceHandshake);
router.post('/cdata', devicePush);
router.get('/getrequest', deviceHeartbeat);
router.post('/devicecmd', deviceHeartbeat);
router.get('/devicecmd', deviceHeartbeat);

export default router;
