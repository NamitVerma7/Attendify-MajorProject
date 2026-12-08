import { apiClient } from '../api.js';
import { escapeHtml, renderEmptyState, showToast } from '../ui.js';

async function loadNotifications() {
  const res = await apiClient.get('/notifications');
  const { notifications, unreadCount } = res.data;

  const badge = document.getElementById('notif-unread-badge');
  if (badge) badge.textContent = `${unreadCount} unread`;

  const container = document.getElementById('notifications-list-container');
  if (!container) return;

  if (!notifications || notifications.length === 0) {
    container.innerHTML = renderEmptyState({
      icon: 'bell',
      title: 'Inbox clear',
      description: 'Fee reminders, payment confirmations, and branch announcements will appear here.',
    });
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  container.innerHTML = notifications
    .map(
      (n) => `
    <div class="card mb-2" style="${n.isRead ? '' : 'border-left: 4px solid var(--color-primary); background-color: var(--bg-subtle);'}">
      <div class="flex items-center justify-between gap-2">
        <div>
          <span class="badge">${escapeHtml(n.type.replace('_', ' '))}</span>
          <strong style="margin-left: 0.5rem;">${escapeHtml(n.title)}</strong>
        </div>
        <div class="flex items-center gap-1">
          <span class="text-secondary" style="font-size: 0.78rem;">${new Date(n.createdAt).toLocaleString()}</span>
          ${
            !n.isRead
              ? `<button type="button" class="btn btn-outline btn-sm" data-mark-read="${escapeHtml(n._id)}">Mark Read</button>`
              : ''
          }
        </div>
      </div>
      <p class="text-secondary mt-1" style="font-size: 0.9rem;">${escapeHtml(n.message)}</p>
    </div>
  `
    )
    .join('');
}

document.addEventListener('attendify:auth-ready', () => {
  loadNotifications().catch((err) => showToast(err.message, 'danger'));

  document.getElementById('mark-all-read-btn')?.addEventListener('click', async () => {
    try {
      await apiClient.patch('/notifications/read-all', {});
      showToast('All notifications marked as read.', 'success');
      await loadNotifications();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  document.getElementById('notifications-list-container')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-mark-read]');
    if (!btn) return;
    try {
      await apiClient.patch(`/notifications/${btn.dataset.markRead}/read`, {});
      await loadNotifications();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });
});

