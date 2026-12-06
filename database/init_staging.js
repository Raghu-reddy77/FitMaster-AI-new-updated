const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('../backend/node_modules/dotenv');
const mysql = require('../backend/node_modules/mysql2/promise');
const { migrateMealItemSchema } = require('../backend/src/config/mealItemSchemaMigration');
const { migrateHydrationHistorySchema } = require('../backend/src/config/hydrationHistorySchemaMigration');

let secretForRedaction = '';

const expectedTables = [
  'users',
  'user_profiles',
  'nutrition_goals',
  'foods',
  'custom_foods',
  'meals',
  'meal_items',
  'water_intake',
  'weight_history',
  'meal_plans',
  'meal_plan_items',
  'ai_recommendations',
  'nutrition_goals_history'
];

const expectedForeignKeys = [
  'fk_profiles_user',
  'fk_goals_user',
  'fk_custom_foods_user',
  'fk_meals_user',
  'fk_items_meal',
  'fk_items_food',
  'fk_items_custom_food',
  'fk_water_user',
  'fk_weight_user',
  'fk_plans_user',
  'fk_plan_items_plan',
  'fk_plan_items_food',
  'fk_recommendations_user',
  'fk_goals_history_user'
];

function getStagingTableStatements(schemaPath) {
  const contents = fs.readFileSync(schemaPath, 'utf8');
  const statements = contents.split(';')
    .map((statement) => statement.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean);
  const tableStatements = [];
  let databaseDirectiveSeen = false;
  let useDirectiveSeen = false;

  for (const statement of statements) {
    if (/^CREATE\s+DATABASE\b/i.test(statement)) {
      if (!/\bfitmaster_ai\b/i.test(statement)) {
        throw new Error('Unexpected database-creation statement in base schema.');
      }
      databaseDirectiveSeen = true;
      continue;
    }
    if (/^USE\b/i.test(statement)) {
      if (!/^USE\s+fitmaster_ai$/i.test(statement)) {
        throw new Error('Unexpected database-selection statement in base schema.');
      }
      useDirectiveSeen = true;
      continue;
    }
    if (!/^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\b/i.test(statement)) {
      throw new Error('Staging initializer only permits CREATE TABLE IF NOT EXISTS statements.');
    }
    const tableName = statement.match(/^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+`?([a-z0-9_]+)`?/i)?.[1];
    if (!tableName) throw new Error('Could not identify a table in the base schema.');
    tableStatements.push({ tableName, sql: statement });
  }

  const createdTables = tableStatements.map(({ tableName }) => tableName);
  if (!databaseDirectiveSeen || !useDirectiveSeen ||
      expectedTables.some((table) => !createdTables.includes(table)) ||
      createdTables.some((table) => !expectedTables.includes(table))) {
    throw new Error('Base schema table list or database directives differ from the reviewed staging schema.');
  }
  return tableStatements;
}

function getRootEnvironment() {
  const envPath = path.resolve(__dirname, '../.env');
  const contents = fs.readFileSync(envPath, 'utf8');
  const values = dotenv.parse(contents);
  const expected = {
    DB_HOST: 'gateway01.us-west-2.prod.aws.tidbcloud.com',
    DB_PORT: '4000',
    DB_NAME: 'fitmaster'
  };
  for (const [key, value] of Object.entries(expected)) {
    if (values[key] !== value) {
      throw new Error(`Root .env ${key} does not match the confirmed staging target.`);
    }
  }
  if (!values.DB_USER || !values.DB_PASSWORD) {
    throw new Error('Root .env DB_USER or DB_PASSWORD is empty.');
  }
  secretForRedaction = values.DB_PASSWORD;
  if (process.env.NODE_ENV === 'production' || values.NODE_ENV === 'production') {
    throw new Error('Refusing to initialize staging while NODE_ENV is production.');
  }
  return values;
}

