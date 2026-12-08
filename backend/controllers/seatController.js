const { ROLES, SEAT_STATUS } = require('../config/constants');
const Seat = require('../models/Seat');
const Room = require('../models/Room');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, sendCreated } = require('../utils/apiResponse');
const { resolveLibraryScope, assertSameLibrary } = require('../middleware/rbacMiddleware');
const { runWithOptionalTransaction } = require('../utils/dbTransaction');
const { createNotification } = require('../services/notificationService');
const { recordAudit } = require('../services/auditService');

const listSeats = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const filter = { libraryId };
  if (req.query.roomId) filter.roomId = req.query.roomId;
  if (req.query.status && Object.values(SEAT_STATUS).includes(req.query.status)) {
    filter.status = req.query.status;
  }

  const seats = await Seat.find(filter)
    .populate('roomId', 'name code floor capacity')
    .populate('assignedStudentId', 'fullName email studentCode')
    .sort({ seatNumber: 1 });

  const summary = {
    total: seats.length,
    available: seats.filter((s) => s.status === SEAT_STATUS.AVAILABLE).length,
    occupied: seats.filter((s) => s.status === SEAT_STATUS.OCCUPIED).length,
    reserved: seats.filter((s) => s.status === SEAT_STATUS.RESERVED).length,
    maintenance: seats.filter((s) => s.status === SEAT_STATUS.MAINTENANCE).length,
  };

  return sendSuccess(res, {
    message: 'Seats fetched.',
    data: { seats, summary },
  });
});

const createSeatsBulk = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const { roomId, prefix = 'S-', startNumber = 1, count } = req.body;

  const room = await Room.findOne({ _id: roomId, libraryId });
  if (!room) {
    throw new AppError('Room not found in your library.', 404, 'ROOM_NOT_FOUND');
  }

  const existingCount = await Seat.countDocuments({ libraryId, roomId });
  if (existingCount + Number(count) > room.capacity) {
    throw new AppError(
      `Cannot exceed room capacity (${room.capacity}). Existing seats: ${existingCount}.`,
      400,
      'CAPACITY_EXCEEDED'
    );
  }

  const cleanPrefix = String(prefix).toUpperCase();
  const docs = [];
  for (let i = 0; i < Number(count); i += 1) {
    const num = Number(startNumber) + i;
    const padded = String(num).padStart(2, '0');
    docs.push({
      libraryId,
      roomId: room._id,
      seatNumber: `${cleanPrefix}${padded}`,
      label: `${room.code} ${cleanPrefix}${padded}`,
      status: SEAT_STATUS.AVAILABLE,
    });
  }

  let created = [];
  try {
    created = await Seat.insertMany(docs, { ordered: false });
  } catch (err) {
    if (err.code === 11000 || err.writeErrors) {
      created = err.insertedDocs || [];
      if (created.length === 0) {
        throw new AppError('Seat numbers already exist in this room.', 409, 'DUPLICATE_SEAT_NUMBER');
      }
    } else {
      throw err;
    }
  }

  await recordAudit({
    libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'SEATS_CREATED',
    targetType: 'Seat',
    metadata: { roomId: room._id, count: created.length },
    req,
  });

  return sendCreated(res, {
    message: `${created.length} seat(s) added to ${room.name}.`,
    data: created,
  });
});

