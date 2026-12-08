import { apiClient } from '../api.js';

document.addEventListener('DOMContentLoaded', async () => {
  if (window.lucide) {
    window.lucide.createIcons();
  }

  const apiBadge = document.getElementById('landing-api-badge');
  const dbText = document.getElementById('landing-db-status');

  if (!apiBadge || !dbText) return;

  try {
    const res = await apiClient.checkHealth();
    const dbStatus = res?.data?.database?.status || 'unknown';
    apiBadge.className = 'badge badge-success';
    apiBadge.textContent = 'Backend Online';
    dbText.textContent = dbStatus === 'connected'
      ? `MongoDB Connected (${res.data.database.database || 'Atlas'})`
      : `Database: ${dbStatus}`;
  } catch {
    apiBadge.className = 'badge badge-danger';
    apiBadge.textContent = 'Backend Unreachable';
    dbText.textContent = 'Start the Express server on port 5000';
  }
});

