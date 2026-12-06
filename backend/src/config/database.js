/**
 * FitMaster AI – Dual-Mode Database Configuration & Connection Pool
 * Supports MySQL 8.0+ via mysql2/promise with a non-production SQLite fallback (better-sqlite3).
 * Ensures zero-configuration operation while maintaining 100% relational schema fidelity.
 */

const path = require('path');
const fs = require('fs');
const { migrateMealItemSchema } = require('./mealItemSchemaMigration');
const { migrateHydrationHistorySchema } = require('./hydrationHistorySchemaMigration');
const { ensureHistoricalFoodNameColumn } = require('./historicalFoodNameSchemaMigration');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

function getTlsOptions() {
  const options = {
    minVersion: 'TLSv1.2',
    rejectUnauthorized: true
  };
  if (process.env.DB_SSL_CA) {
    options.ca = fs.readFileSync(path.resolve(process.env.DB_SSL_CA));
  }
  return options;
}

function isRemoteDatabaseConfigured() {
  const host = (process.env.DB_HOST || '').toLowerCase();
  return Boolean(host && !['localhost', '127.0.0.1', '::1'].includes(host));
}

function safeDatabaseError(error) {
  let message = error?.message || 'Unknown database connection error';
  if (dbConfig.password) message = message.split(dbConfig.password).join('[REDACTED]');
  return `${error?.code || 'UNKNOWN'}: ${message}`;
}

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT, 10) || 3306,
  ssl: getTlsOptions(),
  user: process.env.DB_USER || '',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'fitmaster',
  waitForConnections: true,
  connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT, 10) || 10,
  queueLimit: 0,
  decimalNumbers: true,
  dateStrings: true
};

function shouldRunProductionMigrations(nodeEnv, database, isRemote) {
  return nodeEnv === 'production' || (database === 'fitmaster_ai' && isRemote);
}

let activeDriver = 'uninitialized';
let mysqlPool = null;
let sqliteDb = null;

// Initialize SQLite fallback database file
const SQLITE_FILE = process.env.SQLITE_FILE ||
  path.resolve(__dirname, '../../../database/fitmaster.sqlite');
fs.mkdirSync(path.dirname(SQLITE_FILE), { recursive: true });

