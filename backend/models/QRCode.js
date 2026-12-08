const mongoose = require('mongoose');
const { QR_TYPES } = require('../config/constants');

const qrCodeSchema = new mongoose.Schema(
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
    type: {
      type: String,
      enum: Object.values(QR_TYPES),
      required: true,
      index: true,
    },
    // SHA-256 hash of the QR secret/token; plaintext token is never persisted
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    // Public reference identifier for static QR management
    publicCode: {
      type: String,
      default: null,
      sparse: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    expiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    // Tracks student IDs that already consumed this dynamic QR token (replay prevention)
    consumedByStudentIds: {
      type: [mongoose.Schema.Types.ObjectId],
      default: [],
    },
    scanCount: {
      type: Number,
      default: 0,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    deactivatedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

qrCodeSchema.index({ libraryId: 1, roomId: 1, type: 1, isActive: 1 });

module.exports = mongoose.model('QRCode', qrCodeSchema);

