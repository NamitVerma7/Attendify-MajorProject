import { apiClient } from '../api.js';
import { CHART_PALETTE, createGreenChart } from '../charts.js';
import { escapeHtml, renderEmptyState, setButtonLoading, showToast } from '../ui.js';

const chartInstances = {};
const formatInr = (val) => `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

let activityState = {
  records: [],
  page: 1,
  limit: 8,
  search: '',
  status: '',
  sortField: 'checkInTime',
  sortDir: 'desc',
};

function destroyChart(key) {
  if (chartInstances[key]) {
    chartInstances[key].destroy();
    delete chartInstances[key];
  }
}

function renderBarOrLine(key, canvasId, type, label, series, color = CHART_PALETTE.primary) {
  destroyChart(key);
  const canvas = document.getElementById(canvasId);
  if (!canvas || !window.Chart) return;
  chartInstances[key] = createGreenChart(canvas, {
    type,
    data: {
      labels: series.map((item) => item.label),
      datasets: [
        {
          label,
          data: series.map((item) => item.value),
          backgroundColor: type === 'line' ? 'rgba(82, 115, 77, 0.14)' : color,
          borderColor: color,
          borderWidth: 2,
          borderRadius: 6,
          fill: type === 'line',
          tension: 0.32,
        },
      ],
    },
  });
}

function renderActivityTable() {
  const container = document.getElementById('dash-activity-table-container');
  const pagEl = document.getElementById('dash-activity-pagination');
  if (!container) return;

  const q = activityState.search.toLowerCase();
  let filtered = activityState.records.filter((r) => {
    const matchesStatus = !activityState.status || r.status === activityState.status;
    const name = (r.studentId?.fullName || '').toLowerCase();
    const code = (r.studentId?.studentCode || '').toLowerCase();
    const matchesQ = !q || name.includes(q) || code.includes(q);
    return matchesStatus && matchesQ;
  });

  filtered.sort((a, b) => {
    const dir = activityState.sortDir === 'asc' ? 1 : -1;
    if (activityState.sortField === 'name') {
      return (a.studentId?.fullName || '').localeCompare(b.studentId?.fullName || '') * dir;
    }
    if (activityState.sortField === 'duration') {
      return ((a.durationMinutes || 0) - (b.durationMinutes || 0)) * dir;
    }
    return (new Date(a.checkInTime).getTime() - new Date(b.checkInTime).getTime()) * dir;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / activityState.limit));
  if (activityState.page > totalPages) activityState.page = totalPages;
  const startIdx = (activityState.page - 1) * activityState.limit;
  const pageItems = filtered.slice(startIdx, startIdx + activityState.limit);

  if (pageItems.length === 0) {
    container.innerHTML = renderEmptyState({
      icon: 'activity',
      title: 'No matching student activity',
      description: 'Check-in and check-out logs will appear here once students scan room QR codes.',
    });
    if (pagEl) pagEl.innerHTML = '';
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th class="sortable" data-sort="name">Student Name</th>
            <th>Student ID</th>
            <th class="sortable" data-sort="checkInTime">Check-In Time</th>
            <th>Check-Out Time</th>
            <th class="sortable" data-sort="duration">Duration</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${pageItems
            .map(
              (a) => `
            <tr>
              <td><strong>${escapeHtml(a.studentId?.fullName || 'Student')}</strong></td>
              <td><span class="badge">${escapeHtml(a.studentId?.studentCode || '—')}</span></td>
              <td>${new Date(a.checkInTime).toLocaleString()}</td>
              <td>${a.checkOutTime ? new Date(a.checkOutTime).toLocaleString() : '—'}</td>
              <td>${a.durationMinutes ? `${a.durationMinutes} min` : 'Active'}</td>
              <td>
                <span class="badge ${a.status === 'checked_in' ? 'badge-success' : ''}">
                  ${a.status === 'checked_in' ? 'Inside' : 'Checked Out'}
                </span>
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  if (pagEl) {
    pagEl.innerHTML = `
      <span>Showing ${startIdx + 1}–${Math.min(startIdx + activityState.limit, total)} of ${total} records</span>
      <div class="flex gap-1">
        <button type="button" class="btn btn-outline btn-sm" id="dash-prev-page" ${activityState.page <= 1 ? 'disabled' : ''}>Previous</button>
        <button type="button" class="btn btn-outline btn-sm" id="dash-next-page" ${activityState.page >= totalPages ? 'disabled' : ''}>Next</button>
      </div>
    `;

    document.getElementById('dash-prev-page')?.addEventListener('click', () => {
      if (activityState.page > 1) {
        activityState.page -= 1;
        renderActivityTable();
      }
    });
    document.getElementById('dash-next-page')?.addEventListener('click', () => {
      if (activityState.page < totalPages) {
        activityState.page += 1;
        renderActivityTable();
      }
    });
  }

  container.querySelectorAll('th[data-sort]').forEach((th) => {
    th.addEventListener('click', () => {
      const field = th.dataset.sort;
      if (activityState.sortField === field) {
        activityState.sortDir = activityState.sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        activityState.sortField = field;
        activityState.sortDir = 'desc';
      }
      renderActivityTable();
    });
  });
}

