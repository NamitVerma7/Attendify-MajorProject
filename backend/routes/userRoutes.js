const express = require('express');
const userController = require('../controllers/userController');
const { authenticate } = require('../middleware/authMiddleware');
const { requireRoles } = require('../middleware/rbacMiddleware');
const validateRequest = require('../middleware/validateRequest');
const { ROLES } = require('../config/constants');
const {
  createLibraryAdminValidation,
  createStudentByAdminValidation,
  updateStudentByAdminValidation,
} = require('../validators/userValidator');

const router = express.Router();

router.use(authenticate);

// Super Admin: manage Library Admins
router.get(
  '/admins',
  requireRoles(ROLES.SUPER_ADMIN),
  userController.listLibraryAdmins
);

router.post(
  '/admins',
  requireRoles(ROLES.SUPER_ADMIN),
  createLibraryAdminValidation,
  validateRequest,
  userController.createLibraryAdmin
);

router.patch(
  '/admins/:id/status',
  requireRoles(ROLES.SUPER_ADMIN),
  userController.updateLibraryAdminStatus
);

// Library Admin: Joining code & registration QR
router.get(
  '/admin/join-code',
  requireRoles(ROLES.LIBRARY_ADMIN),
  userController.getMyJoinCode
);

router.post(
  '/admin/registration-qr',
  requireRoles(ROLES.LIBRARY_ADMIN),
  userController.generateRegistrationQr
);

// Student: Assigned admin & library info
router.get(
  '/student/my-admin',
  requireRoles(ROLES.STUDENT),
  userController.getMyAssignedAdmin
);

// Library Admin (or Super Admin with libraryId query): manage students
router.get(
  '/stats/summary',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  userController.getLibraryUserStats
);

router.get(
  '/students',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  userController.listStudents
);

router.post(
  '/students',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  createStudentByAdminValidation,
  validateRequest,
  userController.createStudent
);

router.get(
  '/students/:id',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  userController.getStudentById
);

router.patch(
  '/students/:id',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  updateStudentByAdminValidation,
  validateRequest,
  userController.updateStudent
);

router.post(
  '/students/:id/approve',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  userController.approveStudent
);

router.delete(
  '/students/:id',
  requireRoles(ROLES.LIBRARY_ADMIN, ROLES.SUPER_ADMIN),
  userController.deleteStudent
);

module.exports = router;
