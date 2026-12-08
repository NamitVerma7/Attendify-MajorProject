const { ROLES, ACCOUNT_STATUS } = require('../config/constants');
const Notification = require('../models/Notification');
const Announcement = require('../models/Announcement');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess, sendCreated } = require('../utils/apiResponse');
const { resolveLibraryScope } = require('../middleware/rbacMiddleware');
const { createNotification } = require('../services/notificationService');
const { recordAudit } = require('../services/auditService');

const listMyNotifications = asyncHandler(async (req, res) => {
  const [notifications, unreadCount] = await Promise.all([
    Notification.find({ recipientId: req.user._id }).sort({ createdAt: -1 }).limit(50),
    Notification.countDocuments({ recipientId: req.user._id, isRead: false }),
  ]);

  return sendSuccess(res, {
    message: 'Notifications fetched.',
    data: {
      notifications,
      unreadCount,
    },
  });
});

const markNotificationRead = asyncHandler(async (req, res) => {
  const notif = await Notification.findOne({
    _id: req.params.id,
    recipientId: req.user._id,
  });

  if (!notif) {
    throw new AppError('Notification not found.', 404, 'NOTIFICATION_NOT_FOUND');
  }

  if (!notif.isRead) {
    notif.isRead = true;
    notif.readAt = new Date();
    await notif.save();
  }

  return sendSuccess(res, {
    message: 'Notification marked as read.',
    data: notif,
  });
});

const markAllRead = asyncHandler(async (req, res) => {
  await Notification.updateMany(
    { recipientId: req.user._id, isRead: false },
    { $set: { isRead: true, readAt: new Date() } }
  );

  return sendSuccess(res, { message: 'All notifications marked as read.' });
});

const sendLibraryAnnouncement = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const { title, message, targetScope, recipientIds = [] } = req.body;

  let recipients = [];
  if (targetScope === 'all_students') {
    recipients = await User.find({
      libraryId,
      role: ROLES.STUDENT,
      status: ACCOUNT_STATUS.ACTIVE,
    }).select('_id');
  } else {
    if (!Array.isArray(recipientIds) || recipientIds.length === 0) {
      throw new AppError('Select at least one student recipient.', 400, 'NO_RECIPIENTS_SELECTED');
    }
    recipients = await User.find({
      _id: { $in: recipientIds },
      libraryId,
      role: ROLES.STUDENT,
    }).select('_id');

    if (recipients.length !== recipientIds.length) {
      throw new AppError(
        'One or more selected recipients do not belong to your library.',
        403,
        'CROSS_LIBRARY_FORBIDDEN'
      );
    }
  }

  const io = req.app.get('io');
  for (const r of recipients) {
    await createNotification({
      libraryId,
      recipientId: r._id,
      senderId: req.user._id,
      type: 'announcement',
      title,
      message,
      metadata: { targetScope },
      io,
    });
  }

  const announcement = await Announcement.create({
    libraryId,
    createdBy: req.user._id,
    title,
    message,
    targetScope,
    recipientIds: recipients.map((r) => r._id),
    sentCount: recipients.length,
  });

  await recordAudit({
    libraryId,
    actorId: req.user._id,
    actorRole: req.user.role,
    action: 'ANNOUNCEMENT_SENT',
    targetType: 'Announcement',
    targetId: announcement._id,
    metadata: { targetScope, sentCount: recipients.length },
    req,
  });

  return sendCreated(res, {
    message: `Notification sent to ${recipients.length} student(s).`,
    data: announcement,
  });
});

const listAnnouncements = asyncHandler(async (req, res) => {
  const libraryId = resolveLibraryScope(req, { allowGlobalForSuperAdmin: false });
  const announcements = await Announcement.find({ libraryId })
    .populate('createdBy', 'fullName role')
    .sort({ createdAt: -1 })
    .limit(30);

  return sendSuccess(res, {
    message: 'Announcements fetched.',
    data: announcements,
  });
});

module.exports = {
  listMyNotifications,
  markNotificationRead,
  markAllRead,
  sendLibraryAnnouncement,
  listAnnouncements,
};
