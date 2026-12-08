const { body, param } = require('express-validator');
const { MEMBERSHIP_STATUS } = require('../config/constants');

const createRoomValidation = [
  body('name').trim().notEmpty().withMessage('Room name is required').isLength({ min: 2, max: 100 }),
  body('code')
    .trim()
    .notEmpty()
    .withMessage('Room code is required')
    .matches(/^[A-Za-z0-9_-]{2,20}$/)
    .withMessage('Room code must be 2-20 alphanumeric/dash/underscore characters'),
  body('capacity').isInt({ min: 1, max: 1000 }).withMessage('Capacity must be between 1 and 1000'),
  body('floor').optional().trim().isLength({ max: 50 }),
  body('description').optional().trim().isLength({ max: 300 }),
];

const updateRoomValidation = [
  param('id').isMongoId().withMessage('Invalid room ID'),
  body('name').optional().trim().isLength({ min: 2, max: 100 }),
  body('capacity').optional().isInt({ min: 1, max: 1000 }),
  body('floor').optional().trim().isLength({ max: 50 }),
  body('description').optional().trim().isLength({ max: 300 }),
  body('isActive').optional().isBoolean(),
];

const createPlanValidation = [
  body('name').trim().notEmpty().withMessage('Plan name is required').isLength({ max: 100 }),
  body('durationType')
    .optional()
    .isIn(['monthly', 'quarterly', 'half_yearly', 'yearly', 'custom']),
  body('durationDays').isInt({ min: 1, max: 1825 }).withMessage('Duration days must be 1-1825'),
  body('price').isFloat({ min: 0 }).withMessage('Price must be 0 or greater'),
  body('accessTimings').optional().trim().isLength({ max: 100 }),
  body('description').optional().trim().isLength({ max: 400 }),
];

const assignMembershipValidation = [
  body('studentId').isMongoId().withMessage('Valid studentId is required'),
  body('planId').isMongoId().withMessage('Valid planId is required'),
  body('startDate').optional().isISO8601().withMessage('Valid startDate is required'),
  body('amountPaid').optional().isFloat({ min: 0 }),
  body('status').optional().isIn(Object.values(MEMBERSHIP_STATUS)),
];

const qrRoomValidation = [
  body('roomId').isMongoId().withMessage('Valid roomId is required'),
];

const scanQrValidation = [
  body('qrToken').trim().notEmpty().withMessage('QR token or URL is required'),
  body('intent').optional().isIn(['auto', 'check_in', 'check_out']),
];

const correctCheckoutValidation = [
  param('id').isMongoId().withMessage('Invalid attendance ID'),
  body('reason').trim().notEmpty().withMessage('Correction reason is required').isLength({ max: 300 }),
  body('checkOutTime').optional().isISO8601().withMessage('Invalid checkOutTime format'),
];

module.exports = {
  createRoomValidation,
  updateRoomValidation,
  createPlanValidation,
  assignMembershipValidation,
  qrRoomValidation,
  scanQrValidation,
  correctCheckoutValidation,
};

