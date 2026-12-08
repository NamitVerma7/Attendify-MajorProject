const env = require('../config/env');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

const handleCastError = (err) =>
  new AppError(`Invalid ${err.path}: ${err.value}`, 400, 'INVALID_IDENTIFIER');

const handleDuplicateKeyError = (err) => {
  const fields = Object.keys(err.keyValue || {});
  const fieldLabel = fields.length > 0 ? fields.join(', ') : 'field';
  return new AppError(`Duplicate value for ${fieldLabel}. Please use another value.`, 409, 'DUPLICATE_ENTRY', {
    fields,
  });
};

const handleValidationError = (err) => {
  const details = Object.values(err.errors || {}).map((item) => ({
    field: item.path,
    message: item.message,
  }));
  return new AppError('Validation failed', 422, 'VALIDATION_ERROR', details);
};

const handleJsonSyntaxError = () =>
  new AppError('Malformed JSON payload in request body', 400, 'INVALID_JSON');

const handleMulterError = (err) =>
  new AppError(err.message || 'File upload error', 400, 'FILE_UPLOAD_ERROR');

const notFoundHandler = (req, res, next) => {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404, 'ROUTE_NOT_FOUND'));
};

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  let normalized = err;

  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    normalized = handleJsonSyntaxError();
  } else if (err.name === 'CastError') {
    normalized = handleCastError(err);
  } else if (err.code === 11000) {
    normalized = handleDuplicateKeyError(err);
  } else if (err.name === 'ValidationError') {
    normalized = handleValidationError(err);
  } else if (err.name === 'JsonWebTokenError') {
    normalized = new AppError('Invalid authentication token', 401, 'INVALID_TOKEN');
  } else if (err.name === 'TokenExpiredError') {
    normalized = new AppError('Authentication token has expired', 401, 'TOKEN_EXPIRED');
  } else if (err.name === 'MulterError') {
    normalized = handleMulterError(err);
  } else if (!(err instanceof AppError)) {
    const statusCode = err.statusCode || err.status || 500;
    normalized = new AppError(
      statusCode === 500 && env.NODE_ENV === 'production'
        ? 'An unexpected server error occurred'
        : err.message || 'Internal Server Error',
      statusCode,
      err.code || 'INTERNAL_ERROR'
    );
    normalized.isOperational = false;
  }

  if (normalized.statusCode >= 500) {
    logger.error(`${req.method} ${req.originalUrl} -> ${normalized.statusCode}`, {
      message: err.message,
      stack: env.NODE_ENV === 'development' ? err.stack : undefined,
    });
  } else {
    logger.warn(`${req.method} ${req.originalUrl} -> ${normalized.statusCode} (${normalized.code}): ${normalized.message}`);
  }

  const responsePayload = {
    success: false,
    error: {
      code: normalized.code,
      message: normalized.message,
      ...(normalized.details ? { details: normalized.details } : {}),
      ...(env.NODE_ENV === 'development' && normalized.statusCode >= 500 ? { stack: err.stack } : {}),
    },
  };

  res.status(normalized.statusCode).json(responsePayload);
};

module.exports = {
  notFoundHandler,
  errorHandler,
};

