const { MEMBERSHIP_STATUS, QR_TYPES } = require('../config/constants');
const QRCode = require('../models/QRCode');
const Room = require('../models/Room');
const Library = require('../models/Library');
const Membership = require('../models/Membership');
const Attendance = require('../models/Attendance');
const AppError = require('../utils/AppError');
const { extractTokenFromInput, verifyTokenSignature, hashToken } = require('./qrService');
const { recordAudit } = require('./auditService');

const getDateKey = (date = new Date()) => date.toISOString().slice(0, 10);

const validateStudentMembership = async (student, library) => {
  if (library.settings?.requireActiveMembershipForAttendance === false) {
    return null;
  }

  const membership = await Membership.findOne({
    libraryId: student.libraryId,
    studentId: student._id,
  }).sort({ expiryDate: -1, createdAt: -1 });

  if (!membership) {
    throw new AppError(
      'No active membership plan found. Please contact your library administrator.',
      403,
      'NO_ACTIVE_MEMBERSHIP'
    );
  }

  if (
    membership.status === MEMBERSHIP_STATUS.SUSPENDED ||
    membership.status === MEMBERSHIP_STATUS.CANCELLED
  ) {
    throw new AppError(
      `Your membership is ${membership.status}. Attendance cannot be marked.`,
      403,
      'MEMBERSHIP_SUSPENDED'
    );
  }

  if (membership.expiryDate.getTime() < Date.now()) {
    if (membership.status !== MEMBERSHIP_STATUS.EXPIRED) {
      membership.status = MEMBERSHIP_STATUS.EXPIRED;
      await membership.save();
    }
    throw new AppError(
      'Your membership has expired. Please renew your plan to mark attendance.',
      403,
      'MEMBERSHIP_EXPIRED'
    );
  }

  if (membership.status !== MEMBERSHIP_STATUS.ACTIVE) {
    throw new AppError(
      `Your membership is currently ${membership.status}.`,
      403,
      'MEMBERSHIP_INACTIVE'
    );
  }

  return membership;
};

const processQrAttendance = async ({ student, rawQrInput, intent = 'auto', req = null }) => {
  const token = extractTokenFromInput(rawQrInput);
  const sigInfo = verifyTokenSignature(token);
  if (!sigInfo) {
    throw new AppError('Invalid or tampered QR code.', 400, 'INVALID_QR_TOKEN');
  }

  const tokenHash = hashToken(token);
  const qrDoc = await QRCode.findOne({ tokenHash });
  if (!qrDoc || !qrDoc.isActive) {
    throw new AppError('This QR code is inactive or has been revoked.', 400, 'QR_INACTIVE');
  }

  if (qrDoc.libraryId.toString() !== student.libraryId.toString()) {
    throw new AppError('This QR code belongs to another library branch.', 403, 'CROSS_LIBRARY_FORBIDDEN');
  }

  if (qrDoc.type === QR_TYPES.DYNAMIC) {
    if (!qrDoc.expiresAt || Date.now() > qrDoc.expiresAt.getTime()) {
      qrDoc.isActive = false;
      qrDoc.deactivatedAt = new Date();
      await qrDoc.save();
      throw new AppError(
        'Dynamic QR code has expired. Please scan the newly refreshed code.',
        401,
        'QR_EXPIRED'
      );
    }

    const alreadyConsumed = qrDoc.consumedByStudentIds.some(
      (id) => id.toString() === student._id.toString()
    );
    if (alreadyConsumed) {
      throw new AppError(
        'You have already used this dynamic QR token. Wait for the next 15-second refresh.',
        409,
        'QR_REPLAY_DETECTED'
      );
    }
  }

  const [library, room] = await Promise.all([
    Library.findById(student.libraryId),
    Room.findOne({ _id: qrDoc.roomId, libraryId: student.libraryId, isActive: true }),
  ]);

  if (!library || !library.isActive) {
    throw new AppError('Library branch is currently inactive.', 403, 'LIBRARY_INACTIVE');
  }
  if (!room) {
    throw new AppError('Study room associated with this QR is currently inactive.', 400, 'ROOM_INACTIVE');
  }

  await validateStudentMembership(student, library);

  const activeSession = await Attendance.findOne({
    libraryId: student.libraryId,
    studentId: student._id,
    status: 'checked_in',
  });

  if (intent === 'check_in' && activeSession) {
    throw new AppError(
      'You already have an active check-in session. Please check out first.',
      409,
      'DUPLICATE_CHECK_IN'
    );
  }

  if (intent === 'check_out' && !activeSession) {
    throw new AppError('You are not currently checked in.', 400, 'NOT_CHECKED_IN');
  }

  const now = new Date();
  let actionType = 'check_in';
  let attendanceRecord = null;

  if (!activeSession) {
    try {
      attendanceRecord = await Attendance.create({
        libraryId: student.libraryId,
        roomId: room._id,
        studentId: student._id,
        qrCodeId: qrDoc._id,
        qrType: qrDoc.type,
        dateKey: getDateKey(now),
        checkInTime: now,
        status: 'checked_in',
      });
    } catch (err) {
      if (err.code === 11000) {
        throw new AppError('Duplicate active attendance session prevented.', 409, 'DUPLICATE_CHECK_IN');
      }
      throw err;
    }
  } else {
    if (library.settings?.allowSelfCheckout === false) {
      throw new AppError(
        'Self check-out is disabled by library settings. Please ask the administrator.',
        403,
        'SELF_CHECKOUT_DISABLED'
      );
    }

    actionType = 'check_out';
    const durationMinutes = Math.max(
      1,
      Math.round((now.getTime() - activeSession.checkInTime.getTime()) / 60000)
    );
    activeSession.checkOutTime = now;
    activeSession.durationMinutes = durationMinutes;
    activeSession.status = 'checked_out';
    await activeSession.save();
    attendanceRecord = activeSession;
  }

  // Record consumption on dynamic QR (prevent replay) & increment scanCount
  const qrUpdate = { $inc: { scanCount: 1 } };
  if (qrDoc.type === QR_TYPES.DYNAMIC) {
    qrUpdate.$addToSet = { consumedByStudentIds: student._id };
  }
  await QRCode.updateOne({ _id: qrDoc._id }, qrUpdate);

  await recordAudit({
    libraryId: student.libraryId,
    actorId: student._id,
    actorRole: student.role,
    action: actionType === 'check_in' ? 'ATTENDANCE_CHECK_IN' : 'ATTENDANCE_CHECK_OUT',
    targetType: 'Attendance',
    targetId: attendanceRecord._id,
    metadata: { roomId: room._id, roomName: room.name, qrType: qrDoc.type },
    req,
  });

  const populated = await Attendance.findById(attendanceRecord._id)
    .populate('roomId', 'name code floor')
    .populate('studentId', 'fullName studentCode email');

  // Emit real-time update via Socket.IO if available
  const io = req?.app?.get?.('io');
  if (io) {
    io.emit('attendance:updated', {
      libraryId: student.libraryId.toString(),
      action: actionType,
      attendance: populated,
    });
  }

  return {
    action: actionType,
    attendance: populated,
    room: { id: room._id, name: room.name, code: room.code },
  };
};

module.exports = {
  getDateKey,
  processQrAttendance,
  validateStudentMembership,
};

