const express = require('express');
const seatController = require('../controllers/seatController');
const { authenticate } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/rbacMiddleware');
const validateRequest = require('../middleware/validateRequest');
const { ROLES } = require('../config/constants');
const {
  bulkSeatsValidation,
  assignSeatValidation,
  updateSeatStatusValidation,
} = require('../validators/phase5Validator');

const router = express.Router();

router.use(authenticate);

router.get('/my', requireRoles(ROLES.STUDENT), seatController.getMySeat);

router.get('/', requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN), seatController.listSeats);
router.post(
  '/bulk',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  bulkSeatsValidation,
  validateRequest,
  seatController.createSeatsBulk
);
router.post(
  '/:id/assign',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  assignSeatValidation,
  validateRequest,
  seatController.assignSeat
);
router.post(
  '/:id/unassign',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  seatController.unassignSeat
);
router.patch(
  '/:id/status',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  updateSeatStatusValidation,
  validateRequest,
  seatController.updateSeatStatus
);

module.exports = router;

