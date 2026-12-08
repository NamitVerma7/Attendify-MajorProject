const { ROLES, MEMBERSHIP_STATUS } = require('../config/constants');
const MembershipPlan = require('../models/MembershipPlan');
const Membership = require('../models/Membership');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, sendCreated } = require('../utils/apiResponse');
const { resolveLibraryScope, assertSameLibrary } = require('../middleware/rbacMiddleware');
const { createInvoiceRecord, recordVerifiedPayment, roundCurrency } = require('../services/billingService');
const { syncOverdueAndExpiringStatuses } = require('../services/feeReminderService');
const { recordAudit } = require('../services/auditService');

const listPlans = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const plans = await MembershipPlan.find({ libraryId }).sort({ price: 1 });
  return sendSuccess(res, { message: 'Membership plans fetched.', data: plans });
});

const createPlan = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const { name, durationType, durationDays, price, accessTimings, description } = req.body;

  const existing = await MembershipPlan.findOne({ libraryId, name: name.trim() });
  if (existing) {
    throw new AppError('A membership plan with this name already exists.', 409, 'DUPLICATE_PLAN');
  }

  const plan = await MembershipPlan.create({
    libraryId,
    name: name.trim(),
    durationType: durationType || 'monthly',
    durationDays: Number(durationDays),
    price: roundCurrency(price),
    accessTimings: accessTimings || '06:00 AM - 11:00 PM',
    description: description || '',
  });

  await recordAudit({
    libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'MEMBERSHIP_PLAN_CREATED',
    targetType: 'MembershipPlan',
    targetId: plan._id,
    req,
  });

  return sendCreated(res, { message: 'Membership plan created.', data: plan });
});

const updatePlan = asyncHandler(async (req, res) => {
  const plan = await MembershipPlan.findById(req.params.id);
  if (!plan) {
    throw new AppError('Membership plan not found.', 404, 'PLAN_NOT_FOUND');
  }
  assertSameLibrary(req, plan.libraryId);

  const { name, durationDays, price, accessTimings, description, isActive } = req.body;
  if (name !== undefined) plan.name = name.trim();
  if (durationDays !== undefined) plan.durationDays = Number(durationDays);
  if (price !== undefined) plan.price = roundCurrency(price);
  if (accessTimings !== undefined) plan.accessTimings = accessTimings;
  if (description !== undefined) plan.description = description;
  if (isActive !== undefined) plan.isActive = Boolean(isActive);

  await plan.save();
  return sendSuccess(res, { message: 'Membership plan updated.', data: plan });
});

const listMemberships = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  await syncOverdueAndExpiringStatuses(libraryId);

  const filter = { libraryId };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.studentId) filter.studentId = req.query.studentId;

  const memberships = await Membership.find(filter)
    .populate('studentId', 'fullName email studentCode status')
    .populate('planId', 'name durationType durationDays')
    .sort({ createdAt: -1 });

  const sevenDaysAhead = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const expiringSoonCount = memberships.filter(
    (m) => m.status === MEMBERSHIP_STATUS.ACTIVE && new Date(m.expiryDate) <= sevenDaysAhead
  ).length;
  const expiredCount = memberships.filter((m) => m.status === MEMBERSHIP_STATUS.EXPIRED).length;

  return sendSuccess(res, {
    message: 'Memberships fetched.',
    data: memberships,
    meta: { expiringSoonCount, expiredCount },
  });
});

