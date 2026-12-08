import { apiClient } from '../api.js';
import { escapeHtml, renderEmptyState, setButtonLoading, showToast } from '../ui.js';

let cachedSeats = [];

function toggleModal(id, open) {
  document.getElementById(id)?.classList.toggle('open', open);
}

async function loadDropdowns() {
  const [roomsRes, stuRes] = await Promise.all([
    apiClient.get('/rooms?activeOnly=true'),
    apiClient.get('/users/students?status=active&limit=100'),
  ]);

  const rooms = roomsRes.data || [];
  const students = stuRes.data || [];

  const roomOptions = [
    '<option value="">All Rooms</option>',
    ...rooms.map((r) => `<option value="${escapeHtml(r._id)}">${escapeHtml(r.name)} (${escapeHtml(r.code)})</option>`),
  ].join('');
  document.getElementById('seat-room-filter').innerHTML = roomOptions;

  const bulkRoomSelect = document.getElementById('bulk-seat-room');
  if (bulkRoomSelect) {
    bulkRoomSelect.innerHTML = [
      '<option value="">Select room</option>',
      ...rooms.map((r) => `<option value="${escapeHtml(r._id)}">${escapeHtml(r.name)} (Cap: ${r.capacity})</option>`),
    ].join('');
  }

  const assignStuSelect = document.getElementById('seat-assign-student');
  if (assignStuSelect) {
    assignStuSelect.innerHTML = [
      '<option value="">Select active student</option>',
      ...students.map(
        (s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.fullName)} (${escapeHtml(s.studentCode || s.email)})</option>`
      ),
    ].join('');
  }
}

async function loadSeats() {
  const roomId = document.getElementById('seat-room-filter')?.value || '';
  const query = roomId ? `?roomId=${encodeURIComponent(roomId)}` : '';
  const res = await apiClient.get(`/seats${query}`);
  const { seats, summary } = res.data;
  cachedSeats = seats || [];

  document.getElementById('seat-kpi-total').textContent = summary.total;
  document.getElementById('seat-kpi-available').textContent = summary.available;
  document.getElementById('seat-kpi-occupied').textContent = summary.occupied + summary.reserved;
  document.getElementById('seat-kpi-maintenance').textContent = summary.maintenance;

  const gridContainer = document.getElementById('visual-seat-grid');
  if (!gridContainer) return;

  if (cachedSeats.length === 0) {
    gridContainer.innerHTML = renderEmptyState({
      icon: 'armchair',
      title: 'No seats added yet',
      description: 'Use Add / Generate Seats to populate your room floor layout.',
    });
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  gridContainer.innerHTML = `
    <div class="seat-grid-preview" style="grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 0.75rem;">
      ${cachedSeats
        .map((s) => {
          const statusClass = `seat-${s.status}`;
          const occupant = s.assignedStudentId?.fullName
            ? s.assignedStudentId.fullName.split(' ')[0]
            : s.status;
          return `
            <button
              type="button"
              class="seat-tile ${statusClass}"
              data-seat-id="${escapeHtml(s._id)}"
              style="aspect-ratio: auto; padding: 0.65rem 0.4rem; display: flex; flex-direction: column; gap: 0.2rem; cursor: pointer;"
              title="${escapeHtml(s.roomId?.name || '')} · ${escapeHtml(s.status)}"
            >
              <strong style="font-size: 0.86rem;">${escapeHtml(s.seatNumber)}</strong>
              <span style="font-size: 0.7rem; opacity: 0.9; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                ${escapeHtml(occupant)}
              </span>
            </button>
          `;
        })
        .join('')}
    </div>
  `;
}

document.addEventListener('attendify:auth-ready', () => {
  loadDropdowns().catch(() => {});
  loadSeats().catch((err) => showToast(err.message, 'danger'));

  document.getElementById('seat-room-filter')?.addEventListener('change', () => {
    loadSeats().catch((err) => showToast(err.message, 'danger'));
  });

  document.getElementById('open-bulk-seats-btn')?.addEventListener('click', () => {
    toggleModal('bulk-seats-modal', true);
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => toggleModal(btn.dataset.closeModal, false));
  });

  document.getElementById('bulk-seats-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Generating...');
    try {
      const res = await apiClient.post('/seats/bulk', {
        roomId: form.elements.roomId.value,
        prefix: form.elements.prefix.value.trim(),
        startNumber: Number(form.elements.startNumber.value || 1),
        count: Number(form.elements.count.value),
      });
      showToast(res.message, 'success');
      form.reset();
      toggleModal('bulk-seats-modal', false);
      await loadSeats();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('visual-seat-grid')?.addEventListener('click', (e) => {
    const tile = e.target.closest('[data-seat-id]');
    if (!tile) return;
    const seat = cachedSeats.find((s) => s._id === tile.dataset.seatId);
    if (!seat) return;

    const modalTitle = document.getElementById('seat-manage-title');
    const modalSub = document.getElementById('seat-manage-subtitle');
    const assignForm = document.getElementById('seat-assign-form');
    const statusForm = document.getElementById('seat-status-form');
    const unassignBtn = document.getElementById('seat-unassign-btn');

    if (modalTitle) modalTitle.textContent = `Seat ${seat.seatNumber} · ${seat.roomId?.name || ''}`;
    if (modalSub) {
      modalSub.textContent = seat.assignedStudentId
        ? `Assigned to ${seat.assignedStudentId.fullName} (${seat.assignedStudentId.studentCode || ''})`
        : `Currently ${seat.status}`;
    }

    if (assignForm) {
      assignForm.elements.seatId.value = seat._id;
      assignForm.elements.studentId.value = seat.assignedStudentId?._id || '';
    }
    if (statusForm) {
      statusForm.elements.seatId.value = seat._id;
      statusForm.elements.status.value = seat.status;
    }
    if (unassignBtn) {
      unassignBtn.dataset.seatId = seat._id;
      unassignBtn.classList.toggle('hidden', !seat.assignedStudentId);
    }

    toggleModal('manage-seat-modal', true);
  });

  document.getElementById('seat-assign-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.elements.studentId.value) {
      showToast('Select a student to assign.', 'warning');
      return;
    }
    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Assigning...');
    try {
      const res = await apiClient.post(`/seats/${form.elements.seatId.value}/assign`, {
        studentId: form.elements.studentId.value,
        status: form.elements.status.value,
      });
      showToast(res.message, 'success');
      toggleModal('manage-seat-modal', false);
      await loadSeats();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('seat-unassign-btn')?.addEventListener('click', async (e) => {
    const seatId = e.currentTarget.dataset.seatId;
    try {
      const res = await apiClient.post(`/seats/${seatId}/unassign`, {});
      showToast(res.message, 'success');
      toggleModal('manage-seat-modal', false);
      await loadSeats();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  document.getElementById('seat-status-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    try {
      const res = await apiClient.patch(`/seats/${form.elements.seatId.value}/status`, {
        status: form.elements.status.value,
      });
      showToast(res.message, 'success');
      toggleModal('manage-seat-modal', false);
      await loadSeats();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });
});

