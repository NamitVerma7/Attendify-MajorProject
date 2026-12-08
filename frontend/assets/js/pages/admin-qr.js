import { apiClient } from '../api.js';
import { authStore } from '../auth.js';
import { escapeHtml, openConfirmModal, renderEmptyState, setButtonLoading, showToast } from '../ui.js';

let dynamicTimerInterval = null;
let dynamicRefreshTimeout = null;
let dynamicActiveRoomId = null;
let serverClockOffsetMs = 0;

function stopClientTimers() {
  if (dynamicTimerInterval) {
    clearInterval(dynamicTimerInterval);
    dynamicTimerInterval = null;
  }
  if (dynamicRefreshTimeout) {
    clearTimeout(dynamicRefreshTimeout);
    dynamicRefreshTimeout = null;
  }
}

function switchQrMode(mode) {
  const staticCard = document.getElementById('mode-card-static');
  const dynamicCard = document.getElementById('mode-card-dynamic');
  const staticPanel = document.getElementById('panel-static-qr');
  const dynamicPanel = document.getElementById('panel-dynamic-qr');

  const isStatic = mode === 'static';
  staticCard?.classList.toggle('selected', isStatic);
  dynamicCard?.classList.toggle('selected', !isStatic);
  staticCard?.setAttribute('aria-selected', String(isStatic));
  dynamicCard?.setAttribute('aria-selected', String(!isStatic));

  staticPanel?.classList.toggle('hidden', !isStatic);
  dynamicPanel?.classList.toggle('hidden', isStatic);
}

async function loadRoomsAndQrHistory() {
  const [roomsRes, qrRes] = await Promise.all([
    apiClient.get('/rooms?activeOnly=true'),
    apiClient.get('/qr-codes?type=static'),
  ]);

  const rooms = roomsRes.data || [];
  const staticSelect = document.getElementById('static-room-select');
  const dynamicSelect = document.getElementById('dynamic-room-select');

  const optionsHtml =
    rooms.length > 0
      ? [
        '<option value="">Select study room</option>',
        ...rooms.map((r) => `<option value="${escapeHtml(r._id)}">${escapeHtml(r.name)} (${escapeHtml(r.code)})</option>`),
      ].join('')
      : '<option value="">No active rooms — create a room first</option>';

  if (staticSelect) staticSelect.innerHTML = optionsHtml;
  if (dynamicSelect) dynamicSelect.innerHTML = optionsHtml;

  renderStaticHistory(qrRes.data || []);
}

