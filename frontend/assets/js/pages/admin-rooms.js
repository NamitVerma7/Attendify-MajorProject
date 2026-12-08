import { apiClient } from '../api.js';
import { escapeHtml, renderEmptyState, setButtonLoading, showToast } from '../ui.js';
import { validateForm, validators } from '../validation.js';

function toggleModal(id, open) {
  document.getElementById(id)?.classList.toggle('open', open);
}

async function loadRooms() {
  const res = await apiClient.get('/rooms');
  const rooms = res.data || [];
  const container = document.getElementById('rooms-table-container');
  if (!container) return;

  if (rooms.length === 0) {
    container.innerHTML = renderEmptyState({
      icon: 'door-open',
      title: 'No study rooms yet',
      description: 'Create your first study room or reading hall so you can generate QR codes.',
    });
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Room</th>
            <th>Code</th>
            <th>Floor</th>
            <th>Capacity</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${rooms
            .map(
              (r) => `
            <tr>
              <td>
                <strong>${escapeHtml(r.name)}</strong>
                <div class="text-secondary" style="font-size: 0.78rem;">${escapeHtml(r.description || 'Study zone')}</div>
              </td>
              <td><span class="badge">${escapeHtml(r.code)}</span></td>
              <td>${escapeHtml(r.floor)}</td>
              <td>${r.capacity} seats</td>
              <td>
                <span class="badge ${r.isActive ? 'badge-success' : 'badge-danger'}">
                  ${r.isActive ? 'Active' : 'Inactive'}
                </span>
              </td>
              <td>
                <button type="button" class="btn btn-outline btn-sm" data-toggle-room="${escapeHtml(r._id)}" data-next-active="${!r.isActive}">
                  ${r.isActive ? 'Deactivate' : 'Activate'}
                </button>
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
  loadRooms().catch((err) => showToast(err.message, 'danger'));

  document.getElementById('open-room-modal-btn')?.addEventListener('click', () => toggleModal('room-modal', true));
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => toggleModal(btn.dataset.closeModal, false));
  });

  document.getElementById('create-room-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const valid = validateForm(form, {
      name: [(v) => validators.required(v, 'Room name')],
      code: [(v) => validators.required(v, 'Room code')],
      capacity: [(v) => validators.required(v, 'Capacity')],
    });
    if (!valid) return;

    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Creating...');
    try {
      await apiClient.post('/rooms', {
        name: form.elements.name.value.trim(),
        code: form.elements.code.value.trim().toUpperCase(),
        floor: form.elements.floor.value.trim(),
        capacity: Number(form.elements.capacity.value),
        description: form.elements.description.value.trim(),
      });
      showToast('Study room created.', 'success');
      form.reset();
      toggleModal('room-modal', false);
      await loadRooms();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('rooms-table-container')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-toggle-room]');
    if (!btn) return;
    try {
      await apiClient.patch(`/rooms/${btn.dataset.toggleRoom}`, {
        isActive: btn.dataset.nextActive === 'true',
      });
      showToast('Room status updated.', 'success');
      await loadRooms();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });
});

