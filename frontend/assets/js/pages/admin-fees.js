import { apiClient } from '../api.js';
import { CHART_PALETTE, createGreenChart } from '../charts.js';
import { escapeHtml, renderEmptyState, setButtonLoading, showToast } from '../ui.js';
import { validateForm, validators } from '../validation.js';

let revenueChart = null;
let paidVsPendingChart = null;

function toggleModal(id, open) {
  document.getElementById(id)?.classList.toggle('open', open);
}

const formatInr = (val) => `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

async function loadStudentsForSelect() {
  const res = await apiClient.get('/users/students?limit=100');
  const select = document.getElementById('inv-student-id');
  if (!select) return;
  select.innerHTML = [
    '<option value="">Select student</option>',
    ...(res.data || []).map(
      (s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.fullName)} (${escapeHtml(s.studentCode || s.email)})</option>`
    ),
  ].join('');
}

async function loadFeesPage() {
  const range = document.getElementById('fees-range-filter')?.value || 'this_month';
  const statusFilter = document.getElementById('fees-invoice-status-filter')?.value || '';

  const invQuery = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
  const [analyticsRes, invoicesRes, paymentsRes] = await Promise.all([
    apiClient.get(`/fees/analytics?range=${encodeURIComponent(range)}`),
    apiClient.get(`/fees/invoices${invQuery}`),
    apiClient.get('/payments?limit=30'),
  ]);

  const stats = analyticsRes.data;
  document.getElementById('fee-kpi-revenue').textContent = formatInr(stats.periodRevenue);
  document.getElementById('fee-kpi-collected').textContent = formatInr(stats.totalCollected);
  document.getElementById('fee-kpi-pending').textContent = formatInr(stats.pendingDues);
  document.getElementById('fee-kpi-overdue').textContent = `${formatInr(stats.overdueDues)} (${stats.overdueCount})`;

  renderCharts(stats);
  renderInvoicesTable(invoicesRes.data || []);
  renderPaymentsTable(paymentsRes.data || []);
}

function renderCharts(stats) {
  const revCanvas = document.getElementById('monthly-revenue-chart');
  const pvpCanvas = document.getElementById('paid-pending-chart');

  if (revenueChart) revenueChart.destroy();
  if (paidVsPendingChart) paidVsPendingChart.destroy();

  if (revCanvas) {
    revenueChart = createGreenChart(revCanvas, {
      type: 'bar',
      data: {
        labels: (stats.monthlyRevenueSeries || []).map((m) => m.label),
        datasets: [
          {
            label: 'Revenue (₹)',
            data: (stats.monthlyRevenueSeries || []).map((m) => m.amount),
            backgroundColor: CHART_PALETTE.primary,
            borderRadius: 6,
          },
        ],
      },
    });
  }

  if (pvpCanvas && window.Chart) {
    const pvp = stats.paidVsPending || { paid: 0, pending: 0, overdue: 0 };
    paidVsPendingChart = new window.Chart(pvpCanvas.getContext('2d'), {
      type: 'doughnut',
      data: {
        labels: ['Collected', 'Pending', 'Overdue'],
        datasets: [
          {
            data: [pvp.paid, pvp.pending, pvp.overdue],
            backgroundColor: [CHART_PALETTE.success, CHART_PALETTE.warning, CHART_PALETTE.danger],
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: CHART_PALETTE.text, font: { family: 'Inter, sans-serif', size: 12 } },
          },
        },
      },
    });
  }
}

