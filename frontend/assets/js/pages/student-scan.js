import { apiClient } from '../api.js';
import { escapeHtml, setButtonLoading, showToast } from '../ui.js';

let html5QrInstance = null;
let isSubmitting = false;

async function refreshMyStatus() {
  const badge = document.getElementById('scan-session-badge');
  const detail = document.getElementById('scan-session-detail');
  if (!badge || !detail) return;

  try {
    const res = await apiClient.get('/attendance/my/status');
    const { checkedIn, activeSession, todayMinutes } = res.data;

    if (checkedIn && activeSession) {
      badge.className = 'badge badge-success';
      badge.textContent = 'Currently Checked In';
      detail.textContent = `Room: ${activeSession.roomId?.name || 'Study Hall'} · Checked in at ${new Date(
        activeSession.checkInTime
      ).toLocaleTimeString()} · Scan any valid room QR to check out.`;
    } else {
      badge.className = 'badge';
      badge.textContent = 'Not Checked In';
      detail.textContent = `Today's logged study time: ${todayMinutes || 0} min · Scan your room's Static or Dynamic QR to check in.`;
    }
  } catch (err) {
    badge.className = 'badge badge-danger';
    badge.textContent = 'Status Error';
    detail.textContent = err.message;
  }
}

function showScanResultCard(resultData, message) {
  const card = document.getElementById('scan-result-card');
  if (!card) return;
  card.classList.remove('hidden');
  const isCheckIn = resultData.action === 'check_in';
  card.innerHTML = `
    <div class="flex items-center justify-between gap-2" style="flex-wrap: wrap;">
      <div>
        <span class="badge badge-success">${isCheckIn ? 'Check-In Recorded' : 'Check-Out Recorded'}</span>
        <h3 class="card-title mt-1">${escapeHtml(message)}</h3>
        <p class="text-secondary mt-1" style="font-size: 0.86rem;">
          Room: ${escapeHtml(resultData.room?.name || '')} · QR Mode: ${escapeHtml(resultData.attendance?.qrType || '')}
        </p>
      </div>
      <a href="/student/attendance.html" class="btn btn-outline btn-sm">View History</a>
    </div>
  `;
}

async function submitScannedQr(rawQrText) {
  if (isSubmitting || !rawQrText) return;
  isSubmitting = true;

  try {
    const res = await apiClient.post('/attendance/scan', {
      qrToken: rawQrText,
      intent: 'auto',
    });
    showToast(res.message, 'success', 5000);
    showScanResultCard(res.data, res.message);
    await stopCameraScanner();
    await refreshMyStatus();
  } catch (err) {
    showToast(err.message, 'danger', 5000);
  } finally {
    isSubmitting = false;
  }
}

async function startCameraScanner() {
  if (!window.Html5Qrcode) {
    showToast('QR scanner library failed to load. Use manual token input below.', 'warning');
    return;
  }

  const startBtn = document.getElementById('start-camera-btn');
  const stopBtn = document.getElementById('stop-camera-btn');

  try {
    if (!html5QrInstance) {
      html5QrInstance = new window.Html5Qrcode('qr-reader');
    }

    startBtn?.classList.add('hidden');
    stopBtn?.classList.remove('hidden');

    await html5QrInstance.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 240, height: 240 } },
      async (decodedText) => {
        await submitScannedQr(decodedText);
      },
      () => {
        // Frame decode failures are expected while aiming the camera
      }
    );
  } catch (err) {
    startBtn?.classList.remove('hidden');
    stopBtn?.classList.add('hidden');
    showToast(
      typeof err === 'string' ? err : err?.message || 'Camera access denied or unavailable.',
      'danger'
    );
  }
}

async function stopCameraScanner() {
  const startBtn = document.getElementById('start-camera-btn');
  const stopBtn = document.getElementById('stop-camera-btn');
  if (html5QrInstance && html5QrInstance.isScanning) {
    try {
      await html5QrInstance.stop();
    } catch {
      // Ignore stop errors
    }
  }
  startBtn?.classList.remove('hidden');
  stopBtn?.classList.add('hidden');
}

document.addEventListener('attendify:auth-ready', async () => {
  await refreshMyStatus();

  // Handle direct scan URL (?qr=...) if student opened QR link via mobile camera
  const params = new URLSearchParams(window.location.search);
  const qrFromUrl = params.get('qr') || params.get('token');
  if (qrFromUrl) {
    window.history.replaceState({}, document.title, window.location.pathname);
    await submitScannedQr(qrFromUrl);
  }

  document.getElementById('start-camera-btn')?.addEventListener('click', startCameraScanner);
  document.getElementById('stop-camera-btn')?.addEventListener('click', stopCameraScanner);

  document.getElementById('manual-qr-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('manual-qr-input');
    const val = input?.value.trim();
    if (!val) {
      showToast('Paste a QR token or scan URL first.', 'warning');
      return;
    }

    const btn = e.currentTarget.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Verifying...');
    try {
      await submitScannedQr(val);
      if (input) input.value = '';
    } finally {
      setButtonLoading(btn, false);
    }
  });

  window.addEventListener('beforeunload', () => {
    stopCameraScanner();
  });
});

