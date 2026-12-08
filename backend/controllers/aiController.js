const mongoose = require('mongoose');
const env = require('../config/env');
const { ROLES, ACCOUNT_STATUS } = require('../config/constants');
const Attendance = require('../models/Attendance');
const Invoice = require('../models/Invoice');
const Membership = require('../models/Membership');
const Todo = require('../models/Todo');
const Goal = require('../models/Goal');
const Seat = require('../models/Seat');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/apiResponse');
const { resolveLibraryScope } = require('../middleware/rbacMiddleware');
const { generateLlmCompletion } = require('../services/aiService');

const buildStudentFallbackAnswer = (question, context) => {
  const q = question.toLowerCase();

  if (q.includes('fee') || q.includes('due') || q.includes('pay') || q.includes('balance')) {
    if (context.remainingBalance <= 0) {
      return `You have no pending fees right now. Total billed is ₹${context.totalBilled} and all invoices are settled.`;
    }
    const dueText = context.nextDueDate
      ? ` Your next payment due date is ${new Date(context.nextDueDate).toLocaleDateString()}.`
      : '';
    return `Your remaining pending fee balance is ₹${context.remainingBalance} (out of ₹${context.totalBilled} total billed).${dueText}`;
  }

  if (q.includes('task') || q.includes('todo') || q.includes('to-do')) {
    if (context.pendingTasks.length === 0) {
      return `You have 0 remaining tasks! You've completed ${context.completedTasksCount} of ${context.totalTasksCount} tasks.`;
    }
    const preview = context.pendingTasks.slice(0, 3).map((t) => `"${t}"`).join(', ');
    return `You have ${context.pendingTasks.length} remaining task(s) (${context.completedTasksCount}/${context.totalTasksCount} completed): ${preview}.`;
  }

  if (q.includes('hour') || q.includes('study') || q.includes('goal')) {
    return `You have completed ${context.monthStudyHours} study hours this month (${context.totalStudyHours} total hours overall). You currently have ${context.activeGoalsCount} active study goal(s).`;
  }

  if (q.includes('percent') || q.includes('attendance') || q.includes('day')) {
    return `You attended ${context.monthDaysPresent} day(s) this month (${context.monthAttendancePercent}% of elapsed days this month) and logged ${context.monthStudyHours} study hours.`;
  }

  if (q.includes('seat') || q.includes('room')) {
    return context.assignedSeat
      ? `Your assigned seat is ${context.assignedSeat}.`
      : 'You do not have an assigned seat yet. Contact your library administrator.';
  }

  return (
    `Here is your current summary: Attended ${context.monthDaysPresent} day(s) this month (${context.monthAttendancePercent}%), ` +
    `${context.monthStudyHours} study hours this month, pending fees ₹${context.remainingBalance}, ` +
    `${context.pendingTasks.length} pending task(s), and seat ${context.assignedSeat || 'Unassigned'}.`
  );
};

const getAiStatus = asyncHandler(async (req, res) => {
  return sendSuccess(res, {
    message: 'AI configuration status retrieved.',
    data: {
      configured: Boolean(env.AI_API_KEY),
      provider: env.AI_API_KEY ? env.AI_PROVIDER : 'built-in-data-assistant',
    },
  });
});

