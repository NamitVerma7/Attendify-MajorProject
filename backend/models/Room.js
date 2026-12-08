const mongoose = require('mongoose');

const roomSchema = new mongoose.Schema(
  {
    libraryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Library',
      required: [true, 'libraryId is required'],
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Room name is required'],
      trim: true,
      minlength: [2, 'Room name must be at least 2 characters'],
      maxlength: [100, 'Room name cannot exceed 100 characters'],
    },
    code: {
      type: String,
      required: [true, 'Room code is required'],
      uppercase: true,
      trim: true,
      match: [/^[A-Z0-9_-]{2,20}$/, 'Room code must be 2-20 uppercase alphanumeric characters'],
    },
    floor: {
      type: String,
      trim: true,
      default: 'Ground Floor',
      maxlength: 50,
    },
    capacity: {
      type: Number,
      required: [true, 'Room capacity is required'],
      min: [1, 'Capacity must be at least 1'],
      max: [1000, 'Capacity cannot exceed 1000'],
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 300,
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

roomSchema.index({ libraryId: 1, code: 1 }, { unique: true });

module.exports = mongoose.model('Room', roomSchema);

