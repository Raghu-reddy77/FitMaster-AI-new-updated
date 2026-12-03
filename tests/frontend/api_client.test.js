const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('API client distinguishes network failures and clears cached account data after 401', async () => {
  const storage = new Map([
    ['fitmaster_token', 'expired-token'],
    ['fitmaster_user', '{"userId":1}'],
    ['fitmaster_profile', '{"goals":{"water_ml":3200}}'],
    ['fitmaster_meals_2026-05-01', '[]'],
    ['fitmaster_water_2026-05-01', '500'],
    ['fitmaster_bot_chat_1', '[]']
  ]);
  const localStorage = {
    get length() { return storage.size; },
    key(index) { return [...storage.keys()][index] ?? null; },
    getItem(key) { return storage.get(key) ?? null; },
    setItem(key, value) { storage.set(key, value); },
    removeItem(key) { storage.delete(key); }
  };
  const window = { location: { pathname: '/dashboard.html', href: '' } };
  const context = {
    document: {},
    localStorage,
    window,
    fetch: async () => ({ ok: true, status: 200, text: async () => '{"data":{"value":1}}' })
  };
  const source = fs.readFileSync(path.join(__dirname, '../../frontend/js/api.js'), 'utf8');
  vm.runInNewContext(source, context);

  const successfulResponse = await context.window.api.get('/health');
  assert.equal(successfulResponse.data.value, 1);

  context.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(context.window.api.get('/water'), (error) => {
    assert.equal(context.window.api.isNetworkError(error), true);
    return true;
  });

  context.fetch = async () => ({
    ok: false,
    status: 500,
    text: async () => '{"success":false,"message":"Database unavailable"}'
  });
  await assert.rejects(context.window.api.get('/water'), (error) => {
    assert.equal(error.status, 500);
    assert.equal(context.window.api.isNetworkError(error), false);
    return true;
  });

  context.fetch = async () => ({
    ok: false,
    status: 422,
    text: async () => JSON.stringify({
      success: false,
      message: 'Validation failed. Please verify the provided request data.',
      errors: [{ field: 'email', message: 'Please enter a valid Gmail address.' }]
    })
  });
  await assert.rejects(context.window.api.post('/auth/register', {}), (error) => {
    assert.equal(error.message, 'Please enter a valid Gmail address.');
    return true;
  });

  context.fetch = async () => ({
    ok: false,
    status: 401,
    text: async () => '{"success":false,"message":"Token expired"}'
  });
  await assert.rejects(context.window.api.get('/water'));
  assert.equal(storage.has('fitmaster_token'), false);
  assert.equal(storage.has('fitmaster_user'), false);
  assert.equal(storage.has('fitmaster_profile'), false);
  assert.equal(storage.has('fitmaster_meals_2026-05-01'), false);
  assert.equal(storage.has('fitmaster_water_2026-05-01'), false);
  assert.equal(storage.has('fitmaster_bot_chat_1'), true);
  assert.equal(window.location.href, 'login.html');
});