const assignMembership = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const { studentId, planId, startDate, dueDate, amountPaid, paymentMethod, referenceNumber, status, notes } =
    req.body;

  const [student, plan] = await Promise.all([
    User.findOne({ _id: studentId, libraryId, role: ROLES.STUDENT }),
    MembershipPlan.findOne({ _id: planId, libraryId, isActive: true }),
  ]);

  if (!student) {
    throw new AppError('Student not found in your library.', 404, 'STUDENT_NOT_FOUND');
  }
  if (!plan) {
    throw new AppError('Active membership plan not found.', 404, 'PLAN_NOT_FOUND');
  }

  const initialPaid = roundCurrency(amountPaid || 0);
  if (initialPaid < 0 || initialPaid > plan.price) {
    throw new AppError(
      `Initial payment (₹${initialPaid}) must be between ₹0 and plan price (₹${plan.price}).`,
      400,
      'INVALID_PAYMENT_AMOUNT'
    );
  }

  const start = startDate ? new Date(startDate) : new Date();
  const expiry = new Date(start.getTime() + plan.durationDays * 24 * 60 * 60 * 1000);
  const invoiceDue = dueDate ? new Date(dueDate) : new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);

  await Membership.updateMany(
    { libraryId, studentId: student._id, status: MEMBERSHIP_STATUS.ACTIVE },
    { $set: { status: MEMBERSHIP_STATUS.CANCELLED } }
  );

  const membership = await Membership.create({
    libraryId,
    studentId: student._id,
    planId: plan._id,
    planName: plan.name,
    startDate: start,
    expiryDate: expiry,
    accessTimings: plan.accessTimings,
    totalFee: plan.price,
    amountPaid: 0,
    status: status || MEMBERSHIP_STATUS.ACTIVE,
    assignedBy: req.user._id,
    notes: notes || '',
  });

  // Automatically create an authoritative invoice from plan.price
  const invoice = await createInvoiceRecord({
    libraryId,
    studentId: student._id,
    membershipId: membership._id,
    title: `${plan.name} Membership`,
    totalAmount: plan.price,
    dueDate: invoiceDue,
    notes: notes || '',
    actorId: req.user._id,
  });

  let payment = null;
  if (initialPaid > 0) {
    const payResult = await recordVerifiedPayment({
      libraryId,
      invoiceId: invoice._id,
      amount: initialPaid,
      paymentMethod: paymentMethod || 'cash',
      referenceNumber: referenceNumber || '',
      notes: 'Initial membership payment',
      actorId: req.user._id,
      actorRole: req.user.role,
      io: req.app.get('io'),
      req,
    });
    payment = payResult.payment;
  }

  const refreshedMembership = await Membership.findById(membership._id);
  const refreshedInvoice = await require('../models/Invoice').findById(invoice._id);

  await recordAudit({
    libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'MEMBERSHIP_ASSIGNED',
    targetType: 'Membership',
    targetId: membership._id,
    metadata: { studentId: student._id, planName: plan.name, invoiceId: invoice._id },
    req,
  });

  return sendCreated(res, {
    message: 'Membership assigned and invoice generated.',
    data: {
      membership: refreshedMembership,
      invoice: refreshedInvoice,
      payment,
    },
  });
});

const updateMembershipStatus = asyncHandler(async (req, res) => {
  const membership = await Membership.findById(req.params.id);
  if (!membership) {
    throw new AppError('Membership not found.', 404, 'MEMBERSHIP_NOT_FOUND');
  }
  assertSameLibrary(req, membership.libraryId);

  const { status } = req.body;
  if (!Object.values(MEMBERSHIP_STATUS).includes(status)) {
    throw new AppError('Invalid membership status.', 400, 'INVALID_STATUS');
  }

  membership.status = status;
  await membership.save();

  await recordAudit({
    libraryId: membership.libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'MEMBERSHIP_STATUS_UPDATED',
    targetType: 'Membership',
    targetId: membership._id,
    metadata: { status },
    req,
  });

  return sendSuccess(res, { message: 'Membership status updated.', data: membership });
});

const getMyMembership = asyncHandler(async (req, res) => {
  await syncOverdueAndExpiringStatuses(req.user.libraryId);

  const membership = await Membership.findOne({
    libraryId: req.user.libraryId,
    studentId: req.user._id,
  })
    .populate('planId', 'name durationType durationDays accessTimings description')
    .sort({ expiryDate: -1, createdAt: -1 });

  return sendSuccess(res, { message: 'Student membership fetched.', data: membership });
});

module.exports = {
  listPlans,
  createPlan,
  updatePlan,
  listMemberships,
  assignMembership,
  updateMembershipStatus,
  getMyMembership,
};