function renderStaticHistory(qrList) {
  const container = document.getElementById('static-qr-history');
  if (!container) return;

  if (qrList.length === 0) {
    container.innerHTML = renderEmptyState({
      icon: 'qr-code',
      title: 'No static QR codes generated yet',
      description: 'Select a room above to generate a permanent printable QR code.',
    });
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Code</th>
            <th>Room</th>
            <th>Scans</th>
            <th>Status</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          ${qrList
      .map(
        (q) => `
            <tr>
              <td><span class="badge">${escapeHtml(q.publicCode || 'STATIC')}</span></td>
              <td>${escapeHtml(q.roomId?.name || 'Room')}</td>
              <td>${q.scanCount || 0}</td>
              <td>
                <span class="badge ${q.isActive ? 'badge-success' : 'badge-danger'}">
                  ${q.isActive ? 'Active' : 'Deactivated'}
                </span>
              </td>
              <td>
                ${q.isActive
            ? `<button type="button" class="btn btn-outline btn-sm" data-deactivate-qr="${escapeHtml(q._id)}">Deactivate</button>`
            : '<span class="text-muted" style="font-size: 0.8rem;">Inactive</span>'
          }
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

function renderStaticPreview(data) {
  const emptyEl = document.getElementById('static-qr-empty');
  const preview = document.getElementById('static-qr-preview');
  const library = authStore.getLibrary();
  if (!preview) return;

  emptyEl?.classList.add('hidden');
  preview.classList.remove('hidden');
  document.getElementById('static-qr-img').src = data.qrDataUrl;
  document.getElementById('static-qr-title').textContent = `${library?.name || 'Attendify'} · ${data.qr.roomName}`;
  document.getElementById('static-qr-code-badge').textContent = data.qr.publicCode;
  document.getElementById('static-qr-download').href = data.qrDataUrl;
  document.getElementById('static-qr-download').download = `${data.qr.publicCode}.png`;
  document.getElementById('static-qr-token-preview').textContent = data.token;
}

async function refreshDynamicQrCycle(roomId) {
  stopClientTimers();
  if (!roomId) return;

  const res = await apiClient.post('/qr-codes/dynamic/refresh', { roomId });
  const { qr, qrDataUrl, token } = res.data;

  const serverNowMs = new Date(qr.serverTime).getTime();
  serverClockOffsetMs = serverNowMs - Date.now();
  const expiresAtMs = new Date(qr.expiresAt).getTime();
  const ttlMs = (qr.ttlSeconds || 15) * 1000;

  const emptyEl = document.getElementById('dynamic-qr-empty');
  const preview = document.getElementById('dynamic-qr-preview');
  const imgEl = document.getElementById('dynamic-qr-img');
  const roomEl = document.getElementById('dynamic-qr-room');
  const countdownEl = document.getElementById('dynamic-qr-countdown');
  const expiryEl = document.getElementById('dynamic-qr-expiry');
  const fillEl = document.getElementById('dynamic-qr-fill');
  const tokenEl = document.getElementById('dynamic-qr-token-preview');

  emptyEl?.classList.add('hidden');
  preview?.classList.remove('hidden');
  if (imgEl) imgEl.src = qrDataUrl;
  if (roomEl) roomEl.textContent = `${qr.roomName} (${qr.roomCode})`;
  if (expiryEl) expiryEl.textContent = `Expires at ${new Date(expiresAtMs).toLocaleTimeString()}`;
  if (tokenEl) tokenEl.textContent = token;

  const updateCountdown = () => {
    const syncedNow = Date.now() + serverClockOffsetMs;
    const remainingMs = Math.max(0, expiresAtMs - syncedNow);
    const remainingSec = Math.ceil(remainingMs / 1000);
    const pct = Math.max(0, Math.min(100, (remainingMs / ttlMs) * 100));

    if (countdownEl) countdownEl.textContent = `${remainingSec}s`;
    if (fillEl) {
      fillEl.style.width = `${pct}%`;
      fillEl.classList.toggle('expiring', remainingSec <= 4);
    }
  };

  updateCountdown();
  dynamicTimerInterval = setInterval(updateCountdown, 250);

  const delayMs = Math.max(1000, expiresAtMs - (Date.now() + serverClockOffsetMs));
  dynamicRefreshTimeout = setTimeout(() => {
    if (dynamicActiveRoomId === roomId) {
      refreshDynamicQrCycle(roomId).catch((err) => {
        showToast(err.message, 'danger');
        stopDynamicSession();
      });
    }
  }, delayMs);
}

async function stopDynamicSession() {
  stopClientTimers();
  const roomId = dynamicActiveRoomId;
  dynamicActiveRoomId = null;

  document.getElementById('start-dynamic-btn')?.classList.remove('hidden');
  document.getElementById('stop-dynamic-btn')?.classList.add('hidden');
  document.getElementById('dynamic-qr-status-badge').textContent = 'Stopped';
  document.getElementById('dynamic-qr-status-badge').className = 'badge badge-warning';
  const badge = document.getElementById('dynamic-qr-status-badge');
  if (badge) {
    badge.textContent = 'Stopped';
    badge.className = 'badge badge-warning';
  }

  if (roomId) {
    try {
      await apiClient.post('/qr-codes/dynamic/stop', { roomId });
    } catch {
      // Ignore cleanup errors
    }
  }
}

document.addEventListener('attendify:auth-ready', () => {
  loadRoomsAndQrHistory().catch((err) => showToast(err.message, 'danger'));

  // Option A: Static QR Generate / Regenerate
  document.querySelectorAll('[data-qr-mode]').forEach((card) => {
    card.addEventListener('click', () => {
      switchQrMode(card.dataset.qrMode);
    });
  });

  document.getElementById('generate-static-btn')?.addEventListener('click', async (e) => {
    const roomId = document.getElementById('static-room-select')?.value;
    if (!roomId) {
      showToast('Please select a room for Static QR.', 'warning');
      return;
    }

    const btn = e.currentTarget;
    setButtonLoading(btn, true, 'Generating...');
    try {
      const res = await apiClient.post('/qr-codes/static', { roomId });
      renderStaticPreview(res.data);
      showToast('Static QR generated. Previous static QR for this room was deactivated.', 'success');
      await loadRoomsAndQrHistory();
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
      if (window.lucide) window.lucide.createIcons();
    }
  });

  document.getElementById('static-qr-print')?.addEventListener('click', () => {
    document.body.classList.add('printing-qr');
    window.print();
    setTimeout(() => document.body.classList.remove('printing-qr'), 500);
  });

  document.getElementById('static-qr-history')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-deactivate-qr]');
    if (!btn) return;
    const confirmed = await openConfirmModal({
      title: 'Deactivate Static QR',
      message: 'Students will no longer be able to check in with this printed QR code.',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await apiClient.patch(`/qr-codes/${btn.dataset.deactivateQr}/deactivate`, {});
      showToast('Static QR deactivated.', 'success');
      await loadRoomsAndQrHistory();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });

  // Option B: Dynamic QR Start / Stop
  document.getElementById('start-dynamic-btn')?.addEventListener('click', async () => {
    const roomId = document.getElementById('dynamic-room-select')?.value;
    if (!roomId) {
      showToast('Please select a room for Dynamic QR.', 'warning');
      return;
    }

    dynamicActiveRoomId = roomId;
    document.getElementById('start-dynamic-btn')?.classList.add('hidden');
    document.getElementById('stop-dynamic-btn')?.classList.remove('hidden');
    const badge = document.getElementById('dynamic-qr-status-badge');
    badge.textContent = 'Live · 15s Rotation';
    badge.className = 'badge badge-success';
    if (badge) {
      badge.innerHTML = '<span class="status-dot pulse"></span> Active · 15s';
      badge.className = 'badge badge-success';
    }

    try {
      await refreshDynamicQrCycle(roomId);
      showToast('Dynamic QR started (refreshes every 15s).', 'success');
    } catch (err) {
      showToast(err.message, 'danger');
      await stopDynamicSession();
    }
  });

  document.getElementById('stop-dynamic-btn')?.addEventListener('click', async () => {
    await stopDynamicSession();
    showToast('Dynamic QR stopped and token invalidated.', 'info');
  });

  window.addEventListener('beforeunload', () => {
    stopClientTimers();
  });
});

