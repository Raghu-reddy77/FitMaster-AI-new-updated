/**
 * Hydration target persistence and progress synchronization tests.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const os = require('node:os');
const path = require('node:path');

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.SQLITE_FILE = path.join(os.tmpdir(), `fitmaster-water-target-${process.pid}.sqlite`);

const db = require('../../backend/src/config/database');
const app = require('../../backend/src/app');
const jwt = require('../../backend/node_modules/jsonwebtoken');
const userService = require('../../backend/src/services/user.service');
const waterService = require('../../backend/src/services/water.service');
const progressService = require('../../backend/src/services/progress.service');

function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

test('saved hydration target drives water and dashboard calculations without deleting intake', async () => {
  await db.testConnection();
  const suffix = `${process.pid}-${Date.now()}`;
  const inserted = await db.query(
    'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
    ['Water Target Test', `water-target-${suffix}@example.test`, 'test-hash']
  );
  const userId = inserted.insertId;
  const date = localDate();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const token = jwt.sign(
    { userId },
    process.env.JWT_SECRET || 'fitmaster_super_secret_jwt_key_2026_academic_project'
  );
  const endpoint = `http://127.0.0.1:${server.address().port}/api/water/goal`;

  try {
    await db.query(
      `INSERT INTO nutrition_goals
       (user_id, daily_calories, protein_g, carbs_g, fat_g, water_ml, bmi, bmr, tdee)
       VALUES (?, 2000, 140, 220, 60, 2500, 22, 1600, 2000)`,
      [userId]
    );

    const updateResponse = await fetch(endpoint, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ target_ml: 3200 })
    });
    const updatePayload = await updateResponse.json();
    assert.equal(updateResponse.status, 200);
    assert.equal(updatePayload.data.target_ml, 3200);

    const invalidResponse = await fetch(endpoint, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ target_ml: 5000 })
    });
    assert.equal(invalidResponse.status, 422);

    const emptyDay = await waterService.getWaterByDate(userId, date);
    assert.equal(emptyDay.target_ml, 3200);
    assert.equal(emptyDay.consumed_ml, 0);
    assert.equal(emptyDay.remaining_ml, 3200);
    assert.equal(emptyDay.percentage, 0);

    await waterService.addWaterIntake(userId, 500, date);
    const waterStatus = await waterService.getWaterByDate(userId, date);
    assert.equal(waterStatus.target_ml, 3200);
    assert.equal(waterStatus.consumed_ml, 500);
    assert.equal(waterStatus.remaining_ml, 2700);
    assert.equal(waterStatus.percentage, 15.625);
    assert.equal(waterStatus.logs.length, 1);

    const profile = await userService.getUserProfile(userId);
    assert.equal(profile.goal.water_ml, 3200);
    const dashboard = await progressService.getDailyProgress(userId, date);
    assert.deepEqual(dashboard.water, {
      target: 3200,
      consumed: 500,
      remaining: 2700,
      percentage: 15.625
    });

    const reloaded = await waterService.getWaterByDate(userId, date);
    assert.equal(reloaded.target_ml, 3200);
    assert.equal(reloaded.logs.length, 1);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await db.query('DELETE FROM users WHERE user_id = ?', [userId]);
  }
});
