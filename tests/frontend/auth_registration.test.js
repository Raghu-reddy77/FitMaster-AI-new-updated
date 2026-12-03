const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createRegistrationPage() {
  const elements = {
    'auth-error-banner': { textContent: '', style: {} },
    'register-form': {
      addEventListener(eventName, callback) {
        if (eventName === 'submit') submitHandler = callback;
      }
    },
    'register-name': { value: '  FitMaster User  ' },
    'register-email': { value: '  USER@GMAIL.COM  ' },
    'register-password': { value: 'Raghu@1234' },
    'register-confirm-password': { value: 'Raghu@1234' },
    'register-submit-btn': { disabled: false, innerHTML: 'Create Free Account' }
  };
  let submitHandler;
  const storage = new Map();
  const window = { location: { pathname: '/register.html', href: '' } };
  const document = {
    documentElement: { classList: { add() {}, remove() {} } },
    addEventListener(eventName, callback) {
      if (eventName === 'DOMContentLoaded') this.readyHandler = callback;
    },
    getElementById: (id) => elements[id] || null,
    querySelectorAll: () => []
  };
  const apiCalls = [];
  const context = {
    document,
    window,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key)
    },
    api: {
      get: async () => { throw new Error('No session'); },
      post: async (...args) => {
        apiCalls.push(args);
        return { data: { token: 'new-token', user: { userId: 1, name: 'FitMaster User', email: 'user@gmail.com' } } };
      },
      clearCachedAccountData() {}
    },
    showToast() {},
    console
  };
  const source = fs.readFileSync(path.join(__dirname, '../../frontend/js/auth.js'), 'utf8');
  vm.runInNewContext(source, context);

  return {
    elements,
    apiCalls,
    storage,
    window,
    async initialize() {
      await document.readyHandler();
    },
    async submit() {
      await submitHandler({ preventDefault() {} });
    }
  };
}

test('registration rejects invalid client input and submits normalized valid Gmail credentials', async () => {
  const page = createRegistrationPage();
  await page.initialize();

  page.elements['register-email'].value = 'raghu@female.com';
  await page.submit();
  assert.equal(page.elements['auth-error-banner'].textContent, 'Please enter a valid Gmail address.');
  assert.equal(page.apiCalls.length, 0);

  page.elements['register-email'].value = '  USER@GMAIL.COM  ';
  page.elements['register-password'].value = 'Raghu123';
  page.elements['register-confirm-password'].value = 'Raghu123';
  await page.submit();
  assert.match(page.elements['auth-error-banner'].textContent, /8–64 characters/);
  assert.equal(page.apiCalls.length, 0);

  page.elements['register-password'].value = 'Raghu@1234';
  page.elements['register-confirm-password'].value = 'Other@1234';
  await page.submit();
  assert.equal(page.elements['auth-error-banner'].textContent, 'Passwords do not match.');
  assert.equal(page.apiCalls.length, 0);

  page.elements['register-confirm-password'].value = 'Raghu@1234';
  await page.submit();
  assert.equal(page.apiCalls.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(page.apiCalls[0][1])), {
    name: 'FitMaster User',
    email: 'user@gmail.com',
    password: 'Raghu@1234',
    confirmPassword: 'Raghu@1234'
  });
  assert.equal(page.storage.get('fitmaster_token'), 'new-token');
  assert.equal(page.window.location.href, 'profile.html');
});
