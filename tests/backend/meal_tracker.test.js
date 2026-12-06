const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { migrateMealItemSchema } = require('../../backend/src/config/mealItemSchemaMigration');

process.env.NODE_ENV = 'test';
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.SQLITE_FILE = path.join(os.tmpdir(), `fitmaster-meal-tracker-${process.pid}.sqlite`);
const db = require('../../backend/src/config/database');
const { logMeal, getMealsByDate, updateMealItem, deleteMealItem } = require('../../backend/src/services/meal.service');
const { createCustomFood, deleteCustomFood } = require('../../backend/src/services/customFood.service');

global.window = global;
require('../../frontend/js/meal-draft');
const { MealDraft } = global;

process.on('exit', () => {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(`${process.env.SQLITE_FILE}${suffix}`);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
});

function createLegacySchemaPool() {
  const columns = new Map([
    ['meal_id', { COLUMN_NAME: 'meal_id', IS_NULLABLE: 'NO' }],
    ['food_id', { COLUMN_NAME: 'food_id', IS_NULLABLE: 'NO' }]
  ]);
  const indexes = new Set(['PRIMARY', 'idx_meal_items_food']);
  const foreignKeys = new Set(['fk_items_meal', 'fk_items_food']);
  const statements = [];

  return {
    statements,
    async query(sql) {
      statements.push(sql);
      if (/SELECT mi\.meal_item_id[\s\S]*FROM meal_items mi/i.test(sql) ||
          /WHERE mi\.historical_food_name IS NULL/i.test(sql)) {
        return [[
          { meal_item_id: 1, food_name: 'Legacy Regular Food' },
          { meal_item_id: 2, food_name: 'Legacy Custom Food' }
        ], []];
      }
      if (/GROUP BY user_id, meal_date, meal_type/i.test(sql)) {
        return [[], []];
      }
      if (/FROM meals m[\s\S]*JOIN meals k/i.test(sql)) {
        return [[], []];
      }
      if (/INFORMATION_SCHEMA\.COLUMNS/i.test(sql)) {
        return [[...columns.values()], []];
      }
      if (/INFORMATION_SCHEMA\.STATISTICS/i.test(sql)) {
        if (/TABLE_NAME = 'meals'/i.test(sql) && /uq_meals_user_date_type/i.test(sql)) {
          return [indexes.has('uq_meals_user_date_type')
            ? [{ INDEX_NAME: 'uq_meals_user_date_type' }]
            : [], []];
        }
        return [indexes.has('idx_meal_items_custom_food')
          ? [{ INDEX_NAME: 'idx_meal_items_custom_food' }]
          : [], []];
      }
      if (/INFORMATION_SCHEMA\.KEY_COLUMN_USAGE/i.test(sql)) {
        return [foreignKeys.has('fk_items_custom_food')
          ? [{ CONSTRAINT_NAME: 'fk_items_custom_food' }]
          : [], []];
      }
      if (/ADD COLUMN custom_food_id/i.test(sql)) {
        columns.set('custom_food_id', { COLUMN_NAME: 'custom_food_id', IS_NULLABLE: 'YES' });
      } else if (/ADD COLUMN historical_food_name/i.test(sql)) {
        columns.set('historical_food_name', { COLUMN_NAME: 'historical_food_name', IS_NULLABLE: 'YES' });
      } else if (/MODIFY COLUMN food_id INT NULL/i.test(sql)) {
        columns.set('food_id', { COLUMN_NAME: 'food_id', IS_NULLABLE: 'YES' });
      } else if (/ADD INDEX idx_meal_items_custom_food/i.test(sql)) {
        indexes.add('idx_meal_items_custom_food');
      } else if (/ADD UNIQUE KEY uq_meals_user_date_type/i.test(sql)) {
        indexes.add('uq_meals_user_date_type');
      } else if (/ADD CONSTRAINT fk_items_custom_food/i.test(sql)) {
        foreignKeys.add('fk_items_custom_food');
      }
      return [{ affectedRows: 0 }, []];
    }
  };
}

test('meal item migration upgrades a legacy schema and is idempotent', async () => {
  const pool = createLegacySchemaPool();

  const changes = await migrateMealItemSchema(pool);
  assert.deepEqual(changes, [
    'added meal_items.historical_food_name',
    'added meal_items.custom_food_id',
    'made meal_items.food_id nullable',
    'indexed meal_items.custom_food_id',
    'linked meal_items.custom_food_id to custom_foods',
    'added uq_meals_user_date_type'
  ]);
  assert.deepEqual(await migrateMealItemSchema(pool), []);
  assert.ok(pool.statements.every((sql) => !/^\s*(DROP|TRUNCATE|DELETE\s+FROM)\b/im.test(sql)));
});

