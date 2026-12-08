const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const parseOrigins = (raw) => {
  if (!raw) return ['http://localhost:5000', 'http://127.0.0.1:5000'];
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
};

const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: Number(process.env.PORT) || 5000,
  APP_NAME: process.env.APP_NAME || 'Attendify — Smart Library & Study Room Management',
  APP_URL: process.env.APP_URL || 'http://localhost:5000',
  FRONTEND_URL: process.env.FRONTEND_URL || 'http://localhost:5000',

  MONGODB_URI: process.env.MONGODB_URI || '',
  ALLOW_BOOT_WITHOUT_DB: process.env.ALLOW_BOOT_WITHOUT_DB === 'true',

  JWT_SECRET: process.env.JWT_SECRET || 'dev_jwt_secret_change_before_production',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || 'dev_refresh_secret_change_before_production',
  JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN || '30d',

  QR_HMAC_SECRET: process.env.QR_HMAC_SECRET || 'dev_qr_hmac_secret_change_before_production',
  DYNAMIC_QR_TTL_SECONDS: Number(process.env.DYNAMIC_QR_TTL_SECONDS) || 15,

  CORS_ORIGINS: parseOrigins(process.env.CORS_ORIGINS),
  RATE_LIMIT_WINDOW_MS: Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  RATE_LIMIT_MAX: Number(process.env.RATE_LIMIT_MAX) || 300,
  QR_RATE_LIMIT_MAX: Number(process.env.QR_RATE_LIMIT_MAX) || 30,

  SMTP_HOST: process.env.SMTP_HOST || '',
  SMTP_PORT: Number(process.env.SMTP_PORT) || 587,
  SMTP_SECURE: process.env.SMTP_SECURE === 'true',
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  EMAIL_FROM: process.env.EMAIL_FROM || 'Attendify Library <no-reply@attendify.app>',

  AI_PROVIDER: process.env.AI_PROVIDER || 'gemini',
  AI_API_KEY: process.env.AI_API_KEY || '',
  AI_MODEL: process.env.AI_MODEL || 'gemini-2.5-flash',

  MAX_FILE_SIZE_MB: Number(process.env.MAX_FILE_SIZE_MB) || 5,
  UPLOAD_DIR: process.env.UPLOAD_DIR || 'backend/uploads',
};

if (env.NODE_ENV === 'production') {
  const required = ['MONGODB_URI', 'JWT_SECRET', 'QR_HMAC_SECRET'];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
  }
}

module.exports = Object.freeze(env);

