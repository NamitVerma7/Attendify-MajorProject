const mongoose = require('mongoose');
const { MEMBERSHIP_STATUS } = require('../config/constants');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Membership = require('../models/Membership');
const Library = require('../models/Library');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, sendCreated } = require('../utils/apiResponse');
const { resolveLibraryScope, assertSameLibrary } = require('../middleware/rbacMiddleware');
const {
  createInvoiceRecord,
  generateFeeReportWorkbook,
} = require('../services/billingService');
const {
  syncOverdueAndExpiringStatuses,
  sendRemindersForInvoices,
  runAutomatedDueReminderSweep,
} = require('../services/feeReminderService');
const { recordAudit } = require('../services/auditService');

const resolveDateWindow = (preset, startDateStr, endDateStr) => {
  const now = new Date();
  let start = null;
  let end = new Date(now);

  switch (preset) {
    case 'today': {
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      break;
    }
    case 'yesterday': {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      start = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 0, 0, 0, 0);
      end = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59, 999);
      break;
    }
    case '7d': {
      start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      break;
    }
    case 'last_month': {
      start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      break;
    }
    case 'custom': {
      start = startDateStr ? new Date(startDateStr) : new Date(now.getFullYear(), now.getMonth(), 1);
      end = endDateStr ? new Date(`${endDateStr}T23:59:59.999Z`) : now;
      break;
    }
    case 'this_month':
    default: {
      start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      break;
    }
  }

  return { start, end };
};

const listInvoices = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  await syncOverdueAndExpiringStatuses(libraryId);

  const filter = { libraryId };
  if (req.query.status) {
    if (req.query.status === 'pending_all') {
      filter.status = { $in: ['unpaid', 'partial', 'overdue'] };
    } else {
      filter.status = req.query.status;
    }
  }
  if (req.query.studentId) filter.studentId = req.query.studentId;

  const invoices = await Invoice.find(filter)
    .populate('studentId', 'fullName email phone studentCode')
    .sort({ dueDate: 1, createdAt: -1 });

  return sendSuccess(res, {
    message: 'Invoices fetched.',
    data: invoices,
  });
});

const createInvoice = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const { studentId, title, totalAmount, dueDate, notes } = req.body;

  const invoice = await createInvoiceRecord({
    libraryId,
    studentId,
    title,
    totalAmount,
    dueDate,
    notes: notes || '',
    actorId: req.user._id,
  });

  await recordAudit({
    libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'INVOICE_CREATED',
    targetType: 'Invoice',
    targetId: invoice._id,
    metadata: { invoiceNumber: invoice.invoiceNumber, totalAmount: invoice.totalAmount },
    req,
  });

  return sendCreated(res, {
    message: 'Invoice created successfully.',
    data: invoice,
  });
});

const cancelInvoice = asyncHandler(async (req, res) => {
  const invoice = await Invoice.findById(req.params.id);
  if (!invoice) {
    throw new AppError('Invoice not found.', 404, 'INVOICE_NOT_FOUND');
  }
  assertSameLibrary(req, invoice.libraryId);

  if (invoice.amountPaid > 0) {
    throw new AppError('Cannot cancel an invoice that already has recorded payments.', 400, 'INVOICE_HAS_PAYMENTS');
  }

  invoice.status = 'cancelled';
  invoice.remainingBalance = 0;
  await invoice.save();

  return sendSuccess(res, { message: 'Invoice cancelled.', data: invoice });
});

const getStudentFeeDashboard = asyncHandler(async (req, res) => {
  await syncOverdueAndExpiringStatuses(req.user.libraryId);

  const [membership, invoices, payments] = await Promise.all([
    Membership.findOne({ libraryId: req.user.libraryId, studentId: req.user._id })
      .populate('planId', 'name durationType accessTimings')
      .sort({ expiryDate: -1, createdAt: -1 }),
    Invoice.find({
      libraryId: req.user.libraryId,
      studentId: req.user._id,
      status: { $ne: 'cancelled' },
    }).sort({ dueDate: 1, createdAt: -1 }),
    Payment.find({
      libraryId: req.user.libraryId,
      studentId: req.user._id,
      status: 'verified',
    })
      .populate('invoiceId', 'invoiceNumber title')
      .sort({ paidAt: -1 }),
  ]);

  const totalFee = invoices.reduce((sum, inv) => sum + inv.totalAmount, 0);
  const amountPaid = invoices.reduce((sum, inv) => sum + inv.amountPaid, 0);
  const remainingBalance = invoices.reduce((sum, inv) => sum + inv.remainingBalance, 0);
  const nextPendingInvoice = invoices.find((inv) => inv.remainingBalance > 0) || null;

  return sendSuccess(res, {
    message: 'Student fee dashboard fetched.',
    data: {
      summary: {
        membershipPlan: membership ? membership.planName : null,
        membershipStatus: membership ? membership.status : 'none',
        membershipExpiry: membership ? membership.expiryDate : null,
        totalFee,
        amountPaid,
        remainingBalance,
        nextDueDate: nextPendingInvoice ? nextPendingInvoice.dueDate : null,
      },
      invoices,
      payments,
    },
  });
});