test('meal draft stages repeated foods and recalculates totals after editing/removing', () => {
  const oats = {
    food_id: 36,
    food_name: 'Rolled Oats',
    calories_per_100g: 379,
    protein_per_100g: 13.15,
    carbs_per_100g: 67.7,
    fat_per_100g: 6.52,
    fibre_per_100g: 10.1
  };
  const first = MealDraft.createItem(oats, 100);
  const second = MealDraft.createItem(oats, 50);
  let items = [first, second];

  assert.notEqual(first.draft_id, second.draft_id);
  assert.equal(MealDraft.calculateTotals(items).calories, 568.5);
  items = MealDraft.updateQuantity(items, first.draft_id, 120);
  assert.equal(items.find((item) => item.quantity_grams === 120).calories, 454.8);
  items = MealDraft.removeItem(items, second.draft_id);
  assert.deepEqual(MealDraft.toApiItems(items), [{ food_id: 36, quantity_grams: 120 }]);
  assert.equal(MealDraft.calculateTotals(items).fibre, 12.12);
});

test('meal draft supports custom food references and rejects invalid quantities', () => {
  const custom = MealDraft.createItem({
    custom_food_id: 7,
    food_name: 'Homemade Dal',
    calories_per_100g: 120,
    protein_per_100g: 8,
    carbs_per_100g: 20,
    fat_per_100g: 1,
    fibre_per_100g: 5
  }, 125.5);

  assert.deepEqual(MealDraft.toApiItems([custom]), [
    { custom_food_id: 7, quantity_grams: 125.5 }
  ]);
  assert.equal(MealDraft.calculateTotals([custom]).calories, 150.6);
  assert.throws(() => MealDraft.createItem({ food_id: 1, food_name: 'Food' }, 0));
  assert.throws(() => MealDraft.updateQuantity([custom], custom.draft_id, 5001));
});

