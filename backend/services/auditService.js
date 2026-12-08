const AuditLog = require('../models/AuditLog');
const logger = require('../utils/logger');

const recordAudit = async ({
  libraryId = null,
  actorId = null,
  actorRole = 'system',
  action,
  targetType,
  targetId = null,
  metadata = {},
  req = null,
}) => {
  try {
    await AuditLog.create({
      libraryId,
      actorId,
      actorRole,
      action,
      targetType,
      targetId,
      metadata,
      ipAddress: req ? req.ip : null,
      userAgent: req ? req.get('user-agent') || null : null,
    });
  } catch (err) {
    logger.warn('Failed to write audit log', { action, error: err.message });
  }
};

module.exports = {
  recordAudit,
};

