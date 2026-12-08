const express = require('express');
const libraryController = require('../controllers/libraryController');
const { authenticate } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/rbacMiddleware');
const validateRequest = require('../middleware/validateRequest');
const { ROLES } = require('../config/constants');
const {
  createLibraryValidation,
  updateLibrarySettingsValidation,
} = require('../validators/userValidator');

const router = express.Router();

// Public list of active libraries for student registration selector
router.get('/public', libraryController.listPublicLibraries);

// Super Admin platform & multi-library endpoints
router.get(
  '/platform/overview',
  authenticate,
  requireRoles(ROLES.SUPER_ADMIN),
  libraryController.getPlatformOverview
);

router.get(
  '/',
  authenticate,
  requireRoles(ROLES.SUPER_ADMIN),
  libraryController.listLibraries
);

router.post(
  '/',
  authenticate,
  requireRoles(ROLES.SUPER_ADMIN),
  createLibraryValidation,
  validateRequest,
  libraryController.createLibrary
);

router.patch(
  '/:id/status',
  authenticate,
  requireRoles(ROLES.SUPER_ADMIN),
  libraryController.updateLibraryStatus
);

// Library Admin self-library settings (strictly scoped to req.user.libraryId)
router.get(
  '/my/settings',
  authenticate,
  requireRoles(ROLES.LIBRARY_ADMIN),
  libraryController.getMyLibrarySettings
);

router.patch(
  '/my/settings',
  authenticate,
  requireRoles(ROLES.LIBRARY_ADMIN),
  updateLibrarySettingsValidation,
  validateRequest,
  libraryController.updateMyLibrarySettings
);

module.exports = router;

