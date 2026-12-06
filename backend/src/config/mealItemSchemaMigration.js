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
  const currentInitialColumns = await getMealItemColumns(pool);
  if (!currentInitialColumns.has('historical_food_name')) {
    try {
      await pool.query(
        'ALTER TABLE meal_items ADD COLUMN historical_food_name VARCHAR(255) NULL AFTER custom_food_id'
      );
      migrationsApplied.push('added meal_items.historical_food_name');
    } catch (error) {
      const latestColumns = await getMealItemColumns(pool);
      if (!latestColumns.has('historical_food_name')) throw error;
    }
  }

  const historicalColumns = await getMealItemColumns(pool);
  if (historicalColumns.has('historical_food_name')) {
    const [items] = await pool.query(`
      SELECT mi.meal_item_id,
             COALESCE(f.food_name, cf.food_name) AS food_name
      FROM meal_items mi
      LEFT JOIN foods f ON f.food_id = mi.food_id
      LEFT JOIN custom_foods cf ON cf.custom_food_id = mi.custom_food_id
      WHERE mi.historical_food_name IS NULL
    `);
    for (const item of items) {
      if (item.food_name) {
        await pool.query(
          'UPDATE meal_items SET historical_food_name = ? WHERE meal_item_id = ?',
          [item.food_name, item.meal_item_id]
        );
      }
    }
  }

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

  const [mealIndexes] = await pool.query(
    `SELECT INDEX_NAME
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'meals'
       AND INDEX_NAME = 'uq_meals_user_date_type'`
  );
  if (mealIndexes.length === 0) {
    const [duplicates] = await pool.query(`
      SELECT MIN(meal_id) AS keeper_id,
             COUNT(*) AS duplicate_count
      FROM meals
      GROUP BY user_id, meal_date, meal_type
      HAVING COUNT(*) > 1
    `);
    for (const duplicate of duplicates) {
      const [rows] = await pool.query(
        `SELECT m.meal_id
         FROM meals m
         JOIN meals k ON k.user_id = m.user_id
           AND k.meal_date = m.meal_date
           AND k.meal_type = m.meal_type
         WHERE k.meal_id = ?
           AND m.meal_id <> ?`,
        [duplicate.keeper_id, duplicate.keeper_id]
      );
      for (const row of rows) {
        await pool.query(
          'UPDATE meal_items SET meal_id = ? WHERE meal_id = ?',
          [duplicate.keeper_id, row.meal_id]
        );
        await pool.query('DELETE FROM meals WHERE meal_id = ?', [row.meal_id]);
      }
      await pool.query(`
        UPDATE meals m
        SET m.total_calories = COALESCE((SELECT SUM(mi.calories) FROM meal_items mi WHERE mi.meal_id = m.meal_id), 0),
            m.total_protein = COALESCE((SELECT SUM(mi.protein) FROM meal_items mi WHERE mi.meal_id = m.meal_id), 0),
            m.total_carbs = COALESCE((SELECT SUM(mi.carbs) FROM meal_items mi WHERE mi.meal_id = m.meal_id), 0),
            m.total_fat = COALESCE((SELECT SUM(mi.fat) FROM meal_items mi WHERE mi.meal_id = m.meal_id), 0),
            m.total_fibre = COALESCE((SELECT SUM(mi.fibre) FROM meal_items mi WHERE mi.meal_id = m.meal_id), 0)
        WHERE m.meal_id = ?`,
        [duplicate.keeper_id]
      );
    }
    try {
      await pool.query(
        'ALTER TABLE meals ADD UNIQUE KEY uq_meals_user_date_type (user_id, meal_date, meal_type)'
      );
      migrationsApplied.push('added uq_meals_user_date_type');
    } catch (error) {
      const [currentIndexes] = await pool.query(
        `SELECT INDEX_NAME
         FROM INFORMATION_SCHEMA.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'meals'
           AND INDEX_NAME = 'uq_meals_user_date_type'`
      );
      if (currentIndexes.length === 0) throw error;
    }
  }

  return migrationsApplied;
}

module.exports = { migrateMealItemSchema };
