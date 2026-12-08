const express = require('express');
const notificationController = require('../controllers/notificationController');
const { authenticate } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/rbacMiddleware');
const validateRequest = require('../middleware/validateRequest');
const { ROLES } = require('../config/constants');
const { sendAnnouncementValidation } = require('../validators/phase5Validator');

const router = express.Router();

router.use(authenticate);

router.get('/', notificationController.listMyNotifications);
router.patch('/read-all', notificationController.markAllRead);
router.patch('/:id/read', notificationController.markNotificationRead);

router.get(
  '/announcements',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  notificationController.listAnnouncements
);
router.post(
  '/send',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  sendAnnouncementValidation,
  validateRequest,
  notificationController.sendLibraryAnnouncement
);

module.exports = router;
