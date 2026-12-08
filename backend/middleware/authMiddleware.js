const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { ROLES, ACCOUNT_STATUS } = require('../config/constants');
const User = require('../models/User');
const Library = require('../models/Library');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');

const signAccessToken = (user) => {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      libraryId: user.libraryId ? user.libraryId.toString() : null,
      tv: user.tokenVersion,
    },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN }
  );
};

const authenticate = asyncHandler(async (req, res, next) => {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    throw new AppError('Authentication required. Please sign in.', 401, 'UNAUTHORIZED');
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new AppError('Authentication token is missing.', 401, 'UNAUTHORIZED');
  }

  const decoded = jwt.verify(token, env.JWT_SECRET);
  const user = await User.findById(decoded.sub);

  if (!user) {
    throw new AppError('User account no longer exists.', 401, 'UNAUTHORIZED');
  }

  if (user.tokenVersion !== decoded.tv) {
    throw new AppError('Session has been signed out or expired. Please sign in again.', 401, 'SESSION_REVOKED');
  }

  if (user.status !== ACCOUNT_STATUS.ACTIVE) {
    throw new AppError(`Account is currently ${user.status}. Access denied.`, 403, 'ACCOUNT_NOT_ACTIVE');
  }

  let activeLibrary = null;
  if (user.role !== ROLES.SUPER_ADMIN) {
    if (!user.libraryId) {
      throw new AppError('Account is not linked to a library.', 403, 'LIBRARY_REQUIRED');
    }
    activeLibrary = await Library.findById(user.libraryId);
    if (!activeLibrary || !activeLibrary.isActive) {
      throw new AppError('Your library branch is currently inactive. Contact platform support.', 403, 'LIBRARY_INACTIVE');
    }
  }

  req.user = user;
  req.library = activeLibrary;
  req.scopedLibraryId = user.libraryId ? user.libraryId.toString() : null;
  next();
});

module.exports = {
  signAccessToken,
  authenticate,
};

