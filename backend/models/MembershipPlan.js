const mongoose = require('mongoose');

const membershipPlanSchema = new mongoose.Schema(
  {
    libraryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Library',
      required: [true, 'libraryId is required'],
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Plan name is required'],
      trim: true,
      maxlength: 100,
    },
    durationType: {
      type: String,
      enum: ['monthly', 'quarterly', 'half_yearly', 'yearly', 'custom'],
      default: 'monthly',
    },
    durationDays: {
      type: Number,
      required: [true, 'Duration in days is required'],
      min: 1,
      max: 1825,
    },
    price: {
      type: Number,
      required: [true, 'Plan price is required'],
      min: 0,
    },
    accessTimings: {
      type: String,
      trim: true,
      default: '06:00 AM - 11:00 PM',
      maxlength: 100,
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 400,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

membershipPlanSchema.index({ libraryId: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('MembershipPlan', membershipPlanSchema);

