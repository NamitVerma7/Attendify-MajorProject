import { apiClient } from './api.js';

export const notificationService = {
  async list() {
    return apiClient.get('/notifications');
  },
  async markRead(notificationId) {
    return apiClient.patch(`/notifications/${notificationId}/read`);
  },
};

