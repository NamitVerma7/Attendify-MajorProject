import { apiClient } from '../api.js';
import { authStore } from '../auth.js';
import { escapeHtml, renderEmptyState, setButtonLoading, showToast } from '../ui.js';
import { validateForm, validators } from '../validation.js';

function toggleModal(id, open) {
  document.getElementById(id)?.classList.toggle('open', open);
}

async function loadRoomFilter() {
  const res = await apiClient.get('/rooms');
  const select = document.getElementById('att-room-filter');
  if (!select) return;
  select.innerHTML = [
    '<option value="">All Rooms</option>',
    ...(res.data || []).map((r) => `<option value="${escapeHtml(r._id)}">${escapeHtml(r.name)}</option>`),
  ].join('');
}

async function loadAttendanceLogs() {
  const params = new URLSearchParams({ limit: '50' });
  const dateVal = document.getElementById('att-date-filter')?.value;
  const roomVal = document.getElementById('att-room-filter')?.value;
  const statusVal = document.getElementById('att-status-filter')?.value;

  if (dateVal) params.set('dateKey', dateVal);
  if (roomVal) params.set('roomId', roomVal);
  if (statusVal) params.set('status', statusVal);

  const res = await apiClient.get(`/attendance?${params.toString()}`);
  const { records, stats } = res.data;

  document.getElementById('att-checked-in-now').textContent = stats.checkedInNow;
  document.getElementById('att-today-total').textContent = stats.todayTotal;

  const container = document.getElementById('attendance-table-container');
  if (!container) return;

  if (!records || records.length === 0) {
    container.innerHTML = renderEmptyState({
      icon: 'calendar-check',
      title: 'No attendance records found',
      description: 'Attendance sessions recorded via Static or Dynamic QR codes will appear here.',
    });
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Student</th>
            <th>Room</th>
            <th>QR Mode</th>
            <th>Check-In</th>
            <th>Check-Out</th>
            <th>Duration</th>
            <th>Status</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          ${records
            .map(
              (a) => `
            <tr>
              <td>
                <strong>${escapeHtml(a.studentId?.fullName || 'Student')}</strong>
                <div class="text-secondary" style="font-size: 0.78rem;">${escapeHtml(a.studentId?.studentCode || '')}</div>
              </td>
              <td>${escapeHtml(a.roomId?.name || '—')}</td>
              <td><span class="badge">${escapeHtml(a.qrType)}</span></td>
              <td>${new Date(a.checkInTime).toLocaleString()}</td>
              <td>${a.checkOutTime ? new Date(a.checkOutTime).toLocaleString() : '—'}</td>
              <td>${a.durationMinutes ? `${a.durationMinutes} min` : 'Active'}</td>
              <td>
                <span class="badge ${a.status === 'checked_in' ? 'badge-success' : ''}">
                  ${a.status === 'checked_in' ? 'Checked In' : 'Checked Out'}
                </span>
                ${a.correctedByAdmin ? '<div class="text-secondary" style="font-size: 0.72rem;">Admin corrected</div>' : ''}
              </td>
              <td>
                ${
                  a.status === 'checked_in'
                    ? `<button type="button" class="btn btn-outline btn-sm" data-correct-attendance="${escapeHtml(a._id)}">Check Out</button>`
                    : '<span class="text-muted" style="font-size: 0.8rem;">Closed</span>'
                }
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

document.addEventListener('attendify:auth-ready', () => {
  loadRoomFilter().catch(() => {});
  loadAttendanceLogs().catch((err) => showToast(err.message, 'danger'));

  ['att-date-filter', 'att-room-filter', 'att-status-filter'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => {
      loadAttendanceLogs().catch((err) => showToast(err.message, 'danger'));
    });
  });

  document.getElementById('att-refresh-btn')?.addEventListener('click', () => {
    loadAttendanceLogs().catch((err) => showToast(err.message, 'danger'));
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => toggleModal(btn.dataset.closeModal, false));
  });

  document.getElementById('attendance-table-container')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-correct-attendance]');
    if (!btn) return;
    const form = document.getElementById('correct-checkout-form');
    if (form) {
      form.elements.attendanceId.value = btn.dataset.correctAttendance;
      toggleModal('correct-checkout-modal', true);
    }
  });

  document.getElementById('correct-checkout-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const valid = validateForm(form, {
      reason: [(v) => validators.required(v, 'Correction reason')],
    });
    if (!valid) return;

    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Saving...');
    try {
      await apiClient.patch(`/attendance/${form.elements.attendanceId.value}/correct-checkout`, {
        reason: form.elements.reason.value.trim(),
      });
      showToast('Check-out recorded and added to audit log.', 'success');
      form.reset();
      toggleModal('correct-checkout-modal', false);
      await loadAttendanceLogs();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  // Live Socket.IO attendance monitor refresh
  if (window.io) {
    const library = authStore.getLibrary();
    const socket = window.io();
    socket.on('attendance:updated', (payload) => {
      if (!library || payload?.libraryId === library.id) {
        loadAttendanceLogs().catch(() => {});
      }
    });
  }
});

