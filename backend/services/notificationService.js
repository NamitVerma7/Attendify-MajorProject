const Notification = require('../models/Notification');

const createNotification = async ({
  libraryId,
  recipientId,
  senderId = null,
  type,
  title,
  message,
  metadata = {},
  io = null,
}) => {
  const notification = await Notification.create({
    libraryId,
    recipientId,
    senderId,
    type,
    title,
    message,
    metadata,
  });

  if (io) {
    const unreadCount = await Notification.countDocuments({
      recipientId,
      isRead: false,
    });
    io.emit('notification:new', {
      recipientId: recipientId.toString(),
      libraryId: libraryId.toString(),
      notification,
      unreadCount,
    });
  }

  return notification;
};

module.exports = {
  createNotification,
};

