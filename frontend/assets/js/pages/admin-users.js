import { apiClient } from '../api.js';
import { escapeHtml, openConfirmModal, renderEmptyState, setButtonLoading, showToast } from '../ui.js';
import { validateForm, validators } from '../validation.js';

let currentStatusFilter = '';
let currentSearch = '';

function toggleModal(id, open) {
  document.getElementById(id)?.classList.toggle('open', open);
}

async function fetchStudents() {
  const params = new URLSearchParams({ limit: '50' });
  if (currentStatusFilter) params.set('status', currentStatusFilter);
  if (currentSearch) params.set('q', currentSearch);

  const res = await apiClient.get(`/users/students?${params.toString()}`);
  renderStudents(res.data || []);
}

function renderStudents(students) {
  const container = document.getElementById('students-table-container');
  if (!container) return;

  if (students.length === 0) {
    container.innerHTML = renderEmptyState({
      icon: 'users',
      title: 'No matching students',
      description: 'Try adjusting your filters or add a new student to your library branch.',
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
            <th>Contact</th>
            <th>Code</th>
            <th>Registered</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${students
            .map(
              (s) => `
            <tr>
              <td>
                <strong>${escapeHtml(s.fullName)}</strong>
                <div class="text-secondary" style="font-size: 0.78rem;">${escapeHtml(s.address || 'No address')}</div>
              </td>
              <td>
                <div>${escapeHtml(s.email)}</div>
                <div class="text-secondary" style="font-size: 0.78rem;">${escapeHtml(s.phone)}</div>
              </td>
              <td><span class="badge">${escapeHtml(s.studentCode || '—')}</span></td>
              <td class="text-secondary">${new Date(s.createdAt).toLocaleDateString()}</td>
              <td>
                <span class="badge ${s.status === 'active' ? 'badge-success' : s.status === 'pending' ? 'badge-warning' : 'badge-danger'}">
                  ${escapeHtml(s.status)}
                </span>
              </td>
              <td>
                <div class="flex gap-1" style="flex-wrap: wrap;">
                  ${
                    s.status === 'pending'
                      ? `<button type="button" class="btn btn-primary btn-sm" data-approve-student="${escapeHtml(s.id)}">Approve</button>`
                      : ''
                  }
                  <button type="button" class="btn btn-secondary btn-sm" data-view-student="${escapeHtml(s.id)}">Profile</button>
                  <button type="button" class="btn btn-outline btn-sm" data-edit-student="${escapeHtml(s.id)}" data-name="${escapeHtml(s.fullName)}" data-phone="${escapeHtml(s.phone)}" data-address="${escapeHtml(s.address || '')}" data-status="${escapeHtml(s.status)}">Edit</button>
                  <button type="button" class="btn btn-danger btn-sm" data-delete-student="${escapeHtml(s.id)}">Delete</button>
                </div>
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
  fetchStudents().catch((err) => showToast(err.message, 'danger'));

  document.getElementById('student-status-filter')?.addEventListener('change', (e) => {
    currentStatusFilter = e.target.value;
    fetchStudents().catch((err) => showToast(err.message, 'danger'));
  });

  document.getElementById('student-search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    currentSearch = document.getElementById('student-search-input')?.value.trim() || '';
    fetchStudents().catch((err) => showToast(err.message, 'danger'));
  });

  document.getElementById('open-add-student-btn')?.addEventListener('click', () => toggleModal('add-student-modal', true));
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => toggleModal(btn.dataset.closeModal, false));
  });

  document.getElementById('add-student-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const valid = validateForm(form, {
      fullName: [(v) => validators.required(v, 'Full name')],
      email: [validators.email],
      phone: [validators.phone],
      password: [validators.password],
    });
    if (!valid) return;

    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Adding...');
    try {
      await apiClient.post('/users/students', {
        fullName: form.elements.fullName.value.trim(),
        email: form.elements.email.value.trim(),
        phone: form.elements.phone.value.trim(),
        address: form.elements.address.value.trim(),
        password: form.elements.password.value,
        status: form.elements.status.value,
      });
      showToast('Student added successfully.', 'success');
      form.reset();
      toggleModal('add-student-modal', false);
      await fetchStudents();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('edit-student-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const id = form.elements.studentId.value;
    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Saving...');
    try {
      await apiClient.patch(`/users/students/${id}`, {
        fullName: form.elements.fullName.value.trim(),
        phone: form.elements.phone.value.trim(),
        address: form.elements.address.value.trim(),
        status: form.elements.status.value,
      });
      showToast('Student updated.', 'success');
      toggleModal('edit-student-modal', false);
      await fetchStudents();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('students-table-container')?.addEventListener('click', async (event) => {
    const viewBtn = event.target.closest('[data-view-student]');
    if (viewBtn) {
      try {
        const res = await apiClient.get(`/users/students/${viewBtn.dataset.viewStudent}`);
        const s = res.data;
        const body = document.getElementById('view-student-profile-body');
        if (body) {
          body.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:0.5rem;">
              <div><span class="text-secondary">Full Name:</span> <strong>${escapeHtml(s.fullName)}</strong></div>
              <div><span class="text-secondary">Student Code:</span> <span class="badge">${escapeHtml(s.studentCode || '—')}</span></div>
              <div><span class="text-secondary">Email:</span> ${escapeHtml(s.email)}</div>
              <div><span class="text-secondary">Phone:</span> ${escapeHtml(s.phone)}</div>
              <div><span class="text-secondary">Address:</span> ${escapeHtml(s.address || '—')}</div>
              <div><span class="text-secondary">Status:</span> <span class="badge">${escapeHtml(s.status)}</span></div>
              <div><span class="text-secondary">Registered:</span> ${new Date(s.createdAt).toLocaleString()}</div>
            </div>
          `;
        }
        toggleModal('view-student-modal', true);
      } catch (err) {
        showToast(err.message, 'danger');
      }
      return;
    }

    const approveBtn = event.target.closest('[data-approve-student]');
    if (approveBtn) {
      try {
        await apiClient.post(`/users/students/${approveBtn.dataset.approveStudent}/approve`, {});
        showToast('Student approved and activated.', 'success');
        await fetchStudents();
      } catch (err) {
        showToast(err.message, 'danger');
      }
      return;
    }

    const editBtn = event.target.closest('[data-edit-student]');
    if (editBtn) {
      const form = document.getElementById('edit-student-form');
      if (form) {
        form.elements.studentId.value = editBtn.dataset.editStudent;
        form.elements.fullName.value = editBtn.dataset.name;
        form.elements.phone.value = editBtn.dataset.phone;
        form.elements.address.value = editBtn.dataset.address;
        form.elements.status.value = editBtn.dataset.status;
        toggleModal('edit-student-modal', true);
      }
      return;
    }

    const deleteBtn = event.target.closest('[data-delete-student]');
    if (deleteBtn) {
      const confirmed = await openConfirmModal({
        title: 'Delete Student',
        message: 'Permanently remove this student account from your library?',
        confirmText: 'Delete',
        danger: true,
      });
      if (!confirmed) return;
      try {
        await apiClient.delete(`/users/students/${deleteBtn.dataset.deleteStudent}`);
        showToast('Student deleted.', 'success');
        await fetchStudents();
      } catch (err) {
        showToast(err.message, 'danger');
      }
    }
  });
});

