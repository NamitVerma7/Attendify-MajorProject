const { ROLES } = require('../config/constants');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const User = require('../models/User');
const Library = require('../models/Library');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, sendCreated, sendPaginated } = require('../utils/apiResponse');
const { resolveLibraryScope, assertSameLibrary } = require('../middleware/rbacMiddleware');
const {
  recordVerifiedPayment,
  generateReceiptPdfBuffer,
} = require('../services/billingService');

const recordManualPayment = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const { invoiceId, amount, paymentMethod, referenceNumber, notes } = req.body;

  const result = await recordVerifiedPayment({
    libraryId,
    invoiceId,
    amount,
    paymentMethod,
    referenceNumber: referenceNumber || '',
    notes: notes || '',
    actorId: req.user._id,
    actorRole: req.user.role,
    io: req.app.get('io'),
    req,
  });

  return sendCreated(res, {
    message: `Payment of ₹${result.payment.amount} recorded successfully.`,
    data: result,
  });
});

const listPayments = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
  const skip = (page - 1) * limit;

  const filter = { libraryId };
  if (req.query.studentId) filter.studentId = req.query.studentId;
  if (req.query.paymentMethod) filter.paymentMethod = req.query.paymentMethod;

  const [payments, total] = await Promise.all([
    Payment.find(filter)
      .populate('studentId', 'fullName email studentCode')
      .populate('invoiceId', 'invoiceNumber title totalAmount remainingBalance')
      .sort({ paidAt: -1 })
      .skip(skip)
      .limit(limit),
    Payment.countDocuments(filter),
  ]);

  return sendPaginated(res, {
    message: 'Payment history fetched.',
    data: payments,
    page,
    limit,
    total,
  });
});

const listMyPayments = asyncHandler(async (req, res) => {
  const payments = await Payment.find({
    libraryId: req.user.libraryId,
    studentId: req.user._id,
  })
    .populate('invoiceId', 'invoiceNumber title totalAmount remainingBalance')
    .sort({ paidAt: -1 });

  return sendSuccess(res, {
    message: 'Student payment history fetched.',
    data: payments,
  });
});

const downloadPaymentReceipt = asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.id);
  if (!payment) {
    throw new AppError('Payment record not found.', 404, 'PAYMENT_NOT_FOUND');
  }

  // Strict RBAC & isolation: students can download ONLY their own receipts
  if (req.user.role === ROLES.STUDENT) {
    if (payment.studentId.toString() !== req.user._id.toString()) {
      throw new AppError('You can only download your own payment receipts.', 403, 'FORBIDDEN');
    }
  } else {
    assertSameLibrary(req, payment.libraryId);
  }

  const [invoice, student, library] = await Promise.all([
    Invoice.findById(payment.invoiceId),
    User.findById(payment.studentId).select('fullName email studentCode'),
    Library.findById(payment.libraryId).select('name address'),
  ]);

  const pdfBuffer = await generateReceiptPdfBuffer({ payment, invoice, student, library });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${payment.receiptNumber}.pdf"`);
  return res.send(pdfBuffer);
});

module.exports = {
  recordManualPayment,
  listPayments,
  listMyPayments,
  downloadPaymentReceipt,
};

