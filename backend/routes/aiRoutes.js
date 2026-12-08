const express = require('express');
const { body } = require('express-validator');
const aiController = require('../controllers/aiController');
const { authenticate } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/rbacMiddleware');
const validateRequest = require('../middleware/validateRequest');
const { ROLES } = require('../config/constants');

const router = express.Router();

router.use(authenticate);

router.get('/status', aiController.getAiStatus);

router.post(
  '/student-assistant',
  requireRoles(ROLES.STUDENT),
  [body('question').trim().notEmpty().withMessage('Please enter a question').isLength({ max: 500 })],
  validateRequest,
  aiController.askStudentAssistant
);

router.get(
  '/admin-insights',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  aiController.getAdminAttendanceInsights
);

module.exports = router;

