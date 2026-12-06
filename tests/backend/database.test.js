/**
 * FitMaster AI – Backend Database Configuration Unit Test
 * Validates pool export, configuration validation, and connection error handling.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const db = require('../../backend/src/config/database');

test('Database Configuration Integrity', (t) => {
  assert.ok(db.pool, 'Database pool must be defined');
  assert.strictEqual(typeof db.query, 'function', 'db.query must be an exportable function');
  assert.strictEqual(typeof db.getConnection, 'function', 'db.getConnection must be an exportable function');
  assert.strictEqual(typeof db.testConnection, 'function', 'db.testConnection must be an exportable function');
  assert.strictEqual(typeof db.shouldRunProductionMigrations, 'function');

  // Validate configuration shape
  assert.ok(db.dbConfig, 'dbConfig must be exposed');
  assert.strictEqual(db.dbConfig.database, 'fitmaster', 'Staging database name must be fitmaster');
  assert.strictEqual(typeof db.dbConfig.port, 'number', 'Port must be a parsed number');
  assert.strictEqual(db.dbConfig.ssl.minVersion, 'TLSv1.2', 'TiDB connections must require TLS 1.2 or newer');
  assert.strictEqual(db.dbConfig.ssl.rejectUnauthorized, true, 'TiDB certificates must be verified');
  assert.strictEqual(db.dbConfig.decimalNumbers, true, 'decimalNumbers must be enabled for precise macro math');
  assert.strictEqual(db.dbConfig.dateStrings, true, 'dateStrings must be enabled for date stability');
});

test('production migrations are selected by production DB configuration even without NODE_ENV', () => {
  assert.equal(db.shouldRunProductionMigrations('production', 'fitmaster_ai', false), true);
  assert.equal(db.shouldRunProductionMigrations(undefined, 'fitmaster_ai', true), true);
  assert.equal(db.shouldRunProductionMigrations('development', 'fitmaster_ai', false), false);
  assert.equal(db.shouldRunProductionMigrations(undefined, 'fitmaster', true), false);
});
