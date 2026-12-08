const express = require('express');
const healthRoutes = require('./healthRoutes');
const authRoutes = require('./authRoutes');
const libraryRoutes = require('./libraryRoutes');
const userRoutes = require('./userRoutes');
const roomRoutes = require('./roomRoutes');
const membershipRoutes = require('./membershipRoutes');
const qrRoutes = require('./qrRoutes');
const attendanceRoutes = require('./attendanceRoutes');
const feeRoutes = require('./feeRoutes');
const paymentRoutes = require('./paymentRoutes');
const notificationRoutes = require('./notificationRoutes');
const seatRoutes = require('./seatRoutes');
const todoRoutes = require('./todoRoutes');
const goalRoutes = require('./goalRoutes');
const reportRoutes = require('./reportRoutes');
const aiRoutes = require('./aiRoutes');
const { sendSuccess } = require('../utils/apiResponse');

const router = express.Router();

router.get('/', (req, res) => {
  return sendSuccess(res, {
    message: 'Attendify Smart Library & Study Room Management API v1',
    data: {
      version: '1.0.0',
      phase: 6,
      endpoints: {
        health: '/api/v1/health',
        auth: '/api/v1/auth',
        libraries: '/api/v1/libraries',
        users: '/api/v1/users',
        rooms: '/api/v1/rooms',
        seats: '/api/v1/seats',
        memberships: '/api/v1/memberships',
        qrCodes: '/api/v1/qr-codes',
        attendance: '/api/v1/attendance',
        fees: '/api/v1/fees',
        payments: '/api/v1/payments',
        notifications: '/api/v1/notifications',
        todos: '/api/v1/todos',
        goals: '/api/v1/goals',
        reports: '/api/v1/reports',
        ai: '/api/v1/ai',
      },
    },
  });
});

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/libraries', libraryRoutes);
router.use('/users', userRoutes);
router.use('/rooms', roomRoutes);
router.use('/seats', seatRoutes);
router.use('/memberships', membershipRoutes);
router.use('/qr-codes', qrRoutes);
router.use('/attendance', attendanceRoutes);
router.use('/fees', feeRoutes);
router.use('/payments', paymentRoutes);
router.use('/notifications', notificationRoutes);
router.use('/todos', todoRoutes);
router.use('/goals', goalRoutes);
router.use('/reports', reportRoutes);
router.use('/ai', aiRoutes);

module.exports = router;