test('meal service transaction persists repeated and custom foods with correct totals', async () => {
  await db.testConnection();
  const suffix = `${process.pid}-${Date.now()}`;
  const users = [];
  try {
    const owner = await db.query(
      'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
      ['Meal Test Owner', `meal-owner-${suffix}@gmail.com`, 'test-hash']
    );
    const other = await db.query(
      'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
      ['Meal Test Other', `meal-other-${suffix}@gmail.com`, 'test-hash']
    );
    users.push(owner.insertId, other.insertId);
    const food = await db.query(
      `INSERT INTO foods (food_name, category, calories_per_100g, protein_per_100g,
        carbs_per_100g, fat_per_100g, fibre_per_100g, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ['Meal Test Grain', 'Test', 100, 10, 20, 5, 3, 'Test']
    );
    const customFood = await createCustomFood(owner.insertId, {
      food_name: 'Meal Test Custom',
      calories_per_100g: 200,
      protein_per_100g: 20,
      carbs_per_100g: 40,
      fat_per_100g: 10,
      fibre_per_100g: 4
    });

    await logMeal(owner.insertId, {
      meal_date: '2025-01-03',
      meal_type: 'breakfast',
      items: [
        { food_id: food.insertId, quantity_grams: 100 },
        { food_id: food.insertId, quantity_grams: 50 },
        { custom_food_id: customFood.custom_food_id, quantity_grams: 25 }
      ]
    });
    await logMeal(owner.insertId, {
      meal_date: '2025-01-03',
      meal_type: 'breakfast',
      items: [{ food_id: food.insertId, quantity_grams: 25 }]
    });
    await logMeal(owner.insertId, {
      meal_date: '2025-01-03',
      meal_type: 'lunch',
      items: [{ food_id: food.insertId, quantity_grams: 40 }]
    });
    await logMeal(owner.insertId, {
      meal_date: '2025-01-03',
      meal_type: 'lunch',
      items: [{ food_id: food.insertId, quantity_grams: 60 }]
    });

    const saved = await getMealsByDate(owner.insertId, '2025-01-03');
    assert.equal(saved.meals.length, 2);
    assert.equal(saved.meals[0].items.length, 4);
    const savedNames = await db.query(
      'SELECT historical_food_name FROM meal_items WHERE meal_id = ? ORDER BY meal_item_id',
      [saved.meals[0].meal_id]
    );
    assert.deepEqual(
      savedNames.map((item) => item.historical_food_name),
      ['Meal Test Grain', 'Meal Test Grain', 'Meal Test Custom', 'Meal Test Grain']
    );
    assert.deepEqual(saved.daily_totals, {
      calories: 325,
      protein: 32.5,
      carbs: 65,
      fat: 16.25,
      fibre: 9.25
    });
    const firstItem = saved.meals[0].items[0];
    await updateMealItem(owner.insertId, firstItem.meal_item_id, 200);
    await updateMealItem(owner.insertId, firstItem.meal_item_id, 33);
    await updateMealItem(owner.insertId, firstItem.meal_item_id, 100);
    const edited = await getMealsByDate(owner.insertId, '2025-01-03');
    assert.equal(
      edited.meals[0].items.find((item) => item.meal_item_id === firstItem.meal_item_id).quantity_grams,
      100
    );
    const repeatedEditItem = edited.meals[0].items.find((item) => item.meal_item_id === firstItem.meal_item_id);
    assert.equal(repeatedEditItem.calories, 100);
    assert.equal(repeatedEditItem.protein, 10);
    assert.equal(repeatedEditItem.carbs, 20);
    assert.equal(repeatedEditItem.fat, 5);
    await deleteMealItem(owner.insertId, firstItem.meal_item_id);
    const removed = await getMealsByDate(owner.insertId, '2025-01-03');
    assert.equal(removed.meals[0].items.length, 3);
    await assert.rejects(
      deleteCustomFood(owner.insertId, customFood.custom_food_id),
      /used in saved meals/
    );

    await assert.rejects(
      logMeal(other.insertId, {
        meal_date: '2025-01-03',
        meal_type: 'breakfast',
        items: [{ custom_food_id: customFood.custom_food_id, quantity_grams: 50 }]
      }),
      /Custom food not found or access denied/
    );
    assert.equal((await getMealsByDate(other.insertId, '2025-01-03')).meals.length, 0);
    assert.equal((await getMealsByDate(owner.insertId, '2025-01-03')).meals.length, 2);
  } finally {
    if (users.length) {
      await db.query(`DELETE FROM users WHERE user_id IN (${users.map(() => '?').join(',')})`, users);
    }
  }
});

test('meal service retries a transient TiDB transaction write conflict without duplicating items', async () => {
  await db.testConnection();
  const suffix = `${process.pid}-${Date.now()}`;
  const owner = await db.query(
    'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
    ['Meal Retry Test Owner', `meal-retry-${suffix}@gmail.com`, 'test-hash']
  );
  const food = await db.query(
    `INSERT INTO foods (food_name, category, calories_per_100g, protein_per_100g,
      carbs_per_100g, fat_per_100g, fibre_per_100g, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ['Meal Retry Test Food', 'Test', 100, 10, 20, 5, 3, 'Test']
  );
  const originalGetConnection = db.getConnection;
  let mealItemInsertAttempts = 0;

  db.getConnection = async () => {
    const connection = await originalGetConnection();
    return {
      beginTransaction: () => connection.beginTransaction(),
      commit: () => connection.commit(),
      rollback: () => connection.rollback(),
      release: () => connection.release(),
      query: async (sql, params) => {
        if (/INSERT INTO meal_items/i.test(sql)) {
          mealItemInsertAttempts += 1;
          if (mealItemInsertAttempts === 1) {
            const error = new Error('transaction aborted: [kv:9007]Write conflict');
            error.errno = 9007;
            throw error;
          }
        }
        return connection.query(sql, params);
      }
    };
  };

  try {
    await logMeal(owner.insertId, {
      meal_date: '2025-01-04',
      meal_type: 'dinner',
      items: [{ food_id: food.insertId, quantity_grams: 100 }]
    });

    assert.equal(mealItemInsertAttempts, 2);
    const saved = await getMealsByDate(owner.insertId, '2025-01-04');
    assert.equal(saved.meals.length, 1);
    assert.equal(saved.meals[0].items.length, 1);
    assert.equal(saved.meals[0].total_calories, 100);
  } finally {
    db.getConnection = originalGetConnection;
    await db.query('DELETE FROM users WHERE user_id = ?', [owner.insertId]);
    await db.query('DELETE FROM foods WHERE food_id = ?', [food.insertId]);
  }
});
