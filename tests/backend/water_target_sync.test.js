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
const { JWT_SECRET } = require('../../backend/src/config/jwt');
const userService = require('../../backend/src/services/user.service');
const waterService = require('../../backend/src/services/water.service');
const progressService = require('../../backend/src/services/progress.service');

function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function offsetLocalDate(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return localDate(result);
}

test('saved hydration target drives water and dashboard calculations without deleting intake', async () => {
  await db.testConnection();
  const suffix = `${process.pid}-${Date.now()}`;
  const inserted = await db.query(
    'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
    ['Water Target Test', `water-target-${suffix}@example.test`, 'test-hash']
  );
  const userId = inserted.insertId;
  const otherInserted = await db.query(
    'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
    ['Other Water User', `other-water-target-${suffix}@example.test`, 'test-hash']
  );
  const otherUserId = otherInserted.insertId;
  const date = localDate();
  const yesterday = offsetLocalDate(new Date(), -1);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const token = jwt.sign({ userId }, JWT_SECRET);
  const otherToken = jwt.sign({ userId: otherUserId }, JWT_SECRET);
  const endpoint = `${baseUrl}/api/water/goal`;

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

    for (const amount of [150, 250, 500, 750]) {
      const intakeResponse = await fetch(`${baseUrl}/api/water`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ amount_ml: amount, date })
      });
      assert.equal(intakeResponse.status, 201);
    }

    const waterStatus = await waterService.getWaterByDate(userId, date);
    assert.equal(waterStatus.target_ml, 3200);
    assert.equal(waterStatus.consumed_ml, 1650);
    assert.equal(waterStatus.remaining_ml, 1550);
    assert.equal(waterStatus.percentage, 51.5625);
    assert.equal(waterStatus.logs.length, 4);

    const ownHistoryResponse = await fetch(`${baseUrl}/api/water?date=${date}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const ownHistory = await ownHistoryResponse.json();
    assert.equal(ownHistory.data.logs.length, 4);
    const otherHistoryResponse = await fetch(`${baseUrl}/api/water?date=${date}`, {
      headers: { Authorization: `Bearer ${otherToken}` }
    });
    const otherHistory = await otherHistoryResponse.json();
    assert.equal(otherHistory.data.consumed_ml, 0);
    assert.deepEqual(otherHistory.data.logs, []);

    const profile = await userService.getUserProfile(userId);
    assert.equal(profile.goal.water_ml, 3200);
    const dashboard = await progressService.getDailyProgress(userId, date);
    assert.deepEqual(dashboard.water, {
      target: 3200,
      consumed: 1650,
      remaining: 1550,
      percentage: 51.5625
    });

    const reloaded = await waterService.getWaterByDate(userId, date);
    assert.equal(reloaded.target_ml, 3200);
    assert.equal(reloaded.logs.length, 4);

    await waterService.addWaterIntake(userId, 750, yesterday);
    await db.query(
      'UPDATE nutrition_goals SET calculated_at = ? WHERE user_id = ?',
      [`${yesterday} 12:00:00`, userId]
    );
    await waterService.updateWaterTarget(userId, 3600);

    const historicalProfile = await userService.getUserProfile(userId, yesterday);
    assert.equal(Number(historicalProfile.goal.water_ml), 3200);
    const historicalWater = await waterService.getWaterByDate(userId, yesterday);
    assert.equal(historicalWater.target_ml, 3200);
    assert.equal(historicalWater.consumed_ml, 750);
    const historicalWaterResponse = await fetch(`${baseUrl}/api/water?date=${yesterday}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const historicalWaterPayload = await historicalWaterResponse.json();
    assert.equal(historicalWaterPayload.data.target_ml, 3200);
    assert.equal(historicalWaterPayload.data.consumed_ml, 750);
    const weeklyHistory = await progressService.getWeeklyProgress(userId, date);
    const previousDay = weeklyHistory.find((day) => day.day_date === yesterday);
    const currentDay = weeklyHistory.find((day) => day.day_date === date);
    assert.equal(previousDay.water, 750);
    assert.equal(previousDay.targets.water_ml, 3200);
    assert.equal(currentDay.water, 1650);
    assert.equal(currentDay.targets.water_ml, 3600);

    const completeWeek = await progressService.getWeeklyProgress(userId, date, true);
    assert.equal(completeWeek.length, 7);
    assert.equal(completeWeek.find((day) => day.day_date === yesterday).targets.water_ml, 3200);
    assert.ok(completeWeek.some((day) => day.water === 0 && day.has_water === false));
    const analyticsResponse = await fetch(
      `${baseUrl}/api/progress/weekly?end_date=${date}&include_empty_days=true`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const analytics = await analyticsResponse.json();
    assert.equal(analytics.data.length, 7);
    assert.equal(
      analytics.data.find((day) => day.day_date === yesterday).targets.water_ml,
      3200
    );
    const emptyAnalyticsResponse = await fetch(
      `${baseUrl}/api/progress/weekly?end_date=${date}&include_empty_days=true`,
      { headers: { Authorization: `Bearer ${otherToken}` } }
    );
    const emptyAnalytics = await emptyAnalyticsResponse.json();
    assert.ok(emptyAnalytics.data.every((day) => day.has_water === false));
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await db.query('DELETE FROM users WHERE user_id IN (?, ?)', [userId, otherUserId]);
  }
});
