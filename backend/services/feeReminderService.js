const { MEMBERSHIP_STATUS } = require('../config/constants');
const Invoice = require('../models/Invoice');
const Membership = require('../models/Membership');
const { createNotification } = require('./notificationService');
const { sendEmail } = require('./emailService');
const logger = require('../utils/logger');

const syncOverdueAndExpiringStatuses = async (libraryId = null) => {
  const now = new Date();
  const invFilter = {
    status: { $in: ['unpaid', 'partial'] },
    remainingBalance: { $gt: 0 },
    dueDate: { $lt: now },
  };
  if (libraryId) invFilter.libraryId = libraryId;

  const memFilter = {
    status: MEMBERSHIP_STATUS.ACTIVE,
    expiryDate: { $lt: now },
  };
  if (libraryId) memFilter.libraryId = libraryId;

  const [invUpdate, memUpdate] = await Promise.all([
    Invoice.updateMany(invFilter, { $set: { status: 'overdue' } }),
    Membership.updateMany(memFilter, { $set: { status: MEMBERSHIP_STATUS.EXPIRED } }),
  ]);

  return {
    overdueInvoicesMarked: invUpdate.modifiedCount,
    expiredMembershipsMarked: memUpdate.modifiedCount,
  };
};

const sendRemindersForInvoices = async ({
  invoices,
  senderId = null,
  sendEmailFlag = false,
  io = null,
}) => {
  let sentCount = 0;

  for (const inv of invoices) {
    const student = inv.studentId;
    if (!student || !student._id) continue;

    const isOverdue = inv.dueDate.getTime() < Date.now() || inv.status === 'overdue';
    const dueStr = new Date(inv.dueDate).toLocaleDateString();
    const title = isOverdue ? 'Overdue Fee Reminder' : 'Upcoming Fee Due Reminder';
    const message = isOverdue
      ? `Your invoice ${inv.invoiceNumber} (${inv.title}) of ₹${inv.remainingBalance} was due on ${dueStr}. Please clear your dues promptly.`
      : `Reminder: Your fee of ₹${inv.remainingBalance} for ${inv.title} (${inv.invoiceNumber}) is due on ${dueStr}.`;

    await createNotification({
      libraryId: inv.libraryId,
      recipientId: student._id,
      senderId,
      type: 'fee_reminder',
      title,
      message,
      metadata: {
        invoiceId: inv._id,
        invoiceNumber: inv.invoiceNumber,
        remainingBalance: inv.remainingBalance,
        dueDate: inv.dueDate,
      },
      io,
    });

    if (sendEmailFlag && student.email) {
      try {
        await sendEmail({
          to: student.email,
          subject: `${title} — ${inv.invoiceNumber}`,
          text: `Hello ${student.fullName || 'Student'},\n\n${message}\n\nThank you,\nAttendify Library`,
        });
      } catch (err) {
        logger.warn('Optional fee reminder email failed', { email: student.email, error: err.message });
      }
    }

    await Invoice.updateOne({ _id: inv._id }, { $set: { lastReminderSentAt: new Date() } });
    sentCount += 1;
  }

  return { sentCount };
};

const runAutomatedDueReminderSweep = async ({ io = null, libraryId = null } = {}) => {
  const syncResult = await syncOverdueAndExpiringStatuses(libraryId);

  const now = Date.now();
  const threeDaysAhead = new Date(now + 3 * 24 * 60 * 60 * 1000);
  const twentyFourHoursAgo = new Date(now - 24 * 60 * 60 * 1000);

  const invoiceQuery = {
    status: { $in: ['unpaid', 'partial', 'overdue'] },
    remainingBalance: { $gt: 0 },
    dueDate: { $lte: threeDaysAhead },
    $or: [
      { lastReminderSentAt: null },
      { lastReminderSentAt: { $lt: twentyFourHoursAgo } },
    ],
  };
  if (libraryId) invoiceQuery.libraryId = libraryId;

  const dueInvoices = await Invoice.find(invoiceQuery).populate('studentId', 'fullName email');
  const reminderResult = await sendRemindersForInvoices({
    invoices: dueInvoices,
    senderId: null,
    sendEmailFlag: true,
    io,
  });

  // Notify students whose active membership expires within 3 days
  const memQuery = {
    status: MEMBERSHIP_STATUS.ACTIVE,
    expiryDate: { $gte: new Date(now), $lte: threeDaysAhead },
  };
  if (libraryId) memQuery.libraryId = libraryId;

  const expiringMemberships = await Membership.find(memQuery).populate('studentId', 'fullName email');
  let expiryNotifs = 0;
  for (const mem of expiringMemberships) {
    if (!mem.studentId?._id) continue;
    await createNotification({
      libraryId: mem.libraryId,
      recipientId: mem.studentId._id,
      type: 'membership_expiry',
      title: 'Membership Expiring Soon',
      message: `Your ${mem.planName} membership expires on ${new Date(mem.expiryDate).toLocaleDateString()}. Please renew to continue uninterrupted QR attendance.`,
      metadata: { membershipId: mem._id, expiryDate: mem.expiryDate },
      io,
    });
    expiryNotifs += 1;
  }

  return {
    ...syncResult,
    feeRemindersSent: reminderResult.sentCount,
    expiryAlertsSent: expiryNotifs,
  };
};

module.exports = {
  syncOverdueAndExpiringStatuses,
  sendRemindersForInvoices,
  runAutomatedDueReminderSweep,
};

