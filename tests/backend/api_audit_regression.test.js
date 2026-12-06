const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const os = require('node:os');
const path = require('node:path');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'api-audit-regression-test-secret';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.SQLITE_FILE = path.join(os.tmpdir(), `fitmaster-api-audit-${process.pid}.sqlite`);
process.env.AI_SERVICE_URL = 'http://ai-service.test';
process.env.AI_SERVICE_API_KEY = 'api-audit-service-test-key';
process.env.CLIENT_URL = 'https://fitmaster.example';

const db = require('../../backend/src/config/database');
const app = require('../../backend/src/app');
const jwt = require('../../backend/node_modules/jsonwebtoken');
const { JWT_SECRET } = require('../../backend/src/config/jwt');
const { startServer } = require('../../backend/src/server');

test('API guards production database fallback, validates writes, and isolates user records', async () => {
  process.env.NODE_ENV = 'production';
  process.env.DB_USER = 'api-audit-user';
  process.env.DB_NAME = 'api_audit';
  delete process.env.DB_PASSWORD;
  await assert.rejects(startServer(), /DB_PASSWORD/);
  await assert.rejects(db.testConnection(), /SQLite fallback is disabled in production/);
  assert.equal(db.activeDriver, 'uninitialized');

  process.env.NODE_ENV = 'test';
  await db.testConnection();

  const suffix = `${process.pid}-${Date.now()}`;
  const firstUser = await db.query(
    'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
    ['API Audit One', `api-audit-one-${suffix}@example.test`, 'test-hash']
  );
  const secondUser = await db.query(
    'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
    ['API Audit Two', `api-audit-two-${suffix}@example.test`, 'test-hash']
  );
  const userId = firstUser.insertId;
  const otherUserId = secondUser.insertId;
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  let server;

  try {
    await db.query(
      `INSERT INTO nutrition_goals
       (user_id, daily_calories, protein_g, carbs_g, fat_g, water_ml, bmi, bmr, tdee)
       VALUES (?, 2000, 140, 220, 60, 2500, 22, 1600, 2000)`,
      [userId]
    );
    const food = await db.query(
      `INSERT INTO foods
       (food_name, category, calories_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, fibre_per_100g, source)
       VALUES ('API Audit Food', 'Test', 100, 10, 20, 2, 1, 'test')`
    );

    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
    const token = jwt.sign({ userId }, JWT_SECRET);
    const otherToken = jwt.sign({ userId: otherUserId }, JWT_SECRET);
    const request = (method, endpoint, body, authToken = token) => fetch(`${baseUrl}${endpoint}`, {
      method,
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });

    assert.equal((await request('GET', '/health', null, null)).status, 200);
    const allowedOrigin = await fetch(`${baseUrl}/health`, {
      headers: { Origin: process.env.CLIENT_URL }
    });
    assert.equal(allowedOrigin.headers.get('access-control-allow-origin'), process.env.CLIENT_URL);
    const deniedOrigin = await fetch(`${baseUrl}/health`, {
      headers: { Origin: 'https://untrusted.example' }
    });
    assert.equal(deniedOrigin.headers.get('access-control-allow-origin'), null);
    assert.equal((await request('GET', '/water', null, null)).status, 401);
    assert.equal((await request('GET', '/water?date=not-a-date', null)).status, 422);

    const invalidWater = await request('POST', '/water', { amount_ml: -5, date });
    assert.equal(invalidWater.status, 422);
    const goalResponse = await request('PUT', '/water/goal', { target_ml: 3200 });
    assert.equal(goalResponse.status, 200);
    const waterResponse = await request('POST', '/water', { amount_ml: 500, date });
    assert.equal(waterResponse.status, 201);
    const waterData = (await (await request('GET', `/water?date=${date}`, null)).json()).data;
    assert.equal(waterData.target_ml, 3200);
    assert.equal(waterData.consumed_ml, 500);
    assert.equal(waterData.remaining_ml, 2700);
    assert.equal(waterData.percentage, 15.625);

    const invalidMeal = await request('POST', '/meals', {
      meal_date: date,
      meal_type: 'breakfast',
      items: [{ food_id: food.insertId, quantity_grams: 0 }]
    });
    assert.equal(invalidMeal.status, 422);
    const mealResponse = await request('POST', '/meals', {
      meal_date: date,
      meal_type: 'breakfast',
      items: [{ food_id: food.insertId, quantity_grams: 100 }]
    });
    assert.equal(mealResponse.status, 201);
    const ownMeals = (await (await request('GET', `/meals?date=${date}`, null)).json()).data;
    assert.equal(ownMeals.meals.length, 1);
    const otherMeals = (await (await request('GET', `/meals?date=${date}`, null, otherToken)).json()).data;
    assert.equal(otherMeals.meals.length, 0);

    const customFoodResponse = await request('POST', '/foods/custom', {
      food_name: 'Private API Audit Food',
      calories_per_100g: 100,
      protein_per_100g: 5,
      ingredients: [{ name: 'Oats', quantity_g: 30 }],
      is_estimated: true
    });
    assert.equal(customFoodResponse.status, 201);
    const customFoodId = (await customFoodResponse.json()).data.custom_food_id;
    const foreignDelete = await request('DELETE', `/foods/custom/${customFoodId}`, null, otherToken);
    assert.equal(foreignDelete.status, 404);
    const updateResponse = await request('PUT', `/foods/custom/${customFoodId}`, {
      ingredients: [],
      is_estimated: false
    });
    assert.equal(updateResponse.status, 200);
    const updatedFood = (await updateResponse.json()).data;
    assert.deepEqual(updatedFood.ingredients, []);
    assert.equal(updatedFood.is_estimated, false);

    const privateChart = await request('GET', `/analytics/static/daily_calories_${userId}.png`, null, otherToken);
    assert.equal(privateChart.status, 404);

    const originalFetch = global.fetch;
    const proxyUserId = 999999;
    const proxyToken = jwt.sign({ userId: proxyUserId }, JWT_SECRET);
    global.fetch = async (input, options) => {
      if (String(input).startsWith(baseUrl)) return originalFetch(input, options);
      assert.equal(String(input), `http://ai-service.test/analytics/static/daily_calories_${proxyUserId}.png`);
      assert.equal(options.headers['X-Internal-Api-Key'], process.env.AI_SERVICE_API_KEY);
      return {
        ok: true,
        status: 200,
        headers: { get: (name) => (name === 'content-type' ? 'image/png' : null) },
        arrayBuffer: async () => Uint8Array.from([137, 80, 78, 71]).buffer
      };
    };
    try {
      const chartResponse = await request(
        'GET',
        `/analytics/static/daily_calories_${proxyUserId}.png`,
        null,
        proxyToken
      );
      assert.equal(chartResponse.status, 200);
      assert.equal(chartResponse.headers.get('content-type'), 'image/png');
      assert.deepEqual([...new Uint8Array(await chartResponse.arrayBuffer())], [137, 80, 78, 71]);
    } finally {
      global.fetch = originalFetch;
    }
  } finally {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
    await db.query('DELETE FROM users WHERE user_id IN (?, ?)', [userId, otherUserId]);
  }
});
