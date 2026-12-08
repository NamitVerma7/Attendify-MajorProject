const Goal = require('../models/Goal');
const Attendance = require('../models/Attendance');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, sendCreated } = require('../utils/apiResponse');

const getPeriodBounds = (periodType) => {
  const now = new Date();
  if (periodType === 'daily') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return { startDate: start, endDate: end };
  }
  if (periodType === 'weekly') {
    const day = now.getDay();
    const diffToMon = (day === 0 ? -6 : 1) - day;
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMon, 0, 0, 0, 0);
    const end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000 - 1);
    return { startDate: start, endDate: end };
  }
  const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  return { startDate: start, endDate: end };
};

const listGoals = asyncHandler(async (req, res) => {
  const goals = await Goal.find({
    libraryId: req.user.libraryId,
    studentId: req.user._id,
  }).sort({ createdAt: -1 });

  const attendanceSessions = await Attendance.find({
    libraryId: req.user.libraryId,
    studentId: req.user._id,
  }).select('checkInTime durationMinutes');

  const totalAttendanceHours = Number(
    (attendanceSessions.reduce((sum, s) => sum + (s.durationMinutes || 0), 0) / 60).toFixed(2)
  );

  const enriched = goals.map((g) => {
    let attendanceHoursInWindow = 0;
    if (g.syncWithAttendance) {
      const mins = attendanceSessions
        .filter(
          (s) =>
            s.checkInTime.getTime() >= g.startDate.getTime() &&
            s.checkInTime.getTime() <= g.endDate.getTime()
        )
        .reduce((sum, s) => sum + (s.durationMinutes || 0), 0);
      attendanceHoursInWindow = mins / 60;
    }

    const effectiveHours = Number((g.manualLoggedHours + attendanceHoursInWindow).toFixed(2));
    const progressPercent = Math.min(100, Math.round((effectiveHours / g.targetHours) * 100));
    const isReached = effectiveHours >= g.targetHours || g.status === 'completed';

    return {
      ...g.toObject(),
      attendanceHoursInWindow: Number(attendanceHoursInWindow.toFixed(2)),
      effectiveHours,
      progressPercent,
      status: isReached ? 'completed' : g.status,
    };
  });

  return sendSuccess(res, {
    message: 'Study goals fetched.',
    data: {
      goals: enriched,
      totalStudyHours: totalAttendanceHours,
    },
  });
});

const createGoal = asyncHandler(async (req, res) => {
  const { title, periodType, targetHours, manualLoggedHours = 0, syncWithAttendance = true } = req.body;
  const { startDate, endDate } = getPeriodBounds(periodType);

  const goal = await Goal.create({
    libraryId: req.user.libraryId,
    studentId: req.user._id,
    title,
    periodType,
    targetHours: Number(targetHours),
    manualLoggedHours: Number(manualLoggedHours || 0),
    syncWithAttendance: Boolean(syncWithAttendance),
    startDate,
    endDate,
  });

  return sendCreated(res, { message: 'Study goal created.', data: goal });
});

const updateGoal = asyncHandler(async (req, res) => {
  const goal = await Goal.findOne({
    _id: req.params.id,
    libraryId: req.user.libraryId,
    studentId: req.user._id,
  });

  if (!goal) {
    throw new AppError('Study goal not found.', 404, 'GOAL_NOT_FOUND');
  }

  const { title, targetHours, manualLoggedHours, status } = req.body;
  if (title !== undefined) goal.title = title;
  if (targetHours !== undefined) goal.targetHours = Number(targetHours);
  if (manualLoggedHours !== undefined) goal.manualLoggedHours = Number(manualLoggedHours);
  if (status !== undefined) goal.status = status;

  await goal.save();
  return sendSuccess(res, { message: 'Study goal updated.', data: goal });
});

const deleteGoal = asyncHandler(async (req, res) => {
  const deleted = await Goal.findOneAndDelete({
    _id: req.params.id,
    libraryId: req.user.libraryId,
    studentId: req.user._id,
  });

  if (!deleted) {
    throw new AppError('Study goal not found.', 404, 'GOAL_NOT_FOUND');
  }

  return sendSuccess(res, { message: 'Study goal deleted.' });
});

module.exports = {
  listGoals,
  createGoal,
  updateGoal,
  deleteGoal,
};