async function loadAnalytics() {
  const range = document.getElementById('dash-range-filter')?.value || 'this_month';
  const start = document.getElementById('dash-custom-start')?.value || '';
  const end = document.getElementById('dash-custom-end')?.value || '';

  const params = new URLSearchParams({ range });
  if (range === 'custom' && start && end) {
    params.set('startDate', start);
    params.set('endDate', end);
  }

  const [analyticsRes, attendanceRes] = await Promise.all([
    apiClient.get(`/reports/analytics?${params.toString()}`),
    apiClient.get('/attendance?limit=50'),
  ]);

  const { kpis, charts, recentActivity } = analyticsRes.data;

  document.getElementById('kpi-total-students').textContent = kpis.totalStudents;
  document.getElementById('kpi-active-students').textContent = kpis.activeStudents;
  document.getElementById('kpi-today-attendance').textContent = kpis.todayAttendance;
  document.getElementById('kpi-checked-in-now').textContent = kpis.checkedInNow;
  document.getElementById('kpi-pending-fees').textContent = formatInr(kpis.pendingFees);
  document.getElementById('kpi-monthly-revenue').textContent = formatInr(kpis.monthlyRevenue);

  const activeRate = kpis.totalStudents > 0 ? Math.round((kpis.activeStudents / kpis.totalStudents) * 100) : 0;
  document.getElementById('trend-active-rate').textContent = `${activeRate}% of total`;
  document.getElementById('trend-expired-memberships').textContent = `${kpis.expiredMemberships} expired plan(s)`;

  renderBarOrLine('dailyAtt', 'chart-daily-attendance', 'line', 'Daily Check-Ins', charts.dailyAttendanceSeries, CHART_PALETTE.forest);
  renderBarOrLine('monthlyRev', 'chart-monthly-revenue', 'bar', 'Revenue (₹)', charts.monthlyRevenueSeries, CHART_PALETTE.primary);
  renderBarOrLine('peakHours', 'chart-peak-hours', 'bar', 'Check-Ins by Hour', charts.peakHoursSeries, CHART_PALETTE.sage);

  destroyChart('paidPending');
  const pvpCanvas = document.getElementById('chart-paid-pending');
  if (pvpCanvas && window.Chart) {
    chartInstances.paidPending = new window.Chart(pvpCanvas.getContext('2d'), {
      type: 'doughnut',
      data: {
        labels: ['Collected', 'Pending', 'Overdue'],
        datasets: [
          {
            data: [charts.paidVsPending.paid, charts.paidVsPending.pending, charts.paidVsPending.overdue],
            backgroundColor: [CHART_PALETTE.success, CHART_PALETTE.warning, CHART_PALETTE.danger],
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { color: CHART_PALETTE.text } },
        },
      },
    });
  }

  activityState.records = attendanceRes.data?.records || [];
  renderActivityTable();

  const regEl = document.getElementById('recent-registrations-container');
  if (regEl) {
    const items = recentActivity.recentRegistrations || [];
    regEl.innerHTML = items.length
      ? items
          .map(
            (s) => `
          <div class="flex items-center justify-between" style="padding: 0.55rem 0; border-bottom: 1px solid var(--border-color); font-size: 0.85rem;">
            <div>
              <strong>${escapeHtml(s.fullName)}</strong>
              <span class="text-secondary"> · ${escapeHtml(s.studentCode || s.email)}</span>
            </div>
            <span class="badge ${s.status === 'active' ? 'badge-success' : 'badge-warning'}">${escapeHtml(s.status)}</span>
          </div>
        `
          )
          .join('')
      : renderEmptyState({ icon: 'users', title: 'No registrations yet' });
  }

  const payEl = document.getElementById('recent-payments-container');
  if (payEl) {
    const items = recentActivity.recentPayments || [];
    payEl.innerHTML = items.length
      ? items
          .map(
            (p) => `
          <div class="flex items-center justify-between" style="padding: 0.55rem 0; border-bottom: 1px solid var(--border-color); font-size: 0.85rem;">
            <div>
              <strong>${escapeHtml(p.studentId?.fullName || 'Student')}</strong>
              <span class="text-secondary"> · ${escapeHtml(p.receiptNumber)}</span>
            </div>
            <strong>${formatInr(p.amount)}</strong>
          </div>
        `
          )
          .join('')
      : renderEmptyState({ icon: 'wallet', title: 'No payments yet' });
  }

  const expEl = document.getElementById('expiring-memberships-container');
  if (expEl) {
    const items = recentActivity.expiringMemberships || [];
    expEl.innerHTML = items.length
      ? items
          .map(
            (m) => `
          <div class="flex items-center justify-between" style="padding: 0.55rem 0; border-bottom: 1px solid var(--border-color); font-size: 0.85rem;">
            <div>
              <strong>${escapeHtml(m.studentId?.fullName || 'Student')}</strong>
              <span class="text-secondary"> · ${escapeHtml(m.planName)}</span>
            </div>
            <span class="badge badge-warning">${new Date(m.expiryDate).toLocaleDateString()}</span>
          </div>
        `
          )
          .join('')
      : renderEmptyState({ icon: 'id-card', title: 'No memberships expiring soon' });
  }

  if (window.lucide) window.lucide.createIcons();
}

