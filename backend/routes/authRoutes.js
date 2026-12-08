const express = require('express');
const authController = require('../controllers/authController');
const { authenticate } = require('../middleware/authMiddleware');
const { authLimiter } = require('../middleware/rateLimiter');
const { uploadProfilePhoto } = require('../middleware/uploadMiddleware');
const validateRequest = require('../middleware/validateRequest');
const {
  registerValidation,
  studentJoinRegisterValidation,
  loginValidation,
  forgotPasswordValidation,
  resetPasswordValidation,
  changePasswordValidation,
} = require('../validators/authValidator');

const router = express.Router();

router.get('/verify-join-code/:code', authController.verifyJoinCode);

router.post(
  '/register',
  authLimiter,
  uploadProfilePhoto,
  registerValidation,
  validateRequest,
  authController.register
);

router.post(
  '/student/register',
  authLimiter,
  uploadProfilePhoto,
  studentJoinRegisterValidation,
  validateRequest,
  authController.register
);

router.post('/login', authLimiter, loginValidation, validateRequest, authController.login);
router.post('/logout', authenticate, authController.logout);

router.post(
  '/forgot-password',
  authLimiter,
  forgotPasswordValidation,
  validateRequest,
  authController.forgotPassword
);

router.post(
  '/reset-password',
  authLimiter,
  resetPasswordValidation,
  validateRequest,
  authController.resetPassword
);

router.get('/me', authenticate, authController.getMe);
router.patch('/me', authenticate, uploadProfilePhoto, authController.updateMe);
router.post(
  '/change-password',
  authenticate,
  changePasswordValidation,
  validateRequest,
  authController.changePassword
);

module.exports = router;
