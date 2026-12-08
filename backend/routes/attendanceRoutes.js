const express = require('express');
const attendanceController = require('../controllers/attendanceController');
const { authenticate } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/rbacMiddleware');
const { qrLimiter } = require('../middleware/rateLimiter');
const validateRequest = require('../middleware/validateRequest');
const { ROLES } = require('../config/constants');
const {
  scanQrValidation,
  correctCheckoutValidation,
} = require('../validators/attendanceValidator');

const router = express.Router();

router.use(authenticate);

// Student endpoints
router.post(
  '/scan',
  requireRoles(ROLES.STUDENT),
  qrLimiter,
  scanQrValidation,
  validateRequest,
  attendanceController.scanAttendance
);
router.get('/my/status', requireRoles(ROLES.STUDENT), attendanceController.getMyStatus);
router.get('/my/history', requireRoles(ROLES.STUDENT), attendanceController.getMyHistory);
router.get('/my/calendar', requireRoles(ROLES.STUDENT), attendanceController.getMyMonthlyCalendar);

// Admin attendance monitoring & corrections
router.get(
  '/',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  attendanceController.listLibraryAttendance
);
router.patch(
  '/:id/correct-checkout',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  correctCheckoutValidation,
  validateRequest,
  attendanceController.correctCheckout
);

module.exports = router;

