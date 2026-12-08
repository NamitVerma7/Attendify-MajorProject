const mongoose = require('mongoose');

const goalSchema = new mongoose.Schema(
  {
    libraryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Library',
      required: true,
      index: true,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Goal title is required'],
      trim: true,
      maxlength: 160,
    },
    periodType: {
      type: String,
      enum: ['daily', 'weekly', 'monthly'],
      required: true,
      index: true,
    },
    targetHours: {
      type: Number,
      required: [true, 'Target hours is required'],
      min: [0.5, 'Target hours must be at least 0.5'],
      max: [744, 'Target hours cannot exceed 744'],
    },
    manualLoggedHours: {
      type: Number,
      default: 0,
      min: 0,
    },
    syncWithAttendance: {
      type: Boolean,
      default: true,
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ['in_progress', 'completed'],
      default: 'in_progress',
    },
  },
  {
    timestamps: true,
  }
);

goalSchema.index({ libraryId: 1, studentId: 1, periodType: 1, createdAt: -1 });

module.exports = mongoose.model('Goal', goalSchema);

