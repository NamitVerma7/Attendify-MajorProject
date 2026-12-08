const { body, param } = require('express-validator');
const { SEAT_STATUS } = require('../config/constants');

const bulkSeatsValidation = [
  body('roomId').isMongoId().withMessage('Valid roomId is required'),
  body('prefix').optional().trim().matches(/^[A-Za-z0-9-]{0,10}$/),
  body('startNumber').optional().isInt({ min: 1, max: 1000 }),
  body('count').isInt({ min: 1, max: 200 }).withMessage('Seat count must be between 1 and 200'),
];

const assignSeatValidation = [
  param('id').isMongoId().withMessage('Invalid seat ID'),
  body('studentId').isMongoId().withMessage('Valid studentId is required'),
  body('status').optional().isIn([SEAT_STATUS.OCCUPIED, SEAT_STATUS.RESERVED]),
];

const updateSeatStatusValidation = [
  param('id').isMongoId().withMessage('Invalid seat ID'),
  body('status').isIn(Object.values(SEAT_STATUS)).withMessage('Invalid seat status'),
  body('notes').optional().trim().isLength({ max: 200 }),
];

const createTodoValidation = [
  body('title').trim().notEmpty().withMessage('Task title is required').isLength({ max: 160 }),
  body('description').optional().trim().isLength({ max: 500 }),
  body('priority').optional().isIn(['low', 'medium', 'high']),
  body('dueDate').optional({ checkFalsy: true }).isISO8601(),
];

const updateTodoValidation = [
  param('id').isMongoId().withMessage('Invalid task ID'),
  body('title').optional().trim().notEmpty().isLength({ max: 160 }),
  body('description').optional().trim().isLength({ max: 500 }),
  body('priority').optional().isIn(['low', 'medium', 'high']),
  body('dueDate').optional({ nullable: true, checkFalsy: true }).isISO8601(),
  body('completed').optional().isBoolean(),
];

const createGoalValidation = [
  body('title').trim().notEmpty().withMessage('Goal title is required').isLength({ max: 160 }),
  body('periodType').isIn(['daily', 'weekly', 'monthly']).withMessage('Period must be daily, weekly, or monthly'),
  body('targetHours').isFloat({ min: 0.5, max: 744 }).withMessage('Target hours must be between 0.5 and 744'),
  body('manualLoggedHours').optional().isFloat({ min: 0, max: 744 }),
  body('syncWithAttendance').optional().isBoolean(),
];

const updateGoalValidation = [
  param('id').isMongoId().withMessage('Invalid goal ID'),
  body('title').optional().trim().notEmpty().isLength({ max: 160 }),
  body('targetHours').optional().isFloat({ min: 0.5, max: 744 }),
  body('manualLoggedHours').optional().isFloat({ min: 0, max: 744 }),
  body('status').optional().isIn(['in_progress', 'completed']),
];

const sendAnnouncementValidation = [
  body('title').trim().notEmpty().withMessage('Title is required').isLength({ max: 150 }),
  body('message').trim().notEmpty().withMessage('Message is required').isLength({ max: 1000 }),
  body('targetScope').isIn(['individual', 'group', 'all_students']).withMessage('Invalid targetScope'),
  body('recipientIds').optional().isArray(),
  body('recipientIds.*').optional().isMongoId(),
];

module.exports = {
  bulkSeatsValidation,
  assignSeatValidation,
  updateSeatStatusValidation,
  createTodoValidation,
  updateTodoValidation,
  createGoalValidation,
  updateGoalValidation,
  sendAnnouncementValidation,
};

