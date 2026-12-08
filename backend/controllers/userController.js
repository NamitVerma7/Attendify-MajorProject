const crypto = require('crypto');
const QRCodeLib = require('qrcode');
const env = require('../config/env');
const { ROLES, ACCOUNT_STATUS } = require('../config/constants');
const User = require('../models/User');
const Library = require('../models/Library');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, sendCreated, sendPaginated } = require('../utils/apiResponse');
const { resolveLibraryScope, assertSameLibrary } = require('../middleware/rbacMiddleware');
const { recordAudit } = require('../services/auditService');

/* ==========================================================================
   Helpers for Admin-to-Student Assignment & Isolation
   ========================================================================== */

const buildAdminStudentFilter = (req) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  if (req.user.role === ROLES.LIBRARY_ADMIN) {
    return { libraryId, adminId: req.user._id, role: ROLES.STUDENT };
  }
  return { libraryId, role: ROLES.STUDENT };
};

const assertOwnsStudent = (req, student) => {
  assertSameLibrary(req, student.libraryId);
  if (req.user.role === ROLES.LIBRARY_ADMIN) {
    if (!student.adminId || student.adminId.toString() !== req.user._id.toString()) {
      throw new AppError('Access to another admin’s student is forbidden.', 403, 'CROSS_ADMIN_FORBIDDEN');
    }
  }
};

const ensureAdminJoinCode = async (adminUser) => {
  if (!adminUser.joinCode) {
    adminUser.joinCode = await User.generateUniqueJoinCode();
    await adminUser.save();
  }
  return adminUser.joinCode;
};

/* ==========================================================================
   Super Admin: Library Administrator Management
   ========================================================================== */

const listLibraryAdmins = asyncHandler(async (req, res) => {
  const filter = { role: ROLES.LIBRARY_ADMIN };
  if (req.query.libraryId) filter.libraryId = req.query.libraryId;

  const admins = await User.find(filter)
    .populate('libraryId', 'name code isActive')
    .sort({ createdAt: -1 });

  return sendSuccess(res, {
    message: 'Library administrators fetched.',
    data: admins.map((u) => u.toSafeObject()),
  });
});

const createLibraryAdmin = asyncHandler(async (req, res) => {
  const { fullName, email, phone, libraryId, password } = req.body;

  const library = await Library.findById(libraryId);
  if (!library) {
    throw new AppError('Target library not found.', 404, 'LIBRARY_NOT_FOUND');
  }

  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
  }

  const passwordHash = await User.hashPassword(password);
  const joinCode = await User.generateUniqueJoinCode();

  const admin = await User.create({
    fullName,
    email,
    phone,
    libraryId: library._id,
    joinCode,
    passwordHash,
    role: ROLES.LIBRARY_ADMIN,
    status: ACCOUNT_STATUS.ACTIVE,
    approvedBy: req.user._id,
    approvedAt: new Date(),
  });

  await recordAudit({
    libraryId: library._id,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'LIBRARY_ADMIN_CREATED',
    targetType: 'User',
    targetId: admin._id,
    metadata: { email: admin.email, joinCode: admin.joinCode },
    req,
  });

  return sendCreated(res, {
    message: 'Library administrator created successfully.',
    data: admin.toSafeObject(),
  });
});

const updateLibraryAdminStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (![ACCOUNT_STATUS.ACTIVE, ACCOUNT_STATUS.SUSPENDED].includes(status)) {
    throw new AppError('Status must be active or suspended.', 400, 'INVALID_STATUS');
  }

  const admin = await User.findOne({ _id: id, role: ROLES.LIBRARY_ADMIN });
  if (!admin) {
    throw new AppError('Library administrator not found.', 404, 'ADMIN_NOT_FOUND');
  }

  admin.status = status;
  if (status === ACCOUNT_STATUS.SUSPENDED) {
    admin.tokenVersion += 1;
  }
  await admin.save();

  await recordAudit({
    libraryId: admin.libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: `LIBRARY_ADMIN_${status.toUpperCase()}`,
    targetType: 'User',
    targetId: admin._id,
    req,
  });

  return sendSuccess(res, {
    message: `Library administrator marked as ${status}.`,
    data: admin.toSafeObject(),
  });
});

/* ==========================================================================
   Library Admin: Joining Code, Registration QR & Admin-Scoped Students
   ========================================================================== */

