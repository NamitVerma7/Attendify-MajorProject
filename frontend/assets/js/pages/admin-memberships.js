import { apiClient } from '../api.js';
import { escapeHtml, renderEmptyState, setButtonLoading, showToast } from '../ui.js';
import { validateForm, validators } from '../validation.js';

function toggleModal(id, open) {
  document.getElementById(id)?.classList.toggle('open', open);
}

async function loadMembershipsData() {
  const [plansRes, memRes, stuRes] = await Promise.all([
    apiClient.get('/memberships/plans'),
    apiClient.get('/memberships'),
    apiClient.get('/users/students?status=active&limit=100'),
  ]);

  const plans = plansRes.data || [];
  const memberships = memRes.data || [];
  const students = stuRes.data || [];

  renderPlans(plans);
  renderMemberships(memberships);
  populateAssignSelects(students, plans);
}

function populateAssignSelects(students, plans) {
  const stuSelect = document.getElementById('assign-student-id');
  const planSelect = document.getElementById('assign-plan-id');

  if (stuSelect) {
    stuSelect.innerHTML = [
      '<option value="">Select active student</option>',
      ...students.map(
        (s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.fullName)} (${escapeHtml(s.studentCode || s.email)})</option>`
      ),
    ].join('');
  }

  if (planSelect) {
    planSelect.innerHTML = [
      '<option value="">Select membership plan</option>',
      ...plans
        .filter((p) => p.isActive)
        .map((p) => `<option value="${escapeHtml(p._id)}">${escapeHtml(p.name)} — ₹${p.price} (${p.durationDays}d)</option>`),
    ].join('');
  }
}

function renderPlans(plans) {
  const el = document.getElementById('plans-container');
  if (!el) return;

  if (plans.length === 0) {
    el.innerHTML = renderEmptyState({
      icon: 'id-card',
      title: 'No plans created yet',
      description: 'Create monthly, quarterly, or yearly membership plans.',
    });
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  el.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Plan</th>
            <th>Duration</th>
            <th>Price</th>
            <th>Timings</th>
          </tr>
        </thead>
        <tbody>
          ${plans
            .map(
              (p) => `
            <tr>
              <td><strong>${escapeHtml(p.name)}</strong></td>
              <td>${p.durationDays} days</td>
              <td>₹${p.price}</td>
              <td class="text-secondary">${escapeHtml(p.accessTimings)}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderMemberships(memberships) {
  const el = document.getElementById('memberships-container');
  if (!el) return;

  if (memberships.length === 0) {
    el.innerHTML = renderEmptyState({
      icon: 'users',
      title: 'No memberships assigned yet',
      description: 'Assign an active plan to a student so they can scan QR attendance.',
    });
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  el.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Student</th>
            <th>Plan</th>
            <th>Expiry</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${memberships
            .map(
              (m) => `
            <tr>
              <td>
                <strong>${escapeHtml(m.studentId?.fullName || 'Student')}</strong>
                <div class="text-secondary" style="font-size: 0.78rem;">${escapeHtml(m.studentId?.studentCode || '')}</div>
              </td>
              <td>${escapeHtml(m.planName)}</td>
              <td>${new Date(m.expiryDate).toLocaleDateString()}</td>
              <td>
                <span class="badge ${m.status === 'active' ? 'badge-success' : m.status === 'expired' ? 'badge-warning' : 'badge-danger'}">
                  ${escapeHtml(m.status)}
                </span>
              </td>
              <td>
                <button type="button" class="btn btn-outline btn-sm" data-toggle-membership="${escapeHtml(m._id)}" data-next-status="${m.status === 'active' ? 'suspended' : 'active'}">
                  ${m.status === 'active' ? 'Suspend' : 'Activate'}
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
  loadMembershipsData().catch((err) => showToast(err.message, 'danger'));

  document.getElementById('open-plan-modal-btn')?.addEventListener('click', () => toggleModal('plan-modal', true));
  document.getElementById('open-assign-modal-btn')?.addEventListener('click', () => toggleModal('assign-modal', true));
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => toggleModal(btn.dataset.closeModal, false));
  });

  document.getElementById('create-plan-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const valid = validateForm(form, {
      name: [(v) => validators.required(v, 'Plan name')],
      durationDays: [(v) => validators.required(v, 'Duration')],
      price: [(v) => validators.required(v, 'Price')],
    });
    if (!valid) return;

    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Creating...');
    try {
      await apiClient.post('/memberships/plans', {
        name: form.elements.name.value.trim(),
        durationType: form.elements.durationType.value,
        durationDays: Number(form.elements.durationDays.value),
        price: Number(form.elements.price.value),
        accessTimings: form.elements.accessTimings.value.trim(),
      });
      showToast('Membership plan created.', 'success');
      form.reset();
      toggleModal('plan-modal', false);
      await loadMembershipsData();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('assign-membership-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const valid = validateForm(form, {
      studentId: [(v) => validators.required(v, 'Student')],
      planId: [(v) => validators.required(v, 'Plan')],
    });
    if (!valid) return;

    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Assigning...');
    try {
      await apiClient.post('/memberships/assign', {
        studentId: form.elements.studentId.value,
        planId: form.elements.planId.value,
        amountPaid: Number(form.elements.amountPaid.value || 0),
        paymentMethod: form.elements.paymentMethod?.value || 'cash',
      });
      showToast('Membership assigned to student.', 'success');
      form.reset();
      toggleModal('assign-modal', false);
      await loadMembershipsData();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('memberships-container')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-toggle-membership]');
    if (!btn) return;
    try {
      await apiClient.patch(`/memberships/${btn.dataset.toggleMembership}/status`, {
        status: btn.dataset.nextStatus,
      });
      showToast('Membership status updated.', 'success');
      await loadMembershipsData();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });
});

