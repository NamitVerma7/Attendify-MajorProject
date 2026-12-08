const mongoose = require('mongoose');
const { ROLES, ACCOUNT_STATUS, MEMBERSHIP_STATUS, SEAT_STATUS } = require('../config/constants');
const User = require('../models/User');
const Library = require('../models/Library');
const Attendance = require('../models/Attendance');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Membership = require('../models/Membership');
const Seat = require('../models/Seat');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/apiResponse');
const { resolveLibraryScope } = require('../middleware/rbacMiddleware');
const { syncOverdueAndExpiringStatuses } = require('../services/feeReminderService');
const { buildPdfReportBuffer, buildExcelReportBuffer } = require('../services/reportService');

const resolveRange = (preset, startDateStr, endDateStr) => {
  const now = new Date();
  let start;
  let end = new Date(now);

  switch (preset) {
    case 'today':
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      break;
    case 'yesterday': {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      start = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 0, 0, 0, 0);
      end = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59, 999);
      break;
    }
    case '7d':
      start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      break;
    case 'last_month':
      start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      break;
    case 'custom':
      start = startDateStr ? new Date(startDateStr) : new Date(now.getFullYear(), now.getMonth(), 1);
      end = endDateStr ? new Date(`${endDateStr}T23:59:59.999Z`) : now;
      break;
    case 'this_month':
    default:
      start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      break;
  }

  return { start, end };
};

