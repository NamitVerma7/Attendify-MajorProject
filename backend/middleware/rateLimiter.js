const rateLimit = require('express-rate-limit');
const env = require('../config/env');

const buildLimiter = ({ windowMs, max, message, code }) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        error: {
          code,
          message,
        },
      });
    },
  });

const apiLimiter = buildLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX,
  code: 'RATE_LIMIT_EXCEEDED',
  message: 'Too many requests from this IP. Please try again shortly.',
});

const authLimiter = buildLimiter({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 500 : 25,
  code: 'AUTH_RATE_LIMIT_EXCEEDED',
  message: 'Too many authentication attempts. Please wait 15 minutes and try again.',
});

const qrLimiter = buildLimiter({
  windowMs: 60 * 1000,
  max: env.NODE_ENV === 'test' ? 200 : env.QR_RATE_LIMIT_MAX,
  code: 'QR_RATE_LIMIT_EXCEEDED',
  message: 'Too many QR validation attempts. Please wait a moment.',
});

module.exports = {
  apiLimiter,
  authLimiter,
  qrLimiter,
};

