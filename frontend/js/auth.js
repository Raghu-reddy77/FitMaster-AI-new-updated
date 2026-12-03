/**
 * FitMaster AI – Authentication Management
 * Handles login, registration, token persistence, and page auth guards.
 */

document.documentElement.classList.add('auth-checking');

function isAuthenticated() {
  return Boolean(localStorage.getItem('fitmaster_token'));
}

function getCurrentUser() {
  const userStr = localStorage.getItem('fitmaster_user');
  try {
    return userStr ? JSON.parse(userStr) : null;
  } catch {
    return null;
  }
}

function clearAuthenticationSession() {
  api.clearCachedAccountData();
  localStorage.removeItem('fitmaster_token');
  localStorage.removeItem('fitmaster_user');
}

function logout() {
  const logoutRequest = api.post('/auth/logout', {});
  clearAuthenticationSession();
  logoutRequest.catch((error) => {
    console.warn('Could not notify the server about logout:', error);
  });
  window.location.href = 'login.html';
}

function showAuthError(message) {
  const banner = document.getElementById('auth-error-banner');
  if (banner) {
    banner.textContent = message;
    banner.style.display = 'block';
  } else {
    showToast('Authentication Error', message, 'error');
  }
}

function hideAuthError() {
  const banner = document.getElementById('auth-error-banner');
  if (banner) banner.style.display = 'none';
}

function setLoading(button, isLoading, text) {
  if (!button) return;
  button.disabled = isLoading;
  button.innerHTML = isLoading ? `<span class="spinner"></span> ${text}` : text;
}

function isValidGmailAddress(email) {
  const [localPart, domain, ...extraParts] = email.split('@');
  return extraParts.length === 0 &&
    email.length <= 254 &&
    localPart.length <= 64 &&
    domain === 'gmail.com' &&
    /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i.test(localPart);
}

function isStrongPassword(password) {
  return password.length >= 8 &&
    password.length <= 64 &&
    !/\s/.test(password) &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password);
}

function attachPasswordVisibilityToggles() {
  document.querySelectorAll('[data-password-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const input = document.getElementById(button.dataset.passwordToggle);
      if (!input) return;

      const showPassword = input.type === 'password';
      input.type = showPassword ? 'text' : 'password';
      button.textContent = showPassword ? 'Hide' : 'Show';
      button.setAttribute('aria-pressed', String(showPassword));
    });
  });
}

function attachLoginForm() {
  const form = document.getElementById('login-form');
  if (!form) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = document.getElementById('login-email').value.trim().toLowerCase();
    const password = document.getElementById('login-password').value;
    const submitButton = document.getElementById('login-submit-btn');

    if (!email || !password) {
      showAuthError('Please enter both email and password.');
      return;
    }

    setLoading(submitButton, true, 'Signing In...');
    hideAuthError();

    try {
      const response = await api.post('/auth/login', { email, password });
      localStorage.setItem('fitmaster_token', response.data.token);
      localStorage.setItem('fitmaster_user', JSON.stringify(response.data.user));
      showToast('Login Successful', `Welcome back, ${response.data.user.name}!`, 'success');
      window.location.href = 'dashboard.html';
    } catch (error) {
      showAuthError(error.message || 'Login failed. Please check your credentials.');
      setLoading(submitButton, false, 'Sign In');
    }
  });
}

function attachRegistrationForm() {
  const form = document.getElementById('register-form');
  if (!form) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = document.getElementById('register-name').value.trim();
    const emailInput = document.getElementById('register-email');
    const email = emailInput.value.trim().toLowerCase();
    const password = document.getElementById('register-password').value;
    const confirmPassword = document.getElementById('register-confirm-password').value;
    const submitButton = document.getElementById('register-submit-btn');
    emailInput.value = email;

    if (!name || !email || !password || !confirmPassword) {
      showAuthError('Please complete all required fields.');
      return;
    }
    if (!isValidGmailAddress(email)) {
      showAuthError('Please enter a valid Gmail address.');
      return;
    }
    if (!isStrongPassword(password)) {
      showAuthError('Password must be 8–64 characters, include uppercase and lowercase letters, a number, and a special character, and contain no spaces.');
      return;
    }
    if (password !== confirmPassword) {
      showAuthError('Passwords do not match.');
      return;
    }

    setLoading(submitButton, true, 'Creating Account...');
    hideAuthError();

    try {
      const response = await api.post('/auth/register', {
        name,
        email,
        password,
        confirmPassword
      });
      localStorage.setItem('fitmaster_token', response.data.token);
      localStorage.setItem('fitmaster_user', JSON.stringify(response.data.user));
      showToast('Account Created', 'Registration successful! Set up your profile next.', 'success');
      window.location.href = 'profile.html';
    } catch (error) {
      showAuthError(error.message || 'Registration failed.');
      setLoading(submitButton, false, 'Create Free Account');
    }
  });
}

function populateSidebarUser(user) {
  if (!user || typeof user.name !== 'string') return;

  const nameElement = document.getElementById('sidebar-user-name');
  const emailElement = document.getElementById('sidebar-user-email');
  const avatarElement = document.getElementById('sidebar-user-avatar');
  if (nameElement) nameElement.textContent = user.name;
  if (emailElement) emailElement.textContent = user.email;
  if (avatarElement) {
    avatarElement.textContent = user.name
      .split(' ')
      .map((part) => part[0])
      .join('')
      .toUpperCase()
      .slice(0, 2) || 'FM';
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const pathname = window.location.pathname;
  const isPublicPage = pathname === '/' ||
    pathname.endsWith('/index.html') ||
    pathname.endsWith('/login.html') ||
    pathname.endsWith('/register.html');
  const tokenExists = isAuthenticated();

  if (!isPublicPage && !tokenExists) {
    clearAuthenticationSession();
    window.location.href = 'login.html';
    return;
  }

  let user = null;
  if (tokenExists) {
    try {
      const session = await api.get('/auth/session');
      user = session.data.user;
      localStorage.setItem('fitmaster_user', JSON.stringify(user));
    } catch (error) {
      if (error.status === 401) {
        clearAuthenticationSession();
        if (!isPublicPage) {
          window.location.href = 'login.html';
          return;
        }
      } else {
        if (!isPublicPage) {
          window.location.href = 'login.html?session=unavailable';
          return;
        }
        showAuthError('Unable to verify your saved session. Check your connection or sign in again.');
      }
    }
  }

  if (isPublicPage && user) {
    window.location.href = 'dashboard.html';
    return;
  }

  document.documentElement.classList.remove('auth-checking');
  populateSidebarUser(user || getCurrentUser());
  attachPasswordVisibilityToggles();
  attachLoginForm();
  attachRegistrationForm();
});

window.logout = logout;
window.getCurrentUser = getCurrentUser;