const getAdminAnalytics = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const libObjId = new mongoose.Types.ObjectId(libraryId);

  await syncOverdueAndExpiringStatuses(libraryId);

  const { start, end } = resolveRange(
    req.query.range || 'this_month',
    req.query.startDate,
    req.query.endDate
  );

  const now = new Date();
  const todayKey = now.toISOString().slice(0, 10);
  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1, 0, 0, 0, 0);
  const fourteenDaysAgo = new Date(now.getTime() - 13 * 24 * 60 * 60 * 1000);
  const sevenDaysAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const [
    totalStudents,
    activeStudents,
    todayAttendance,
    checkedInNow,
    expiredMemberships,
    pendingInvoicesAgg,
    periodRevenueAgg,
    dailyAttendanceAgg,
    monthlyAttendanceAgg,
    monthlyRevenueAgg,
    registrationsAgg,
    peakHoursAgg,
    recentCheckIns,
    recentRegistrations,
    recentPayments,
    expiringMemberships,
  ] = await Promise.all([
    User.countDocuments({ libraryId, role: ROLES.STUDENT }),
    User.countDocuments({ libraryId, role: ROLES.STUDENT, status: ACCOUNT_STATUS.ACTIVE }),
    Attendance.countDocuments({ libraryId, dateKey: todayKey }),
    Attendance.countDocuments({ libraryId, status: 'checked_in' }),
    Membership.countDocuments({ libraryId, status: MEMBERSHIP_STATUS.EXPIRED }),
    Invoice.aggregate([
      { $match: { libraryId: libObjId, status: { $ne: 'cancelled' } } },
      {
        $group: {
          _id: null,
          totalCollected: { $sum: '$amountPaid' },
          pendingFees: { $sum: '$remainingBalance' },
          overdueFees: {
            $sum: { $cond: [{ $eq: ['$status', 'overdue'] }, '$remainingBalance', 0] },
          },
        },
      },
    ]),
    Payment.aggregate([
      {
        $match: {
          libraryId: libObjId,
          status: 'verified',
          paidAt: { $gte: start, $lte: end },
        },
      },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]),
    Attendance.aggregate([
      {
        $match: {
          libraryId: libObjId,
          checkInTime: { $gte: fourteenDaysAgo },
        },
      },
      { $group: { _id: '$dateKey', count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Attendance.aggregate([
      { $match: { libraryId: libObjId, checkInTime: { $gte: sixMonthsAgo } } },
      {
        $group: {
          _id: { year: { $year: '$checkInTime' }, month: { $month: '$checkInTime' } },
          count: { $sum: 1 },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } },
    ]),
    Payment.aggregate([
      { $match: { libraryId: libObjId, status: 'verified', paidAt: { $gte: sixMonthsAgo } } },
      {
        $group: {
          _id: { year: { $year: '$paidAt' }, month: { $month: '$paidAt' } },
          total: { $sum: '$amount' },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } },
    ]),
    User.aggregate([
      { $match: { libraryId: libObjId, role: ROLES.STUDENT, createdAt: { $gte: sixMonthsAgo } } },
      {
        $group: {
          _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } },
          count: { $sum: 1 },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } },
    ]),
    Attendance.aggregate([
      { $match: { libraryId: libObjId, checkInTime: { $gte: start, $lte: end } } },
      { $group: { _id: { $hour: '$checkInTime' }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Attendance.find({ libraryId })
      .populate('studentId', 'fullName studentCode')
      .populate('roomId', 'name')
      .sort({ checkInTime: -1 })
      .limit(5),
    User.find({ libraryId, role: ROLES.STUDENT })
      .select('fullName email studentCode status createdAt')
      .sort({ createdAt: -1 })
      .limit(5),
    Payment.find({ libraryId, status: 'verified' })
      .populate('studentId', 'fullName studentCode')
      .sort({ paidAt: -1 })
      .limit(5),
    Membership.find({
      libraryId,
      status: MEMBERSHIP_STATUS.ACTIVE,
      expiryDate: { $gte: now, $lte: sevenDaysAhead },
    })
      .populate('studentId', 'fullName studentCode email')
      .sort({ expiryDate: 1 })
      .limit(5),
  ]);

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const buildSixMonthSeries = (agg, field) => {
    const map = new Map(agg.map((item) => [`${item._id.year}-${item._id.month}`, item[field]]));
    const out = [];
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${d.getMonth() + 1}`;
      out.push({
        label: `${monthNames[d.getMonth()]} ${String(d.getFullYear()).slice(-2)}`,
        value: map.get(key) || 0,
      });
    }
    return out;
  };

  // Daily 14-day series
  const dailyMap = new Map(dailyAttendanceAgg.map((d) => [d._id, d.count]));
  const dailyAttendanceSeries = [];
  for (let i = 13; i >= 0; i -= 1) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    dailyAttendanceSeries.push({ label: key.slice(5), value: dailyMap.get(key) || 0 });
  }

  // Peak hours 6am-11pm summary (or all 24h)
  const hourMap = new Map(peakHoursAgg.map((h) => [h._id, h.count]));
  const peakHoursSeries = [];
  for (let h = 6; h <= 22; h += 1) {
    peakHoursSeries.push({
      label: `${String(h).padStart(2, '0')}:00`,
      value: hourMap.get(h) || 0,
    });
  }

  const feeSummary = pendingInvoicesAgg[0] || {
    totalCollected: 0,
    pendingFees: 0,
    overdueFees: 0,
  };

  return sendSuccess(res, {
    message: 'Admin analytics fetched.',
    data: {
      kpis: {
        totalStudents,
        activeStudents,
        todayAttendance,
        checkedInNow,
        pendingFees: feeSummary.pendingFees,
        monthlyRevenue: periodRevenueAgg[0]?.total || 0,
        expiredMemberships,
      },
      charts: {
        dailyAttendanceSeries,
        monthlyAttendanceSeries: buildSixMonthSeries(monthlyAttendanceAgg, 'count'),
        monthlyRevenueSeries: buildSixMonthSeries(monthlyRevenueAgg, 'total'),
        newRegistrationsSeries: buildSixMonthSeries(registrationsAgg, 'count'),
        paidVsPending: {
          paid: feeSummary.totalCollected,
          pending: Math.max(0, feeSummary.pendingFees - feeSummary.overdueFees),
          overdue: feeSummary.overdueFees,
        },
        peakHoursSeries,
      },
      recentActivity: {
        recentCheckIns,
        recentRegistrations,
        recentPayments,
        expiringMemberships,
      },
    },
  });
});

const buildReportDataset = async ({ libraryId, type, startDate, endDate, q }) => {
  const regex = q ? new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null;

  if (type === 'attendance') {
    const filter = { libraryId };
    if (startDate || endDate) {
      filter.dateKey = {};
      if (startDate) filter.dateKey.$gte = startDate;
      if (endDate) filter.dateKey.$lte = endDate;
    }
    let items = await Attendance.find(filter)
      .populate('studentId', 'fullName studentCode email')
      .populate('roomId', 'name code')
      .sort({ checkInTime: -1 })
      .limit(500);
    if (regex) {
      items = items.filter(
        (i) => regex.test(i.studentId?.fullName || '') || regex.test(i.studentId?.studentCode || '')
      );
    }
    return {
      title: 'Attendance Report',
      sheetName: 'Attendance',
      columns: [
        { header: 'Date', key: 'dateKey', width: 14 },
        { header: 'Student', key: 'studentName', width: 24 },
        { header: 'Code', key: 'studentCode', width: 14 },
        { header: 'Room', key: 'roomName', width: 20 },
        { header: 'Mode', key: 'qrType', width: 10 },
        { header: 'Duration (min)', key: 'durationMinutes', width: 16 },
        { header: 'Status', key: 'status', width: 14 },
      ],
      rows: items.map((i) => ({
        dateKey: i.dateKey,
        studentName: i.studentId?.fullName || '',
        studentCode: i.studentId?.studentCode || '',
        roomName: i.roomId?.name || '',
        qrType: i.qrType,
        durationMinutes: i.durationMinutes || 0,
        status: i.status,
      })),
    };
  }

  if (type === 'fees') {
    const filter = { libraryId, status: { $ne: 'cancelled' } };
    let items = await Invoice.find(filter)
      .populate('studentId', 'fullName studentCode')
      .sort({ dueDate: 1 })
      .limit(500);
    if (regex) {
      items = items.filter((i) => regex.test(i.studentId?.fullName || '') || regex.test(i.invoiceNumber));
    }
    return {
      title: 'Fee Collection & Pending Dues Report',
      sheetName: 'Fees',
      columns: [
        { header: 'Invoice #', key: 'invoiceNumber', width: 20 },
        { header: 'Student', key: 'studentName', width: 24 },
        { header: 'Title', key: 'title', width: 24 },
        { header: 'Total', key: 'totalAmount', width: 12 },
        { header: 'Paid', key: 'amountPaid', width: 12 },
        { header: 'Remaining', key: 'remainingBalance', width: 12 },
        { header: 'Status', key: 'status', width: 12 },
      ],
      rows: items.map((i) => ({
        invoiceNumber: i.invoiceNumber,
        studentName: i.studentId?.fullName || '',
        title: i.title,
        totalAmount: i.totalAmount,
        amountPaid: i.amountPaid,
        remainingBalance: i.remainingBalance,
        status: i.status,
      })),
    };
  }

  if (type === 'memberships') {
    let items = await Membership.find({ libraryId })
      .populate('studentId', 'fullName studentCode')
      .sort({ expiryDate: 1 })
      .limit(500);
    if (regex) {
      items = items.filter((i) => regex.test(i.studentId?.fullName || '') || regex.test(i.planName));
    }
    return {
      title: 'Memberships Report',
      sheetName: 'Memberships',
      columns: [
        { header: 'Student', key: 'studentName', width: 24 },
        { header: 'Code', key: 'studentCode', width: 14 },
        { header: 'Plan', key: 'planName', width: 22 },
        { header: 'Start Date', key: 'startDate', width: 14 },
        { header: 'Expiry Date', key: 'expiryDate', width: 14 },
        { header: 'Status', key: 'status', width: 12 },
      ],
      rows: items.map((m) => ({
        studentName: m.studentId?.fullName || '',
        studentCode: m.studentId?.studentCode || '',
        planName: m.planName,
        startDate: new Date(m.startDate).toISOString().slice(0, 10),
        expiryDate: new Date(m.expiryDate).toISOString().slice(0, 10),
        status: m.status,
      })),
    };
  }

  if (type === 'seats') {
    const items = await Seat.find({ libraryId })
      .populate('roomId', 'name code')
      .populate('assignedStudentId', 'fullName studentCode')
      .sort({ seatNumber: 1 });
    return {
      title: 'Seat Occupancy Report',
      sheetName: 'Seats',
      columns: [
        { header: 'Seat #', key: 'seatNumber', width: 14 },
        { header: 'Room', key: 'roomName', width: 22 },
        { header: 'Status', key: 'status', width: 14 },
        { header: 'Assigned Student', key: 'studentName', width: 24 },
        { header: 'Student Code', key: 'studentCode', width: 16 },
      ],
      rows: items.map((s) => ({
        seatNumber: s.seatNumber,
        roomName: s.roomId?.name || '',
        status: s.status,
        studentName: s.assignedStudentId?.fullName || 'Unassigned',
        studentCode: s.assignedStudentId?.studentCode || '—',
      })),
    };
  }

  // Student activity summary
  let students = await User.find({ libraryId, role: ROLES.STUDENT })
    .select('fullName studentCode email status createdAt')
    .sort({ fullName: 1 });
  if (regex) {
    students = students.filter((s) => regex.test(s.fullName) || regex.test(s.studentCode || ''));
  }

  const attAgg = await Attendance.aggregate([
    { $match: { libraryId: new mongoose.Types.ObjectId(libraryId) } },
    { $group: { _id: '$studentId', sessions: { $sum: 1 }, minutes: { $sum: '$durationMinutes' } } },
  ]);
  const attMap = new Map(attAgg.map((a) => [a._id.toString(), a]));

  return {
    title: 'Student Activity Report',
    sheetName: 'Student Activity',
    columns: [
      { header: 'Student', key: 'fullName', width: 24 },
      { header: 'Code', key: 'studentCode', width: 14 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Total Sessions', key: 'sessions', width: 15 },
      { header: 'Total Study Hours', key: 'hours', width: 18 },
    ],
    rows: students.map((s) => {
      const stat = attMap.get(s._id.toString()) || { sessions: 0, minutes: 0 };
      return {
        fullName: s.fullName,
        studentCode: s.studentCode || '',
        status: s.status,
        sessions: stat.sessions,
        hours: (stat.minutes / 60).toFixed(1),
      };
    }),
  };
};

const generateAdminReport = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const { type = 'attendance', format = 'json', startDate, endDate, q } = req.query;

  if (!['attendance', 'fees', 'memberships', 'seats', 'activity'].includes(type)) {
    throw new AppError('Unsupported report type.', 400, 'INVALID_REPORT_TYPE');
  }

  const [library, dataset] = await Promise.all([
    Library.findById(libraryId).select('name'),
    buildReportDataset({ libraryId, type, startDate, endDate, q }),
  ]);

  if (format === 'pdf') {
    const buffer = await buildPdfReportBuffer({
      title: dataset.title,
      subtitle: startDate && endDate ? `${startDate} to ${endDate}` : 'All Records',
      libraryName: library?.name,
      columns: dataset.columns,
      rows: dataset.rows,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="attendify-${type}-report.pdf"`);
    return res.send(buffer);
  }

  if (format === 'xlsx') {
    const buffer = await buildExcelReportBuffer({
      sheetName: dataset.sheetName,
      columns: dataset.columns,
      rows: dataset.rows,
      creator: library?.name,
    });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="attendify-${type}-report.xlsx"`);
    return res.send(Buffer.from(buffer));
  }

  return sendSuccess(res, {
    message: `${dataset.title} generated.`,
    data: dataset,
  });
});

const downloadMyAttendanceReport = asyncHandler(async (req, res) => {
  const { format = 'pdf', startDate, endDate } = req.query;
  const filter = { libraryId: req.user.libraryId, studentId: req.user._id };
  if (startDate || endDate) {
    filter.dateKey = {};
    if (startDate) filter.dateKey.$gte = startDate;
    if (endDate) filter.dateKey.$lte = endDate;
  }

  const [library, items] = await Promise.all([
    Library.findById(req.user.libraryId).select('name'),
    Attendance.find(filter).populate('roomId', 'name').sort({ checkInTime: -1 }),
  ]);

  const columns = [
    { header: 'Date', key: 'dateKey', width: 14 },
    { header: 'Room', key: 'roomName', width: 22 },
    { header: 'QR Mode', key: 'qrType', width: 12 },
    { header: 'Duration (min)', key: 'durationMinutes', width: 16 },
    { header: 'Status', key: 'status', width: 14 },
  ];
  const rows = items.map((i) => ({
    dateKey: i.dateKey,
    roomName: i.roomId?.name || '',
    qrType: i.qrType,
    durationMinutes: i.durationMinutes || 0,
    status: i.status,
  }));

  if (format === 'xlsx') {
    const buffer = await buildExcelReportBuffer({
      sheetName: 'My Attendance',
      columns,
      rows,
      creator: library?.name,
    });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="my-attendance-report.xlsx"');
    return res.send(Buffer.from(buffer));
  }

  const buffer = await buildPdfReportBuffer({
    title: `Personal Attendance Report — ${req.user.fullName}`,
    subtitle: `Student Code: ${req.user.studentCode || ''}`,
    libraryName: library?.name,
    columns,
    rows,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="my-attendance-report.pdf"');
  return res.send(buffer);
});

const downloadMyFeeReport = asyncHandler(async (req, res) => {
  const { format = 'pdf' } = req.query;
  const [library, invoices] = await Promise.all([
    Library.findById(req.user.libraryId).select('name'),
    Invoice.find({
      libraryId: req.user.libraryId,
      studentId: req.user._id,
      status: { $ne: 'cancelled' },
    }).sort({ dueDate: 1 }),
  ]);

  const columns = [
    { header: 'Invoice #', key: 'invoiceNumber', width: 20 },
    { header: 'Title', key: 'title', width: 26 },
    { header: 'Total', key: 'totalAmount', width: 12 },
    { header: 'Paid', key: 'amountPaid', width: 12 },
    { header: 'Remaining', key: 'remainingBalance', width: 12 },
    { header: 'Due Date', key: 'dueDate', width: 14 },
    { header: 'Status', key: 'status', width: 12 },
  ];
  const rows = invoices.map((inv) => ({
    invoiceNumber: inv.invoiceNumber,
    title: inv.title,
    totalAmount: inv.totalAmount,
    amountPaid: inv.amountPaid,
    remainingBalance: inv.remainingBalance,
    dueDate: new Date(inv.dueDate).toISOString().slice(0, 10),
    status: inv.status,
  }));

  if (format === 'xlsx') {
    const buffer = await buildExcelReportBuffer({
      sheetName: 'My Fees',
      columns,
      rows,
      creator: library?.name,
    });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="my-fee-report.xlsx"');
    return res.send(Buffer.from(buffer));
  }

  const buffer = await buildPdfReportBuffer({
    title: `Personal Fee Report — ${req.user.fullName}`,
    subtitle: `Student Code: ${req.user.studentCode || ''}`,
    libraryName: library?.name,
    columns,
    rows,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="my-fee-report.pdf"');
  return res.send(buffer);
});

module.exports = {
  getAdminAnalytics,
  generateAdminReport,
  downloadMyAttendanceReport,
  downloadMyFeeReport,
};