const askStudentAssistant = asyncHandler(async (req, res) => {
  const question = String(req.body.question || '').trim();
  const now = new Date();
  const monthPrefix = now.toISOString().slice(0, 7);

  const [monthAttendance, allAttendance, invoices, membership, todos, goals, seat] =
    await Promise.all([
      Attendance.find({
        libraryId: req.user.libraryId,
        studentId: req.user._id,
        dateKey: { $regex: `^${monthPrefix}` },
      }).select('dateKey durationMinutes status'),
      Attendance.find({
        libraryId: req.user.libraryId,
        studentId: req.user._id,
      }).select('durationMinutes'),
      Invoice.find({
        libraryId: req.user.libraryId,
        studentId: req.user._id,
        status: { $ne: 'cancelled' },
      }).sort({ dueDate: 1 }),
      Membership.findOne({
        libraryId: req.user.libraryId,
        studentId: req.user._id,
      }).sort({ expiryDate: -1 }),
      Todo.find({
        libraryId: req.user.libraryId,
        studentId: req.user._id,
      }).select('title completed priority dueDate'),
      Goal.find({
        libraryId: req.user.libraryId,
        studentId: req.user._id,
      }).select('title periodType targetHours status'),
      Seat.findOne({
        libraryId: req.user.libraryId,
        assignedStudentId: req.user._id,
      }).populate('roomId', 'name'),
    ]);

  const monthDaysPresent = new Set(monthAttendance.map((a) => a.dateKey)).size;
  const elapsedDays = Math.max(1, now.getDate());
  const monthAttendancePercent = Math.min(100, Math.round((monthDaysPresent / elapsedDays) * 100));
  const monthStudyHours = Number(
    (monthAttendance.reduce((sum, a) => sum + (a.durationMinutes || 0), 0) / 60).toFixed(1)
  );
  const totalStudyHours = Number(
    (allAttendance.reduce((sum, a) => sum + (a.durationMinutes || 0), 0) / 60).toFixed(1)
  );

  const totalBilled = invoices.reduce((sum, i) => sum + i.totalAmount, 0);
  const remainingBalance = invoices.reduce((sum, i) => sum + i.remainingBalance, 0);
  const nextPending = invoices.find((i) => i.remainingBalance > 0) || null;
  const pendingTasks = todos.filter((t) => !t.completed).map((t) => t.title);
  const completedTasksCount = todos.filter((t) => t.completed).length;

  const studentContext = {
    studentName: req.user.fullName,
    studentCode: req.user.studentCode,
    membershipPlan: membership?.planName || 'None',
    membershipStatus: membership?.status || 'none',
    monthDaysPresent,
    monthAttendancePercent,
    monthStudyHours,
    totalStudyHours,
    totalBilled,
    remainingBalance,
    nextDueDate: nextPending?.dueDate || null,
    totalTasksCount: todos.length,
    completedTasksCount,
    pendingTasks,
    activeGoalsCount: goals.filter((g) => g.status !== 'completed').length,
    assignedSeat: seat ? `${seat.seatNumber} (${seat.roomId?.name || ''})` : null,
  };

  const systemPrompt =
    'You are the Attendify Library Student Assistant. Answer concisely and accurately using ONLY the provided authenticated student JSON data. Never invent numbers.';
  const userPrompt = `Student Data:\n${JSON.stringify(studentContext)}\n\nQuestion: ${question}`;

  const llmResult = await generateLlmCompletion({ systemPrompt, userPrompt });
  const answer = llmResult.usedLlm
    ? llmResult.text
    : buildStudentFallbackAnswer(question, studentContext);

  return sendSuccess(res, {
    message: 'Assistant response generated.',
    data: {
      answer,
      source: llmResult.usedLlm ? 'llm' : 'data-assistant',
      contextSummary: {
        monthDaysPresent,
        monthAttendancePercent,
        monthStudyHours,
        remainingBalance,
        pendingTasksCount: pendingTasks.length,
      },
    },
  });
});

