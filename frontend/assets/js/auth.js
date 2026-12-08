import { APP_CONFIG } from './config.js';
import { apiClient } from './api.js';

export const authStore = {
  getToken() {
    return localStorage.getItem(APP_CONFIG.TOKEN_STORAGE_KEY);
  },

  getUser() {
    const raw = localStorage.getItem(APP_CONFIG.USER_STORAGE_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },

  getLibrary() {
    const raw = localStorage.getItem(APP_CONFIG.LIBRARY_STORAGE_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },

  setSession(token, user, library = null) {
    if (token) localStorage.setItem(APP_CONFIG.TOKEN_STORAGE_KEY, token);
    if (user) localStorage.setItem(APP_CONFIG.USER_STORAGE_KEY, JSON.stringify(user));
    if (library !== undefined) {
      if (library) {
        localStorage.setItem(APP_CONFIG.LIBRARY_STORAGE_KEY, JSON.stringify(library));
      } else {
        localStorage.removeItem(APP_CONFIG.LIBRARY_STORAGE_KEY);
      }
    }
  },

  clearSession() {
    localStorage.removeItem(APP_CONFIG.TOKEN_STORAGE_KEY);
    localStorage.removeItem(APP_CONFIG.USER_STORAGE_KEY);
    localStorage.removeItem(APP_CONFIG.LIBRARY_STORAGE_KEY);
  },

  isAuthenticated() {
    return Boolean(this.getToken());
  },

  getHomeRoute(role) {
    if (role === 'super_admin') return '/super-admin/dashboard.html';
    if (role === 'library_admin') return '/admin/dashboard.html';
    return '/student/dashboard.html';
  },

  async requireAuth(allowedRoles = []) {
    const token = this.getToken();
    if (!token) {
      window.location.replace('/login.html');
      return null;
    }

    try {
      const res = await apiClient.get('/auth/me');
      const user = res?.data?.user;
      const library = res?.data?.library || null;
      if (!user) {
        this.clearSession();
        window.location.replace('/login.html');
        return null;
      }

      this.setSession(token, user, library);

      if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
        window.location.replace(this.getHomeRoute(user.role));
        return null;
      }

      return { user, library };
    } catch {
      this.clearSession();
      window.location.replace('/login.html');
      return null;
    }
  },

  async logout(redirect = '/login.html') {
    try {
      if (this.getToken()) {
        await apiClient.post('/auth/logout', {});
      }
    } catch {
      // Ignore network/expired errors during client logout cleanup
    } finally {
      this.clearSession();
      window.location.href = redirect;
    }
  },
};
