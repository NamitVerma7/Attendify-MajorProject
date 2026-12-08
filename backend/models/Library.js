const mongoose = require('mongoose');

const librarySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Library name is required'],
      trim: true,
      minlength: [2, 'Library name must be at least 2 characters'],
      maxlength: [120, 'Library name cannot exceed 120 characters'],
    },
    code: {
      type: String,
      required: [true, 'Library code is required'],
      unique: true,
      uppercase: true,
      trim: true,
      match: [/^[A-Z0-9_-]{3,20}$/, 'Library code must be 3-20 uppercase alphanumeric characters'],
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid library email'],
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 20,
    },
    address: {
      type: String,
      required: [true, 'Library address is required'],
      trim: true,
      maxlength: 300,
    },
    city: {
      type: String,
      trim: true,
      maxlength: 80,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    settings: {
      autoApproveStudents: {
        type: Boolean,
        default: false,
      },
      requireActiveMembershipForAttendance: {
        type: Boolean,
        default: true,
      },
      allowSelfCheckout: {
        type: Boolean,
        default: true,
      },
      openingTime: {
        type: String,
        default: '06:00',
      },
      closingTime: {
        type: String,
        default: '23:00',
      },
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

librarySchema.index({ name: 'text', city: 'text' });

module.exports = mongoose.model('Library', librarySchema);