document.addEventListener('attendify:auth-ready', (event) => {
  const library = event.detail?.library;
  const subtitle = document.getElementById('phase1-system-status');
  if (subtitle && library) {
    subtitle.textContent = `Branch: ${library.name} (${library.code})`;
  }

  const rangeSelect = document.getElementById('dash-range-filter');
  const customWrap = document.getElementById('dash-custom-dates');

  rangeSelect?.addEventListener('change', () => {
    const isCustom = rangeSelect.value === 'custom';
    customWrap?.classList.toggle('hidden', !isCustom);
    if (!isCustom) {
      loadAnalytics().catch((err) => showToast(err.message, 'danger'));
    }
  });

  document.getElementById('dash-apply-custom')?.addEventListener('click', () => {
    loadAnalytics().catch((err) => showToast(err.message, 'danger'));
  });

  document.getElementById('dash-activity-search')?.addEventListener('input', (e) => {
    activityState.search = e.target.value;
    activityState.page = 1;
    renderActivityTable();
  });

  document.getElementById('dash-activity-status')?.addEventListener('change', (e) => {
    activityState.status = e.target.value;
    activityState.page = 1;
    renderActivityTable();
  });

  // Joining Code & Registration QR
  let currentJoinCode = '';
  const loadJoinCode = async () => {
    try {
      const res = await apiClient.get('/users/admin/join-code');
      currentJoinCode = res.data.joinCode;
      const badge = document.getElementById('admin-join-code-badge');
      if (badge) badge.textContent = currentJoinCode;
    } catch (err) {
      showToast(err.message, 'danger');
    }
  };

  document.getElementById('copy-join-code-btn')?.addEventListener('click', async () => {
    if (!currentJoinCode) return;
    try {
      await navigator.clipboard.writeText(currentJoinCode);
      showToast(`Copied joining code ${currentJoinCode}`, 'success');
    } catch {
      showToast(`Joining code: ${currentJoinCode}`, 'info');
    }
  });

  document.getElementById('generate-reg-qr-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    setButtonLoading(btn, true, 'Generating...');
    try {
      const res = await apiClient.post('/users/admin/registration-qr', {});
      const { joinCode, registrationUrl, qrDataUrl } = res.data;
      document.getElementById('admin-reg-qr-box')?.classList.remove('hidden');
      document.getElementById('admin-reg-qr-img').src = qrDataUrl;
      document.getElementById('admin-reg-qr-url').textContent = registrationUrl;
      document.getElementById('admin-reg-qr-download').href = qrDataUrl;
      document.getElementById('admin-reg-qr-download').download = `${joinCode}-registration-qr.png`;
      showToast('Registration QR ready to download.', 'success');
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
      if (window.lucide) window.lucide.createIcons();
    }
  });

  // My Students section (adminId-scoped)
  const loadMyStudents = async () => {
    const q = document.getElementById('my-students-search')?.value.trim() || '';
    const status = document.getElementById('my-students-status')?.value || '';
    const params = new URLSearchParams({ limit: '25' });
    if (q) params.set('q', q);
    if (status) params.set('status', status);

    const res = await apiClient.get(`/users/students?${params.toString()}`);
    const students = res.data || [];
    const container = document.getElementById('my-students-table-container');
    if (!container) return;

    if (students.length === 0) {
      container.innerHTML = renderEmptyState({
        icon: 'users',
        title: 'No students assigned yet',
        description: 'Share your joining code or registration QR so students can register under you.',
      });
      if (window.lucide) window.lucide.createIcons();
      return;
    }

    container.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Student Name</th>
              <th>Email</th>
              <th>Phone</th>
              <th>Registered On</th>
              <th>Status</th>
              <th>Profile</th>
            </tr>
          </thead>
          <tbody>
            ${students
              .map(
                (s) => `
              <tr>
                <td>
                  <strong>${escapeHtml(s.fullName)}</strong>
                  <div class="text-xs text-secondary">${escapeHtml(s.studentCode || '')}</div>
                </td>
                <td>${escapeHtml(s.email)}</td>
                <td>${escapeHtml(s.phone)}</td>
                <td>${new Date(s.createdAt).toLocaleDateString()}</td>
                <td>
                  <span class="badge ${s.status === 'active' ? 'badge-success' : s.status === 'pending' ? 'badge-warning' : 'badge-danger'}">
                    ${escapeHtml(s.status)}
                  </span>
                </td>
                <td>
                  <button type="button" class="btn btn-outline btn-sm" data-view-my-student="${escapeHtml(s.id)}">View Profile</button>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  };

  document.getElementById('my-students-search')?.addEventListener('input', () => {
    loadMyStudents().catch(() => {});
  });
  document.getElementById('my-students-status')?.addEventListener('change', () => {
    loadMyStudents().catch(() => {});
  });

  const profileModal = document.getElementById('dash-student-profile-modal');
  document.getElementById('close-dash-student-modal')?.addEventListener('click', () => {
    profileModal?.classList.remove('open');
  });

  document.getElementById('my-students-table-container')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-view-my-student]');
    if (!btn) return;
    try {
      const res = await apiClient.get(`/users/students/${btn.dataset.viewMyStudent}`);
      const s = res.data;
      const body = document.getElementById('dash-student-profile-body');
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
      profileModal?.classList.add('open');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  loadJoinCode();
  loadMyStudents().catch(() => {});
  loadAnalytics().catch((err) => showToast(err.message, 'danger'));
});
