export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function ensureToastContainer() {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }
  return container;
}

export function showToast(message, type = 'info', duration = 4000) {
  const container = ensureToastContainer();
  const toast = document.createElement('div');
  const variantClass = ['success', 'warning', 'danger'].includes(type) ? `toast-${type}` : '';
  toast.className = `toast ${variantClass}`.trim();

  const textSpan = document.createElement('span');
  textSpan.textContent = message;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn-ghost btn-sm';
  closeBtn.setAttribute('aria-label', 'Dismiss notification');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => toast.remove());

  toast.append(textSpan, closeBtn);
  container.appendChild(toast);

  if (duration > 0) {
    setTimeout(() => {
      if (toast.isConnected) toast.remove();
    }, duration);
  }
}

export function openConfirmModal({
  title = 'Confirm Action',
  message = 'Are you sure you want to proceed?',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay open';
    overlay.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true">
        <h3 class="card-title">${escapeHtml(title)}</h3>
        <p class="text-secondary mt-1" style="font-size: 0.92rem;">${escapeHtml(message)}</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-outline" data-modal-cancel>${escapeHtml(cancelText)}</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-modal-confirm>${escapeHtml(confirmText)}</button>
        </div>
      </div>
    `;

    const cleanup = (result) => {
      overlay.remove();
      resolve(result);
    };

    overlay.querySelector('[data-modal-cancel]').addEventListener('click', () => cleanup(false));
    overlay.querySelector('[data-modal-confirm]').addEventListener('click', () => cleanup(true));
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) cleanup(false);
    });

    document.body.appendChild(overlay);
  });
}

export function renderEmptyState({ icon = 'inbox', title = 'No data available', description = '' } = {}) {
  return `
    <div class="empty-state">
      <div class="empty-state-icon">
        <i data-lucide="${escapeHtml(icon)}"></i>
      </div>
      <h4 style="font-size: 0.98rem;">${escapeHtml(title)}</h4>
      ${description ? `<p style="font-size: 0.86rem; max-width: 38ch;">${escapeHtml(description)}</p>` : ''}
    </div>
  `;
}

export function renderSkeletonRows(rows = 4, cols = 4) {
  return Array.from({ length: rows })
    .map(
      () => `
        <tr>
          ${Array.from({ length: cols })
            .map(() => '<td><div class="skeleton" style="height: 16px; width: 80%;"></div></td>')
            .join('')}
        </tr>
      `
    )
    .join('');
}

export function setButtonLoading(button, isLoading, loadingText = 'Processing...') {
  if (!button) return;
  if (isLoading) {
    button.dataset.originalText = button.innerHTML;
    button.disabled = true;
    button.textContent = loadingText;
  } else {
    button.disabled = false;
    if (button.dataset.originalText) {
      button.innerHTML = button.dataset.originalText;
    }
  }
}

