const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createAuthPage(pathname, token, sessionResponse) {
  const storage = new Map(token ? [['fitmaster_token', token]] : []);
  let readyHandler;
  const classNames = new Set();
  const document = {
    documentElement: {
      classList: {
        add: (value) => classNames.add(value),
        remove: (value) => classNames.delete(value)
      }
    },
    addEventListener: (eventName, callback) => {
      if (eventName === 'DOMContentLoaded') readyHandler = callback;
    },
    getElementById: () => null,
    querySelectorAll: () => []
  };
  const localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key)
  };
  const window = { location: { pathname, href: '' } };
  const context = {
    document,
    localStorage,
    window,
    api: {
      get: async () => {
        if (sessionResponse instanceof Error) throw sessionResponse;
        return sessionResponse;
      },
      clearCachedAccountData() {}
    },
    showToast() {},
    console
  };
  const source = fs.readFileSync(path.join(__dirname, '../../frontend/js/auth.js'), 'utf8');
  vm.runInNewContext(source, context);

  return {
    async load() {
      await readyHandler();
      return { storage, window, classNames };
    }
  };
}

test('unauthenticated private pages redirect to login', async () => {
  const page = createAuthPage('/dashboard.html', null, null);
  const { window } = await page.load();
  assert.equal(window.location.href, 'login.html');
});

test('invalid saved sessions are cleared without bypassing the auth landing page', async () => {
  const expiredError = new Error('Authentication token has expired.');
  expiredError.status = 401;
  const page = createAuthPage('/login.html', 'expired-token', expiredError);
  const { storage, window } = await page.load();
  assert.equal(storage.has('fitmaster_token'), false);
  assert.equal(window.location.href, '');
});

test('valid saved sessions redirect from the public landing page to the dashboard', async () => {
  const page = createAuthPage('/index.html', 'valid-token', {
    data: { user: { userId: 7, name: 'FitMaster User', email: 'user@gmail.com' } }
  });
  const { storage, window } = await page.load();
  assert.equal(storage.get('fitmaster_user'), JSON.stringify({
    userId: 7,
    name: 'FitMaster User',
    email: 'user@gmail.com'
  }));
  assert.equal(window.location.href, 'dashboard.html');
});
