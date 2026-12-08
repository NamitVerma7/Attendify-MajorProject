const cron = require('node-cron');
const { runAutomatedDueReminderSweep } = require('../services/feeReminderService');
const logger = require('../utils/logger');

let scheduledTask = null;

const startReminderCron = (io = null) => {
  if (scheduledTask) return scheduledTask;

  // Daily at 08:30 AM server time
  scheduledTask = cron.schedule('30 8 * * *', async () => {
    try {
      const summary = await runAutomatedDueReminderSweep({ io });
      logger.info('Automated daily due-date & expiry sweep completed', summary);
    } catch (err) {
      logger.error('Automated reminder cron failed', { error: err.message });
    }
  });

  logger.info('Scheduled daily fee reminder & membership expiry cron (08:30)');
  return scheduledTask;
};

const stopReminderCron = () => {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
};

module.exports = {
  startReminderCron,
  stopReminderCron,
};

