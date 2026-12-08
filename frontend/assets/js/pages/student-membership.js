import { apiClient } from '../api.js';
import { escapeHtml, renderEmptyState, showToast } from '../ui.js';

document.addEventListener('attendify:auth-ready', async () => {
  const container = document.getElementById('student-membership-card');
  if (!container) return;

  try {
    const [res, seatRes] = await Promise.all([
      apiClient.get('/memberships/my'),
      apiClient.get('/seats/my'),
    ]);
    const m = res.data;
    const seat = seatRes.data;
    if (!m) {
      container.innerHTML = renderEmptyState({
        icon: 'id-card',
        title: 'No membership assigned yet',
        description: 'Ask your library administrator to assign a membership plan to your account.',
      });
      if (window.lucide) window.lucide.createIcons();
      return;
    }

    container.innerHTML = `
      <div class="flex items-center justify-between mb-2">
        <h3 class="card-title">${escapeHtml(m.planName)}</h3>
        <span class="badge ${m.status === 'active' ? 'badge-success' : 'badge-warning'}">${escapeHtml(m.status)}</span>
      </div>
      <div class="grid-2" style="gap: 1rem; font-size: 0.92rem;">
        <div><span class="text-secondary">Start Date:</span> <strong>${new Date(m.startDate).toLocaleDateString()}</strong></div>
        <div><span class="text-secondary">Expiry Date:</span> <strong>${new Date(m.expiryDate).toLocaleDateString()}</strong></div>
        <div><span class="text-secondary">Access Timings:</span> <strong>${escapeHtml(m.accessTimings)}</strong></div>
        <div><span class="text-secondary">Total Fee:</span> <strong>₹${m.totalFee}</strong></div>
        <div><span class="text-secondary">Assigned Seat:</span> <strong>${seat ? `${escapeHtml(seat.seatNumber)} (${escapeHtml(seat.roomId?.name || '')})` : 'Not assigned yet'}</strong></div>
      </div>
    `;
  } catch (err) {
    showToast(err.message, 'danger');
  }
});

