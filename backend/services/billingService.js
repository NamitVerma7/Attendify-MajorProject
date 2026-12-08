const crypto = require('crypto');
const PDFDocument = require('pdfkit');
const ExcelJS = require('exceljs');
const { ROLES } = require('../config/constants');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Membership = require('../models/Membership');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { runWithOptionalTransaction } = require('../utils/dbTransaction');
const { createNotification } = require('./notificationService');
const { recordAudit } = require('./auditService');

const roundCurrency = (val) => Math.round(Number(val) * 100) / 100;

const generateSerial = (prefix) => {
  const ym = new Date().toISOString().slice(0, 7).replace('-', '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${ym}-${rand}`;
};

const createInvoiceRecord = async ({
  libraryId,
  studentId,
  membershipId = null,
  title,
  totalAmount,
  dueDate,
  notes = '',
  actorId,
  session = null,
}) => {
  const cleanTotal = roundCurrency(totalAmount);
  if (Number.isNaN(cleanTotal) || cleanTotal < 0) {
    throw new AppError('Invoice totalAmount must be a non-negative number.', 400, 'INVALID_AMOUNT');
  }

  const parsedDue = new Date(dueDate);
  if (Number.isNaN(parsedDue.getTime())) {
    throw new AppError('Valid dueDate is required.', 400, 'INVALID_DUE_DATE');
  }

  const student = await User.findOne({ _id: studentId, libraryId, role: ROLES.STUDENT }).session(session);
  if (!student) {
    throw new AppError('Student not found in your library.', 404, 'STUDENT_NOT_FOUND');
  }

  const status =
    cleanTotal === 0 ? 'paid' : parsedDue.getTime() < Date.now() ? 'overdue' : 'unpaid';

  const docs = await Invoice.create(
    [
      {
        libraryId,
        studentId: student._id,
        membershipId,
        invoiceNumber: generateSerial('INV'),
        title: title.trim(),
        totalAmount: cleanTotal,
        amountPaid: 0,
        remainingBalance: cleanTotal,
        dueDate: parsedDue,
        status,
        notes,
        createdBy: actorId,
      },
    ],
    session ? { session } : {}
  );

  return docs[0];
};

const recordVerifiedPayment = async ({
  libraryId,
  invoiceId,
  amount,
  paymentMethod,
  referenceNumber = '',
  notes = '',
  actorId,
  actorRole = ROLES.LIBRARY_ADMIN,
  io = null,
  req = null,
}) => {
  const cleanAmount = roundCurrency(amount);
  if (Number.isNaN(cleanAmount) || cleanAmount <= 0) {
    throw new AppError('Payment amount must be greater than zero.', 400, 'INVALID_PAYMENT_AMOUNT');
  }

  const result = await runWithOptionalTransaction(async (session) => {
    const invoice = await Invoice.findById(invoiceId).session(session);
    if (!invoice) {
      throw new AppError('Invoice not found.', 404, 'INVOICE_NOT_FOUND');
    }

    if (invoice.libraryId.toString() !== libraryId.toString()) {
      throw new AppError('Access to another library’s invoice is forbidden.', 403, 'CROSS_LIBRARY_FORBIDDEN');
    }

    if (invoice.status === 'cancelled') {
      throw new AppError('Cannot record payment for a cancelled invoice.', 400, 'INVOICE_CANCELLED');
    }

    if (invoice.status === 'paid' || invoice.remainingBalance <= 0) {
      throw new AppError('This invoice is already paid in full.', 409, 'INVOICE_ALREADY_PAID');
    }

    if (cleanAmount > invoice.remainingBalance) {
      throw new AppError(
        `Payment amount (₹${cleanAmount}) exceeds remaining balance (₹${invoice.remainingBalance}).`,
        400,
        'OVERPAYMENT_NOT_ALLOWED'
      );
    }

    const newPaid = roundCurrency(invoice.amountPaid + cleanAmount);
    const newRemaining = Math.max(0, roundCurrency(invoice.totalAmount - newPaid));
    const newStatus =
      newRemaining === 0
        ? 'paid'
        : invoice.dueDate.getTime() < Date.now()
          ? 'overdue'
          : 'partial';

    invoice.amountPaid = newPaid;
    invoice.remainingBalance = newRemaining;
    invoice.status = newStatus;
    await invoice.save(session ? { session } : {});

    if (invoice.membershipId) {
      await Membership.findByIdAndUpdate(
        invoice.membershipId,
        { $inc: { amountPaid: cleanAmount } },
        session ? { session } : {}
      );
    }

    const [payment] = await Payment.create(
      [
        {
          libraryId: invoice.libraryId,
          studentId: invoice.studentId,
          invoiceId: invoice._id,
          membershipId: invoice.membershipId,
          receiptNumber: generateSerial('RCPT'),
          amount: cleanAmount,
          paymentMethod,
          referenceNumber: referenceNumber.trim(),
          status: 'verified',
          paidAt: new Date(),
          recordedBy: actorId,
          notes: notes.trim(),
        },
      ],
      session ? { session } : {}
    );

    return { invoice, payment };
  });

  await createNotification({
    libraryId: result.invoice.libraryId,
    recipientId: result.invoice.studentId,
    senderId: actorId,
    type: 'payment_confirmation',
    title: 'Payment Receipt Confirmed',
    message: `Payment of ₹${cleanAmount} (${paymentMethod.toUpperCase()}) recorded for ${result.invoice.title}. Receipt: ${result.payment.receiptNumber}. Remaining balance: ₹${result.invoice.remainingBalance}.`,
    metadata: {
      paymentId: result.payment._id,
      invoiceId: result.invoice._id,
      receiptNumber: result.payment.receiptNumber,
    },
    io,
  });

  await recordAudit({
    libraryId: result.invoice.libraryId,
    actorId,
    actorRole,
    action: 'PAYMENT_RECORDED',
    targetType: 'Payment',
    targetId: result.payment._id,
    metadata: {
      invoiceId: result.invoice._id,
      amount: cleanAmount,
      paymentMethod,
      receiptNumber: result.payment.receiptNumber,
    },
    req,
  });

  return result;
};

const generateReceiptPdfBuffer = ({ payment, invoice, student, library }) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc.rect(48, 44, 500, 74).fill('#294B32');
    doc
      .fillColor('#F7F8F2')
      .fontSize(18)
      .font('Helvetica-Bold')
      .text(library?.name || 'Attendify Library', 64, 58);
    doc
      .fontSize(10)
      .font('Helvetica')
      .text(library?.address || 'Smart Library & Study Room Management', 64, 82)
      .text(`Official Payment Receipt`, 410, 68, { align: 'right', width: 122 });

    doc.moveDown(3);
    doc.fillColor('#30352F');

    const startY = 142;
    doc.fontSize(11).font('Helvetica-Bold').text(`Receipt Number: ${payment.receiptNumber}`, 48, startY);
    doc
      .fontSize(10)
      .font('Helvetica')
      .fillColor('#777D72')
      .text(`Invoice Number: ${invoice?.invoiceNumber || '—'}`, 48, startY + 18)
      .text(`Payment Date: ${new Date(payment.paidAt).toLocaleString()}`, 48, startY + 34);

    doc
      .fillColor('#30352F')
      .fontSize(11)
      .font('Helvetica-Bold')
      .text('Billed To:', 340, startY)
      .fontSize(10)
      .font('Helvetica')
      .text(student?.fullName || 'Student', 340, startY + 18)
      .text(student?.email || '', 340, startY + 34)
      .text(`Student Code: ${student?.studentCode || '—'}`, 340, startY + 50);

    // Details Box
    const boxY = 230;
    doc.rect(48, boxY, 500, 145).fillAndStroke('#F7F8F2', '#E4E8DE');
    doc.fillColor('#294B32').fontSize(11).font('Helvetica-Bold').text('Payment Summary', 64, boxY + 16);

    const rows = [
      ['Description', invoice?.title || 'Library Fee'],
      ['Payment Method', `${String(payment.paymentMethod).toUpperCase()}${payment.referenceNumber ? ` (Ref: ${payment.referenceNumber})` : ''}`],
      ['Total Invoice Amount', `INR ${Number(invoice?.totalAmount ?? payment.amount).toFixed(2)}`],
      ['Amount Paid Now', `INR ${Number(payment.amount).toFixed(2)}`],
      ['Remaining Balance', `INR ${Number(invoice?.remainingBalance ?? 0).toFixed(2)}`],
    ];

    let y = boxY + 42;
    rows.forEach(([label, value]) => {
      doc.fillColor('#777D72').fontSize(10).font('Helvetica').text(label, 64, y);
      doc.fillColor('#30352F').font('Helvetica-Bold').text(value, 240, y, { width: 290, align: 'right' });
      y += 20;
    });

    doc
      .fillColor('#777D72')
      .fontSize(9)
      .font('Helvetica')
      .text(
        'This is a computer-generated receipt verified by Attendify Library Administration.',
        48,
        410,
        { align: 'center', width: 500 }
      );

    doc.end();
  });