async function main() {
  const env = getRootEnvironment();
  const statements = getStagingTableStatements(path.resolve(__dirname, 'schema.sql'));
  const ssl = { minVersion: 'TLSv1.2', rejectUnauthorized: true };
  if (env.DB_SSL_CA) ssl.ca = fs.readFileSync(path.resolve(env.DB_SSL_CA));

  const connection = await mysql.createConnection({
    host: env.DB_HOST,
    port: Number(env.DB_PORT),
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    connectTimeout: 20000,
    ssl
  });

  async function queryInStaging(sql, params = []) {
    const [identityRows] = await connection.query('SELECT DATABASE() AS selected_database');
    if (identityRows[0]?.selected_database !== 'fitmaster') {
      throw new Error('Safety stop: TiDB connection is not using the fitmaster database.');
    }
    return connection.query(sql, params);
  }

  try {
    const [identityRows] = await connection.query('SELECT DATABASE() AS selected_database');
    const selectedDatabase = identityRows[0]?.selected_database;
    console.log(`CONNECTED_DATABASE=${selectedDatabase}`);
    if (selectedDatabase !== 'fitmaster') {
      throw new Error('Safety stop: refusing to execute SQL outside fitmaster.');
    }

    for (const { tableName, sql } of statements) {
      await queryInStaging(sql);
      console.log(`BASE_TABLE_VERIFIED=${tableName}`);
    }

    const guardedPool = { query: queryInStaging };
    const mealChanges = await migrateMealItemSchema(guardedPool);
    console.log(`MEAL_ITEM_MIGRATION=${mealChanges.length ? mealChanges.join('; ') : 'verified; no changes required'}`);
    const hydrationChanges = await migrateHydrationHistorySchema(guardedPool);
    console.log(`HYDRATION_HISTORY_MIGRATION=${hydrationChanges.length ? hydrationChanges.join('; ') : 'verified; no changes required'}`);

    const [tableRows] = await queryInStaging(
      `SELECT TABLE_NAME, ENGINE
       FROM INFORMATION_SCHEMA.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${expectedTables.map(() => '?').join(',')})`,
      expectedTables
    );
    const foundTables = new Map(tableRows.map((row) => [row.TABLE_NAME, row.ENGINE]));
    const missingTables = expectedTables.filter((table) => !foundTables.has(table));
    if (missingTables.length) {
      throw new Error(`Required tables are missing: ${missingTables.join(', ')}.`);
    }
    const nonInnoDbTables = expectedTables.filter((table) => foundTables.get(table) !== 'InnoDB');
    if (nonInnoDbTables.length) {
      throw new Error(`Required tables are not InnoDB: ${nonInnoDbTables.join(', ')}.`);
    }
    console.log(`REQUIRED_TABLES_VERIFIED=${expectedTables.length}`);

    const [foreignKeyRows] = await queryInStaging(
      `SELECT DISTINCT CONSTRAINT_NAME
       FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = DATABASE()
         AND REFERENCED_TABLE_NAME IS NOT NULL`
    );
    const foundForeignKeys = new Set(foreignKeyRows.map((row) => row.CONSTRAINT_NAME));
    const missingForeignKeys = expectedForeignKeys.filter((name) => !foundForeignKeys.has(name));
    if (missingForeignKeys.length) {
      throw new Error(`Required foreign keys are missing: ${missingForeignKeys.join(', ')}.`);
    }
    console.log(`FOREIGN_KEYS_VERIFIED=${expectedForeignKeys.length}`);

    const [indexes] = await queryInStaging(
      `SELECT TABLE_NAME, INDEX_NAME, NON_UNIQUE
       FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE()
         AND ((TABLE_NAME = 'meals' AND INDEX_NAME = 'uq_meals_user_date_type')
           OR (TABLE_NAME = 'meal_items' AND INDEX_NAME = 'idx_meal_items_custom_food')
           OR (TABLE_NAME = 'nutrition_goals_history' AND INDEX_NAME = 'idx_goals_history_user')
           OR (TABLE_NAME = 'water_intake' AND INDEX_NAME = 'idx_water_user_date'))`
    );
    const indexNames = new Set(indexes.map((row) => row.INDEX_NAME));
    const requiredIndexes = [
      'uq_meals_user_date_type',
      'idx_meal_items_custom_food',
      'idx_goals_history_user',
      'idx_water_user_date'
    ];
    const missingIndexes = requiredIndexes.filter((name) => !indexNames.has(name));
    if (missingIndexes.length) {
      throw new Error(`Required indexes are missing: ${missingIndexes.join(', ')}.`);
    }
    if (Number(indexes.find((row) => row.INDEX_NAME === 'uq_meals_user_date_type')?.NON_UNIQUE) !== 0) {
      throw new Error('The meals user/date/type index is not unique.');
    }
    console.log(`REQUIRED_INDEXES_VERIFIED=${requiredIndexes.length}`);
    console.log('STAGING_SCHEMA_INITIALIZATION=success');
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  let message = String(error.message || 'Unknown staging initialization error');
  if (secretForRedaction) message = message.split(secretForRedaction).join('[REDACTED]');
  console.error(`STAGING_SCHEMA_INITIALIZATION=failed ${error.code || 'UNKNOWN'}: ${message}`);
  process.exitCode = 1;
});