const getMyJoinCode = asyncHandler(async (req, res) => {
  const joinCode = await ensureAdminJoinCode(req.user);
  const registrationUrl = `${env.FRONTEND_URL}/register?code=${encodeURIComponent(joinCode)}`;

  return sendSuccess(res, {
    message: 'Admin joining code fetched.',
    data: {
      joinCode,
      registrationUrl,
      admin: {
        id: req.user._id,
        fullName: req.user.fullName,
      },
      library: req.library
        ? { id: req.library._id, name: req.library.name, code: req.library.code }
        : null,
    },
  });
});

const generateRegistrationQr = asyncHandler(async (req, res) => {
  const joinCode = await ensureAdminJoinCode(req.user);
  const registrationUrl = `${env.FRONTEND_URL}/register?code=${encodeURIComponent(joinCode)}`;

  const qrDataUrl = await QRCodeLib.toDataURL(registrationUrl, {
    width: 360,
    margin: 2,
    color: {
      dark: '#294B32',
      light: '#FFFFFF',
    },
    errorCorrectionLevel: 'M',
  });

  return sendSuccess(res, {
    message: 'Student registration QR generated.',
    data: {
      joinCode,
      registrationUrl,
      qrDataUrl,
      library: req.library
        ? { id: req.library._id, name: req.library.name, code: req.library.code }
        : null,
    },
  });
});

const getLibraryUserStats = asyncHandler(async (req, res) => {
  const baseFilter = buildAdminStudentFilter(req);

  const [totalStudents, activeStudents, pendingStudents, suspendedStudents, recentStudents] =
    await Promise.all([
      User.countDocuments(baseFilter),
      User.countDocuments({ ...baseFilter, status: ACCOUNT_STATUS.ACTIVE }),
      User.countDocuments({ ...baseFilter, status: ACCOUNT_STATUS.PENDING }),
      User.countDocuments({ ...baseFilter, status: ACCOUNT_STATUS.SUSPENDED }),
      User.find(baseFilter)
        .sort({ createdAt: -1 })
        .limit(5)
        .select('fullName email phone status studentCode createdAt'),
    ]);

  return sendSuccess(res, {
    message: 'Library student summary fetched.',
    data: {
      totalStudents,
      activeStudents,
      pendingStudents,
      suspendedStudents,
      recentStudents,
    },
  });
});

const listStudents = asyncHandler(async (req, res) => {
  const filter = buildAdminStudentFilter(req);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const skip = (page - 1) * limit;

  if (req.query.status && Object.values(ACCOUNT_STATUS).includes(req.query.status)) {
    filter.status = req.query.status;
  }

  if (req.query.q) {
    const regex = new RegExp(req.query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ fullName: regex }, { email: regex }, { phone: regex }, { studentCode: regex }];
  }

  const [students, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);

  return sendPaginated(res, {
    message: 'Students fetched.',
    data: students.map((s) => s.toSafeObject()),
    page,
    limit,
    total,
  });
});

const getStudentById = asyncHandler(async (req, res) => {
  const student = await User.findOne({ _id: req.params.id, role: ROLES.STUDENT });
  if (!student) {
    throw new AppError('Student not found.', 404, 'STUDENT_NOT_FOUND');
  }

  assertOwnsStudent(req, student);

  return sendSuccess(res, {
    message: 'Student details fetched.',
    data: student.toSafeObject(),
  });
});

