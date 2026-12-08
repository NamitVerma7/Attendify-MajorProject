import { apiClient } from '../api.js';
import { escapeHtml, renderEmptyState, setButtonLoading, showToast } from '../ui.js';
import { validateForm, validators } from '../validation.js';

async function loadStudentsAndHistory() {
  const [stuRes, annRes] = await Promise.all([
    apiClient.get('/users/students?status=active&limit=100'),
    apiClient.get('/notifications/announcements'),
  ]);

  const students = stuRes.data || [];
  const select = document.getElementById('notif-recipients-select');
  if (select) {
    select.innerHTML = students
      .map(
        (s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.fullName)} (${escapeHtml(s.studentCode || s.email)})</option>`
      )
      .join('');
  }

  const historyEl = document.getElementById('announcements-history-container');
  const announcements = annRes.data || [];
  if (historyEl) {
    if (announcements.length === 0) {
      historyEl.innerHTML = renderEmptyState({
        icon: 'bell',
        title: 'No announcements sent yet',
        description: 'Sent messages and library-wide announcements will appear here.',
      });
    } else {
      historyEl.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Scope</th>
                <th>Recipients</th>
                <th>Sent At</th>
              </tr>
            </thead>
            <tbody>
              ${announcements
                .map(
                  (a) => `
                <tr>
                  <td>
                    <strong>${escapeHtml(a.title)}</strong>
                    <div class="text-secondary" style="font-size: 0.8rem;">${escapeHtml(a.message)}</div>
                  </td>
                  <td><span class="badge">${escapeHtml(a.targetScope.replace('_', ' '))}</span></td>
                  <td>${a.sentCount}</td>
                  <td class="text-secondary">${new Date(a.createdAt).toLocaleString()}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;
    }
    if (window.lucide) window.lucide.createIcons();
  }
}

document.addEventListener('attendify:auth-ready', () => {
  loadStudentsAndHistory().catch((err) => showToast(err.message, 'danger'));

  const scopeSelect = document.getElementById('notif-scope-select');
  const recipientsGroup = document.getElementById('notif-recipients-group');

  scopeSelect?.addEventListener('change', () => {
    recipientsGroup?.classList.toggle('hidden', scopeSelect.value === 'all_students');
  });

  document.getElementById('send-announcement-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const valid = validateForm(form, {
      title: [(v) => validators.required(v, 'Title')],
      message: [(v) => validators.required(v, 'Message')],
    });
    if (!valid) return;

    const targetScope = form.elements.targetScope.value;
    const selectedIds = Array.from(document.getElementById('notif-recipients-select')?.selectedOptions || []).map(
      (opt) => opt.value
    );

    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Sending...');
    try {
      const res = await apiClient.post('/notifications/send', {
        title: form.elements.title.value.trim(),
        message: form.elements.message.value.trim(),
        targetScope,
        recipientIds: targetScope === 'all_students' ? [] : selectedIds,
      });
      showToast(res.message, 'success');
      form.reset();
      recipientsGroup?.classList.add('hidden');
      await loadStudentsAndHistory();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });
});

