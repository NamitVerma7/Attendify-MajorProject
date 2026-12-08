import { APP_CONFIG } from './config.js';

export class ApiError extends Error {
  constructor(message, status = 500, code = 'API_ERROR', details = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const getStoredToken = () => localStorage.getItem(APP_CONFIG.TOKEN_STORAGE_KEY);

async function request(endpoint, options = {}) {
  const {
    method = 'GET',
    body = null,
    headers = {},
    isFormData = false,
  } = options;

  const requestHeaders = { ...headers };
  const token = getStoredToken();

  if (token) {
    requestHeaders.Authorization = `Bearer ${token}`;
  }

  if (!isFormData && body !== null && !requestHeaders['Content-Type']) {
    requestHeaders['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${APP_CONFIG.API_BASE_URL}${endpoint}`, {
    method,
    headers: requestHeaders,
    body: body === null ? undefined : isFormData ? body : JSON.stringify(body),
  });

  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : await response.text().catch(() => null);

  if (!response.ok) {
    const errorMeta = payload?.error || {};
    throw new ApiError(
      errorMeta.message || payload?.message || `Request failed with status ${response.status}`,
      response.status,
      errorMeta.code || 'REQUEST_FAILED',
      errorMeta.details || null
    );
  }

  return payload;
}

export const apiClient = {
  get: (endpoint) => request(endpoint, { method: 'GET' }),
  post: (endpoint, body) => request(endpoint, { method: 'POST', body }),
  put: (endpoint, body) => request(endpoint, { method: 'PUT', body }),
  patch: (endpoint, body) => request(endpoint, { method: 'PATCH', body }),
  delete: (endpoint) => request(endpoint, { method: 'DELETE' }),
  upload: (endpoint, formData) => request(endpoint, { method: 'POST', body: formData, isFormData: true }),
  checkHealth: () => request('/health'),

  async downloadFile(endpoint, fallbackFilename = 'download') {
    const token = getStoredToken();
    const res = await fetch(`${APP_CONFIG.API_BASE_URL}${endpoint}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      const payload = await res.json().catch(() => null);
      throw new ApiError(payload?.error?.message || 'File download failed', res.status);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fallbackFilename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

