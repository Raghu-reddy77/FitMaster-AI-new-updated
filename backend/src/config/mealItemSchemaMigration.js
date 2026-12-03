async function getMealItemColumns(pool) {
  const [columns] = await pool.query(
    `SELECT COLUMN_NAME, IS_NULLABLE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'meal_items'`
  );
  return new Map(columns.map((column) => [column.COLUMN_NAME, column]));
}

async function migrateMealItemSchema(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS custom_foods (
      custom_food_id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      food_name VARCHAR(255) NOT NULL,
      calories_per_100g DECIMAL(8,2) NOT NULL DEFAULT 0.00,
      protein_per_100g DECIMAL(8,2) NOT NULL DEFAULT 0.00,
      carbs_per_100g DECIMAL(8,2) NOT NULL DEFAULT 0.00,
      fat_per_100g DECIMAL(8,2) NOT NULL DEFAULT 0.00,
      fibre_per_100g DECIMAL(8,2) NOT NULL DEFAULT 0.00,
      serving_size VARCHAR(50) DEFAULT '100g',
      serving_weight_g DECIMAL(8,2) DEFAULT 100.00,
      unit VARCHAR(20) DEFAULT 'grams',
      ingredients_json TEXT,
      is_estimated TINYINT(1) DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_custom_foods_user (user_id),
      CONSTRAINT fk_custom_foods_user
        FOREIGN KEY (user_id) REFERENCES users(user_id)
        ON DELETE CASCADE
        ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const initialColumns = await getMealItemColumns(pool);
  if (!initialColumns.has('meal_id') || !initialColumns.has('food_id')) {
    throw new Error('Database migration requires meal_items.meal_id and meal_items.food_id columns.');
  }

  const migrationsApplied = [];
  if (!initialColumns.has('custom_food_id')) {
    try {
      await pool.query('ALTER TABLE meal_items ADD COLUMN custom_food_id INT NULL AFTER food_id');
      migrationsApplied.push('added meal_items.custom_food_id');
    } catch (error) {
      const currentColumns = await getMealItemColumns(pool);
      if (!currentColumns.has('custom_food_id')) throw error;
    }
  }

  const foodIdColumn = (await getMealItemColumns(pool)).get('food_id');
  if (foodIdColumn.IS_NULLABLE !== 'YES') {
    try {
      await pool.query('ALTER TABLE meal_items MODIFY COLUMN food_id INT NULL');
      migrationsApplied.push('made meal_items.food_id nullable');
    } catch (error) {
      const currentFoodIdColumn = (await getMealItemColumns(pool)).get('food_id');
      if (currentFoodIdColumn.IS_NULLABLE !== 'YES') throw error;
    }
  }

  const [indexes] = await pool.query(
    `SELECT INDEX_NAME
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'meal_items' AND COLUMN_NAME = 'custom_food_id'`
  );
  if (indexes.length === 0) {
    try {
      await pool.query('ALTER TABLE meal_items ADD INDEX idx_meal_items_custom_food (custom_food_id)');
      migrationsApplied.push('indexed meal_items.custom_food_id');
    } catch (error) {
      const [currentIndexes] = await pool.query(
        `SELECT INDEX_NAME
         FROM INFORMATION_SCHEMA.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'meal_items' AND COLUMN_NAME = 'custom_food_id'`
      );
      if (currentIndexes.length === 0) throw error;
    }
  }

  const [foreignKeys] = await pool.query(
    `SELECT CONSTRAINT_NAME
     FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'meal_items'
       AND COLUMN_NAME = 'custom_food_id'
       AND REFERENCED_TABLE_NAME = 'custom_foods'`
  );
  if (foreignKeys.length === 0) {
    try {
      await pool.query(
        `ALTER TABLE meal_items
         ADD CONSTRAINT fk_items_custom_food
         FOREIGN KEY (custom_food_id) REFERENCES custom_foods(custom_food_id)
         ON DELETE RESTRICT ON UPDATE CASCADE`
      );
      migrationsApplied.push('linked meal_items.custom_food_id to custom_foods');
    } catch (error) {
      const [currentForeignKeys] = await pool.query(
        `SELECT CONSTRAINT_NAME
         FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'meal_items'
           AND COLUMN_NAME = 'custom_food_id'
           AND REFERENCED_TABLE_NAME = 'custom_foods'`
      );
      if (currentForeignKeys.length === 0) throw error;
    }
  }

  return migrationsApplied;
}

module.exports = { migrateMealItemSchema };
