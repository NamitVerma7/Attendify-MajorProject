import { apiClient } from '../api.js';
import { escapeHtml, renderEmptyState, showToast } from '../ui.js';

async function loadMyAttendanceHistory() {
  const params = new URLSearchParams({ limit: '50' });
  const startDate = document.getElementById('stu-att-start')?.value;
  const endDate = document.getElementById('stu-att-end')?.value;
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);

  const res = await apiClient.get(`/attendance/my/history?${params.toString()}`);
  const { records, summary } = res.data;

  const hours = ((summary?.totalMinutes || 0) / 60).toFixed(1);
  document.getElementById('stu-total-sessions').textContent = summary?.totalSessions || 0;
  document.getElementById('stu-total-hours').textContent = `${hours} hrs`;

  const container = document.getElementById('student-attendance-table');
  if (!container) return;

  if (!records || records.length === 0) {
    container.innerHTML = renderEmptyState({
      icon: 'calendar-days',
      title: 'No attendance sessions recorded yet',
      description: 'Use Scan Attendance to check in when you arrive at your study room.',
    });
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Room</th>
            <th>QR Mode</th>
            <th>Check-In</th>
            <th>Check-Out</th>
            <th>Duration</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${records
            .map(
              (a) => `
            <tr>
              <td>${escapeHtml(a.dateKey)}</td>
              <td>${escapeHtml(a.roomId?.name || '—')}</td>
              <td><span class="badge">${escapeHtml(a.qrType)}</span></td>
              <td>${new Date(a.checkInTime).toLocaleTimeString()}</td>
              <td>${a.checkOutTime ? new Date(a.checkOutTime).toLocaleTimeString() : '—'}</td>
              <td>${a.durationMinutes ? `${a.durationMinutes} min` : 'Active'}</td>
              <td>
                <span class="badge ${a.status === 'checked_in' ? 'badge-success' : ''}">
                  ${a.status === 'checked_in' ? 'Checked In' : 'Checked Out'}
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
}

document.addEventListener('attendify:auth-ready', () => {
  loadMyAttendanceHistory().catch((err) => showToast(err.message, 'danger'));

  document.getElementById('stu-att-filter-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    loadMyAttendanceHistory().catch((err) => showToast(err.message, 'danger'));
  });

  const downloadPersonal = async (format) => {
    const params = new URLSearchParams({ format });
    const startDate = document.getElementById('stu-att-start')?.value;
    const endDate = document.getElementById('stu-att-end')?.value;
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    try {
      await apiClient.downloadFile(`/reports/my-attendance?${params.toString()}`, `my-attendance-report.${format}`);
    } catch (err) {
      showToast(err.message, 'danger');
    }
  };

  document.getElementById('stu-att-pdf-btn')?.addEventListener('click', () => downloadPersonal('pdf'));
  document.getElementById('stu-att-xlsx-btn')?.addEventListener('click', () => downloadPersonal('xlsx'));
});

