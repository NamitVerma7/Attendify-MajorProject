import { apiClient } from '../api.js';
import { renderEmptyState } from '../ui.js';

document.addEventListener('DOMContentLoaded', async () => {
  const emptyTargets = document.querySelectorAll('[data-empty-state]');
  emptyTargets.forEach((el) => {
    el.innerHTML = renderEmptyState({
      icon: el.dataset.emptyIcon || 'database',
      title: el.dataset.emptyTitle || 'Ready for live data',
      description: el.dataset.emptyDesc || 'This module connects to MongoDB endpoints in the upcoming feature phase.',
    });
  });

  if (window.lucide) {
    window.lucide.createIcons();
  }

  const healthContainer = document.getElementById('phase1-system-status');
  if (healthContainer) {
    try {
      const res = await apiClient.checkHealth();
      const db = res?.data?.database?.status || 'unknown';
      healthContainer.textContent = `API Operational · Database: ${db} · Server Time: ${new Date(res.data.serverTime).toLocaleTimeString()}`;
    } catch {
      healthContainer.textContent = 'Backend API unreachable. Ensure the Express server is running.';
    }
  }
});