const generateFeeReportWorkbook = async ({ payments, invoices, library }) => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = library?.name || 'Attendify';
  workbook.created = new Date();

  const paySheet = workbook.addWorksheet('Payments');
  paySheet.columns = [
    { header: 'Receipt #', key: 'receiptNumber', width: 20 },
    { header: 'Student Name', key: 'studentName', width: 24 },
    { header: 'Student Code', key: 'studentCode', width: 15 },
    { header: 'Invoice #', key: 'invoiceNumber', width: 20 },
    { header: 'Method', key: 'paymentMethod', width: 12 },
    { header: 'Reference', key: 'referenceNumber', width: 20 },
    { header: 'Amount', key: 'amount', width: 14 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Paid At', key: 'paidAt', width: 22 },
  ];

  payments.forEach((p) => {
    paySheet.addRow({
      receiptNumber: p.receiptNumber,
      studentName: p.studentId?.fullName || '',
      studentCode: p.studentId?.studentCode || '',
      invoiceNumber: p.invoiceId?.invoiceNumber || '',
      paymentMethod: String(p.paymentMethod).toUpperCase(),
      referenceNumber: p.referenceNumber || '',
      amount: p.amount,
      status: p.status,
      paidAt: new Date(p.paidAt).toISOString(),
    });
  });

  const invSheet = workbook.addWorksheet('Invoices & Dues');
  invSheet.columns = [
    { header: 'Invoice #', key: 'invoiceNumber', width: 20 },
    { header: 'Student Name', key: 'studentName', width: 24 },
    { header: 'Title', key: 'title', width: 28 },
    { header: 'Total Amount', key: 'totalAmount', width: 14 },
    { header: 'Paid', key: 'amountPaid', width: 14 },
    { header: 'Remaining', key: 'remainingBalance', width: 14 },
    { header: 'Due Date', key: 'dueDate', width: 16 },
    { header: 'Status', key: 'status', width: 12 },
  ];

  invoices.forEach((inv) => {
    invSheet.addRow({
      invoiceNumber: inv.invoiceNumber,
      studentName: inv.studentId?.fullName || '',
      title: inv.title,
      totalAmount: inv.totalAmount,
      amountPaid: inv.amountPaid,
      remainingBalance: inv.remainingBalance,
      dueDate: new Date(inv.dueDate).toISOString().slice(0, 10),
      status: inv.status,
    });
  });

  return workbook.xlsx.writeBuffer();
};

module.exports = {
  roundCurrency,
  generateSerial,
  createInvoiceRecord,
  recordVerifiedPayment,
  generateReceiptPdfBuffer,
  generateFeeReportWorkbook,
};

