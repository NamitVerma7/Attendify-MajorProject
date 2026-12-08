const crypto = require('crypto');
const QRCodeLib = require('qrcode');
const env = require('../config/env');
const { QR_TYPES } = require('../config/constants');
const QRCode = require('../models/QRCode');
const Room = require('../models/Room');
const AppError = require('../utils/AppError');

const TOKEN_PREFIX = 'LD1';

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const signToken = (typeFlag, nonce) => {
  const payload = `${TOKEN_PREFIX}.${typeFlag}.${nonce}`;
  const sig = crypto
    .createHmac('sha256', env.QR_HMAC_SECRET)
    .update(payload)
    .digest('hex')
    .slice(0, 16);
  return `${payload}.${sig}`;
};

const verifyTokenSignature = (token) => {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 4) return null;

  const [prefix, typeFlag, nonce, providedSig] = parts;
  if (prefix !== TOKEN_PREFIX || !['s', 'd'].includes(typeFlag) || !/^[a-f0-9]{32}$/.test(nonce)) {
    return null;
  }
  if (!/^[a-f0-9]{16}$/.test(providedSig)) {
    return null;
  }

  const expectedSig = crypto
    .createHmac('sha256', env.QR_HMAC_SECRET)
    .update(`${prefix}.${typeFlag}.${nonce}`)
    .digest('hex')
    .slice(0, 16);

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  return {
    type: typeFlag === 's' ? QR_TYPES.STATIC : QR_TYPES.DYNAMIC,
    nonce,
  };
};

const extractTokenFromInput = (rawInput) => {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.includes('?')) {
    try {
      const parsed = new URL(trimmed.startsWith('http') ? trimmed : `http://localhost${trimmed.startsWith('/') ? '' : '/'}${trimmed}`);
      return parsed.searchParams.get('qr') || parsed.searchParams.get('token') || trimmed;
    } catch {
      return trimmed;
    }
  }

  return trimmed;
};

const buildScanUrl = (token) => `${env.FRONTEND_URL}/student/scan-attendance.html?qr=${encodeURIComponent(token)}`;

const renderQrDataUrl = async (scanUrl) =>
  QRCodeLib.toDataURL(scanUrl, {
    width: 340,
    margin: 2,
    color: {
      dark: '#294B32',
      light: '#FFFFFF',
    },
    errorCorrectionLevel: 'M',
  });

const ensureValidRoom = async (libraryId, roomId) => {
  const room = await Room.findOne({ _id: roomId, libraryId, isActive: true });
  if (!room) {
    throw new AppError('Active room not found in your library.', 404, 'ROOM_NOT_FOUND');
  }
  return room;
};

const generateStaticQr = async ({ libraryId, roomId, actorId }) => {
  const room = await ensureValidRoom(libraryId, roomId);

  // Deactivate any previous static QR for this room so regenerated codes invalidate old prints
  await QRCode.updateMany(
    { libraryId, roomId, type: QR_TYPES.STATIC, isActive: true },
    { $set: { isActive: false, deactivatedAt: new Date() } }
  );

  const nonce = crypto.randomBytes(16).toString('hex');
  const token = signToken('s', nonce);
  const tokenHash = hashToken(token);
  const publicCode = `QR-${room.code}-${nonce.slice(0, 6).toUpperCase()}`;

  const qrDoc = await QRCode.create({
    libraryId,
    roomId,
    type: QR_TYPES.STATIC,
    tokenHash,
    publicCode,
    isActive: true,
    createdBy: actorId,
  });

  const scanUrl = buildScanUrl(token);
  const qrDataUrl = await renderQrDataUrl(scanUrl);

  return {
    qr: {
      id: qrDoc._id,
      type: qrDoc.type,
      publicCode: qrDoc.publicCode,
      roomId: room._id,
      roomName: room.name,
      roomCode: room.code,
      isActive: qrDoc.isActive,
      createdAt: qrDoc.createdAt,
    },
    scanUrl,
    qrDataUrl,
    token,
  };
};

const generateDynamicQr = async ({ libraryId, roomId, actorId }) => {
  const room = await ensureValidRoom(libraryId, roomId);

  // Invalidate prior active dynamic QR tokens for this room immediately on rotation
  await QRCode.updateMany(
    { libraryId, roomId, type: QR_TYPES.DYNAMIC, isActive: true },
    { $set: { isActive: false, deactivatedAt: new Date() } }
  );

  const ttlSeconds = env.DYNAMIC_QR_TTL_SECONDS;
  const now = Date.now();
  const expiresAt = new Date(now + ttlSeconds * 1000);

  const nonce = crypto.randomBytes(16).toString('hex');
  const token = signToken('d', nonce);
  const tokenHash = hashToken(token);

  const qrDoc = await QRCode.create({
    libraryId,
    roomId,
    type: QR_TYPES.DYNAMIC,
    tokenHash,
    isActive: true,
    expiresAt,
    createdBy: actorId,
  });

  const scanUrl = buildScanUrl(token);
  const qrDataUrl = await renderQrDataUrl(scanUrl);

  return {
    qr: {
      id: qrDoc._id,
      type: qrDoc.type,
      roomId: room._id,
      roomName: room.name,
      roomCode: room.code,
      expiresAt,
      ttlSeconds,
      serverTime: new Date(now).toISOString(),
    },
    scanUrl,
    qrDataUrl,
    token,
  };
};

const stopDynamicQr = async ({ libraryId, roomId }) => {
  const result = await QRCode.updateMany(
    { libraryId, roomId, type: QR_TYPES.DYNAMIC, isActive: true },
    { $set: { isActive: false, deactivatedAt: new Date() } }
  );
  return { stoppedCount: result.modifiedCount };
};

module.exports = {
  hashToken,
  verifyTokenSignature,
  extractTokenFromInput,
  generateStaticQr,
  generateDynamicQr,
  stopDynamicQr,
};