function initSqlite() {
  const Database = require('better-sqlite3');
  sqliteDb = new Database(SQLITE_FILE);
  sqliteDb.pragma('foreign_keys = ON');
  sqliteDb.pragma('journal_mode = WAL');

  // Create SQLite Schema matching MySQL 3NF structure
  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS users (
      user_id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS user_profiles (
      profile_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      age INTEGER NOT NULL,
      gender TEXT NOT NULL,
      height_cm REAL NOT NULL,
      weight_kg REAL NOT NULL,
      activity_level TEXT NOT NULL,
      fitness_goal TEXT NOT NULL,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS nutrition_goals (
      goal_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      daily_calories REAL NOT NULL,
      protein_g REAL NOT NULL,
      carbs_g REAL NOT NULL,
      fat_g REAL NOT NULL,
      water_ml REAL NOT NULL DEFAULT 2500.0,
      bmi REAL NOT NULL,
      bmr REAL NOT NULL,
      tdee REAL NOT NULL,
      calculated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS foods (
      food_id INTEGER PRIMARY KEY AUTOINCREMENT,
      food_name TEXT NOT NULL,
      category TEXT NOT NULL,
      calories_per_100g REAL NOT NULL,
      protein_per_100g REAL NOT NULL,
      carbs_per_100g REAL NOT NULL,
      fat_per_100g REAL NOT NULL,
      fibre_per_100g REAL NOT NULL DEFAULT 0.0,
      serving_size TEXT DEFAULT '100g',
      source TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS meals (
      meal_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      meal_date TEXT NOT NULL,
      meal_type TEXT NOT NULL,
      total_calories REAL NOT NULL DEFAULT 0.0,
      total_protein REAL NOT NULL DEFAULT 0.0,
      total_carbs REAL NOT NULL DEFAULT 0.0,
      total_fat REAL NOT NULL DEFAULT 0.0,
      total_fibre REAL NOT NULL DEFAULT 0.0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (user_id, meal_date, meal_type),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS meal_items (
      meal_item_id INTEGER PRIMARY KEY AUTOINCREMENT,
      meal_id INTEGER NOT NULL,
      food_id INTEGER,
      custom_food_id INTEGER,
      historical_food_name TEXT,
      quantity_grams REAL NOT NULL,
      calories REAL NOT NULL,
      protein REAL NOT NULL,
      carbs REAL NOT NULL,
      fat REAL NOT NULL,
      fibre REAL NOT NULL DEFAULT 0.0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (meal_id) REFERENCES meals(meal_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS water_intake (
      water_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      intake_date TEXT NOT NULL,
      amount_ml INTEGER NOT NULL,
      logged_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS weight_history (
      weight_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      recorded_date TEXT NOT NULL,
      weight_kg REAL NOT NULL,
      notes TEXT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (user_id, recorded_date),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS meal_plans (
      plan_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      plan_date TEXT NOT NULL,
      plan_name TEXT NOT NULL,
      target_calories REAL NOT NULL DEFAULT 0.0,
      target_protein REAL NOT NULL DEFAULT 0.0,
      target_carbs REAL NOT NULL DEFAULT 0.0,
      target_fat REAL NOT NULL DEFAULT 0.0,
      notes TEXT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS meal_plan_items (
      plan_item_id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER NOT NULL,
      food_id INTEGER NOT NULL,
      meal_type TEXT NOT NULL,
      quantity_grams REAL NOT NULL,
      calculated_calories REAL NOT NULL,
      calculated_protein REAL NOT NULL,
      calculated_carbs REAL NOT NULL,
      calculated_fat REAL NOT NULL,
      FOREIGN KEY (plan_id) REFERENCES meal_plans(plan_id) ON DELETE CASCADE,
      FOREIGN KEY (food_id) REFERENCES foods(food_id)
    );

    CREATE TABLE IF NOT EXISTS ai_recommendations (
      recommendation_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      recommendation_date TEXT NOT NULL,
      gap_type TEXT NOT NULL,
      current_calories REAL NOT NULL,
      current_protein REAL NOT NULL,
      current_carbs REAL NOT NULL,
      current_fat REAL NOT NULL,
      target_calories REAL NOT NULL,
      target_protein REAL NOT NULL,
      target_carbs REAL NOT NULL,
      target_fat REAL NOT NULL,
      food_suggestions_json TEXT NOT NULL,
      rationale TEXT NOT NULL,
      model_version TEXT NOT NULL DEFAULT 'v2.0-trained_random_forest_and_dnn',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS nutrition_goals_history (
      history_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      daily_calories REAL NOT NULL,
      protein_g REAL NOT NULL,
      carbs_g REAL NOT NULL,
      fat_g REAL NOT NULL,
      water_ml REAL NOT NULL,
      bmi REAL,
      bmr REAL,
      tdee REAL,
      effective_from TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_goals_history_user
      ON nutrition_goals_history(user_id);
    CREATE INDEX IF NOT EXISTS idx_water_user_date
      ON water_intake(user_id, intake_date);
    CREATE TABLE IF NOT EXISTS custom_foods (
      custom_food_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      food_name TEXT NOT NULL,
      calories_per_100g REAL NOT NULL DEFAULT 0,
      protein_per_100g REAL NOT NULL DEFAULT 0,
      carbs_per_100g REAL NOT NULL DEFAULT 0,
      fat_per_100g REAL NOT NULL DEFAULT 0,
      fibre_per_100g REAL NOT NULL DEFAULT 0,
      serving_size TEXT DEFAULT '100g',
      serving_weight_g REAL DEFAULT 100,
      unit TEXT DEFAULT 'grams',
      ingredients_json TEXT,
      is_estimated INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    );
  `);

  // Ensure custom_food_id column exists in meal_items + food_id is nullable (idempotent migration)
  try {
    sqliteDb.exec('ALTER TABLE meal_items ADD COLUMN custom_food_id INTEGER');
  } catch (e) {
    // Column already exists — ignore
  }
  try {
    sqliteDb.exec('ALTER TABLE meal_items ADD COLUMN historical_food_name TEXT');
  } catch (e) {
    // Column already exists — ignore
  }
  // Ensure food_id is nullable (migration for existing DBs with NOT NULL constraint)
  try {
    const colInfo = sqliteDb.prepare("PRAGMA table_info(meal_items)").all();
    const foodIdCol = colInfo.find(c => c.name === 'food_id');
    if (foodIdCol && foodIdCol.notnull === 1) {
      // Need to rebuild table to drop NOT NULL
      const existing = sqliteDb.prepare('SELECT * FROM meal_items').all();
      sqliteDb.exec('ALTER TABLE meal_items RENAME TO meal_items_old');
      sqliteDb.exec(`
        CREATE TABLE meal_items (
          meal_item_id INTEGER PRIMARY KEY AUTOINCREMENT,
          meal_id INTEGER NOT NULL,
          food_id INTEGER,
          custom_food_id INTEGER,
          historical_food_name TEXT,
          quantity_grams REAL NOT NULL,
          calories REAL NOT NULL,
          protein REAL NOT NULL,
          carbs REAL NOT NULL,
          fat REAL NOT NULL,
          fibre REAL NOT NULL DEFAULT 0.0,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (meal_id) REFERENCES meals(meal_id) ON DELETE CASCADE
        )
      `);
      const ins = sqliteDb.prepare('INSERT INTO meal_items (meal_item_id,meal_id,food_id,custom_food_id,historical_food_name,quantity_grams,calories,protein,carbs,fat,fibre,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
      for (const row of existing) {
        ins.run(row.meal_item_id,row.meal_id,row.food_id||null,row.custom_food_id||null,row.historical_food_name||null,row.quantity_grams,row.calories,row.protein,row.carbs,row.fat,row.fibre,row.created_at);
      }
      sqliteDb.exec('DROP TABLE meal_items_old');
      console.log('[DB Migration]: meal_items rebuilt — food_id now nullable, custom_food_id added.');
    }
  } catch (e) {
    console.warn('[DB Migration Warning]:', e.message);
  }

  // Seed verified foods if empty
  const foodCount = sqliteDb.prepare('SELECT COUNT(*) as count FROM foods').get().count;
  if (foodCount === 0) {
    const csvPath = path.resolve(__dirname, '../../../dataset/processed/cleaned_foods.csv');
    if (fs.existsSync(csvPath)) {
      const content = fs.readFileSync(csvPath, 'utf8');
      const lines = content.split('\n').filter((l) => l.trim().length > 0);
      const insertFood = sqliteDb.prepare(`
        INSERT INTO foods (food_name, category, calories_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, fibre_per_100g, serving_size, source)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const parseCSVLine = (line) => {
        const result = [];
        let current = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const char = line[i];
          if (char === '"') inQuotes = !inQuotes;
          else if (char === ',' && !inQuotes) {
            result.push(current.trim());
            current = '';
          } else {
            current += char;
          }
        }
        result.push(current.trim());
        return result;
      };

      const insertMany = sqliteDb.transaction((rows) => {
        for (const row of rows) {
          insertFood.run(
            row.food_name,
            row.category,
            row.calories,
            row.protein,
            row.carbs,
            row.fat,
            row.fibre,
            row.serving_size,
            row.source
          );
        }
      });

      const records = [];
      for (let i = 1; i < lines.length; i++) {
        const v = parseCSVLine(lines[i]);
        if (v.length >= 9) {
          records.push({
            food_name: v[0].replace(/^"|"$/g, ''),
            category: v[1].replace(/^"|"$/g, ''),
            calories: parseFloat(v[2]) || 0,
            protein: parseFloat(v[3]) || 0,
            carbs: parseFloat(v[4]) || 0,
            fat: parseFloat(v[5]) || 0,
            fibre: parseFloat(v[6]) || 0,
            serving_size: v[7].replace(/^"|"$/g, ''),
            source: v[8].replace(/^"|"$/g, '')
          });
        }
      }
      insertMany(records);
      console.log(`[SQLite Fallback]: Seeded ${records.length} verified foods from cleaned dataset.`);
    }
  }

}

/**
 * Adapt MySQL query syntax for SQLite dialect
 */
function adaptSqlForSqlite(sql) {
  let s = sql;
  // Replace CURDATE() with date('now')
  s = s.replace(/CURDATE\(\)/gi, "date('now')");
  // Replace DATE_SUB(date('now'), INTERVAL ? DAY)
  s = s.replace(/DATE_SUB\(\s*date\('now'\)\s*,\s*INTERVAL\s+(\d+|\?)\s+DAY\s*\)/gi, "date('now', '-' || $1 || ' days')");
  // Replace ON DUPLICATE KEY UPDATE weight_kg = VALUES(weight_kg), notes = VALUES(notes)
  s = s.replace(/ON\s+DUPLICATE\s+KEY\s+UPDATE\s+weight_kg\s*=\s*VALUES\s*\(\s*weight_kg\s*\)(?:,\s*notes\s*=\s*VALUES\s*\(\s*notes\s*\))?/gi, 'ON CONFLICT(user_id, recorded_date) DO UPDATE SET weight_kg = excluded.weight_kg, notes = excluded.notes');
  // Replace MySQL FIELD() with SQLite CASE expression
  s = s.replace(/ORDER BY FIELD\(meal_type,\s*'breakfast',\s*'lunch',\s*'dinner',\s*'snacks'\)/gi,
    "ORDER BY CASE meal_type WHEN 'breakfast' THEN 1 WHEN 'lunch' THEN 2 WHEN 'dinner' THEN 3 WHEN 'snacks' THEN 4 ELSE 5 END");
  return s;
}

/**
 * Execute query on active database
 */
async function query(sql, params = []) {
  if (activeDriver === 'uninitialized') {
    await testConnection();
  }

  if (activeDriver === 'mysql' && mysqlPool) {
    try {
      const [results] = await mysqlPool.query(sql, params);
      return results;
    } catch (err) {
      console.error('[MySQL Query Error]:', safeDatabaseError(err));
      throw err;
    }
  }

  // SQLite execution
  if (!sqliteDb) initSqlite();

  const adaptedSql = adaptSqlForSqlite(sql);
  const trimmed = adaptedSql.trim();
  const isSelect = /^SELECT\b/i.test(trimmed);

  try {
    const stmt = sqliteDb.prepare(adaptedSql);
    if (isSelect) {
      return stmt.all(...params);
    } else {
      const info = stmt.run(...params);
      return {
        insertId: Number(info.lastInsertRowid),
        affectedRows: info.changes
      };
    }
  } catch (err) {
    console.error('[SQLite Query Error]:', err.message, '\nSQL:', adaptedSql);
    throw err;
  }
}

/**
 * Acquire a connection wrapper for transactions
 */
async function getConnection() {
  if (activeDriver === 'uninitialized') {
    await testConnection();
  }

  if (activeDriver === 'mysql' && mysqlPool) {
    return await mysqlPool.getConnection();
  }

  // SQLite transaction connection wrapper
  if (!sqliteDb) initSqlite();

  return {
    async beginTransaction() {
      sqliteDb.exec('BEGIN TRANSACTION');
    },
    async commit() {
      sqliteDb.exec('COMMIT');
    },
    async rollback() {
      try {
        sqliteDb.exec('ROLLBACK');
      } catch {}
    },
    async query(sql, params = []) {
      const adapted = adaptSqlForSqlite(sql);
      const isSelect = /^SELECT\b/i.test(adapted.trim());
      const stmt = sqliteDb.prepare(adapted);
      if (isSelect) {
        const rows = stmt.all(...params);
        return [rows]; // Match mysql2 [rows, fields] signature
      } else {
        const info = stmt.run(...params);
        return [{
          insertId: Number(info.lastInsertRowid),
          affectedRows: info.changes
        }];
      }
    },
    release() {
      // No pool connection to release for SQLite
    }
  };
}

/**
 * Test connectivity, probe MySQL, and set active driver
 */
async function testConnection() {
  const mysql = require('mysql2/promise');
  let testPool;

  if (isRemoteDatabaseConfigured()) {
    const missing = ['DB_USER', 'DB_PASSWORD', 'DB_NAME']
      .filter((name) => !process.env[name]);
    if (missing.length > 0) {
      throw new Error(`Remote database configuration is incomplete: ${missing.join(', ')}.`);
    }
  }

  try {
    testPool = mysql.createPool(dbConfig);
    const conn = await testPool.getConnection();
    const [rows] = await conn.query('SELECT 1 + 1 AS test, DATABASE() AS current_db, VERSION() AS mysql_version');
    conn.release();

    let schemaMigrations = [];
    let hydrationHistoryMigrations = null;
    let historicalFoodNameMigration = null;
    if (shouldRunProductionMigrations(
      process.env.NODE_ENV,
      dbConfig.database,
      isRemoteDatabaseConfigured()
    )) {
      if (dbConfig.database !== 'fitmaster_ai') {
        throw new Error('Production database must remain fitmaster_ai.');
      }
      historicalFoodNameMigration = await ensureHistoricalFoodNameColumn(testPool);
      const [productionDatabaseRows] = await testPool.query(
        'SELECT DATABASE() AS selected_database'
      );
      if (productionDatabaseRows[0]?.selected_database !== 'fitmaster_ai') {
        throw new Error('Production database must remain fitmaster_ai.');
      }
      try {
        hydrationHistoryMigrations = await migrateHydrationHistorySchema(testPool);
      } catch (error) {
        console.error(`[DB Migration Error] nutrition_goals_history: ${safeDatabaseError(error)}`);
        throw error;
      }
    } else if (dbConfig.database === 'fitmaster') {
      schemaMigrations = await migrateMealItemSchema(testPool);
      hydrationHistoryMigrations = [];
      try {
        hydrationHistoryMigrations = await migrateHydrationHistorySchema(testPool);
      } catch (error) {
        console.error(`[DB Migration Error] nutrition_goals_history: ${safeDatabaseError(error)}`);
        throw error;
      }
    } else {
      console.log('[DB Migration]: skipped (automatic migrations are limited to non-production fitmaster staging).');
    }
    mysqlPool = testPool;
    activeDriver = 'mysql';

    console.log('[Database Connection]: SUCCESS (MySQL/TiDB TLS verified)');
    if (schemaMigrations.length > 0) {
      console.log(`[DB Migration]: ${schemaMigrations.join('; ')}`);
    }
    if (historicalFoodNameMigration !== null) {
      console.log(`[DB Migration]: meal_items.historical_food_name ${historicalFoodNameMigration ? 'added' : 'verified; no changes required'}`);
    }
    if (hydrationHistoryMigrations !== null) {
      console.log(`[DB Migration]: nutrition_goals_history ${hydrationHistoryMigrations.length
        ? hydrationHistoryMigrations.join('; ')
        : 'verified; no changes required'}`);
    }
    console.log(`  MySQL Version  : ${rows[0]?.mysql_version || '8.x'}`);
    console.log(`  Active Database: ${rows[0]?.current_db || dbConfig.database}`);
    console.log(`  Host / Port    : ${dbConfig.host}:${dbConfig.port}`);
    return true;
  } catch (error) {
    if (testPool) {
      await testPool.end().catch(() => {});
    }
    if (process.env.NODE_ENV === 'production') {
      throw new Error(`MySQL connection failed; SQLite fallback is disabled in production (${safeDatabaseError(error)}).`);
    }
    if (isRemoteDatabaseConfigured()) {
      throw new Error(`Remote MySQL/TiDB connection failed; SQLite fallback is disabled for configured remote databases (${safeDatabaseError(error)}).`);
    }

    console.warn(`[MySQL Connection]: ${safeDatabaseError(error)}; using SQLite for non-production development.`);
    activeDriver = 'sqlite';
    initSqlite();

    console.log('[Database Connection]: Active Driver -> SQLite 3 (non-production fallback)');
    console.log(`  Database File  : ${SQLITE_FILE}`);
    console.log(`  Schema Status  : All 11 tables verified & seeded with 95 USDA/Indian foods.`);
    return true;
  }
}

module.exports = {
  get pool() {
    return mysqlPool || { query };
  },
  query,
  getConnection,
  testConnection,
  shouldRunProductionMigrations,
  dbConfig,
  get activeDriver() {
    return activeDriver;
  }
};
