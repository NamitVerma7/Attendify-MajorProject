const { body } = require('express-validator');

const baseStudentFields = [
  body('fullName')
    .trim()
    .notEmpty()
    .withMessage('Full name is required')
    .isLength({ min: 2, max: 100 })
    .withMessage('Full name must be between 2 and 100 characters'),
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email is required')
    .isEmail()
    .withMessage('Please provide a valid email address')
    .normalizeEmail(),
  body('phone')
    .trim()
    .notEmpty()
    .withMessage('Phone number is required')
    .matches(/^[+\d\s()-]{10,20}$/)
    .withMessage('Phone number must be 10-20 valid characters'),
  body('address')
    .optional({ checkFalsy: true })
    .trim()
    .isLength({ max: 300 })
    .withMessage('Address cannot exceed 300 characters'),
  body('password')
    .notEmpty()
    .withMessage('Password is required')
    .isLength({ min: 8, max: 128 })
    .withMessage('Password must be at least 8 characters'),
  body('confirmPassword')
    .optional()
    .custom((value, { req }) => {
      if (value !== undefined && value !== req.body.password) {
        throw new Error('Passwords do not match');
      }
      return true;
    }),
];

const registerValidation = [
  ...baseStudentFields,
  body('joinCode')
    .optional({ checkFalsy: true })
    .trim()
    .matches(/^[A-Za-z0-9-]{4,24}$/)
    .withMessage('Invalid joining code format'),
  body('libraryId')
    .optional({ checkFalsy: true })
    .trim()
    .isMongoId()
    .withMessage('Invalid library selection'),
  body().custom((_, { req }) => {
    if (!req.body.joinCode && !req.body.libraryId) {
      throw new Error('Admin joining code is required');
    }
    return true;
  }),
];

const studentJoinRegisterValidation = [
  ...baseStudentFields,
  body('joinCode')
    .trim()
    .notEmpty()
    .withMessage('Admin joining code is required')
    .matches(/^[A-Za-z0-9-]{4,24}$/)
    .withMessage('Invalid joining code format'),
];

const loginValidation = [
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email is required')
    .isEmail()
    .withMessage('Please provide a valid email address')
    .normalizeEmail(),
  body('password').notEmpty().withMessage('Password is required'),
];

const forgotPasswordValidation = [
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email is required')
    .isEmail()
    .withMessage('Please provide a valid email address')
    .normalizeEmail(),
];

const resetPasswordValidation = [
  body('token').trim().notEmpty().withMessage('Reset token is required'),
  body('password')
    .notEmpty()
    .withMessage('New password is required')
    .isLength({ min: 8, max: 128 })
    .withMessage('Password must be at least 8 characters'),
];

const changePasswordValidation = [
  body('currentPassword').notEmpty().withMessage('Current password is required'),
  body('newPassword')
    .notEmpty()
    .withMessage('New password is required')
    .isLength({ min: 8, max: 128 })
    .withMessage('New password must be at least 8 characters'),
];

module.exports = {
  registerValidation,
  studentJoinRegisterValidation,
  loginValidation,
  forgotPasswordValidation,
  resetPasswordValidation,
  changePasswordValidation,
};
