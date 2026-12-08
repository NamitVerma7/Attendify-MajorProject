const mongoose = require('mongoose');
const { SEAT_STATUS } = require('../config/constants');

const seatSchema = new mongoose.Schema(
  {
    libraryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Library',
      required: true,
      index: true,
    },
    roomId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Room',
      required: true,
      index: true,
    },
    seatNumber: {
      type: String,
      required: [true, 'Seat number is required'],
      uppercase: true,
      trim: true,
      maxlength: 20,
    },
    label: {
      type: String,
      trim: true,
      default: '',
      maxlength: 60,
    },
    status: {
      type: String,
      enum: Object.values(SEAT_STATUS),
      default: SEAT_STATUS.AVAILABLE,
      index: true,
    },
    assignedStudentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    assignedAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
      maxlength: 200,
    },
  },
  {
    timestamps: true,
  }
);

seatSchema.index({ libraryId: 1, roomId: 1, seatNumber: 1 }, { unique: true });
seatSchema.index(
  { libraryId: 1, assignedStudentId: 1 },
  { unique: true, partialFilterExpression: { assignedStudentId: { $type: 'objectId' } } }
);

module.exports = mongoose.model('Seat', seatSchema);