const sendFeeReminders = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const { mode = 'selected', invoiceIds = [], sendEmail = false } = req.body;

  await syncOverdueAndExpiringStatuses(libraryId);

  const filter = { libraryId, remainingBalance: { $gt: 0 } };
  if (mode === 'overdue') {
    filter.status = 'overdue';
  } else if (mode === 'all_pending') {
    filter.status = { $in: ['unpaid', 'partial', 'overdue'] };
  } else {
    if (!Array.isArray(invoiceIds) || invoiceIds.length === 0) {
      throw new AppError('Select at least one invoice to send reminders.', 400, 'NO_INVOICES_SELECTED');
    }
    filter._id = { $in: invoiceIds };
    filter.status = { $in: ['unpaid', 'partial', 'overdue'] };
  }

  const invoices = await Invoice.find(filter).populate('studentId', 'fullName email');
  const result = await sendRemindersForInvoices({
    invoices,
    senderId: req.user._id,
    sendEmailFlag: Boolean(sendEmail),
    io: req.app.get('io'),
  });

  await recordAudit({
    libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'FEE_REMINDERS_SENT',
    targetType: 'Invoice',
    metadata: { mode, sentCount: result.sentCount, sendEmail: Boolean(sendEmail) },
    req,
  });

  return sendSuccess(res, {
    message: `Fee reminders sent to ${result.sentCount} invoice(s).`,
    data: result,
  });
});

const runDueReminderSweepNow = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const summary = await runAutomatedDueReminderSweep({
    io: req.app.get('io'),
    libraryId,
  });

  return sendSuccess(res, {
    message: 'Due-date and expiry check completed.',
    data: summary,
  });
});

const getRevenueAnalytics = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const libObjectId = new mongoose.Types.ObjectId(libraryId);

  await syncOverdueAndExpiringStatuses(libraryId);

  const { start, end } = resolveDateWindow(
    req.query.range || 'this_month',
    req.query.startDate,
    req.query.endDate
  );

  const now = new Date();
  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1, 0, 0, 0, 0);
  const sevenDaysAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const [
    periodPaymentsAgg,
    monthlySeriesAgg,
    methodBreakdownAgg,
    invoiceTotalsAgg,
    expiredMembershipsCount,
    expiringMembershipsCount,
  ] = await Promise.all([
    Payment.aggregate([
      {
        $match: {
          libraryId: libObjectId,
          status: 'verified',
          paidAt: { $gte: start, $lte: end },
        },
      },
      { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    Payment.aggregate([
      {
        $match: {
          libraryId: libObjectId,
          status: 'verified',
          paidAt: { $gte: sixMonthsAgo },
        },
      },
      {
        $group: {
          _id: {
            year: { $year: '$paidAt' },
            month: { $month: '$paidAt' },
          },
          total: { $sum: '$amount' },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } },
    ]),
    Payment.aggregate([
      {
        $match: {
          libraryId: libObjectId,
          status: 'verified',
          paidAt: { $gte: start, $lte: end },
        },
      },
      { $group: { _id: '$paymentMethod', total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    Invoice.aggregate([
      { $match: { libraryId: libObjectId, status: { $ne: 'cancelled' } } },
      {
        $group: {
          _id: null,
          totalBilled: { $sum: '$totalAmount' },
          totalCollected: { $sum: '$amountPaid' },
          pendingDues: { $sum: '$remainingBalance' },
          overdueDues: {
            $sum: {
              $cond: [{ $eq: ['$status', 'overdue'] }, '$remainingBalance', 0],
            },
          },
          overdueCount: {
            $sum: {
              $cond: [{ $eq: ['$status', 'overdue'] }, 1, 0],
            },
          },
        },
      },
    ]),
    Membership.countDocuments({ libraryId, status: MEMBERSHIP_STATUS.EXPIRED }),
    Membership.countDocuments({
      libraryId,
      status: MEMBERSHIP_STATUS.ACTIVE,
      expiryDate: { $gte: now, $lte: sevenDaysAhead },
    }),
  ]);

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const seriesMap = new Map(
    monthlySeriesAgg.map((item) => [`${item._id.year}-${item._id.month}`, item.total])
  );
  const monthlyRevenueSeries = [];
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${d.getMonth() + 1}`;
    monthlyRevenueSeries.push({
      label: `${monthNames[d.getMonth()]} ${String(d.getFullYear()).slice(-2)}`,
      amount: seriesMap.get(key) || 0,
    });
  }

  const invTotals = invoiceTotalsAgg[0] || {
    totalBilled: 0,
    totalCollected: 0,
    pendingDues: 0,
    overdueDues: 0,
    overdueCount: 0,
  };

  return sendSuccess(res, {
    message: 'Revenue analytics fetched.',
    data: {
      periodRevenue: periodPaymentsAgg[0]?.total || 0,
      periodPaymentsCount: periodPaymentsAgg[0]?.count || 0,
      totalCollected: invTotals.totalCollected,
      pendingDues: invTotals.pendingDues,
      overdueDues: invTotals.overdueDues,
      overdueCount: invTotals.overdueCount,
      expiredMembershipsCount,
      expiringMembershipsCount,
      monthlyRevenueSeries,
      paidVsPending: {
        paid: invTotals.totalCollected,
        pending: Math.max(0, invTotals.pendingDues - invTotals.overdueDues),
        overdue: invTotals.overdueDues,
      },
      paymentMethodBreakdown: methodBreakdownAgg,
    },
  });
});

const exportFeeReportExcel = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const [library, payments, invoices] = await Promise.all([
    Library.findById(libraryId),
    Payment.find({ libraryId })
      .populate('studentId', 'fullName studentCode')
      .populate('invoiceId', 'invoiceNumber')
      .sort({ paidAt: -1 }),
    Invoice.find({ libraryId })
      .populate('studentId', 'fullName studentCode')
      .sort({ createdAt: -1 }),
  ]);

  const buffer = await generateFeeReportWorkbook({ payments, invoices, library });

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', 'attachment; filename="attendify-fee-report.xlsx"');
  return res.send(Buffer.from(buffer));
});

module.exports = {
  listInvoices,
  createInvoice,
  cancelInvoice,
  getStudentFeeDashboard,
  sendFeeReminders,
  runDueReminderSweepNow,
  getRevenueAnalytics,
  exportFeeReportExcel,
};

