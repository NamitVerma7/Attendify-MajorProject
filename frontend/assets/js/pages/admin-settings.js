import { apiClient } from '../api.js';
import { setButtonLoading, showToast } from '../ui.js';

document.addEventListener('attendify:auth-ready', async () => {
  const form = document.getElementById('library-settings-form');
  if (!form) return;

  try {
    const res = await apiClient.get('/libraries/my/settings');
    const lib = res.data;
    document.getElementById('settings-library-name').textContent = `${lib.name} (${lib.code})`;
    form.elements.autoApproveStudents.checked = Boolean(lib.settings?.autoApproveStudents);
    form.elements.requireActiveMembershipForAttendance.checked = Boolean(
      lib.settings?.requireActiveMembershipForAttendance
    );
    form.elements.allowSelfCheckout.checked = Boolean(lib.settings?.allowSelfCheckout);
    form.elements.openingTime.value = lib.settings?.openingTime || '06:00';
    form.elements.closingTime.value = lib.settings?.closingTime || '23:00';
  } catch (err) {
    showToast(err.message, 'danger');
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const btn = form.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Saving...');

    try {
      await apiClient.patch('/libraries/my/settings', {
        autoApproveStudents: form.elements.autoApproveStudents.checked,
        requireActiveMembershipForAttendance: form.elements.requireActiveMembershipForAttendance.checked,
        allowSelfCheckout: form.elements.allowSelfCheckout.checked,
        openingTime: form.elements.openingTime.value,
        closingTime: form.elements.closingTime.value,
      });
      showToast('Library settings saved.', 'success');
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });
});

