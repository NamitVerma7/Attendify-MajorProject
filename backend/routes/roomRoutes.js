const express = require('express');
const roomController = require('../controllers/roomController');
const { authenticate } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/rbacMiddleware');
const validateRequest = require('../middleware/validateRequest');
const { ROLES } = require('../config/constants');
const { createRoomValidation, updateRoomValidation } = require('../validators/attendanceValidator');

const router = express.Router();

router.use(authenticate);

router.get('/', requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN), roomController.listRooms);
router.post(
  '/',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  createRoomValidation,
  validateRequest,
  roomController.createRoom
);
router.patch(
  '/:id',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  updateRoomValidation,
  validateRequest,
  roomController.updateRoom
);

module.exports = router;

