import { apiClient } from '../api.js';
import { escapeHtml, openConfirmModal, setButtonLoading, showToast } from '../ui.js';
import { validateForm, validators } from '../validation.js';

let cachedLibraries = [];

function toggleModal(id, open) {
  document.getElementById(id)?.classList.toggle('open', open);
}

async function loadOverview() {
  const [overviewRes, libsRes, adminsRes] = await Promise.all([
    apiClient.get('/libraries/platform/overview'),
    apiClient.get('/libraries'),
    apiClient.get('/users/admins'),
  ]);

  const stats = overviewRes.data.stats;
  document.getElementById('stat-total-libraries').textContent = stats.totalLibraries;
  document.getElementById('stat-active-libraries').textContent = stats.activeLibraries;
  document.getElementById('stat-total-admins').textContent = stats.totalAdmins;
  document.getElementById('stat-total-students').textContent = stats.totalStudents;

  cachedLibraries = libsRes.data || [];
  renderLibrariesTable(cachedLibraries);
  renderLibraryOptions(cachedLibraries);
  renderAdminsTable(adminsRes.data || []);
  renderAuditTable(overviewRes.data.recentLogs || []);
}

function renderLibraryOptions(libraries) {
  const select = document.getElementById('adm-library');
  if (!select) return;
  select.innerHTML = [
    '<option value="">Select library branch</option>',
    ...libraries.map((lib) => `<option value="${escapeHtml(lib._id)}">${escapeHtml(lib.name)} (${escapeHtml(lib.code)})</option>`),
  ].join('');
}

function renderLibrariesTable(libraries) {
  const tbody = document.getElementById('libraries-table-body');
  if (!tbody) return;
  if (libraries.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" class="text-secondary">No libraries created yet.</td></tr>';
    return;
  }

  tbody.innerHTML = libraries
    .map(
      (lib) => `
      <tr>
        <td>
          <strong>${escapeHtml(lib.name)}</strong>
          <div class="text-secondary" style="font-size: 0.78rem;">${escapeHtml(lib.city || lib.address)}</div>
        </td>
        <td><span class="badge">${escapeHtml(lib.code)}</span></td>
        <td>
          <span class="badge ${lib.isActive ? 'badge-success' : 'badge-danger'}">
            ${lib.isActive ? 'Active' : 'Inactive'}
          </span>
        </td>
        <td>
          <button type="button" class="btn btn-outline btn-sm" data-toggle-library="${escapeHtml(lib._id)}" data-next-active="${!lib.isActive}">
            ${lib.isActive ? 'Deactivate' : 'Activate'}
          </button>
        </td>
      </tr>
    `
    )
    .join('');
}

function renderAdminsTable(admins) {
  const tbody = document.getElementById('admins-table-body');
  if (!tbody) return;
  if (admins.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" class="text-secondary">No library admins created yet.</td></tr>';
    return;
  }

  tbody.innerHTML = admins
    .map(
      (adm) => `
      <tr>
        <td>
          <strong>${escapeHtml(adm.fullName)}</strong>
          <div class="text-secondary" style="font-size: 0.78rem;">${escapeHtml(adm.email)}</div>
        </td>
        <td>${escapeHtml(adm.libraryId?.name || '—')}</td>
        <td>
          <span class="badge ${adm.status === 'active' ? 'badge-success' : 'badge-danger'}">
            ${escapeHtml(adm.status)}
          </span>
        </td>
        <td>
          <button type="button" class="btn btn-outline btn-sm" data-toggle-admin="${escapeHtml(adm.id)}" data-next-status="${adm.status === 'active' ? 'suspended' : 'active'}">
            ${adm.status === 'active' ? 'Suspend' : 'Activate'}
          </button>
        </td>
      </tr>
    `
    )
    .join('');
}

function renderAuditTable(logs) {
  const tbody = document.getElementById('audit-table-body');
  if (!tbody) return;
  if (logs.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" class="text-secondary">No audit entries yet.</td></tr>';
    return;
  }

  tbody.innerHTML = logs
    .map(
      (log) => `
      <tr>
        <td><span class="badge">${escapeHtml(log.action)}</span></td>
        <td>${escapeHtml(log.actorId?.fullName || log.actorRole)}</td>
        <td>${escapeHtml(log.targetType)}</td>
        <td class="text-secondary">${escapeHtml(new Date(log.createdAt).toLocaleString())}</td>
      </tr>
    `
    )
    .join('');
}

document.addEventListener('attendify:auth-ready', () => {
  loadOverview().catch((err) => showToast(err.message, 'danger'));

  document.getElementById('open-library-modal-btn')?.addEventListener('click', () => toggleModal('library-modal', true));
  document.getElementById('open-admin-modal-btn')?.addEventListener('click', () => toggleModal('admin-modal', true));

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => toggleModal(btn.dataset.closeModal, false));
  });

  document.getElementById('create-library-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const valid = validateForm(form, {
      name: [(v) => validators.required(v, 'Library name')],
      code: [(v) => validators.required(v, 'Code')],
      address: [(v) => validators.required(v, 'Address')],
    });
    if (!valid) return;

    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Creating...');
    try {
      await apiClient.post('/libraries', {
        name: form.elements.name.value.trim(),
        code: form.elements.code.value.trim().toUpperCase(),
        city: form.elements.city.value.trim(),
        address: form.elements.address.value.trim(),
        settings: { autoApproveStudents: form.elements.autoApproveStudents.checked },
      });
      showToast('Library branch created.', 'success');
      form.reset();
      toggleModal('library-modal', false);
      await loadOverview();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('create-admin-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const valid = validateForm(form, {
      libraryId: [(v) => validators.required(v, 'Library')],
      fullName: [(v) => validators.required(v, 'Full name')],
      email: [validators.email],
      phone: [validators.phone],
      password: [validators.password],
    });
    if (!valid) return;

    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Creating...');
    try {
      await apiClient.post('/users/admins', {
        libraryId: form.elements.libraryId.value,
        fullName: form.elements.fullName.value.trim(),
        email: form.elements.email.value.trim(),
        phone: form.elements.phone.value.trim(),
        password: form.elements.password.value,
      });
      showToast('Library Administrator created.', 'success');
      form.reset();
      toggleModal('admin-modal', false);
      await loadOverview();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('libraries-table-body')?.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-toggle-library]');
    if (!btn) return;
    const nextActive = btn.dataset.nextActive === 'true';
    const confirmed = await openConfirmModal({
      title: nextActive ? 'Activate Library' : 'Deactivate Library',
      message: `Are you sure you want to ${nextActive ? 'activate' : 'deactivate'} this library branch?`,
      danger: !nextActive,
    });
    if (!confirmed) return;

    try {
      await apiClient.patch(`/libraries/${btn.dataset.toggleLibrary}/status`, { isActive: nextActive });
      showToast('Library status updated.', 'success');
      await loadOverview();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  document.getElementById('admins-table-body')?.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-toggle-admin]');
    if (!btn) return;
    const nextStatus = btn.dataset.nextStatus;
    try {
      await apiClient.patch(`/users/admins/${btn.dataset.toggleAdmin}/status`, { status: nextStatus });
      showToast(`Administrator marked as ${nextStatus}.`, 'success');
      await loadOverview();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });
});

