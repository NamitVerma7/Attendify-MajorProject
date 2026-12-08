const express = require('express');
const paymentController = require('../controllers/paymentController');
const { authenticate } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/rbacMiddleware');
const validateRequest = require('../middleware/validateRequest');
const { ROLES } = require('../config/constants');
const {
  recordPaymentValidation,
  invoiceIdParamValidation,
} = require('../validators/billingValidator');

const router = express.Router();

router.use(authenticate);

router.get('/my', requireRoles(ROLES.STUDENT), paymentController.listMyPayments);

router.get(
  '/',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  paymentController.listPayments
);

router.post(
  '/manual',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  recordPaymentValidation,
  validateRequest,
  paymentController.recordManualPayment
);

router.get(
  '/:id/receipt',
  requireRoles(ROLES.STUDENT, ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  invoiceIdParamValidation,
  validateRequest,
  paymentController.downloadPaymentReceipt
);

module.exports = router;

