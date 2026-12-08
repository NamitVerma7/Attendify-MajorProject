const env = require('../config/env');
const { getDatabaseStatus } = require('../config/db');
const { sendSuccess } = require('../utils/apiResponse');

const getHealth = (req, res) => {
  const db = getDatabaseStatus();
  const isHealthy = db.readyState === 1 || env.ALLOW_BOOT_WITHOUT_DB;

  return sendSuccess(res, {
    statusCode: isHealthy ? 200 : 503,
    message: isHealthy ? 'Service is operational' : 'Service degraded: database unavailable',
    data: {
      service: env.APP_NAME,
      environment: env.NODE_ENV,
      uptimeSeconds: Math.floor(process.uptime()),
      serverTime: new Date().toISOString(),
      database: db,
      features: {
        aiConfigured: Boolean(env.AI_API_KEY),
        smtpConfigured: Boolean(env.SMTP_HOST && env.SMTP_USER),
      },
    },
  });
};

module.exports = {
  getHealth,
};

