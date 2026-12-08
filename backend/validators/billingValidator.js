const { body, param } = require('express-validator');

const createInvoiceValidation = [
  body('studentId').isMongoId().withMessage('Valid studentId is required'),
  body('title').trim().notEmpty().withMessage('Fee title is required').isLength({ max: 160 }),
  body('totalAmount')
    .isFloat({ min: 0.01 })
    .withMessage('Total amount must be greater than 0'),
  body('dueDate').isISO8601().withMessage('Valid dueDate is required'),
  body('notes').optional().trim().isLength({ max: 300 }),
];

const recordPaymentValidation = [
  body('invoiceId').isMongoId().withMessage('Valid invoiceId is required'),
  body('amount')
    .isFloat({ min: 0.01 })
    .withMessage('Payment amount must be greater than 0'),
  body('paymentMethod')
    .isIn(['cash', 'upi', 'card', 'online'])
    .withMessage('Payment method must be cash, upi, card, or online'),
  body('referenceNumber').optional().trim().isLength({ max: 100 }),
  body('notes').optional().trim().isLength({ max: 300 }),
];

const sendRemindersValidation = [
  body('mode')
    .optional()
    .isIn(['selected', 'all_pending', 'overdue'])
    .withMessage('Invalid reminder mode'),
  body('invoiceIds').optional().isArray(),
  body('invoiceIds.*').optional().isMongoId(),
  body('sendEmail').optional().isBoolean(),
];

const invoiceIdParamValidation = [
  param('id').isMongoId().withMessage('Invalid ID parameter'),
];

module.exports = {
  createInvoiceValidation,
  recordPaymentValidation,
  sendRemindersValidation,
  invoiceIdParamValidation,
};

