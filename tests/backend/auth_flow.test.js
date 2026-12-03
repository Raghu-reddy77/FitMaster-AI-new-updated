const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const os = require('node:os');
const path = require('node:path');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'fitmaster-auth-flow-test-secret';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.SQLITE_FILE = path.join(os.tmpdir(), `fitmaster-auth-flow-${process.pid}.sqlite`);

const db = require('../../backend/src/config/database');
const app = require('../../backend/src/app');
const jwt = require('../../backend/node_modules/jsonwebtoken');
const { JWT_SECRET } = require('../../backend/src/config/jwt');
const bcrypt = require('../../backend/node_modules/bcryptjs');

test('authentication registration, login, and session validation enforce account rules', async (t) => {
  await db.testConnection();
  const demoUsers = await db.query('SELECT user_id FROM users WHERE email = ?', ['demo@fitmaster.ai']);
  assert.equal(demoUsers.length, 0);
  const suffix = `${process.pid}-${Date.now()}`;
  const email = `auth-flow-${suffix}@gmail.com`;
  let userId;
  const createdUserIds = [];
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const request = (method, endpoint, body, token) => fetch(`${baseUrl}${endpoint}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const register = (overrides = {}) => request('POST', '/api/auth/register', {
    name: 'Authentication Test',
    email,
    password: 'Raghu@1234',
    confirmPassword: 'Raghu@1234',
    ...overrides
  });

  try {
    const rootResponse = await fetch(`${baseUrl}/`);
    assert.equal(rootResponse.status, 200);
    assert.match(await rootResponse.text(), /Create Account/);

    assert.equal((await request('GET', '/api/auth/session')).status, 401);

    const createdResponse = await register({ email: `  ${email.toUpperCase()}  ` });
    assert.equal(createdResponse.status, 201);
    const created = await createdResponse.json();
    assert.equal(created.data.user.email, email);
    assert.equal(created.data.user.password, undefined);
    assert.equal(created.data.user.password_hash, undefined);
    userId = created.data.user.userId;
    createdUserIds.push(userId);
    const storedUsers = await db.query(
      'SELECT email, password_hash FROM users WHERE user_id = ?',
      [userId]
    );
    assert.equal(storedUsers[0].email, email);
    assert.notEqual(storedUsers[0].password_hash, 'Raghu@1234');
    assert.equal(await bcrypt.compare('Raghu@1234', storedUsers[0].password_hash), true);

    const maxLengthPassword = `A${'a'.repeat(61)}1@`;
    assert.equal(maxLengthPassword.length, 64);
    const maxPasswordResponse = await register({
      email: `max-password-${suffix}@gmail.com`,
      password: maxLengthPassword,
      confirmPassword: maxLengthPassword
    });
    assert.equal(maxPasswordResponse.status, 201);
    createdUserIds.push((await maxPasswordResponse.json()).data.user.userId);

    const loginResponse = await request('POST', '/api/auth/login', {
      email: ` ${email.toUpperCase()} `,
      password: 'Raghu@1234'
    });
    assert.equal(loginResponse.status, 200);
    const login = await loginResponse.json();
    assert.equal(login.data.user.email, email);
    assert.equal(JSON.stringify(login).includes(storedUsers[0].password_hash), false);
    assert.equal((await request('GET', '/api/auth/session', null, login.data.token)).status, 200);

    const invalidLogin = await request('POST', '/api/auth/login', {
      email,
      password: 'WrongPassword@123'
    });
    assert.equal(invalidLogin.status, 401);

    const expiredToken = jwt.sign({ userId, email, name: 'Authentication Test' }, JWT_SECRET, {
      expiresIn: '-1s',
      algorithm: 'HS256'
    });
    assert.equal((await request('GET', '/api/auth/session', null, expiredToken)).status, 401);
    assert.equal((await request('GET', '/api/auth/session', null, 'invalid-token')).status, 401);
    const missingAccountToken = jwt.sign({
      userId: 999999999,
      email,
      name: 'Authentication Test'
    }, JWT_SECRET, { algorithm: 'HS256' });
    assert.equal((await request('GET', '/api/auth/session', null, missingAccountToken)).status, 401);

    const invalidEmails = [
      'raghu@female.com',
      'user@yahoo.com',
      'user@gmail',
      'user@gmail.co',
      'user@gmail.com.invalid',
      'usergmail.com'
    ];
    for (const invalidEmail of invalidEmails) {
      const response = await register({ email: invalidEmail });
      assert.equal(response.status, 422, `Expected ${invalidEmail} to be rejected`);
      const body = await response.json();
      assert.ok(body.errors.some((error) => error.message === 'Please enter a valid Gmail address.'));
    }

    const weakPasswords = [
      'Raghu123',
      'raghu@123',
      'RAGHU@123',
      'Raghu@abc',
      'Ra@12',
      'Raghu @1234',
      `Raghu@${'1'.repeat(65)}`
    ];
    for (const password of weakPasswords) {
      const response = await register({ email: `weak-${suffix}@gmail.com`, password, confirmPassword: password });
      assert.equal(response.status, 422, `Expected weak password to be rejected`);
    }

    const mismatch = await register({
      email: `mismatch-${suffix}@gmail.com`,
      confirmPassword: 'Different@123'
    });
    assert.equal(mismatch.status, 422);
    assert.ok((await mismatch.json()).errors.some((error) => error.message === 'Passwords do not match.'));

    assert.equal((await register()).status, 409);
  } finally {
    if (createdUserIds.length) {
      await db.query(
        `DELETE FROM users WHERE user_id IN (${createdUserIds.map(() => '?').join(', ')})`,
        createdUserIds
      );
    }
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
