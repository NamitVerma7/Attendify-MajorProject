import { apiClient } from '../api.js';
import { authStore } from '../auth.js';
import { setButtonLoading, showToast } from '../ui.js';
import { validateForm, validators } from '../validation.js';

function hydrateProfileForm(user, library) {
  const form = document.getElementById('student-profile-form');
  if (!form || !user) return;
  form.elements.fullName.value = user.fullName || '';
  form.elements.email.value = user.email || '';
  form.elements.phone.value = user.phone || '';
  form.elements.address.value = user.address || '';

  const codeEl = document.getElementById('profile-student-code');
  const branchEl = document.getElementById('profile-library-branch');
  const photoEl = document.getElementById('profile-photo-preview');

  if (codeEl) codeEl.textContent = user.studentCode || '—';
  if (branchEl) branchEl.textContent = library ? `${library.name} (${library.code})` : '—';
  if (photoEl && user.profilePhoto) {
    photoEl.src = user.profilePhoto;
    photoEl.classList.remove('hidden');
  }
}

document.addEventListener('attendify:auth-ready', (event) => {
  const { user, library } = event.detail || {};
  hydrateProfileForm(user, library);

  const profileForm = document.getElementById('student-profile-form');
  profileForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const valid = validateForm(profileForm, {
      fullName: [(v) => validators.required(v, 'Full name')],
      phone: [validators.phone],
    });
    if (!valid) return;

    const formData = new FormData();
    formData.append('fullName', profileForm.elements.fullName.value.trim());
    formData.append('phone', profileForm.elements.phone.value.trim());
    formData.append('address', profileForm.elements.address.value.trim());

    const photoInput = profileForm.elements.profilePhoto;
    if (photoInput?.files?.[0]) {
      formData.append('profilePhoto', photoInput.files[0]);
    }

    const btn = profileForm.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Updating...');
    try {
      const res = await fetch('/api/v1/auth/me', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${authStore.getToken()}` },
        body: formData,
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload?.error?.message || 'Profile update failed');

      authStore.setSession(authStore.getToken(), payload.data.user, library);
      hydrateProfileForm(payload.data.user, library);
      showToast('Profile updated successfully.', 'success');
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });

  const passwordForm = document.getElementById('change-password-form');
  passwordForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const valid = validateForm(passwordForm, {
      currentPassword: [(v) => validators.required(v, 'Current password')],
      newPassword: [validators.password],
      confirmNewPassword: [
        (v, form) => validators.match(v, form.elements.newPassword.value, 'New passwords'),
      ],
    });
    if (!valid) return;

    const btn = passwordForm.querySelector('button[type="submit"]');
    setButtonLoading(btn, true, 'Updating...');
    try {
      const res = await apiClient.post('/auth/change-password', {
        currentPassword: passwordForm.elements.currentPassword.value,
        newPassword: passwordForm.elements.newPassword.value,
      });
      if (res.data?.token) {
        authStore.setSession(res.data.token, authStore.getUser(), authStore.getLibrary());
      }
      passwordForm.reset();
      showToast('Password updated successfully.', 'success');
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      setButtonLoading(btn, false);
    }
  });
});