function renderInvoicesTable(invoices) {
  const container = document.getElementById('invoices-table-container');
  if (!container) return;

  if (invoices.length === 0) {
    container.innerHTML = renderEmptyState({
      icon: 'file-text',
      title: 'No invoices found',
      description: 'Assign a membership plan or create a fee invoice to track student dues.',
    });
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th><input type="checkbox" id="select-all-invoices" aria-label="Select all invoices"></th>
            <th>Invoice</th>
            <th>Student</th>
            <th>Total</th>
            <th>Paid</th>
            <th>Remaining</th>
            <th>Due Date</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${invoices
            .map((inv) => {
              const canPay = inv.remainingBalance > 0 && inv.status !== 'cancelled';
              const badgeClass =
                inv.status === 'paid'
                  ? 'badge-success'
                  : inv.status === 'overdue'
                    ? 'badge-danger'
                    : inv.status === 'partial' || inv.status === 'unpaid'
                      ? 'badge-warning'
                      : '';
              return `
                <tr>
                  <td>
                    ${
                      canPay
                        ? `<input type="checkbox" class="invoice-select-cb" value="${escapeHtml(inv._id)}">`
                        : ''
                    }
                  </td>
                  <td>
                    <strong>${escapeHtml(inv.invoiceNumber)}</strong>
                    <div class="text-secondary" style="font-size: 0.78rem;">${escapeHtml(inv.title)}</div>
                  </td>
                  <td>
                    <div>${escapeHtml(inv.studentId?.fullName || 'Student')}</div>
                    <div class="text-secondary" style="font-size: 0.78rem;">${escapeHtml(inv.studentId?.studentCode || '')}</div>
                  </td>
                  <td>${formatInr(inv.totalAmount)}</td>
                  <td>${formatInr(inv.amountPaid)}</td>
                  <td><strong>${formatInr(inv.remainingBalance)}</strong></td>
                  <td>${new Date(inv.dueDate).toLocaleDateString()}</td>
                  <td><span class="badge ${badgeClass}">${escapeHtml(inv.status)}</span></td>
                  <td>
                    <div class="flex gap-1" style="flex-wrap: wrap;">
                      ${
                        canPay
                          ? `<button type="button" class="btn btn-primary btn-sm" data-record-payment="${escapeHtml(inv._id)}" data-inv-title="${escapeHtml(inv.invoiceNumber)}" data-remaining="${inv.remainingBalance}">Record Pay</button>
                             <button type="button" class="btn btn-outline btn-sm" data-remind-invoice="${escapeHtml(inv._id)}">Remind</button>`
                          : '<span class="text-muted" style="font-size: 0.8rem;">Settled</span>'
                      }
                    </div>
                  </td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  document.getElementById('select-all-invoices')?.addEventListener('change', (e) => {
    document.querySelectorAll('.invoice-select-cb').forEach((cb) => {
      cb.checked = e.target.checked;
    });
  });
}

function renderPaymentsTable(payments) {
  const container = document.getElementById('payments-table-container');
  if (!container) return;

  if (payments.length === 0) {
    container.innerHTML = renderEmptyState({
      icon: 'receipt',
      title: 'No recorded payments yet',
      description: 'Cash and UPI payments recorded for invoices will appear here with PDF receipts.',
    });
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Receipt #</th>
            <th>Student</th>
            <th>Invoice</th>
            <th>Method</th>
            <th>Amount</th>
            <th>Paid At</th>
            <th>Receipt</th>
          </tr>
        </thead>
        <tbody>
          ${payments
            .map(
              (p) => `
            <tr>
              <td><strong>${escapeHtml(p.receiptNumber)}</strong></td>
              <td>${escapeHtml(p.studentId?.fullName || 'Student')}</td>
              <td>${escapeHtml(p.invoiceId?.invoiceNumber || '—')}</td>
              <td>
                <span class="badge">${escapeHtml(String(p.paymentMethod).toUpperCase())}</span>
                ${p.referenceNumber ? `<div class="text-secondary" style="font-size: 0.75rem;">Ref: ${escapeHtml(p.referenceNumber)}</div>` : ''}
              </td>
              <td><strong>${formatInr(p.amount)}</strong></td>
              <td class="text-secondary">${new Date(p.paidAt).toLocaleString()}</td>
              <td>
                <button type="button" class="btn btn-outline btn-sm" data-download-receipt="${escapeHtml(p._id)}" data-receipt-no="${escapeHtml(p.receiptNumber)}">
                  PDF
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
  loadStudentsForSelect().catch(() => {});
  loadFeesPage().catch((err) => showToast(err.message, 'danger'));

  document.getElementById('fees-range-filter')?.addEventListener('change', () => {
    loadFeesPage().catch((err) => showToast(err.message, 'danger'));
  });
  document.getElementById('fees-invoice-status-filter')?.addEventListener('change', () => {
    loadFeesPage().catch((err) => showToast(err.message, 'danger'));
  });

  document.getElementById('open-create-invoice-btn')?.addEventListener('click', () => {
    toggleModal('create-invoice-modal', true);
  });
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => toggleModal(btn.dataset.closeModal, false));
  });

  document.getElementById('create-invoice-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const valid = validateForm(form, {
      studentId: [(v) => validators.required(v, 'Student')],
      title: [(v) => validators.required(v, 'Title')],
      totalAmount: [(v) => validators.required(v, 'Amount')],
      dueDate: [(v) => validators.required(v, 'Due date')],
    });
    if (!valid) return;

    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Creating...');
    try {
      await apiClient.post('/fees/invoices', {
        studentId: form.elements.studentId.value,
        title: form.elements.title.value.trim(),
        totalAmount: Number(form.elements.totalAmount.value),
        dueDate: form.elements.dueDate.value,
      });
      showToast('Invoice created.', 'success');
      form.reset();
      toggleModal('create-invoice-modal', false);
      await loadFeesPage();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('record-payment-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Recording...');
    try {
      await apiClient.post('/payments/manual', {
        invoiceId: form.elements.invoiceId.value,
        amount: Number(form.elements.amount.value),
        paymentMethod: form.elements.paymentMethod.value,
        referenceNumber: form.elements.referenceNumber.value.trim(),
        notes: form.elements.notes.value.trim(),
      });
      showToast('Payment recorded and receipt generated.', 'success');
      form.reset();
      toggleModal('record-payment-modal', false);
      await loadFeesPage();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  document.getElementById('invoices-table-container')?.addEventListener('click', async (e) => {
    const payBtn = e.target.closest('[data-record-payment]');
    if (payBtn) {
      const form = document.getElementById('record-payment-form');
      if (form) {
        form.elements.invoiceId.value = payBtn.dataset.recordPayment;
        form.elements.amount.value = payBtn.dataset.remaining;
        form.elements.amount.max = payBtn.dataset.remaining;
        document.getElementById('pay-modal-subtitle').textContent =
          `Invoice ${payBtn.dataset.invTitle} · Remaining: ₹${payBtn.dataset.remaining}`;
        toggleModal('record-payment-modal', true);
      }
      return;
    }

    const remBtn = e.target.closest('[data-remind-invoice]');
    if (remBtn) {
      const sendEmail = document.getElementById('reminder-send-email')?.checked || false;
      try {
        const res = await apiClient.post('/fees/reminders', {
          mode: 'selected',
          invoiceIds: [remBtn.dataset.remindInvoice],
          sendEmail,
        });
        showToast(res.message, 'success');
      } catch (err) {
        showToast(err.message, 'danger');
      }
    }
  });

  document.getElementById('remind-selected-btn')?.addEventListener('click', async () => {
    const ids = Array.from(document.querySelectorAll('.invoice-select-cb:checked')).map((cb) => cb.value);
    if (ids.length === 0) {
      showToast('Select at least one pending invoice first.', 'warning');
      return;
    }
    const sendEmail = document.getElementById('reminder-send-email')?.checked || false;
    try {
      const res = await apiClient.post('/fees/reminders', { mode: 'selected', invoiceIds: ids, sendEmail });
      showToast(res.message, 'success');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  document.getElementById('remind-all-pending-btn')?.addEventListener('click', async () => {
    const sendEmail = document.getElementById('reminder-send-email')?.checked || false;
    try {
      const res = await apiClient.post('/fees/reminders', { mode: 'all_pending', sendEmail });
      showToast(res.message, 'success');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  document.getElementById('payments-table-container')?.addEventListener('click', async (e) => {
    const dlBtn = e.target.closest('[data-download-receipt]');
    if (!dlBtn) return;
    try {
      await apiClient.downloadFile(
        `/payments/${dlBtn.dataset.downloadReceipt}/receipt`,
        `${dlBtn.dataset.receiptNo}.pdf`
      );
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  document.getElementById('export-excel-btn')?.addEventListener('click', async () => {
    try {
      await apiClient.downloadFile('/fees/export', 'attendify-fee-report.xlsx');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });
});

