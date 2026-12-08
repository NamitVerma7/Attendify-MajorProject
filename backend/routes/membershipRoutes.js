const express = require('express');
const membershipController = require('../controllers/membershipController');
const { authenticate } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/rbacMiddleware');
const validateRequest = require('../middleware/validateRequest');
const { ROLES } = require('../config/constants');
const {
  createPlanValidation,
  assignMembershipValidation,
} = require('../validators/attendanceValidator');

const router = express.Router();

router.use(authenticate);

router.get('/my', requireRoles(ROLES.STUDENT), membershipController.getMyMembership);

router.get(
  '/plans',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  membershipController.listPlans
);
router.post(
  '/plans',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  createPlanValidation,
  validateRequest,
  membershipController.createPlan
);
router.patch(
  '/plans/:id',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  membershipController.updatePlan
);

router.get(
  '/',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  membershipController.listMemberships
);
router.post(
  '/assign',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  assignMembershipValidation,
  validateRequest,
  membershipController.assignMembership
);
router.patch(
  '/:id/status',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  membershipController.updateMembershipStatus
);

module.exports = router;
