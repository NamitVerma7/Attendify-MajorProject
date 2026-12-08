const express = require('express');
const qrController = require('../controllers/qrController');
const { authenticate } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/rbacMiddleware');
const validateRequest = require('../middleware/validateRequest');
const { ROLES } = require('../config/constants');
const { qrRoomValidation } = require('../validators/attendanceValidator');

const router = express.Router();

router.use(authenticate, requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN));

router.get('/', qrController.listQrCodes);

router.post('/static', qrRoomValidation, validateRequest, qrController.createStaticQr);
router.patch('/:id/deactivate', qrController.deactivateQrCode);

router.post('/dynamic/start', qrRoomValidation, validateRequest, qrController.issueDynamicQr);
router.post('/dynamic/refresh', qrRoomValidation, validateRequest, qrController.issueDynamicQr);
router.post('/dynamic/stop', qrRoomValidation, validateRequest, qrController.stopDynamicQrSession);

module.exports = router;

