export const validators = {
  required: (value, label = 'This field') => {
    if (!String(value || '').trim()) return `${label} is required.`;
    return '';
  },

  email: (value) => {
    const trimmed = String(value || '').trim();
    if (!trimmed) return 'Email address is required.';
    const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
    return ok ? '' : 'Please enter a valid email address.';
  },

  phone: (value) => {
    const trimmed = String(value || '').trim();
    if (!trimmed) return 'Phone number is required.';
    const digits = trimmed.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 15
      ? ''
      : 'Enter a valid phone number (10-15 digits).';
  },

  password: (value) => {
    const val = String(value || '');
    if (!val) return 'Password is required.';
    if (val.length < 8) return 'Password must be at least 8 characters.';
    return '';
  },

  match: (value, targetValue, label = 'Passwords') => {
    if (value !== targetValue) return `${label} do not match.`;
    return '';
  },
};

export function setFieldError(inputEl, message) {
  if (!inputEl) return;
  const group = inputEl.closest('.form-group');
  const errorEl = group ? group.querySelector('.form-error') : null;
  if (message) {
    inputEl.classList.add('is-invalid');
    if (errorEl) errorEl.textContent = message;
  } else {
    inputEl.classList.remove('is-invalid');
    if (errorEl) errorEl.textContent = '';
  }
}

export function validateForm(formEl, rules) {
  let valid = true;
  Object.entries(rules).forEach(([fieldName, checks]) => {
    const input = formEl.elements[fieldName];
    if (!input) return;
    let errorMsg = '';
    for (const check of checks) {
      errorMsg = check(input.value, formEl);
      if (errorMsg) break;
    }
    setFieldError(input, errorMsg);
    if (errorMsg) valid = false;
  });
  return valid;
}

