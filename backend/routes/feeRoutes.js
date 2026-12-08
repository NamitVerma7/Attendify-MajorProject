const express = require('express');
const feeController = require('../controllers/feeController');
const { authenticate } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/rbacMiddleware');
const validateRequest = require('../middleware/validateRequest');
const { ROLES } = require('../config/constants');
const {
  createInvoiceValidation,
  sendRemindersValidation,
  invoiceIdParamValidation,
} = require('../validators/billingValidator');

const router = express.Router();

router.use(authenticate);

// Student fee dashboard
router.get('/my-dashboard', requireRoles(ROLES.STUDENT), feeController.getStudentFeeDashboard);

// Admin fee, invoice, reminder & revenue analytics
router.get(
  '/invoices',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  feeController.listInvoices
);
router.post(
  '/invoices',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  createInvoiceValidation,
  validateRequest,
  feeController.createInvoice
);
router.patch(
  '/invoices/:id/cancel',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  invoiceIdParamValidation,
  validateRequest,
  feeController.cancelInvoice
);

router.post(
  '/reminders',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  sendRemindersValidation,
  validateRequest,
  feeController.sendFeeReminders
);

router.post(
  '/reminders/run-sweep',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  feeController.runDueReminderSweepNow
);

router.get(
  '/analytics',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  feeController.getRevenueAnalytics
);

router.get(
  '/export',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  feeController.exportFeeReportExcel
);

module.exports = router;

