const Room = require('../models/Room');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, sendCreated } = require('../utils/apiResponse');
const { resolveLibraryScope, assertSameLibrary } = require('../middleware/rbacMiddleware');
const { recordAudit } = require('../services/auditService');

const listRooms = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const filter = { libraryId };
  if (req.query.activeOnly === 'true') filter.isActive = true;

  const rooms = await Room.find(filter).sort({ code: 1 });
  return sendSuccess(res, {
    message: 'Rooms fetched.',
    data: rooms,
  });
});

const createRoom = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const { name, code, floor, capacity, description } = req.body;

  const existing = await Room.findOne({ libraryId, code: code.toUpperCase() });
  if (existing) {
    throw new AppError('A room with this code already exists in your library.', 409, 'DUPLICATE_ROOM_CODE');
  }

  const room = await Room.create({
    libraryId,
    name,
    code: code.toUpperCase(),
    floor: floor || 'Ground Floor',
    capacity: Number(capacity),
    description: description || '',
  });

  await recordAudit({
    libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'ROOM_CREATED',
    targetType: 'Room',
    targetId: room._id,
    metadata: { name: room.name, code: room.code },
    req,
  });

  return sendCreated(res, {
    message: 'Study room created successfully.',
    data: room,
  });
});

const updateRoom = asyncHandler(async (req, res) => {
  const room = await Room.findById(req.params.id);
  if (!room) {
    throw new AppError('Room not found.', 404, 'ROOM_NOT_FOUND');
  }
  assertSameLibrary(req, room.libraryId);

  const { name, floor, capacity, description, isActive } = req.body;
  if (name !== undefined) room.name = name;
  if (floor !== undefined) room.floor = floor;
  if (capacity !== undefined) room.capacity = Number(capacity);
  if (description !== undefined) room.description = description;
  if (isActive !== undefined) room.isActive = Boolean(isActive);

  await room.save();

  await recordAudit({
    libraryId: room.libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'ROOM_UPDATED',
    targetType: 'Room',
    targetId: room._id,
    req,
  });

  return sendSuccess(res, {
    message: 'Study room updated.',
    data: room,
  });
});

module.exports = {
  listRooms,
  createRoom,
  updateRoom,
};

