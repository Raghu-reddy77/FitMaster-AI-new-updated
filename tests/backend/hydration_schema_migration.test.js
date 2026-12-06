const test = require('node:test');
const assert = require('node:assert/strict');
const { migrateHydrationHistorySchema } = require('../../backend/src/config/hydrationHistorySchemaMigration');

const columnDefinitions = [
  ['history_id', 'int', 'NO', 'auto_increment', 'PRI', 10, 0],
  ['user_id', 'int', 'NO', '', 'MUL', 10, 0],
  ['daily_calories', 'decimal', 'NO', '', '', 8, 2],
  ['protein_g', 'decimal', 'NO', '', '', 8, 2],
  ['carbs_g', 'decimal', 'NO', '', '', 8, 2],
  ['fat_g', 'decimal', 'NO', '', '', 8, 2],
  ['water_ml', 'decimal', 'NO', '', '', 8, 2],
  ['bmi', 'decimal', 'YES', '', '', 5, 2],
  ['bmr', 'decimal', 'YES', '', '', 8, 2],
  ['tdee', 'decimal', 'YES', '', '', 8, 2],
  ['effective_from', 'date', 'NO', '', '', null, null],
  ['created_at', 'timestamp', 'YES', '', '', null, null]
];

function createSchemaPool({ exists = false, missingColumn, index = true, foreignKey = true } = {}) {
  const columns = new Map(
    columnDefinitions
      .filter(([name]) => name !== missingColumn)
      .map(([COLUMN_NAME, DATA_TYPE, IS_NULLABLE, EXTRA, COLUMN_KEY, NUMERIC_PRECISION, NUMERIC_SCALE]) => [
        COLUMN_NAME,
        { COLUMN_NAME, DATA_TYPE, IS_NULLABLE, EXTRA, COLUMN_KEY, NUMERIC_PRECISION, NUMERIC_SCALE }
      ])
  );
  const indexes = new Set(index ? ['idx_goals_history_user'] : []);
  const foreignKeys = new Set(foreignKey ? ['fk_goals_history_user'] : []);
  const statements = [];
  let tableExists = exists;

  function createExpectedTable() {
    tableExists = true;
    for (const [name, dataType, nullable, extra, key, precision, scale] of columnDefinitions) {
      columns.set(name, {
        COLUMN_NAME: name,
        DATA_TYPE: dataType,
        IS_NULLABLE: nullable,
        EXTRA: extra,
        COLUMN_KEY: key,
        NUMERIC_PRECISION: precision,
        NUMERIC_SCALE: scale
      });
    }
    indexes.add('idx_goals_history_user');
    foreignKeys.add('fk_goals_history_user');
  }

  return {
    statements,
    async query(sql) {
      statements.push(sql);
      if (/INFORMATION_SCHEMA\.TABLES/i.test(sql)) {
        return [tableExists ? [{ TABLE_NAME: 'nutrition_goals_history' }] : [], []];
      }
      if (/CREATE TABLE IF NOT EXISTS nutrition_goals_history/i.test(sql)) {
        if (!tableExists) createExpectedTable();
        return [{ affectedRows: 0 }, []];
      }
      if (/INFORMATION_SCHEMA\.COLUMNS/i.test(sql)) {
        return [[...columns.values()], []];
      }
      if (/INFORMATION_SCHEMA\.STATISTICS/i.test(sql)) {
        return [indexes.has('idx_goals_history_user')
          ? [{ INDEX_NAME: 'idx_goals_history_user' }]
          : [], []];
      }
      if (/INFORMATION_SCHEMA\.KEY_COLUMN_USAGE/i.test(sql)) {
        return [foreignKeys.has('fk_goals_history_user')
          ? [{ CONSTRAINT_NAME: 'fk_goals_history_user', DELETE_RULE: 'CASCADE', UPDATE_RULE: 'CASCADE' }]
          : [], []];
      }
      if (/ADD INDEX idx_goals_history_user/i.test(sql)) {
        indexes.add('idx_goals_history_user');
      }
      if (/ADD CONSTRAINT fk_goals_history_user/i.test(sql)) {
        foreignKeys.add('fk_goals_history_user');
      }
      return [{ affectedRows: 0 }, []];
    }
  };
}

test('hydration history migration creates the exact table and can safely rerun', async () => {
  const pool = createSchemaPool();

  assert.deepEqual(await migrateHydrationHistorySchema(pool), ['created nutrition_goals_history']);
  assert.deepEqual(await migrateHydrationHistorySchema(pool), []);
  assert.equal(pool.statements.filter((sql) => /CREATE TABLE IF NOT EXISTS nutrition_goals_history/i.test(sql)).length, 2);
  assert.ok(pool.statements.every((sql) => !/^\s*(DROP|TRUNCATE|DELETE\s+FROM)\b/im.test(sql)));
});

test('hydration history migration repairs missing index and foreign key without recreating data', async () => {
  const pool = createSchemaPool({ exists: true, index: false, foreignKey: false });

  assert.deepEqual(await migrateHydrationHistorySchema(pool), [
    'added idx_goals_history_user',
    'added fk_goals_history_user'
  ]);
  assert.equal(pool.statements.some((sql) => /ADD INDEX idx_goals_history_user/i.test(sql)), true);
  assert.equal(pool.statements.some((sql) => /ADD CONSTRAINT fk_goals_history_user/i.test(sql)), true);
});

test('hydration history migration fails explicitly for an incompatible existing table', async () => {
  const pool = createSchemaPool({ exists: true, missingColumn: 'water_ml' });

  await assert.rejects(
    migrateHydrationHistorySchema(pool),
    /missing or incompatible columns: water_ml/
  );
  assert.equal(pool.statements.some((sql) => /DROP|TRUNCATE|DELETE\s+FROM/i.test(sql)), false);
});
