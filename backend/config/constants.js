module.exports = Object.freeze({
  ROLES: {
    SUPER_ADMIN: 'super_admin',
    LIBRARY_ADMIN: 'library_admin',
    STUDENT: 'student',
  },
  ACCOUNT_STATUS: {
    PENDING: 'pending',
    ACTIVE: 'active',
    SUSPENDED: 'suspended',
    REJECTED: 'rejected',
  },
  MEMBERSHIP_STATUS: {
    ACTIVE: 'active',
    PENDING: 'pending',
    EXPIRED: 'expired',
    SUSPENDED: 'suspended',
    CANCELLED: 'cancelled',
  },
  SEAT_STATUS: {
    AVAILABLE: 'available',
    OCCUPIED: 'occupied',
    RESERVED: 'reserved',
    MAINTENANCE: 'maintenance',
  },
  QR_TYPES: {
    STATIC: 'static',
    DYNAMIC: 'dynamic',
  },
  PAYMENT_METHODS: {
    CASH: 'cash',
    UPI: 'upi',
    CARD: 'card',
    ONLINE: 'online',
  },
});

