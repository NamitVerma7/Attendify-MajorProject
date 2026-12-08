const { connectDatabase, disconnectDatabase } = require('../config/db');
const { ROLES, ACCOUNT_STATUS } = require('../config/constants');
const Library = require('../models/Library');
const User = require('../models/User');
const Room = require('../models/Room');
const MembershipPlan = require('../models/MembershipPlan');
const logger = require('../utils/logger');

const seedPlatform = async () => {
  await connectDatabase();

  // Clean up legacy null joinCode/studentCode values and sync partial unique indexes
  await User.updateMany({ joinCode: { $type: 'null' } }, { $unset: { joinCode: '' } });
  await User.updateMany({ studentCode: { $type: 'null' } }, { $unset: { studentCode: '' } });
  await User.syncIndexes();

  const superAdminEmail = process.env.SEED_SUPER_ADMIN_EMAIL || 'superadmin@attendify.app';
  const superAdminPassword = process.env.SEED_SUPER_ADMIN_PASSWORD || 'SuperAdmin@123';

  let superAdmin = await User.findOne({ email: superAdminEmail });
  if (!superAdmin) {
    superAdmin = await User.create({
      fullName: 'Platform Super Admin',
      email: superAdminEmail,
      phone: '+91 90000 00001',
      address: 'Attendify HQ',
      passwordHash: await User.hashPassword(superAdminPassword),
      role: ROLES.SUPER_ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
      approvedAt: new Date(),
    });
    logger.info(`Created Super Admin: ${superAdminEmail}`);
  }

  let library = await Library.findOne({ code: 'ATTEND-CENTRAL' });
  if (!library) {
    library = await Library.create({
      name: 'Attendify Central Study Hall',
      code: 'ATTEND-CENTRAL',
      email: 'central@attendify.app',
      phone: '+91 90000 00002',
      address: '24 Knowledge Park, Sector 18',
      city: 'Bengaluru',
      isActive: true,
      settings: {
        autoApproveStudents: false,
      },
      createdBy: superAdmin._id,
    });
    logger.info(`Created default Library: ${library.name} (${library.code})`);
  }

  const adminEmail = process.env.SEED_LIBRARY_ADMIN_EMAIL || 'admin@attendify.app';
  const adminPassword = process.env.SEED_LIBRARY_ADMIN_PASSWORD || 'LibraryAdmin@123';

  let libAdmin = await User.findOne({ email: adminEmail });
  if (!libAdmin) {
    libAdmin = await User.create({
      fullName: 'Central Branch Admin',
      email: adminEmail,
      phone: '+91 90000 00003',
      address: '24 Knowledge Park',
      libraryId: library._id,
      passwordHash: await User.hashPassword(adminPassword),
      role: ROLES.LIBRARY_ADMIN,
      status: ACCOUNT_STATUS.ACTIVE,
      approvedBy: superAdmin._id,
      approvedAt: new Date(),
    });
    logger.info(`Created Library Admin: ${adminEmail} (Join Code: ${libAdmin.joinCode})`);
  } else if (!libAdmin.joinCode) {
    libAdmin.joinCode = await User.generateUniqueJoinCode();
    await libAdmin.save();
    logger.info(`Assigned Join Code to Library Admin ${adminEmail}: ${libAdmin.joinCode}`);
  }

  let defaultRoom = await Room.findOne({ libraryId: library._id, code: 'HALL-A' });
  if (!defaultRoom) {
    defaultRoom = await Room.create({
      libraryId: library._id,
      name: 'Main Quiet Hall',
      code: 'HALL-A',
      floor: '1st Floor',
      capacity: 40,
      description: 'Primary silent reading room with power outlets at every desk.',
    });
    logger.info(`Created default Room: ${defaultRoom.name}`);
  }

  let defaultPlan = await MembershipPlan.findOne({ libraryId: library._id, name: 'Monthly Full-Day' });
  if (!defaultPlan) {
    defaultPlan = await MembershipPlan.create({
      libraryId: library._id,
      name: 'Monthly Full-Day',
      durationType: 'monthly',
      durationDays: 30,
      price: 1500,
      accessTimings: '06:00 AM - 11:00 PM',
      description: 'Full-day access to quiet reading rooms with assigned desk support.',
    });
    logger.info(`Created default Membership Plan: ${defaultPlan.name}`);
  }

  await disconnectDatabase();
  logger.info('Platform seed completed.');
};

seedPlatform().catch((err) => {
  logger.error('Seed failed', { error: err.message });
  process.exit(1);
});

