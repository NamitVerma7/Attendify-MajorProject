import { apiClient } from '../api.js';
import { escapeHtml, openConfirmModal, renderEmptyState, setButtonLoading, showToast } from '../ui.js';
import { validateForm, validators } from '../validation.js';

async function loadGoals() {
  const res = await apiClient.get('/goals');
  const { goals, totalStudyHours } = res.data;

  document.getElementById('goals-total-hours').textContent = `${totalStudyHours} hrs`;

  const container = document.getElementById('goals-list-container');
  if (!container) return;

  if (!goals || goals.length === 0) {
    container.innerHTML = renderEmptyState({
      icon: 'target',
      title: 'No study goals set yet',
      description: 'Create daily, weekly, or monthly study hour targets synced with your attendance.',
    });
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  container.innerHTML = goals
    .map(
      (g) => `
    <div class="card mb-2">
      <div class="flex items-center justify-between gap-2">
        <div>
          <span class="badge">${escapeHtml(g.periodType)}</span>
          <strong style="margin-left: 0.5rem;">${escapeHtml(g.title)}</strong>
        </div>
        <div class="flex items-center gap-1">
          <span class="badge ${g.status === 'completed' ? 'badge-success' : 'badge-warning'}">${escapeHtml(g.status.replace('_', ' '))}</span>
          <button type="button" class="btn btn-outline btn-sm" data-log-hour="${escapeHtml(g._id)}" data-current-manual="${g.manualLoggedHours}">+1h Manual</button>
          <button type="button" class="btn btn-danger btn-sm" data-delete-goal="${escapeHtml(g._id)}">Delete</button>
        </div>
      </div>
      <div class="flex items-center justify-between mt-2" style="font-size: 0.85rem;">
        <span class="text-secondary">${g.effectiveHours} / ${g.targetHours} hrs (Attendance: ${g.attendanceHoursInWindow}h)</span>
        <strong>${g.progressPercent}%</strong>
      </div>
      <div class="qr-countdown-bar mt-1" style="max-width: 100%; height: 10px;">
        <div class="qr-countdown-fill" style="width: ${g.progressPercent}%;"></div>
      </div>
    </div>
  `
    )
    .join('');
}

document.addEventListener('attendify:auth-ready', () => {
  loadGoals().catch((err) => showToast(err.message, 'danger'));

  document.getElementById('create-goal-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const valid = validateForm(form, {
      title: [(v) => validators.required(v, 'Goal title')],
      targetHours: [(v) => validators.required(v, 'Target hours')],
    });
    if (!valid) return;

    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Creating...');
    try {
      await apiClient.post('/goals', {
        title: form.elements.title.value.trim(),
        periodType: form.elements.periodType.value,
        targetHours: Number(form.elements.targetHours.value),
        syncWithAttendance: form.elements.syncWithAttendance.checked,
      });
      showToast('Study goal created.', 'success');
      form.reset();
      await loadGoals();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('goals-list-container')?.addEventListener('click', async (e) => {
    const addBtn = e.target.closest('[data-log-hour]');
    if (addBtn) {
      const nextManual = Number(addBtn.dataset.currentManual || 0) + 1;
      try {
        await apiClient.patch(`/goals/${addBtn.dataset.logHour}`, { manualLoggedHours: nextManual });
        showToast('Logged +1 manual study hour.', 'success');
        await loadGoals();
      } catch (err) {
        showToast(err.message, 'danger');
      }
      return;
    }

    const delBtn = e.target.closest('[data-delete-goal]');
    if (delBtn) {
      const confirmed = await openConfirmModal({
        title: 'Delete Study Goal',
        message: 'Remove this study goal?',
        danger: true,
      });
      if (!confirmed) return;
      try {
        await apiClient.delete(`/goals/${delBtn.dataset.deleteGoal}`);
        showToast('Goal deleted.', 'success');
        await loadGoals();
      } catch (err) {
        showToast(err.message, 'danger');
      }
    }
  });
});