const createStudent = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const { fullName, email, phone, address, password, status } = req.body;

  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
  }

  let ownerAdminId = req.user.role === ROLES.LIBRARY_ADMIN ? req.user._id : null;
  if (!ownerAdminId) {
    const primaryAdmin = await User.findOne({
      libraryId,
      role: ROLES.LIBRARY_ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
    }).sort({ createdAt: 1 });
    ownerAdminId = primaryAdmin ? primaryAdmin._id : null;
  }

  const passwordHash = await User.hashPassword(password);
  const student = await User.create({
    fullName,
    email,
    phone,
    address: address || '',
    libraryId,
    adminId: ownerAdminId,
    passwordHash,
    role: ROLES.STUDENT,
    status: status || ACCOUNT_STATUS.ACTIVE,
    studentCode: `STU-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    approvedBy: req.user._id,
    approvedAt: new Date(),
  });

  await recordAudit({
    libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'STUDENT_CREATED_BY_ADMIN',
    targetType: 'User',
    targetId: student._id,
    req,
  });

  return sendCreated(res, {
    message: 'Student created successfully.',
    data: student.toSafeObject(),
  });
});

const updateStudent = asyncHandler(async (req, res) => {
  const student = await User.findOne({ _id: req.params.id, role: ROLES.STUDENT });
  if (!student) {
    throw new AppError('Student not found.', 404, 'STUDENT_NOT_FOUND');
  }

  assertOwnsStudent(req, student);

  const { fullName, phone, address, status } = req.body;
  if (fullName !== undefined) student.fullName = fullName;
  if (phone !== undefined) student.phone = phone;
  if (address !== undefined) student.address = address;
  if (status !== undefined) {
    student.status = status;
    if (status === ACCOUNT_STATUS.ACTIVE && !student.approvedAt) {
      student.approvedBy = req.user._id;
      student.approvedAt = new Date();
    }
    if ([ACCOUNT_STATUS.SUSPENDED, ACCOUNT_STATUS.REJECTED].includes(status)) {
      student.tokenVersion += 1;
    }
  }

  await student.save();

  await recordAudit({
    libraryId: student.libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'STUDENT_UPDATED',
    targetType: 'User',
    targetId: student._id,
    metadata: { status: student.status },
    req,
  });

  return sendSuccess(res, {
    message: 'Student updated successfully.',
    data: student.toSafeObject(),
  });
});

const approveStudent = asyncHandler(async (req, res) => {
  const student = await User.findOne({ _id: req.params.id, role: ROLES.STUDENT });
  if (!student) {
    throw new AppError('Student not found.', 404, 'STUDENT_NOT_FOUND');
  }

  assertOwnsStudent(req, student);

  student.status = ACCOUNT_STATUS.ACTIVE;
  student.approvedBy = req.user._id;
  student.approvedAt = new Date();
  await student.save();

  await recordAudit({
    libraryId: student.libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'STUDENT_APPROVED',
    targetType: 'User',
    targetId: student._id,
    req,
  });

  return sendSuccess(res, {
    message: 'Student account approved.',
    data: student.toSafeObject(),
  });
});

const deleteStudent = asyncHandler(async (req, res) => {
  const student = await User.findOne({ _id: req.params.id, role: ROLES.STUDENT });
  if (!student) {
    throw new AppError('Student not found.', 404, 'STUDENT_NOT_FOUND');
  }

  assertOwnsStudent(req, student);

  await User.deleteOne({ _id: student._id });

  await recordAudit({
    libraryId: student.libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'STUDENT_DELETED',
    targetType: 'User',
    targetId: student._id,
    metadata: { email: student.email },
    req,
  });

  return sendSuccess(res, {
    message: 'Student account deleted.',
  });
});

/* ==========================================================================
   Student: Assigned Admin & Library Info
   ========================================================================== */

const getMyAssignedAdmin = asyncHandler(async (req, res) => {
  let admin = null;
  if (req.user.adminId) {
    admin = await User.findById(req.user.adminId).select('fullName email phone joinCode status');
  }
  if (!admin && req.user.libraryId) {
    admin = await User.findOne({
      libraryId: req.user.libraryId,
      role: ROLES.LIBRARY_ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
    }).select('fullName email phone joinCode status');
  }

  const library = req.library || (req.user.libraryId ? await Library.findById(req.user.libraryId) : null);

  return sendSuccess(res, {
    message: 'Assigned admin and library details fetched.',
    data: {
      admin: admin
        ? {
            id: admin._id,
            fullName: admin.fullName,
            email: admin.email,
            phone: admin.phone,
            joinCode: admin.joinCode,
          }
        : null,
      library: library
        ? {
            id: library._id,
            name: library.name,
            code: library.code,
            address: library.address,
            city: library.city || '',
            email: library.email || '',
            phone: library.phone || '',
            openingTime: library.settings?.openingTime || '06:00',
            closingTime: library.settings?.closingTime || '23:00',
          }
        : null,
    },
  });
});

module.exports = {
  listLibraryAdmins,
  createLibraryAdmin,
  updateLibraryAdminStatus,
  getMyJoinCode,
  generateRegistrationQr,
  getLibraryUserStats,
  listStudents,
  getStudentById,
  createStudent,
  updateStudent,
  approveStudent,
  deleteStudent,
  getMyAssignedAdmin,
};
