const QRCode = require('../models/QRCode');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, sendCreated } = require('../utils/apiResponse');
const { resolveLibraryScope, assertSameLibrary } = require('../middleware/rbacMiddleware');
const {
  generateStaticQr,
  generateDynamicQr,
  stopDynamicQr,
} = require('../services/qrService');
const { recordAudit } = require('../services/auditService');

const listQrCodes = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const filter = { libraryId };
  if (req.query.type) filter.type = req.query.type;
  if (req.query.roomId) filter.roomId = req.query.roomId;

  const qrCodes = await QRCode.find(filter)
    .select('-tokenHash -consumedByStudentIds')
    .populate('roomId', 'name code floor')
    .sort({ createdAt: -1 })
    .limit(50);

  return sendSuccess(res, {
    message: 'QR codes fetched.',
    data: qrCodes,
  });
});

const createStaticQr = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const { roomId } = req.body;

  const result = await generateStaticQr({
    libraryId,
    roomId,
    actorId: req.user._id,
  });

  await recordAudit({
    libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'STATIC_QR_GENERATED',
    targetType: 'QRCode',
    targetId: result.qr.id,
    metadata: { roomId, publicCode: result.qr.publicCode },
    req,
  });

  return sendCreated(res, {
    message: 'Static QR code generated successfully.',
    data: result,
  });
});

const deactivateQrCode = asyncHandler(async (req, res) => {
  const qr = await QRCode.findById(req.params.id);
  if (!qr) {
    throw new AppError('QR code not found.', 404, 'QR_NOT_FOUND');
  }
  assertSameLibrary(req, qr.libraryId);

  qr.isActive = false;
  qr.deactivatedAt = new Date();
  await qr.save();

  await recordAudit({
    libraryId: qr.libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'QR_DEACTIVATED',
    targetType: 'QRCode',
    targetId: qr._id,
    req,
  });

  return sendSuccess(res, {
    message: 'QR code deactivated.',
    data: { id: qr._id, isActive: qr.isActive },
  });
});

const issueDynamicQr = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const { roomId } = req.body;

  const result = await generateDynamicQr({
    libraryId,
    roomId,
    actorId: req.user._id,
  });

  return sendSuccess(res, {
    message: 'Dynamic QR issued.',
    data: result,
  });
});

const stopDynamicQrSession = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const { roomId } = req.body;

  const result = await stopDynamicQr({ libraryId, roomId });

  return sendSuccess(res, {
    message: 'Dynamic QR session stopped.',
    data: result,
  });
});

module.exports = {
  listQrCodes,
  createStaticQr,
  deactivateQrCode,
  issueDynamicQr,
  stopDynamicQrSession,
};