const assignSeat = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const { studentId, status = SEAT_STATUS.OCCUPIED } = req.body;

  const [seat, student] = await Promise.all([
    Seat.findById(req.params.id).populate('roomId', 'name code'),
    User.findOne({ _id: studentId, libraryId, role: ROLES.STUDENT }),
  ]);

  if (!seat) {
    throw new AppError('Seat not found.', 404, 'SEAT_NOT_FOUND');
  }
  assertSameLibrary(req, seat.libraryId);

  if (!student) {
    throw new AppError('Student not found in your library.', 404, 'STUDENT_NOT_FOUND');
  }

  if (seat.status === SEAT_STATUS.MAINTENANCE) {
    throw new AppError('Cannot assign a seat marked for maintenance.', 400, 'SEAT_IN_MAINTENANCE');
  }

  if (seat.assignedStudentId && seat.assignedStudentId.toString() !== student._id.toString()) {
    throw new AppError('This seat is already assigned to another student. Unassign it first.', 409, 'SEAT_ALREADY_OCCUPIED');
  }

  const updatedSeat = await runWithOptionalTransaction(async (session) => {
    // Free any previous seat assigned to this student in the same library
    await Seat.updateMany(
      {
        libraryId: seat.libraryId,
        assignedStudentId: student._id,
        _id: { $ne: seat._id },
      },
      {
        $set: {
          assignedStudentId: null,
          assignedAt: null,
          status: SEAT_STATUS.AVAILABLE,
        },
      },
      session ? { session } : {}
    );

    seat.assignedStudentId = student._id;
    seat.assignedAt = new Date();
    seat.status = status;
    await seat.save(session ? { session } : {});
    return seat;
  });

  await createNotification({
    libraryId: seat.libraryId,
    recipientId: student._id,
    senderId: req.user._id,
    type: 'seat_allocation',
    title: 'Study Seat Assigned',
    message: `Seat ${seat.seatNumber} in ${seat.roomId?.name || 'Study Room'} has been assigned to you.`,
    metadata: { seatId: seat._id, seatNumber: seat.seatNumber, roomId: seat.roomId?._id },
    io: req.app.get('io'),
  });

  await recordAudit({
    libraryId: seat.libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'SEAT_ASSIGNED',
    targetType: 'Seat',
    targetId: seat._id,
    metadata: { seatNumber: seat.seatNumber, studentId: student._id },
    req,
  });

  const populated = await Seat.findById(updatedSeat._id)
    .populate('roomId', 'name code floor')
    .populate('assignedStudentId', 'fullName email studentCode');

  return sendSuccess(res, {
    message: `Seat ${seat.seatNumber} assigned to ${student.fullName}.`,
    data: populated,
  });
});

const unassignSeat = asyncHandler(async (req, res) => {
  const seat = await Seat.findById(req.params.id);
  if (!seat) {
    throw new AppError('Seat not found.', 404, 'SEAT_NOT_FOUND');
  }
  assertSameLibrary(req, seat.libraryId);

  seat.assignedStudentId = null;
  seat.assignedAt = null;
  seat.status = SEAT_STATUS.AVAILABLE;
  await seat.save();

  await recordAudit({
    libraryId: seat.libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'SEAT_UNASSIGNED',
    targetType: 'Seat',
    targetId: seat._id,
    req,
  });

  return sendSuccess(res, { message: `Seat ${seat.seatNumber} is now available.`, data: seat });
});

const updateSeatStatus = asyncHandler(async (req, res) => {
  const seat = await Seat.findById(req.params.id);
  if (!seat) {
    throw new AppError('Seat not found.', 404, 'SEAT_NOT_FOUND');
  }
  assertSameLibrary(req, seat.libraryId);

  const { status, notes } = req.body;
  if (status === SEAT_STATUS.MAINTENANCE && seat.assignedStudentId) {
    throw new AppError('Unassign the student before marking this seat for maintenance.', 400, 'SEAT_OCCUPIED');
  }

  if (status === SEAT_STATUS.AVAILABLE) {
    seat.assignedStudentId = null;
    seat.assignedAt = null;
  }

  seat.status = status;
  if (notes !== undefined) seat.notes = notes;
  await seat.save();

  return sendSuccess(res, { message: 'Seat status updated.', data: seat });
});

const getMySeat = asyncHandler(async (req, res) => {
  const seat = await Seat.findOne({
    libraryId: req.user.libraryId,
    assignedStudentId: req.user._id,
  }).populate('roomId', 'name code floor');

  return sendSuccess(res, {
    message: 'Assigned seat fetched.',
    data: seat,
  });
});

module.exports = {
  listSeats,
  createSeatsBulk,
  assignSeat,
  unassignSeat,
  updateSeatStatus,
  getMySeat,
};

