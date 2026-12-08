const { ROLES, ACCOUNT_STATUS } = require('../config/constants');
const Library = require('../models/Library');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, sendCreated } = require('../utils/apiResponse');
const { recordAudit } = require('../services/auditService');

const listPublicLibraries = asyncHandler(async (req, res) => {
  const libraries = await Library.find({ isActive: true })
    .select('name code city address settings.autoApproveStudents')
    .sort({ name: 1 });

  return sendSuccess(res, {
    message: 'Active libraries fetched.',
    data: libraries,
  });
});

const getPlatformOverview = asyncHandler(async (req, res) => {
  const [totalLibraries, activeLibraries, totalAdmins, totalStudents, pendingStudents, recentLogs] =
    await Promise.all([
      Library.countDocuments(),
      Library.countDocuments({ isActive: true }),
      User.countDocuments({ role: ROLES.LIBRARY_ADMIN }),
      User.countDocuments({ role: ROLES.STUDENT }),
      User.countDocuments({ role: ROLES.STUDENT, status: ACCOUNT_STATUS.PENDING }),
      AuditLog.find().sort({ createdAt: -1 }).limit(10).populate('actorId', 'fullName email role'),
    ]);

  return sendSuccess(res, {
    message: 'Platform overview fetched.',
    data: {
      stats: {
        totalLibraries,
        activeLibraries,
        totalAdmins,
        totalStudents,
        pendingStudents,
      },
      recentLogs,
    },
  });
});

const listLibraries = asyncHandler(async (req, res) => {
  const libraries = await Library.find().sort({ createdAt: -1 }).lean();

  const counts = await User.aggregate([
    { $match: { libraryId: { $ne: null } } },
    {
      $group: {
        _id: { libraryId: '$libraryId', role: '$role' },
        count: { $sum: 1 },
      },
    },
  ]);

  const countMap = new Map();
  counts.forEach((row) => {
    const key = row._id.libraryId.toString();
    if (!countMap.has(key)) countMap.set(key, { admins: 0, students: 0 });
    const entry = countMap.get(key);
    if (row._id.role === ROLES.LIBRARY_ADMIN) entry.admins = row.count;
    if (row._id.role === ROLES.STUDENT) entry.students = row.count;
  });

  const enriched = libraries.map((lib) => ({
    ...lib,
    counts: countMap.get(lib._id.toString()) || { admins: 0, students: 0 },
  }));

  return sendSuccess(res, {
    message: 'Libraries fetched.',
    data: enriched,
  });
});

const createLibrary = asyncHandler(async (req, res) => {
  const { name, code, email, phone, address, city, settings } = req.body;

  const existing = await Library.findOne({ code: code.toUpperCase() });
  if (existing) {
    throw new AppError('A library with this code already exists.', 409, 'DUPLICATE_LIBRARY_CODE');
  }

  const library = await Library.create({
    name,
    code: code.toUpperCase(),
    email,
    phone,
    address,
    city,
    settings: {
      autoApproveStudents: Boolean(settings?.autoApproveStudents),
      requireActiveMembershipForAttendance:
        settings?.requireActiveMembershipForAttendance !== undefined
          ? Boolean(settings.requireActiveMembershipForAttendance)
          : true,
    },
    createdBy: req.user._id,
  });

  await recordAudit({
    libraryId: library._id,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'LIBRARY_CREATED',
    targetType: 'Library',
    targetId: library._id,
    metadata: { name: library.name, code: library.code },
    req,
  });

  return sendCreated(res, {
    message: 'Library created successfully.',
    data: library,
  });
});

const updateLibraryStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { isActive } = req.body;

  if (typeof isActive !== 'boolean') {
    throw new AppError('isActive boolean value is required.', 400, 'INVALID_INPUT');
  }

  const library = await Library.findByIdAndUpdate(
    id,
    { isActive },
    { new: true, runValidators: true }
  );

  if (!library) {
    throw new AppError('Library not found.', 404, 'LIBRARY_NOT_FOUND');
  }

  await recordAudit({
    libraryId: library._id,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: isActive ? 'LIBRARY_ACTIVATED' : 'LIBRARY_DEACTIVATED',
    targetType: 'Library',
    targetId: library._id,
    req,
  });

  return sendSuccess(res, {
    message: `Library ${isActive ? 'activated' : 'deactivated'} successfully.`,
    data: library,
  });
});

const getMyLibrarySettings = asyncHandler(async (req, res) => {
  const library = await Library.findById(req.user.libraryId);
  if (!library) {
    throw new AppError('Library not found.', 404, 'LIBRARY_NOT_FOUND');
  }

  return sendSuccess(res, {
    message: 'Library settings fetched.',
    data: library,
  });
});

const updateMyLibrarySettings = asyncHandler(async (req, res) => {
  const allowedFields = [
    'autoApproveStudents',
    'requireActiveMembershipForAttendance',
    'allowSelfCheckout',
    'openingTime',
    'closingTime',
  ];

  const updateSet = {};
  allowedFields.forEach((field) => {
    if (req.body[field] !== undefined) {
      updateSet[`settings.${field}`] = req.body[field];
    }
  });

  const library = await Library.findByIdAndUpdate(
    req.user.libraryId,
    { $set: updateSet },
    { new: true, runValidators: true }
  );

  await recordAudit({
    libraryId: req.user.libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'LIBRARY_SETTINGS_UPDATED',
    targetType: 'Library',
    targetId: library._id,
    metadata: updateSet,
    req,
  });

  return sendSuccess(res, {
    message: 'Library settings updated.',
    data: library,
  });
});

module.exports = {
  listPublicLibraries,
  getPlatformOverview,
  listLibraries,
  createLibrary,
  updateLibraryStatus,
  getMyLibrarySettings,
  updateMyLibrarySettings,
};

