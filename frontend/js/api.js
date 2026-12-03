/**
 * FitMaster AI – Vanilla Fetch API Client & Utilities
 * Centralizes HTTP requests, token attachment, error interception, and toast notifications.
 */

const API_BASE = '/api';

/**
 * Toast Notification System
 */
function showToast(title, message, type = 'success') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const iconMap = {
    success: '✓',
    error: '✕',
    warning: '⚠',
    info: 'ℹ'
  };

  const icon = document.createElement('div');
  icon.className = 'toast-icon';
  icon.textContent = iconMap[type] || '•';

  const content = document.createElement('div');
  content.className = 'toast-content';
  const titleElement = document.createElement('div');
  titleElement.className = 'toast-title';
  titleElement.textContent = title;
  const messageElement = document.createElement('div');
  messageElement.className = 'toast-message';
  messageElement.textContent = message;

  content.append(titleElement, messageElement);
  toast.append(icon, content);

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(100%)';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

function isPublicAuthPage(pathname) {
  return pathname === '/' ||
    pathname.endsWith('/index.html') ||
    pathname.endsWith('/login.html') ||
    pathname.endsWith('/register.html');
}

/**
 * Core Request Dispatcher
 */
async function request(endpoint, options = {}) {
  const token = localStorage.getItem('fitmaster_token');

  const headers = {
    'Content-Type': 'application/json',
    ...(token && { Authorization: `Bearer ${token}` }),
    ...options.headers
  };

  const config = {
    ...options,
    headers
  };

  let response;
  try {
    response = await fetch(`${API_BASE}${endpoint}`, config);
  } catch (error) {
    error.isNetworkError = true;
    throw error;
  }

  let responseText;
  try {
    responseText = await response.text();
  } catch (error) {
    error.isNetworkError = true;
    throw error;
  }

  let data = null;
  if (responseText) {
    try {
      data = JSON.parse(responseText);
    } catch {
      if (response.ok) {
        const error = new Error('The server returned an invalid response.');
        error.status = response.status;
        throw error;
      }
      data = { message: responseText.slice(0, 300) };
    }
  }

  if (!response.ok) {
    if (response.status === 401) {
      localStorage.removeItem('fitmaster_token');
      localStorage.removeItem('fitmaster_user');
      clearCachedAccountData();

      const currentPath = window.location.pathname;
      if (!isPublicAuthPage(currentPath)) {
        window.location.href = 'login.html';
      }
    }

    const errorMessage = data?.errors?.[0]?.message || data?.message || 'An unexpected error occurred.';
    const error = new Error(errorMessage);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

function clearCachedAccountData() {
  const accountDataKeys = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (
      key === 'fitmaster_profile' ||
      key?.startsWith('fitmaster_meals_') ||
      key?.startsWith('fitmaster_water_')
    ) {
      accountDataKeys.push(key);
    }
  }
  accountDataKeys.forEach((key) => localStorage.removeItem(key));
}

const api = {
  get: (endpoint) => request(endpoint, { method: 'GET' }),
  post: (endpoint, body) => request(endpoint, { method: 'POST', body: JSON.stringify(body) }),
  put: (endpoint, body) => request(endpoint, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (endpoint) => request(endpoint, { method: 'DELETE' }),
  isNetworkError: (error) => error?.isNetworkError === true,
  clearCachedAccountData
};

// Expose globally for vanilla scripts
window.api = api;
window.showToast = showToast;
