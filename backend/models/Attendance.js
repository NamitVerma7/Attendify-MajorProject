const mongoose = require('mongoose');

const attendanceSchema = new mongoose.Schema(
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
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    qrCodeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'QRCode',
      default: null,
    },
    qrType: {
      type: String,
      enum: ['static', 'dynamic', 'manual'],
      required: true,
    },
    dateKey: {
      type: String, // YYYY-MM-DD (UTC or local ISO date key)
      required: true,
      index: true,
    },
    checkInTime: {
      type: Date,
      required: true,
      index: true,
    },
    checkOutTime: {
      type: Date,
      default: null,
    },
    durationMinutes: {
      type: Number,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: ['checked_in', 'checked_out'],
      default: 'checked_in',
      index: true,
    },
    correctedByAdmin: {
      type: Boolean,
      default: false,
    },
    correctionReason: {
      type: String,
      default: null,
      maxlength: 300,
    },
    correctedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Guarantees at database level that a student cannot have duplicate active checked-in sessions
attendanceSchema.index(
  { libraryId: 1, studentId: 1 },
  { unique: true, partialFilterExpression: { status: 'checked_in' } }
);
attendanceSchema.index({ libraryId: 1, dateKey: 1, status: 1 });
attendanceSchema.index({ studentId: 1, checkInTime: -1 });

module.exports = mongoose.model('Attendance', attendanceSchema);

