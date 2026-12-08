const mongoose = require('mongoose');
const { ROLES } = require('../config/constants');
const AppError = require('../utils/AppError');

const requireRoles = (...allowedRoles) => (req, res, next) => {
  if (!req.user) {
    return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
  }

  if (!allowedRoles.includes(req.user.role)) {
    return next(
      new AppError('You do not have permission to perform this action.', 403, 'FORBIDDEN')
    );
  }

  return next();
};

/**
 * Resolves the authoritative libraryId for database queries.
 * - Library Admins and Students are ALWAYS locked to req.user.libraryId (untrusted body/query libraryId is ignored or rejected if mismatched).
 * - Super Admins may supply a specific libraryId or query globally when omitted.
 */
const resolveLibraryScope = (req, { allowGlobalForSuperAdmin = true, explicitLibraryId = null } = {}) => {
  if (!req.user) {
    throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
  }

  if (req.user.role === ROLES.SUPER_ADMIN) {
    const requestedId = explicitLibraryId || req.query.libraryId || req.body?.libraryId || null;
    if (!requestedId) {
      if (allowGlobalForSuperAdmin) return null;
      throw new AppError('libraryId is required for this operation.', 400, 'LIBRARY_ID_REQUIRED');
    }
    if (!mongoose.Types.ObjectId.isValid(requestedId)) {
      throw new AppError('Invalid libraryId format.', 400, 'INVALID_LIBRARY_ID');
    }
    return requestedId.toString();
  }

  const userLibId = req.user.libraryId ? req.user.libraryId.toString() : null;
  if (!userLibId) {
    throw new AppError('No library assigned to your account.', 403, 'LIBRARY_REQUIRED');
  }

  // Reject attempts to spoof another library's ID via query or body
  const untrustedId = explicitLibraryId || req.query.libraryId || req.body?.libraryId;
  if (untrustedId && untrustedId.toString() !== userLibId) {
    throw new AppError('Cross-library access is forbidden.', 403, 'CROSS_LIBRARY_FORBIDDEN');
  }

  return userLibId;
};

/**
 * Verifies a target record's libraryId matches the authenticated user's isolated library.
 */
const assertSameLibrary = (req, targetLibraryId) => {
  if (!req.user) {
    throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
  }
  if (req.user.role === ROLES.SUPER_ADMIN) return true;

  const userLibId = req.user.libraryId ? req.user.libraryId.toString() : null;
  const recordLibId = targetLibraryId ? targetLibraryId.toString() : null;
  if (!userLibId || !recordLibId || userLibId !== recordLibId) {
    throw new AppError('Access to another library’s records is forbidden.', 403, 'CROSS_LIBRARY_FORBIDDEN');
  }
  return true;
};

module.exports = {
  requireRoles,
  resolveLibraryScope,
  assertSameLibrary,
};

