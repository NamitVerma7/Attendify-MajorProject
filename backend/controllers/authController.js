const crypto = require('crypto');
const env = require('../config/env');
const { ROLES, ACCOUNT_STATUS } = require('../config/constants');
const User = require('../models/User');
const Library = require('../models/Library');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, sendCreated } = require('../utils/apiResponse');
const { signAccessToken } = require('../middleware/authMiddleware');
const { recordAudit } = require('../services/auditService');
const { sendPasswordResetEmail, isSmtpConfigured } = require('../services/emailService');

const generateStudentCode = () => `STU-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

const resolveAdminAndLibraryByJoinCode = async (rawCode) => {
  const cleanCode = String(rawCode || '').trim().toUpperCase();
  if (!cleanCode) {
    throw new AppError('Admin joining code is required.', 400, 'JOIN_CODE_REQUIRED');
  }

  const admin = await User.findOne({
    joinCode: cleanCode,
    role: ROLES.LIBRARY_ADMIN,
  });

  if (!admin) {
    throw new AppError('Invalid joining code. Please check with your library administrator.', 404, 'INVALID_JOIN_CODE');
  }

  if (admin.status !== ACCOUNT_STATUS.ACTIVE) {
    throw new AppError('The administrator for this joining code is currently inactive.', 403, 'ADMIN_INACTIVE');
  }

  const library = await Library.findById(admin.libraryId);
  if (!library || !library.isActive) {
    throw new AppError('The library associated with this joining code is currently inactive.', 403, 'LIBRARY_INACTIVE');
  }

  return { admin, library };
};

const verifyJoinCode = asyncHandler(async (req, res) => {
  const { admin, library } = await resolveAdminAndLibraryByJoinCode(req.params.code);

  return sendSuccess(res, {
    message: 'Joining code verified.',
    data: {
      valid: true,
      joinCode: admin.joinCode,
      libraryName: library.name,
      libraryCode: library.code,
      city: library.city || '',
      address: library.address || '',
      adminName: admin.fullName,
      autoApproveStudents: Boolean(library.settings?.autoApproveStudents),
    },
  });
});

const register = asyncHandler(async (req, res) => {
  const { fullName, email, phone, address, joinCode, libraryId, password } = req.body;

  let assignedAdmin = null;
  let library = null;

  if (joinCode) {
    const resolved = await resolveAdminAndLibraryByJoinCode(joinCode);
    assignedAdmin = resolved.admin;
    library = resolved.library;
  } else if (libraryId) {
    library = await Library.findById(libraryId);
    if (!library || !library.isActive) {
      throw new AppError('Selected library is not available for registration.', 400, 'INVALID_LIBRARY');
    }
    assignedAdmin = await User.findOne({
      libraryId: library._id,
      role: ROLES.LIBRARY_ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
    }).sort({ createdAt: 1 });
  } else {
    throw new AppError('Admin joining code is required.', 400, 'JOIN_CODE_REQUIRED');
  }

  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    throw new AppError(
      'An account with this email is already registered and cannot register under another admin.',
      409,
      'EMAIL_EXISTS'
    );
  }

  const passwordHash = await User.hashPassword(password);
  const autoApprove = Boolean(library.settings?.autoApproveStudents);
  const initialStatus = autoApprove ? ACCOUNT_STATUS.ACTIVE : ACCOUNT_STATUS.PENDING;
  const profilePhoto = req.file ? `/uploads/profiles/${req.file.filename}` : null;

  // Never trust client-supplied adminId, role, or status
  const user = await User.create({
    fullName,
    email,
    phone,
    address: address || '',
    libraryId: library._id,
    adminId: assignedAdmin ? assignedAdmin._id : null,
    passwordHash,
    role: ROLES.STUDENT,
    status: initialStatus,
    profilePhoto,
    studentCode: generateStudentCode(),
    approvedBy: autoApprove && assignedAdmin ? assignedAdmin._id : null,
    approvedAt: autoApprove ? new Date() : null,
  });

  await recordAudit({
    libraryId: library._id,
    actorId: user._id,
    actorRole: ROLES.STUDENT,
    action: 'STUDENT_REGISTERED',
    targetType: 'User',
    targetId: user._id,
    metadata: {
      autoApproved: autoApprove,
      adminId: assignedAdmin ? assignedAdmin._id : null,
      joinCode: assignedAdmin ? assignedAdmin.joinCode : null,
    },
    req,
  });

  const token = autoApprove ? signAccessToken(user) : null;

  return sendCreated(res, {
    message: autoApprove
      ? 'Registration successful! Your account is active.'
      : 'Registration submitted! Your account is pending administrator approval.',
    data: {
      requiresApproval: !autoApprove,
      token,
      user: user.toSafeObject(),
      library: { id: library._id, name: library.name, code: library.code },
      assignedAdmin: assignedAdmin
        ? { id: assignedAdmin._id, fullName: assignedAdmin.fullName, joinCode: assignedAdmin.joinCode }
        : null,
    },
  });
});

const login = asyncHandler(async (req, res) => {
  const { email, password, role: requestedPortalRole } = req.body;

  const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash');
  if (!user) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    await recordAudit({
      libraryId: user.libraryId,
      actorId: user._id,
      actorRole: user.role,
      action: 'LOGIN_FAILED',
      targetType: 'User',
      targetId: user._id,
      req,
    });
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  if (requestedPortalRole && user.role !== requestedPortalRole) {
    throw new AppError(
      `This account is registered as ${user.role.replace('_', ' ')}. Please select the matching role tab.`,
      403,
      'ROLE_MISMATCH'
    );
  }

  if (user.status === ACCOUNT_STATUS.PENDING) {
    throw new AppError(
      'Your account is pending approval by the library administrator.',
      403,
      'ACCOUNT_PENDING'
    );
  }

  if (user.status === ACCOUNT_STATUS.SUSPENDED) {
    throw new AppError(
      'Your account has been suspended. Please contact your library administrator.',
      403,
      'ACCOUNT_SUSPENDED'
    );
  }

  if (user.status === ACCOUNT_STATUS.REJECTED) {
    throw new AppError(
      'Your registration request was declined. Please contact the library administrator.',
      403,
      'ACCOUNT_REJECTED'
    );
  }

  let library = null;
  if (user.role !== ROLES.SUPER_ADMIN) {
    library = await Library.findById(user.libraryId);
    if (!library || !library.isActive) {
      throw new AppError('Your library branch is currently inactive.', 403, 'LIBRARY_INACTIVE');
    }
  }

  // Ensure every Library Admin has a unique joining code
  if (user.role === ROLES.LIBRARY_ADMIN && !user.joinCode) {
    user.joinCode = await User.generateUniqueJoinCode();
  }

  user.lastLoginAt = new Date();
  await user.save();

  const token = signAccessToken(user);

  await recordAudit({
    libraryId: user.libraryId,
    actorId: user._id,
    actorRole: user.role,
    action: 'USER_LOGGED_IN',
    targetType: 'User',
    targetId: user._id,
    req,
  });

  return sendSuccess(res, {
    message: 'Signed in successfully.',
    data: {
      token,
      user: user.toSafeObject(),
      library: library ? { id: library._id, name: library.name, code: library.code } : null,
    },
  });
});

const logout = asyncHandler(async (req, res) => {
  await User.findByIdAndUpdate(req.user._id, { $inc: { tokenVersion: 1 } });

  await recordAudit({
    libraryId: req.user.libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'USER_LOGGED_OUT',
    targetType: 'User',
    targetId: req.user._id,
    req,
  });

  return sendSuccess(res, {
    message: 'Signed out cleanly. Session token has been revoked.',
  });
});

const getMe = asyncHandler(async (req, res) => {
  return sendSuccess(res, {
    message: 'Authenticated user retrieved.',
    data: {
      user: req.user.toSafeObject(),
      library: req.library
        ? {
            id: req.library._id,
            name: req.library.name,
            code: req.library.code,
            settings: req.library.settings,
          }
        : null,
    },
  });
});

const updateMe = asyncHandler(async (req, res) => {
  if (req.body.adminId !== undefined || req.body.libraryId !== undefined || req.body.role !== undefined) {
    throw new AppError('Assigned admin, library, and role cannot be modified.', 403, 'IMMUTABLE_FIELD');
  }

  const { fullName, phone, address } = req.body;
  const updates = {};

  if (fullName !== undefined) updates.fullName = fullName;
  if (phone !== undefined) updates.phone = phone;
  if (address !== undefined) updates.address = address;
  if (req.file) updates.profilePhoto = `/uploads/profiles/${req.file.filename}`;

  const updated = await User.findByIdAndUpdate(req.user._id, updates, {
    new: true,
    runValidators: true,
  });

  await recordAudit({
    libraryId: req.user.libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'PROFILE_UPDATED',
    targetType: 'User',
    targetId: req.user._id,
    req,
  });

  return sendSuccess(res, {
    message: 'Profile updated successfully.',
    data: { user: updated.toSafeObject() },
  });
});

const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select('+passwordHash');

  const isMatch = await user.comparePassword(currentPassword);
  if (!isMatch) {
    throw new AppError('Current password is incorrect.', 400, 'INVALID_PASSWORD');
  }

  user.passwordHash = await User.hashPassword(newPassword);
  user.tokenVersion += 1;
  await user.save();

  const token = signAccessToken(user);

  await recordAudit({
    libraryId: user.libraryId,
    actorId: user._id,
    actorRole: user.role,
    action: 'PASSWORD_CHANGED',
    targetType: 'User',
    targetId: user._id,
    req,
  });

  return sendSuccess(res, {
    message: 'Password updated successfully.',
    data: { token },
  });
});

const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const user = await User.findOne({ email: email.toLowerCase() });

  let devResetUrl = null;

  if (user) {
    const rawToken = user.createPasswordResetToken();
    await user.save({ validateBeforeSave: false });

    const resetUrl = `${env.FRONTEND_URL}/reset-password.html?token=${rawToken}`;
    await sendPasswordResetEmail({
      to: user.email,
      fullName: user.fullName,
      resetUrl,
    });

    if (env.NODE_ENV === 'development' && !isSmtpConfigured()) {
      devResetUrl = resetUrl;
    }

    await recordAudit({
      libraryId: user.libraryId,
      actorId: user._id,
      actorRole: user.role,
      action: 'PASSWORD_RESET_REQUESTED',
      targetType: 'User',
      targetId: user._id,
      req,
    });
  }

  return sendSuccess(res, {
    message: 'If an account matches that email, password reset instructions have been sent.',
    data: devResetUrl ? { devResetUrl } : null,
  });
});

const resetPassword = asyncHandler(async (req, res) => {
  const { token, password } = req.body;
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

  const user = await User.findOne({
    passwordResetTokenHash: tokenHash,
    passwordResetExpiresAt: { $gt: new Date() },
  }).select('+passwordResetTokenHash +passwordResetExpiresAt');

  if (!user) {
    throw new AppError('Password reset token is invalid or has expired.', 400, 'INVALID_RESET_TOKEN');
  }

  user.passwordHash = await User.hashPassword(password);
  user.passwordResetTokenHash = null;
  user.passwordResetExpiresAt = null;
  user.tokenVersion += 1;
  await user.save();

  await recordAudit({
    libraryId: user.libraryId,
    actorId: user._id,
    actorRole: user.role,
    action: 'PASSWORD_RESET_COMPLETED',
    targetType: 'User',
    targetId: user._id,
    req,
  });

  return sendSuccess(res, {
    message: 'Password has been reset successfully. You can now sign in.',
  });
});

module.exports = {
  verifyJoinCode,
  register,
  login,
  logout,
  getMe,
  updateMe,
  changePassword,
  forgotPassword,
  resetPassword,
};
