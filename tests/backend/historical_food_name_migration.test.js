const test = require('node:test');
const assert = require('node:assert/strict');
const { ensureHistoricalFoodNameColumn } = require('../../backend/src/config/historicalFoodNameSchemaMigration');

function createProductionConnection(selectedDatabase = 'fitmaster_ai') {
  const queries = [];
  let column = null;

  return {
    queries,
    async query(sql) {
      queries.push(sql);
      if (/SELECT DATABASE\(\)/i.test(sql)) {
        return [[{ selected_database: selectedDatabase }], []];
      }
      if (/INFORMATION_SCHEMA\.TABLES/i.test(sql)) {
        return [[{ TABLE_NAME: 'meal_items' }], []];
      }
      if (/INFORMATION_SCHEMA\.COLUMNS/i.test(sql)) {
        return [column ? [column] : [], []];
      }
      if (/^ALTER TABLE meal_items ADD COLUMN historical_food_name VARCHAR\(255\) NULL$/i.test(sql.trim())) {
        column = {
          COLUMN_NAME: 'historical_food_name',
          DATA_TYPE: 'varchar',
          CHARACTER_MAXIMUM_LENGTH: 255,
          IS_NULLABLE: 'YES'
        };
        return [{ affectedRows: 0 }, []];
      }
      throw new Error(`Unexpected migration SQL: ${sql}`);
    }
  };
}

test('production meal-item migration adds only the nullable historical name column and is idempotent', async () => {
  const connection = createProductionConnection();

  assert.equal(await ensureHistoricalFoodNameColumn(connection), true);
  assert.equal(await ensureHistoricalFoodNameColumn(connection), false);
  assert.equal(
    connection.queries.filter((sql) => /^ALTER TABLE/i.test(sql.trim())).length,
    1
  );
  assert.ok(connection.queries.every((sql) => /^(SELECT|ALTER TABLE)/i.test(sql.trim())));
  assert.ok(connection.queries.every((sql) => !/\b(DROP|TRUNCATE|DELETE|UPDATE|INSERT)\b/i.test(sql)));
});

test('production meal-item migration refuses to run outside fitmaster_ai', async () => {
  const connection = createProductionConnection('fitmaster');

  await assert.rejects(ensureHistoricalFoodNameColumn(connection), /outside fitmaster_ai/);
  assert.equal(connection.queries.some((sql) => /^ALTER TABLE/i.test(sql.trim())), false);
});
