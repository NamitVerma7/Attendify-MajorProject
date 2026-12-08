const env = require('../config/env');

const LEVEL_WEIGHT = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
};

const currentLevel = env.NODE_ENV === 'production' ? 'info' : 'debug';

const formatLog = (level, message, meta) => {
  const timestamp = new Date().toISOString();
  const base = `[${timestamp}] [${level.toUpperCase()}] ${message}`;
  if (meta !== undefined) {
    return `${base} ${typeof meta === 'string' ? meta : JSON.stringify(meta)}`;
  }
  return base;
};

const shouldLog = (level) => LEVEL_WEIGHT[level] <= LEVEL_WEIGHT[currentLevel];

module.exports = {
  error(message, meta) {
    if (shouldLog('error')) console.error(formatLog('error', message, meta));
  },
  warn(message, meta) {
    if (shouldLog('warn')) console.warn(formatLog('warn', message, meta));
  },
  info(message, meta) {
    if (shouldLog('info')) console.info(formatLog('info', message, meta));
  },
  debug(message, meta) {
    if (shouldLog('debug')) console.debug(formatLog('debug', message, meta));
  },
};
