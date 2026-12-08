const Attendance = require('../models/Attendance');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, sendPaginated } = require('../utils/apiResponse');
const { resolveLibraryScope, assertSameLibrary } = require('../middleware/rbacMiddleware');
const { processQrAttendance, getDateKey } = require('../services/attendanceService');
const { recordAudit } = require('../services/auditService');

const scanAttendance = asyncHandler(async (req, res) => {
  const { qrToken, intent } = req.body;

  const result = await processQrAttendance({
    student: req.user,
    rawQrInput: qrToken,
    intent: intent || 'auto',
    req,
  });

  return sendSuccess(res, {
    message:
      result.action === 'check_in'
        ? `Checked in to ${result.room.name} successfully!`
        : `Checked out from ${result.room.name}. Study duration: ${result.attendance.durationMinutes} min.`,
    data: result,
  });
});

const getMyStatus = asyncHandler(async (req, res) => {
  const now = new Date();
  const todayKey = getDateKey(now);
  const monthPrefix = todayKey.slice(0, 7);

  const [activeSession, todaySessions, monthSessions] = await Promise.all([
    Attendance.findOne({
      libraryId: req.user.libraryId,
      studentId: req.user._id,
      status: 'checked_in',
    }).populate('roomId', 'name code floor'),
    Attendance.find({
      libraryId: req.user.libraryId,
      studentId: req.user._id,
      dateKey: todayKey,
    }),
    Attendance.find({
      libraryId: req.user.libraryId,
      studentId: req.user._id,
      dateKey: { $regex: `^${monthPrefix}` },
    }),
  ]);

  const todayMinutes = todaySessions.reduce((sum, s) => sum + (s.durationMinutes || 0), 0);
  const monthMinutes = monthSessions.reduce((sum, s) => sum + (s.durationMinutes || 0), 0);
  const uniqueMonthDays = new Set(monthSessions.map((s) => s.dateKey)).size;

  return sendSuccess(res, {
    message: 'Student attendance status fetched.',
    data: {
      checkedIn: Boolean(activeSession),
      activeSession,
      todayMinutes,
      monthMinutes,
      monthDaysPresent: uniqueMonthDays,
    },
  });
});

const getMyHistory = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const skip = (page - 1) * limit;

  const filter = {
    libraryId: req.user.libraryId,
    studentId: req.user._id,
  };

  if (req.query.startDate || req.query.endDate) {
    filter.dateKey = {};
    if (req.query.startDate) filter.dateKey.$gte = req.query.startDate;
    if (req.query.endDate) filter.dateKey.$lte = req.query.endDate;
  }

  const [records, total, totalsAgg] = await Promise.all([
    Attendance.find(filter)
      .populate('roomId', 'name code floor')
      .sort({ checkInTime: -1 })
      .skip(skip)
      .limit(limit),
    Attendance.countDocuments(filter),
    Attendance.aggregate([
      { $match: { libraryId: req.user.libraryId, studentId: req.user._id } },
      {
        $group: {
          _id: null,
          totalMinutes: { $sum: '$durationMinutes' },
          totalSessions: { $sum: 1 },
        },
      },
    ]),
  ]);

  const summary = totalsAgg[0] || { totalMinutes: 0, totalSessions: 0 };

  return sendSuccess(res, {
    message: 'Student attendance history fetched.',
    data: {
      records,
      summary,
    },
    meta: {
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    },
  });
});

const listLibraryAttendance = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
  const skip = (page - 1) * limit;

  const filter = { libraryId };
  if (req.query.roomId) filter.roomId = req.query.roomId;
  if (req.query.status && ['checked_in', 'checked_out'].includes(req.query.status)) {
    filter.status = req.query.status;
  }
  if (req.query.dateKey) {
    filter.dateKey = req.query.dateKey;
  } else if (req.query.startDate || req.query.endDate) {
    filter.dateKey = {};
    if (req.query.startDate) filter.dateKey.$gte = req.query.startDate;
    if (req.query.endDate) filter.dateKey.$lte = req.query.endDate;
  }

  const todayKey = getDateKey();

  const [records, total, checkedInNow, todayTotal] = await Promise.all([
    Attendance.find(filter)
      .populate('studentId', 'fullName email studentCode phone')
      .populate('roomId', 'name code floor')
      .sort({ checkInTime: -1 })
      .skip(skip)
      .limit(limit),
    Attendance.countDocuments(filter),
    Attendance.countDocuments({ libraryId, status: 'checked_in' }),
    Attendance.countDocuments({ libraryId, dateKey: todayKey }),
  ]);

  return sendPaginated(res, {
    message: 'Library attendance logs fetched.',
    data: {
      records,
      stats: {
        checkedInNow,
        todayTotal,
      },
    },
    page,
    limit,
    total,
  });
});

const correctCheckout = asyncHandler(async (req, res) => {
  const attendance = await Attendance.findById(req.params.id);
  if (!attendance) {
    throw new AppError('Attendance record not found.', 404, 'ATTENDANCE_NOT_FOUND');
  }
  assertSameLibrary(req, attendance.libraryId);

  const targetOutTime = req.body.checkOutTime ? new Date(req.body.checkOutTime) : new Date();
  if (targetOutTime.getTime() <= attendance.checkInTime.getTime()) {
    throw new AppError('Check-out time must be after check-in time.', 400, 'INVALID_CHECKOUT_TIME');
  }

  attendance.checkOutTime = targetOutTime;
  attendance.durationMinutes = Math.max(
    1,
    Math.round((targetOutTime.getTime() - attendance.checkInTime.getTime()) / 60000)
  );
  attendance.status = 'checked_out';
  attendance.correctedByAdmin = true;
  attendance.correctionReason = req.body.reason;
  attendance.correctedBy = req.user._id;
  await attendance.save();

  await recordAudit({
    libraryId: attendance.libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'ATTENDANCE_ADMIN_CORRECTION',
    targetType: 'Attendance',
    targetId: attendance._id,
    metadata: { reason: req.body.reason, checkOutTime: targetOutTime },
    req,
  });

  return sendSuccess(res, {
    message: 'Attendance check-out corrected and logged.',
    data: attendance,
  });
});

const getMyMonthlyCalendar = asyncHandler(async (req, res) => {
  const now = new Date();
  const monthParam = req.query.month && /^\d{4}-\d{2}$/.test(req.query.month)
    ? req.query.month
    : now.toISOString().slice(0, 7);

  const sessions = await Attendance.find({
    libraryId: req.user.libraryId,
    studentId: req.user._id,
    dateKey: { $regex: `^${monthParam}` },
  }).select('dateKey durationMinutes status checkInTime');

  const daysMap = {};
  sessions.forEach((s) => {
    if (!daysMap[s.dateKey]) {
      daysMap[s.dateKey] = { sessions: 0, minutes: 0, checkedIn: false };
    }
    daysMap[s.dateKey].sessions += 1;
    daysMap[s.dateKey].minutes += s.durationMinutes || 0;
    if (s.status === 'checked_in') daysMap[s.dateKey].checkedIn = true;
  });

  const [yearNum, monthNum] = monthParam.split('-').map(Number);
  const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
  const todayKey = getDateKey(now);
  const presentDays = Object.keys(daysMap).length;

  return sendSuccess(res, {
    message: 'Monthly attendance calendar fetched.',
    data: {
      month: monthParam,
      daysInMonth,
      todayKey,
      presentDays,
      daysMap,
    },
  });
});

module.exports = {
  scanAttendance,
  getMyStatus,
  getMyHistory,
  getMyMonthlyCalendar,
  listLibraryAttendance,
  correctCheckout,
};

