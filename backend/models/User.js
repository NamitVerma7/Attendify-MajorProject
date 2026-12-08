const crypto = require('crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const { ROLES, ACCOUNT_STATUS } = require('../config/constants');

const BCRYPT_SALT_ROUNDS = 12;
const JOIN_CODE_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const generateRawJoinCode = () => {
  const bytes = crypto.randomBytes(8);
  let suffix = '';
  for (let i = 0; i < 8; i += 1) {
    suffix += JOIN_CODE_CHARSET[bytes[i] % JOIN_CODE_CHARSET.length];
  }
  return `LIB-${suffix}`;
};

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      minlength: [2, 'Full name must be at least 2 characters'],
      maxlength: [100, 'Full name cannot exceed 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email address is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email address'],
    },
    phone: {
      type: String,
      required: [true, 'Phone number is required'],
      trim: true,
      maxlength: [20, 'Phone number cannot exceed 20 characters'],
    },
    address: {
      type: String,
      trim: true,
      default: '',
      maxlength: [300, 'Address cannot exceed 300 characters'],
    },
    passwordHash: {
      type: String,
      required: [true, 'Password hash is required'],
      select: false,
    },
    role: {
      type: String,
      enum: Object.values(ROLES),
      default: ROLES.STUDENT,
      index: true,
    },
    libraryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Library',
      default: null,
      index: true,
      validate: {
        validator(val) {
          if (this.role === ROLES.SUPER_ADMIN) return true;
          return val !== null && val !== undefined;
        },
        message: 'Library Admin and Student accounts must belong to a library',
      },
    },
    // Unique joining code for library admins (e.g., LIB-8FJ29KX4)
    joinCode: {
      type: String,
      uppercase: true,
      trim: true,
      default: undefined,
    },
    // Immutable reference to the owning library admin for each student
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    status: {
      type: String,
      enum: Object.values(ACCOUNT_STATUS),
      default: ACCOUNT_STATUS.PENDING,
      index: true,
    },
    profilePhoto: {
      type: String,
      default: null,
    },
    studentCode: {
      type: String,
      trim: true,
      default: undefined,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    passwordResetTokenHash: {
      type: String,
      select: false,
      default: null,
    },
    passwordResetExpiresAt: {
      type: Date,
      select: false,
      default: null,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

userSchema.index({ libraryId: 1, role: 1, status: 1 });
userSchema.index({ adminId: 1, role: 1, status: 1 });
userSchema.index(
  { joinCode: 1 },
  { unique: true, partialFilterExpression: { joinCode: { $type: 'string' } } }
);
userSchema.index(
  { libraryId: 1, studentCode: 1 },
  { unique: true, partialFilterExpression: { studentCode: { $type: 'string' } } }
);
userSchema.index({ fullName: 'text', email: 'text', phone: 'text' });

userSchema.post('init', function captureOriginalAdmin() {
  this._originalAdminId = this.adminId ? this.adminId.toString() : null;
});

userSchema.statics.generateUniqueJoinCode = async function generateUniqueJoinCode() {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = generateRawJoinCode();
    const exists = await this.exists({ joinCode: candidate });
    if (!exists) return candidate;
  }
  return `LIB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
};

userSchema.pre('save', async function ensureJoinCodeAndImmutableAdmin() {
  if (this.role === ROLES.LIBRARY_ADMIN) {
    if (!this.joinCode) {
      this.joinCode = await this.constructor.generateUniqueJoinCode();
    }
  } else if (this.joinCode === null || this.joinCode === '') {
    this.joinCode = undefined;
  }

  if (this.studentCode === null || this.studentCode === '') {
    this.studentCode = undefined;
  }

  if (
    !this.isNew &&
    this.role === ROLES.STUDENT &&
    this.isModified('adminId') &&
    this._originalAdminId &&
    String(this.adminId) !== String(this._originalAdminId)
  ) {
    throw new Error('Assigned admin cannot be changed after student registration');
  }
});

userSchema.pre('findOneAndUpdate', function blockAdminIdReassignment() {
  const update = this.getUpdate() || {};
  const setObj = update.$set || {};
  if (update.adminId !== undefined || setObj.adminId !== undefined) {
    delete update.adminId;
    if (update.$set) delete update.$set.adminId;
  }
});

userSchema.statics.hashPassword = async function hashPassword(plainPassword) {
  return bcrypt.hash(plainPassword, BCRYPT_SALT_ROUNDS);
};

userSchema.methods.comparePassword = async function comparePassword(plainPassword) {
  return bcrypt.compare(plainPassword, this.passwordHash);
};

userSchema.methods.createPasswordResetToken = function createPasswordResetToken() {
  const rawToken = crypto.randomBytes(32).toString('hex');
  this.passwordResetTokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  this.passwordResetExpiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes
  return rawToken;
};

userSchema.methods.toSafeObject = function toSafeObject() {
  return {
    id: this._id,
    fullName: this.fullName,
    email: this.email,
    phone: this.phone,
    address: this.address,
    role: this.role,
    libraryId: this.libraryId,
    joinCode: this.joinCode || null,
    adminId: this.adminId || null,
    status: this.status,
    profilePhoto: this.profilePhoto,
    studentCode: this.studentCode,
    lastLoginAt: this.lastLoginAt,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

module.exports = mongoose.model('User', userSchema);
