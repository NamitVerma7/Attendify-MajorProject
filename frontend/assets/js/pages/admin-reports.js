import { apiClient } from '../api.js';
import { escapeHtml, renderEmptyState, setButtonLoading, showToast } from '../ui.js';

function getReportQuery() {
  const params = new URLSearchParams();
  params.set('type', document.getElementById('rep-type')?.value || 'attendance');
  const start = document.getElementById('rep-start')?.value;
  const end = document.getElementById('rep-end')?.value;
  const q = document.getElementById('rep-search')?.value.trim();
  if (start) params.set('startDate', start);
  if (end) params.set('endDate', end);
  if (q) params.set('q', q);
  return params;
}

async function previewReport() {
  const params = getReportQuery();
  params.set('format', 'json');

  const res = await apiClient.get(`/reports/generate?${params.toString()}`);
  const { title, columns, rows } = res.data;

  document.getElementById('rep-preview-title').textContent = `${title} (${rows.length} rows)`;
  const container = document.getElementById('rep-preview-container');
  if (!container) return;

  if (!rows || rows.length === 0) {
    container.innerHTML = renderEmptyState({
      icon: 'file-spreadsheet',
      title: 'No matching records',
      description: 'Adjust the date range or search filter to generate report rows.',
    });
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            ${columns.map((c) => `<th>${escapeHtml(c.header)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (r) => `
            <tr>
              ${columns.map((c) => `<td>${escapeHtml(r[c.key] ?? '—')}</td>`).join('')}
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
  previewReport().catch((err) => showToast(err.message, 'danger'));

  document.getElementById('rep-filter-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    previewReport().catch((err) => showToast(err.message, 'danger'));
  });

  document.getElementById('rep-type')?.addEventListener('change', () => {
    previewReport().catch((err) => showToast(err.message, 'danger'));
  });

  document.getElementById('rep-download-pdf')?.addEventListener('click', async () => {
    const params = getReportQuery();
    params.set('format', 'pdf');
    const type = params.get('type');
    try {
      await apiClient.downloadFile(`/reports/generate?${params.toString()}`, `attendify-${type}-report.pdf`);
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  document.getElementById('rep-download-xlsx')?.addEventListener('click', async () => {
    const params = getReportQuery();
    params.set('format', 'xlsx');
    const type = params.get('type');
    try {
      await apiClient.downloadFile(`/reports/generate?${params.toString()}`, `attendify-${type}-report.xlsx`);
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  document.getElementById('generate-insights-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const box = document.getElementById('admin-ai-insights-container');
    setButtonLoading(btn, true, 'Analyzing...');
    try {
      const res = await apiClient.get('/ai/admin-insights');
      const { summary, source, metrics } = res.data;
      if (box) {
        const declining = metrics.decliningStudents || [];
        box.innerHTML = `
          <div class="card" style="background-color: var(--bg-subtle); padding: 1rem;">
            <div class="flex items-center justify-between mb-1">
              <strong>Attendance Summary</strong>
              <span class="badge badge-success">${escapeHtml(source)}</span>
            </div>
            <p style="font-size: 0.92rem;">${escapeHtml(summary)}</p>
            ${
              declining.length > 0
                ? `<div class="mt-2">
                    <strong style="font-size: 0.85rem;">Students with Declining Attendance:</strong>
                    <ul style="margin-left: 1.2rem; margin-top: 0.35rem; font-size: 0.85rem;">
                      ${declining
                        .map(
                          (d) =>
                            `<li>${escapeHtml(d.fullName)} (${escapeHtml(d.studentCode || '')}): ${d.previous14Days} -> ${d.recent14Days} visits (-${d.dropPercent}%)</li>`
                        )
                        .join('')}
                    </ul>
                  </div>`
                : ''
            }
          </div>
        `;
      }
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
      if (window.lucide) window.lucide.createIcons();
    }
  });
});
