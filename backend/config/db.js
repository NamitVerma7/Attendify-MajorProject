const mongoose = require('mongoose');
const env = require('./env');
const logger = require('../utils/logger');

const READY_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

let listenersAttached = false;

const attachConnectionListeners = () => {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('connected', () => {
    logger.info('MongoDB connected successfully', {
      host: mongoose.connection.host,
      db: mongoose.connection.name,
    });
  });

  mongoose.connection.on('error', (err) => {
    logger.error('MongoDB connection error', { error: err.message });
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected');
  });
};

const connectDatabase = async () => {
  if (!env.MONGODB_URI || env.MONGODB_URI.includes('<username>')) {
    const message = 'MONGODB_URI is not configured in .env';
    if (env.ALLOW_BOOT_WITHOUT_DB) {
      logger.warn(`${message}. Booting in degraded mode (ALLOW_BOOT_WITHOUT_DB=true).`);
      return null;
    }
    throw new Error(`${message}. Set MONGODB_URI in .env or ALLOW_BOOT_WITHOUT_DB=true for local UI verification.`);
  }

  attachConnectionListeners();

  try {
    await mongoose.connect(env.MONGODB_URI, {
      maxPoolSize: 15,
      minPoolSize: 2,
      serverSelectionTimeoutMS: 8000,
      socketTimeoutMS: 45000,
    });
    return mongoose.connection;
  } catch (err) {
    if (env.ALLOW_BOOT_WITHOUT_DB) {
      logger.warn('MongoDB connection failed; continuing in degraded mode (ALLOW_BOOT_WITHOUT_DB=true)', {
        error: err.message,
      });
      return null;
    }
    throw err;
  }
};

const disconnectDatabase = async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
    logger.info('MongoDB connection closed cleanly');
  }
};

const getDatabaseStatus = () => {
  const state = mongoose.connection.readyState;
  return {
    status: READY_STATES[state] || 'unknown',
    readyState: state,
    database: mongoose.connection.name || null,
    host: mongoose.connection.host || null,
  };
};

module.exports = {
  connectDatabase,
  disconnectDatabase,
  getDatabaseStatus,
};

