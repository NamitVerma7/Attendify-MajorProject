const express = require('express');
const reportController = require('../controllers/reportController');
const { authenticate } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/rbacMiddleware');
const { ROLES } = require('../config/constants');

const router = express.Router();

router.use(authenticate);

// Student personal exports
router.get('/my-attendance', requireRoles(ROLES.STUDENT), reportController.downloadMyAttendanceReport);
router.get('/my-fees', requireRoles(ROLES.STUDENT), reportController.downloadMyFeeReport);

// Admin analytics & reports
router.get(
  '/analytics',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  reportController.getAdminAnalytics
);
router.get(
  '/generate',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  reportController.generateAdminReport
);

module.exports = router;
