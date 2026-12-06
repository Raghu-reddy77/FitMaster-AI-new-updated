const PRODUCTION_DATABASE = 'fitmaster_ai';

function isExpectedColumn(column) {
  return Boolean(column) &&
    String(column.DATA_TYPE).toLowerCase() === 'varchar' &&
    Number(column.CHARACTER_MAXIMUM_LENGTH) === 255 &&
    column.IS_NULLABLE === 'YES';
}

async function assertProductionDatabase(connection) {
  const [rows] = await connection.query('SELECT DATABASE() AS selected_database');
  if (rows[0]?.selected_database !== PRODUCTION_DATABASE) {
    throw new Error(`Refusing meal-item migration outside ${PRODUCTION_DATABASE}.`);
  }
}

async function getHistoricalFoodNameColumn(connection) {
  const [columns] = await connection.query(
    `SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, IS_NULLABLE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'meal_items'
       AND COLUMN_NAME = 'historical_food_name'`
  );
  return columns[0] || null;
}

async function ensureHistoricalFoodNameColumn(connection) {
  await assertProductionDatabase(connection);

  const [tables] = await connection.query(
    `SELECT TABLE_NAME
     FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'meal_items'`
  );
  if (tables.length === 0) {
    throw new Error('Refusing meal-item migration because fitmaster_ai.meal_items does not exist.');
  }

  let column = await getHistoricalFoodNameColumn(connection);
  if (column) {
    if (!isExpectedColumn(column)) {
      throw new Error('fitmaster_ai.meal_items.historical_food_name exists with an unexpected definition.');
    }
    return false;
  }

  await assertProductionDatabase(connection);
  let added = false;
  try {
    await connection.query(
      'ALTER TABLE meal_items ADD COLUMN historical_food_name VARCHAR(255) NULL'
    );
    added = true;
  } catch (error) {
    column = await getHistoricalFoodNameColumn(connection);
    if (!isExpectedColumn(column)) {
      throw error;
    }
  }

  column = await getHistoricalFoodNameColumn(connection);
  if (!isExpectedColumn(column)) {
    throw new Error('Production migration did not create the expected nullable VARCHAR(255) column.');
  }
  await assertProductionDatabase(connection);

  return added;
}

module.exports = { ensureHistoricalFoodNameColumn };
