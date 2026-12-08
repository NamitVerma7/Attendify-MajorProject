import { apiClient } from './api.js';

export const qrService = {
  async verifyScan(tokenPayload) {
    return apiClient.post('/attendance/scan', { token: tokenPayload });
  },
};

