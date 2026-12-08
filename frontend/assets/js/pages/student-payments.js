import { apiClient } from '../api.js';
import { escapeHtml, renderEmptyState, showToast } from '../ui.js';

const formatInr = (val) => `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

document.addEventListener('attendify:auth-ready', async () => {
  try {
    const res = await apiClient.get('/fees/my-dashboard');
    const { summary, invoices, payments } = res.data;

    document.getElementById('stu-fee-plan').textContent = summary.membershipPlan || 'No Plan';
    document.getElementById('stu-fee-total').textContent = formatInr(summary.totalFee);
    document.getElementById('stu-fee-paid').textContent = formatInr(summary.amountPaid);
    document.getElementById('stu-fee-remaining').textContent = formatInr(summary.remainingBalance);
    document.getElementById('stu-fee-due').textContent = summary.nextDueDate
      ? `Next due date: ${new Date(summary.nextDueDate).toLocaleDateString()}`
      : 'No pending dues';

    const invEl = document.getElementById('student-invoices-container');
    if (invEl) {
      if (!invoices || invoices.length === 0) {
        invEl.innerHTML = renderEmptyState({
          icon: 'file-text',
          title: 'No invoices yet',
          description: 'Invoices assigned to your account will appear here.',
        });
      } else {
        invEl.innerHTML = `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Total</th>
                  <th>Paid</th>
                  <th>Remaining</th>
                  <th>Due Date</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${invoices
                  .map(
                    (inv) => `
                  <tr>
                    <td>
                      <strong>${escapeHtml(inv.invoiceNumber)}</strong>
                      <div class="text-secondary" style="font-size: 0.78rem;">${escapeHtml(inv.title)}</div>
                    </td>
                    <td>${formatInr(inv.totalAmount)}</td>
                    <td>${formatInr(inv.amountPaid)}</td>
                    <td><strong>${formatInr(inv.remainingBalance)}</strong></td>
                    <td>${new Date(inv.dueDate).toLocaleDateString()}</td>
                    <td>
                      <span class="badge ${inv.status === 'paid' ? 'badge-success' : inv.status === 'overdue' ? 'badge-danger' : 'badge-warning'}">
                        ${escapeHtml(inv.status)}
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
    }

    const payEl = document.getElementById('student-payments-container');
    if (payEl) {
      if (!payments || payments.length === 0) {
        payEl.innerHTML = renderEmptyState({
          icon: 'receipt',
          title: 'No payment history yet',
          description: 'Verified fee payments and downloadable PDF receipts will appear here.',
        });
      } else {
        payEl.innerHTML = `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Receipt #</th>
                  <th>Invoice</th>
                  <th>Method</th>
                  <th>Amount</th>
                  <th>Paid At</th>
                  <th>Download</th>
                </tr>
              </thead>
              <tbody>
                ${payments
                  .map(
                    (p) => `
                  <tr>
                    <td><strong>${escapeHtml(p.receiptNumber)}</strong></td>
                    <td>${escapeHtml(p.invoiceId?.title || p.invoiceId?.invoiceNumber || 'Fee')}</td>
                    <td><span class="badge">${escapeHtml(String(p.paymentMethod).toUpperCase())}</span></td>
                    <td><strong>${formatInr(p.amount)}</strong></td>
                    <td class="text-secondary">${new Date(p.paidAt).toLocaleDateString()}</td>
                    <td>
                      <button type="button" class="btn btn-outline btn-sm" data-download-receipt="${escapeHtml(p._id)}" data-receipt-no="${escapeHtml(p.receiptNumber)}">
                        PDF Receipt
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
    }

    if (window.lucide) window.lucide.createIcons();
  } catch (err) {
    showToast(err.message, 'danger');
  }

  document.getElementById('student-payments-container')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-download-receipt]');
    if (!btn) return;
    try {
      await apiClient.downloadFile(
        `/payments/${btn.dataset.downloadReceipt}/receipt`,
        `${btn.dataset.receiptNo}.pdf`
      );
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  document.getElementById('stu-fee-pdf-btn')?.addEventListener('click', async () => {
    try {
      await apiClient.downloadFile('/reports/my-fees?format=pdf', 'my-fee-report.pdf');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  document.getElementById('stu-fee-xlsx-btn')?.addEventListener('click', async () => {
    try {
      await apiClient.downloadFile('/reports/my-fees?format=xlsx', 'my-fee-report.xlsx');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });
});
