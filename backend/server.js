const http = require('http');
const { Server } = require('socket.io');

const env = require('./config/env');
const { connectDatabase, disconnectDatabase } = require('./config/db');
const app = require('./app');
const logger = require('./utils/logger');
const { startReminderCron, stopReminderCron } = require('./jobs/reminderJob');

let server;
let io;

const startServer = async () => {
  try {
    await connectDatabase();

    server = http.createServer(app);

    io = new Server(server, {
      cors: {
        origin: env.CORS_ORIGINS,
        credentials: true,
      },
    });

    app.set('io', io);
    startReminderCron(io);

    io.on('connection', (socket) => {
      logger.debug('Socket client connected', { socketId: socket.id });

      socket.on('disconnect', (reason) => {
        logger.debug('Socket client disconnected', { socketId: socket.id, reason });
      });
    });

    server.listen(env.PORT, () => {
      logger.info(`Server running in ${env.NODE_ENV} mode on ${env.APP_URL} (port ${env.PORT})`);
    });
  } catch (err) {
    logger.error('Failed to start server', { error: err.message });
    process.exit(1);
  }
};

const shutdown = async (signal) => {
  logger.info(`${signal} received. Starting graceful shutdown...`);
  try {
    stopReminderCron();
    if (io) {
      io.close();
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
    logger.info('Graceful shutdown complete');
    process.exit(0);
  } catch (err) {
    logger.error('Error during shutdown', { error: err.message });
    process.exit(1);
  }
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Promise Rejection', {
    error: reason instanceof Error ? reason.message : String(reason),
  });
});

process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception', { error: err.message, stack: err.stack });
  process.exit(1);
});

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };

