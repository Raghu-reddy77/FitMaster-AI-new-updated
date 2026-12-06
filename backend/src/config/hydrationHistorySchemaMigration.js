async function getHistoryTable(pool) {
  const [tables] = await pool.query(
    `SELECT TABLE_NAME
     FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'nutrition_goals_history'`
  );
  return tables.length > 0;
}

async function getHistoryColumns(pool) {
  const [columns] = await pool.query(
    `SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, EXTRA, COLUMN_KEY,
            NUMERIC_PRECISION, NUMERIC_SCALE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'nutrition_goals_history'`
  );
  return new Map(columns.map((column) => [column.COLUMN_NAME, column]));
}

async function migrateHydrationHistorySchema(pool) {
  const migrationsApplied = [];
  const tableAlreadyExisted = await getHistoryTable(pool);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS nutrition_goals_history (
      history_id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      daily_calories DECIMAL(8,2) NOT NULL,
      protein_g DECIMAL(8,2) NOT NULL,
      carbs_g DECIMAL(8,2) NOT NULL,
      fat_g DECIMAL(8,2) NOT NULL,
      water_ml DECIMAL(8,2) NOT NULL,
      bmi DECIMAL(5,2),
      bmr DECIMAL(8,2),
      tdee DECIMAL(8,2),
      effective_from DATE NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_goals_history_user (user_id),
      CONSTRAINT fk_goals_history_user
        FOREIGN KEY (user_id) REFERENCES users(user_id)
        ON DELETE CASCADE
        ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  if (!tableAlreadyExisted) {
    migrationsApplied.push('created nutrition_goals_history');
  }

  const columns = await getHistoryColumns(pool);
  const expectedColumns = {
    history_id: { dataType: 'int', nullable: 'NO' },
    user_id: { dataType: 'int', nullable: 'NO' },
    daily_calories: { dataType: 'decimal', nullable: 'NO', precision: 8, scale: 2 },
    protein_g: { dataType: 'decimal', nullable: 'NO', precision: 8, scale: 2 },
    carbs_g: { dataType: 'decimal', nullable: 'NO', precision: 8, scale: 2 },
    fat_g: { dataType: 'decimal', nullable: 'NO', precision: 8, scale: 2 },
    water_ml: { dataType: 'decimal', nullable: 'NO', precision: 8, scale: 2 },
    bmi: { dataType: 'decimal', nullable: 'YES', precision: 5, scale: 2 },
    bmr: { dataType: 'decimal', nullable: 'YES', precision: 8, scale: 2 },
    tdee: { dataType: 'decimal', nullable: 'YES', precision: 8, scale: 2 },
    effective_from: { dataType: 'date', nullable: 'NO' },
    created_at: { dataType: 'timestamp', nullable: 'YES' }
  };
  const invalidColumns = [];

  for (const [name, expected] of Object.entries(expectedColumns)) {
    const actual = columns.get(name);
    if (
      !actual ||
      actual.DATA_TYPE.toLowerCase() !== expected.dataType ||
      actual.IS_NULLABLE !== expected.nullable ||
      (expected.precision !== undefined && Number(actual.NUMERIC_PRECISION) !== expected.precision) ||
      (expected.scale !== undefined && Number(actual.NUMERIC_SCALE) !== expected.scale) ||
      (name === 'history_id' && (
        actual.COLUMN_KEY !== 'PRI' ||
        !actual.EXTRA.toLowerCase().includes('auto_increment')
      ))
    ) {
      invalidColumns.push(name);
    }
  }

  if (invalidColumns.length > 0) {
    throw new Error(
      `nutrition_goals_history has missing or incompatible columns: ${invalidColumns.join(', ')}.`
    );
  }

  const [indexes] = await pool.query(
    `SELECT INDEX_NAME
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'nutrition_goals_history'
       AND INDEX_NAME = 'idx_goals_history_user'
       AND COLUMN_NAME = 'user_id'
       AND SEQ_IN_INDEX = 1`
  );
  if (indexes.length === 0) {
    try {
      await pool.query(
        'ALTER TABLE nutrition_goals_history ADD INDEX idx_goals_history_user (user_id)'
      );
      migrationsApplied.push('added idx_goals_history_user');
    } catch (error) {
      const [currentIndexes] = await pool.query(
        `SELECT INDEX_NAME
         FROM INFORMATION_SCHEMA.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'nutrition_goals_history'
           AND INDEX_NAME = 'idx_goals_history_user'
           AND COLUMN_NAME = 'user_id'
           AND SEQ_IN_INDEX = 1`
      );
      if (currentIndexes.length === 0) throw error;
    }
  }

  const [foreignKeys] = await pool.query(
    `SELECT k.CONSTRAINT_NAME, r.DELETE_RULE, r.UPDATE_RULE
     FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE AS k
     JOIN INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS AS r
       ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA
       AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
       AND r.TABLE_NAME = k.TABLE_NAME
     WHERE k.TABLE_SCHEMA = DATABASE()
       AND k.TABLE_NAME = 'nutrition_goals_history'
       AND k.COLUMN_NAME = 'user_id'
       AND k.REFERENCED_TABLE_NAME = 'users'
       AND k.REFERENCED_COLUMN_NAME = 'user_id'`
  );
  if (foreignKeys.some((key) => key.DELETE_RULE !== 'CASCADE' || key.UPDATE_RULE !== 'CASCADE')) {
    throw new Error('nutrition_goals_history has an incompatible users foreign key.');
  }
  if (foreignKeys.length === 0) {
    try {
      await pool.query(
        `ALTER TABLE nutrition_goals_history
         ADD CONSTRAINT fk_goals_history_user
         FOREIGN KEY (user_id) REFERENCES users(user_id)
         ON DELETE CASCADE ON UPDATE CASCADE`
      );
      migrationsApplied.push('added fk_goals_history_user');
    } catch (error) {
      const [currentForeignKeys] = await pool.query(
        `SELECT k.CONSTRAINT_NAME, r.DELETE_RULE, r.UPDATE_RULE
         FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE AS k
         JOIN INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS AS r
           ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA
           AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
           AND r.TABLE_NAME = k.TABLE_NAME
         WHERE k.TABLE_SCHEMA = DATABASE()
           AND k.TABLE_NAME = 'nutrition_goals_history'
           AND k.COLUMN_NAME = 'user_id'
           AND k.REFERENCED_TABLE_NAME = 'users'
           AND k.REFERENCED_COLUMN_NAME = 'user_id'`
      );
      if (
        currentForeignKeys.length === 0 ||
        currentForeignKeys.some((key) => key.DELETE_RULE !== 'CASCADE' || key.UPDATE_RULE !== 'CASCADE')
      ) {
        throw error;
      }
    }
  }

  return migrationsApplied;
}

module.exports = { migrateHydrationHistorySchema };