const getAdminAttendanceInsights = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const libObjId = new mongoose.Types.ObjectId(libraryId);

  const now = new Date();
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
  const twentyEightDaysAgo = new Date(now.getTime() - 28 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [students, recent14Agg, prev14Agg, thirtyDaySessions, openStaleSessions] = await Promise.all([
    User.find({ libraryId, role: ROLES.STUDENT, status: ACCOUNT_STATUS.ACTIVE }).select(
      'fullName studentCode'
    ),
    Attendance.aggregate([
      { $match: { libraryId: libObjId, checkInTime: { $gte: fourteenDaysAgo } } },
      { $group: { _id: '$studentId', count: { $sum: 1 }, minutes: { $sum: '$durationMinutes' } } },
    ]),
    Attendance.aggregate([
      {
        $match: {
          libraryId: libObjId,
          checkInTime: { $gte: twentyEightDaysAgo, $lt: fourteenDaysAgo },
        },
      },
      { $group: { _id: '$studentId', count: { $sum: 1 }, minutes: { $sum: '$durationMinutes' } } },
    ]),
    Attendance.find({ libraryId, checkInTime: { $gte: thirtyDaysAgo } }).select(
      'dateKey durationMinutes checkInTime status studentId'
    ),
    Attendance.find({
      libraryId,
      status: 'checked_in',
      checkInTime: { $lt: new Date(now.getTime() - 12 * 60 * 60 * 1000) },
    }).populate('studentId', 'fullName studentCode'),
  ]);

  const recentMap = new Map(recent14Agg.map((r) => [r._id.toString(), r]));
  const prevMap = new Map(prev14Agg.map((p) => [p._id.toString(), p]));

  const decliningStudents = [];
  students.forEach((stu) => {
    const id = stu._id.toString();
    const prevCount = prevMap.get(id)?.count || 0;
    const recentCount = recentMap.get(id)?.count || 0;
    if (prevCount >= 2 && recentCount < prevCount) {
      decliningStudents.push({
        studentCode: stu.studentCode,
        fullName: stu.fullName,
        previous14Days: prevCount,
        recent14Days: recentCount,
        dropPercent: Math.round(((prevCount - recentCount) / prevCount) * 100),
      });
    }
  });

  const unusualPatterns = [];
  if (openStaleSessions.length > 0) {
    unusualPatterns.push(
      `${openStaleSessions.length} active session(s) have remained open for over 12 hours (possible forgotten check-outs).`
    );
  }
  const veryShortSessions = thirtyDaySessions.filter(
    (s) => s.status === 'checked_out' && s.durationMinutes > 0 && s.durationMinutes < 10
  ).length;
  if (veryShortSessions > 0) {
    unusualPatterns.push(`${veryShortSessions} session(s) in the last 30 days lasted under 10 minutes.`);
  }

  const totalSessions30d = thirtyDaySessions.length;
  const totalMinutes30d = thirtyDaySessions.reduce((sum, s) => sum + (s.durationMinutes || 0), 0);
  const avgSessionMinutes =
    totalSessions30d > 0 ? Math.round(totalMinutes30d / totalSessions30d) : 0;

  const metricsSummary = {
    activeStudentsCount: students.length,
    totalSessions30d,
    avgSessionMinutes,
    decliningStudentsCount: decliningStudents.length,
    decliningStudents: decliningStudents.slice(0, 5),
    unusualPatterns,
  };

  const systemPrompt =
    'You are an operations analyst for a study library SaaS. Summarize attendance trends, declining attendance risks, and unusual patterns concisely based strictly on the provided metrics.';
  const llmResult = await generateLlmCompletion({
    systemPrompt,
    userPrompt: JSON.stringify(metricsSummary),
  });

  const fallbackNarrative = [
    `Over the past 30 days, ${totalSessions30d} attendance session(s) were logged across ${students.length} active student(s), averaging ${avgSessionMinutes} minutes per session.`,
    decliningStudents.length > 0
      ? `${decliningStudents.length} student(s) showed declining attendance compared to the prior 14-day window (notably ${decliningStudents
          .slice(0, 3)
          .map((s) => `${s.fullName}: ${s.previous14Days} -> ${s.recent14Days} visits`)
          .join('; ')}).`
      : 'No significant attendance declines detected across active students in the last 14 days.',
    unusualPatterns.length > 0
      ? `Unusual patterns flagged: ${unusualPatterns.join(' ')}`
      : 'No unusual session durations or forgotten check-out anomalies detected.',
  ].join(' ');

  return sendSuccess(res, {
    message: 'Attendance insights generated.',
    data: {
      summary: llmResult.usedLlm ? llmResult.text : fallbackNarrative,
      source: llmResult.usedLlm ? 'llm' : 'data-insights',
      metrics: metricsSummary,
    },
  });
});

module.exports = {
  getAiStatus,
  askStudentAssistant,
  getAdminAttendanceInsights,
};

