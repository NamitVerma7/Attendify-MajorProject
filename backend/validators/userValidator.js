const { body, param } = require('express-validator');
const { ACCOUNT_STATUS } = require('../config/constants');

const createLibraryValidation = [
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Library name is required')
    .isLength({ min: 2, max: 120 }),
  body('code')
    .trim()
    .notEmpty()
    .withMessage('Library code is required')
    .matches(/^[A-Za-z0-9_-]{3,20}$/)
    .withMessage('Code must be 3-20 alphanumeric/dash/underscore characters'),
  body('address').trim().notEmpty().withMessage('Library address is required').isLength({ max: 300 }),
  body('city').optional().trim().isLength({ max: 80 }),
  body('email').optional({ checkFalsy: true }).trim().isEmail().normalizeEmail(),
  body('phone').optional({ checkFalsy: true }).trim().isLength({ max: 20 }),
  body('settings.autoApproveStudents').optional().isBoolean(),
];

const updateLibrarySettingsValidation = [
  body('autoApproveStudents').optional().isBoolean(),
  body('requireActiveMembershipForAttendance').optional().isBoolean(),
  body('allowSelfCheckout').optional().isBoolean(),
  body('openingTime').optional().matches(/^\d{2}:\d{2}$/),
  body('closingTime').optional().matches(/^\d{2}:\d{2}$/),
];

const createLibraryAdminValidation = [
  body('fullName').trim().notEmpty().isLength({ min: 2, max: 100 }),
  body('email').trim().isEmail().normalizeEmail(),
  body('phone').trim().notEmpty().matches(/^[+\d\s()-]{10,20}$/),
  body('libraryId').trim().isMongoId().withMessage('Valid libraryId is required'),
  body('password').notEmpty().isLength({ min: 8, max: 128 }),
];

const createStudentByAdminValidation = [
  body('fullName').trim().notEmpty().isLength({ min: 2, max: 100 }),
  body('email').trim().isEmail().normalizeEmail(),
  body('phone').trim().notEmpty().matches(/^[+\d\s()-]{10,20}$/),
  body('address').optional().trim().isLength({ max: 300 }),
  body('password').notEmpty().isLength({ min: 8, max: 128 }),
  body('status').optional().isIn([ACCOUNT_STATUS.ACTIVE, ACCOUNT_STATUS.PENDING]),
];

const updateStudentByAdminValidation = [
  param('id').isMongoId().withMessage('Invalid user ID'),
  body('fullName').optional().trim().isLength({ min: 2, max: 100 }),
  body('phone').optional().trim().matches(/^[+\d\s()-]{10,20}$/),
  body('address').optional().trim().isLength({ max: 300 }),
  body('status').optional().isIn(Object.values(ACCOUNT_STATUS)),
];

const updateProfileValidation = [
  body('fullName').optional().trim().isLength({ min: 2, max: 100 }),
  body('phone').optional().trim().matches(/^[+\d\s()-]{10,20}$/),
  body('address').optional().trim().isLength({ max: 300 }),
];

module.exports = {
  createLibraryValidation,
  updateLibrarySettingsValidation,
  createLibraryAdminValidation,
  createStudentByAdminValidation,
  updateStudentByAdminValidation,
  updateProfileValidation,
};

