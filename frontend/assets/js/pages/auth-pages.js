import { apiClient } from '../api.js';
import { authStore } from '../auth.js';
import { escapeHtml, setButtonLoading, showToast } from '../ui.js';
import { setFieldError, validateForm, validators } from '../validation.js';

async function verifyJoiningCodeInput(codeInput, verifiedBox) {
  if (!codeInput || !verifiedBox) return false;
  const raw = codeInput.value.trim().toUpperCase();
  codeInput.value = raw;

  if (!raw) {
    verifiedBox.classList.add('hidden');
    verifiedBox.innerHTML = '';
    setFieldError(codeInput, 'Admin joining code is required.');
    return false;
  }

  try {
    const res = await apiClient.get(`/auth/verify-join-code/${encodeURIComponent(raw)}`);
    const info = res.data;
    setFieldError(codeInput, '');
    verifiedBox.classList.remove('hidden');
    verifiedBox.innerHTML = `
      <div class="flex items-center justify-between gap-1">
        <strong style="color: var(--color-forest);">${escapeHtml(info.libraryName)}</strong>
        <span class="badge badge-success">Verified</span>
      </div>
      <div class="text-secondary mt-1" style="font-size: 0.82rem;">
        Admin: <strong>${escapeHtml(info.adminName)}</strong> · Code: ${escapeHtml(info.joinCode)}
        ${info.city ? ` · ${escapeHtml(info.city)}` : ''}
      </div>
    `;
    return true;
  } catch (err) {
    verifiedBox.classList.add('hidden');
    verifiedBox.innerHTML = '';
    setFieldError(codeInput, err.message || 'Invalid joining code.');
    return false;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (window.lucide) {
    window.lucide.createIcons();
  }

  // Login Page
  const loginForm = document.getElementById('login-form');
  if (loginForm) {
    const roleTabs = document.querySelectorAll('[data-login-role]');
    const roleInput = loginForm.elements.role;

    roleTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        roleTabs.forEach((btn) => {
          btn.classList.remove('btn-secondary');
          btn.classList.add('btn-outline');
        });
        tab.classList.remove('btn-outline');
        tab.classList.add('btn-secondary');
        if (roleInput) roleInput.value = tab.dataset.loginRole;
      });
    });

    loginForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const valid = validateForm(loginForm, {
        email: [validators.email],
        password: [(val) => validators.required(val, 'Password')],
      });
      if (!valid) return;

      const submitBtn = loginForm.querySelector('button[type="submit"]');
      setButtonLoading(submitBtn, true, 'Signing in...');
      try {
        const res = await apiClient.post('/auth/login', {
          email: loginForm.elements.email.value.trim(),
          password: loginForm.elements.password.value,
          role: roleInput?.value || undefined,
        });

        const { token, user, library } = res.data;
        authStore.setSession(token, user, library);
        showToast(`Welcome back, ${user.fullName}!`, 'success');
        window.location.href = authStore.getHomeRoute(user.role);
      } catch (err) {
        showToast(err.message, 'danger');
      } finally {
        setButtonLoading(submitBtn, false);
        if (window.lucide) window.lucide.createIcons();
      }
    });

    // Forgot password modal
    const forgotBtn = document.getElementById('forgot-password-btn');
    const forgotModal = document.getElementById('forgot-modal');
    const forgotCancel = document.getElementById('forgot-cancel-btn');
    const forgotForm = document.getElementById('forgot-form');
    const forgotDevBox = document.getElementById('forgot-dev-link-box');

    forgotBtn?.addEventListener('click', () => {
      forgotModal?.classList.add('open');
    });

    forgotCancel?.addEventListener('click', () => {
      forgotModal?.classList.remove('open');
    });

    forgotModal?.addEventListener('click', (event) => {
      if (event.target === forgotModal) forgotModal.classList.remove('open');
    });

    forgotForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const valid = validateForm(forgotForm, {
        email: [validators.email],
      });
      if (!valid) return;

      const btn = forgotForm.querySelector('button[type="submit"]');
      setButtonLoading(btn, true, 'Sending...');
      try {
        const res = await apiClient.post('/auth/forgot-password', {
          email: forgotForm.elements.email.value.trim(),
        });
        showToast(res.message, 'success');
        if (res.data?.devResetUrl && forgotDevBox) {
          forgotDevBox.classList.remove('hidden');
          forgotDevBox.innerHTML = `
            <span class="text-secondary" style="font-size: 0.82rem;">Dev mode reset link (SMTP not configured):</span>
            <a href="${escapeHtml(res.data.devResetUrl)}" style="display: block; word-break: break-all; font-size: 0.82rem; font-weight: 600; margin-top: 0.25rem;">Open Reset Password Page</a>
          `;
        } else {
          forgotModal?.classList.remove('open');
        }
      } catch (err) {
        showToast(err.message, 'danger');
      } finally {
        setButtonLoading(btn, false);
      }
    });
  }

  // Registration Page (Joining Code + QR auto-verification)
  const registerForm = document.getElementById('register-form');
  if (registerForm) {
    const codeInput = registerForm.elements.joinCode;
    const verifiedBox = document.getElementById('join-code-verified-box');
    const verifyBtn = document.getElementById('verify-join-code-btn');

    const params = new URLSearchParams(window.location.search);
    const codeFromUrl = params.get('code');
    if (codeFromUrl && codeInput) {
      codeInput.value = codeFromUrl.trim().toUpperCase();
      verifyJoiningCodeInput(codeInput, verifiedBox);
    }

    verifyBtn?.addEventListener('click', () => verifyJoiningCodeInput(codeInput, verifiedBox));
    codeInput?.addEventListener('blur', () => {
      if (codeInput.value.trim()) verifyJoiningCodeInput(codeInput, verifiedBox);
    });

    registerForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const valid = validateForm(registerForm, {
        joinCode: [(val) => validators.required(val, 'Admin joining code')],
        fullName: [(val) => validators.required(val, 'Full name')],
        email: [validators.email],
        phone: [validators.phone],
        address: [(val) => validators.required(val, 'Address')],
        password: [validators.password],
        confirmPassword: [
          (val, form) => validators.match(val, form.elements.password.value, 'Passwords'),
        ],
      });
      if (!valid) return;

      const verified = await verifyJoiningCodeInput(codeInput, verifiedBox);
      if (!verified) return;

      const formData = new FormData();
      formData.append('joinCode', codeInput.value.trim().toUpperCase());
      formData.append('fullName', registerForm.elements.fullName.value.trim());
      formData.append('email', registerForm.elements.email.value.trim());
      formData.append('phone', registerForm.elements.phone.value.trim());
      formData.append('address', registerForm.elements.address.value.trim());
      formData.append('password', registerForm.elements.password.value);
      formData.append('confirmPassword', registerForm.elements.confirmPassword.value);

      const photoInput = registerForm.elements.profilePhoto;
      if (photoInput?.files?.[0]) {
        formData.append('profilePhoto', photoInput.files[0]);
      }

      const submitBtn = registerForm.querySelector('button[type="submit"]');
      const pendingBanner = document.getElementById('registration-status-banner');
      setButtonLoading(submitBtn, true, 'Submitting...');

      try {
        const res = await apiClient.upload('/auth/student/register', formData);
        const { requiresApproval, token, user, library } = res.data;

        if (!requiresApproval && token) {
          authStore.setSession(token, user, library);
          showToast('Account created and activated! Redirecting...', 'success');
          window.location.href = '/student/dashboard.html';
          return;
        }

        registerForm.reset();
        verifiedBox?.classList.add('hidden');
        if (pendingBanner) {
          pendingBanner.classList.remove('hidden');
          pendingBanner.innerHTML = `
            <strong>Registration Submitted</strong>
            <p class="mt-1" style="font-size: 0.88rem;">
              ${escapeHtml(res.message)} Once approved by your library administrator, you can sign in from the login page.
            </p>
          `;
        }
        showToast('Registration pending administrator approval.', 'success', 5000);
      } catch (err) {
        showToast(err.message, 'danger');
      } finally {
        setButtonLoading(submitBtn, false);
        if (window.lucide) window.lucide.createIcons();
      }
    });
  }

  // Reset Password Page
  const resetForm = document.getElementById('reset-password-form');
  if (resetForm) {
    const params = new URLSearchParams(window.location.search);
    const tokenFromUrl = params.get('token') || '';
    if (resetForm.elements.token && tokenFromUrl) {
      resetForm.elements.token.value = tokenFromUrl;
    }

    resetForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const valid = validateForm(resetForm, {
        token: [(val) => validators.required(val, 'Reset token')],
        password: [validators.password],
        confirmPassword: [
          (val, form) => validators.match(val, form.elements.password.value, 'Passwords'),
        ],
      });
      if (!valid) return;

      const submitBtn = resetForm.querySelector('button[type="submit"]');
      setButtonLoading(submitBtn, true, 'Resetting...');

      try {
        const res = await apiClient.post('/auth/reset-password', {
          token: resetForm.elements.token.value.trim(),
          password: resetForm.elements.password.value,
        });
        showToast(res.message, 'success', 4500);
        setTimeout(() => {
          window.location.href = '/login.html';
        }, 1200);
      } catch (err) {
        showToast(err.message, 'danger');
      } finally {
        setButtonLoading(submitBtn, false);
      }
    });
  }
});
