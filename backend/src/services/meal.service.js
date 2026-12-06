/**
 * FitMaster AI – Meal Logging Service
 * Coordinates meal tracking across Breakfast, Lunch, Dinner, and Snacks slots with dynamic nutritional scaling.
 */

const db = require('../config/database');
const { getFoodById, scaleNutrition } = require('./food.service');
const { getCustomFoodById } = require('./customFood.service');

const MAX_MEAL_SAVE_RETRIES = 5;

function isRetryableMealWriteConflict(error) {
  return ['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT', 'ER_TIDB_WRITE_CONFLICT'].includes(error?.code) ||
    [1205, 1213, 9007].includes(Number(error?.errno)) ||
    /\[kv:9007\]\s*Write conflict/i.test(error?.message || '');
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * Retrieve all logged meals and items for a specific user and date
 * @param {number} userId
 * @param {string} date - 'YYYY-MM-DD'
 */
async function getMealsByDate(userId, date) {
  const targetDate = date || new Date().toISOString().split('T')[0];

  const meals = await db.query(
    `SELECT meal_id, user_id, meal_date, meal_type, total_calories, 
            total_protein, total_carbs, total_fat, total_fibre, created_at 
     FROM meals 
     WHERE user_id = ? AND meal_date = ? 
     ORDER BY CASE meal_type WHEN 'breakfast' THEN 1 WHEN 'lunch' THEN 2 WHEN 'dinner' THEN 3 WHEN 'snacks' THEN 4 ELSE 5 END`,
    [userId, targetDate]
  );

  if (meals.length === 0) {
    return {
      date: targetDate,
      meals: [],
      daily_totals: {
        calories: 0,
        protein: 0,
        carbs: 0,
        fat: 0,
        fibre: 0
      }
    };
  }

  // Fetch items for all these meals — handle both regular foods and custom foods
  const mealIds = meals.map((m) => m.meal_id);
  const placeholders = mealIds.map(() => '?').join(',');

  // Regular food items (food_id NOT NULL)
  const regularItems = await db.query(
    `SELECT mi.meal_item_id, mi.meal_id, mi.food_id, mi.custom_food_id,
            COALESCE(mi.historical_food_name, f.food_name) AS food_name,
            mi.quantity_grams,
            mi.calories, mi.protein, mi.carbs, mi.fat, mi.fibre,
            f.category, f.serving_size, f.source
     FROM meal_items mi
     JOIN foods f ON mi.food_id = f.food_id
     WHERE mi.meal_id IN (${placeholders}) AND mi.food_id IS NOT NULL`,
    mealIds
  );

  // Custom food items (custom_food_id NOT NULL, food_id NULL)
  const customItems = await db.query(
    `SELECT mi.meal_item_id, mi.meal_id, mi.food_id, mi.custom_food_id,
            COALESCE(mi.historical_food_name, cf.food_name) AS food_name,
            mi.quantity_grams,
            mi.calories, mi.protein, mi.carbs, mi.fat, mi.fibre,
            'Custom' AS category, cf.serving_size, 'Custom Food' AS source
     FROM meal_items mi
     JOIN custom_foods cf ON mi.custom_food_id = cf.custom_food_id
     WHERE mi.meal_id IN (${placeholders}) AND mi.food_id IS NULL`,
    mealIds
  );

  const items = [...regularItems, ...customItems];

  // Group items by meal
  const itemsByMealId = {};
  for (const item of items) {
    if (!itemsByMealId[item.meal_id]) itemsByMealId[item.meal_id] = [];
    itemsByMealId[item.meal_id].push(item);
  }

  let dayCalories = 0;
  let dayProtein = 0;
  let dayCarbs = 0;
  let dayFat = 0;
  let dayFibre = 0;

  const mealsByType = new Map();
  for (const meal of meals) {
    const existing = mealsByType.get(meal.meal_type);
    const itemList = itemsByMealId[meal.meal_id] || [];
    if (existing) {
      existing.items.push(...itemList);
      existing.total_calories = Number(existing.total_calories) + Number(meal.total_calories || 0);
      existing.total_protein = Number(existing.total_protein) + Number(meal.total_protein || 0);
      existing.total_carbs = Number(existing.total_carbs) + Number(meal.total_carbs || 0);
      existing.total_fat = Number(existing.total_fat) + Number(meal.total_fat || 0);
      existing.total_fibre = Number(existing.total_fibre) + Number(meal.total_fibre || 0);
    } else {
      mealsByType.set(meal.meal_type, {
        ...meal,
        items: [...itemList]
      });
    }
  }
  const populatedMeals = [...mealsByType.values()];

  for (const meal of populatedMeals) {
    meal.total_calories = Number(meal.total_calories.toFixed ? meal.total_calories.toFixed(2) : meal.total_calories);
    meal.total_protein = Number(meal.total_protein.toFixed ? meal.total_protein.toFixed(2) : meal.total_protein);
    meal.total_carbs = Number(meal.total_carbs.toFixed ? meal.total_carbs.toFixed(2) : meal.total_carbs);
    meal.total_fat = Number(meal.total_fat.toFixed ? meal.total_fat.toFixed(2) : meal.total_fat);
    meal.total_fibre = Number(meal.total_fibre.toFixed ? meal.total_fibre.toFixed(2) : meal.total_fibre);
  }

  for (const meal of meals) {
    dayCalories += Number(meal.total_calories || 0);
    dayProtein += Number(meal.total_protein || 0);
    dayCarbs += Number(meal.total_carbs || 0);
    dayFat += Number(meal.total_fat || 0);
    dayFibre += Number(meal.total_fibre || 0);
  }

  return {
    date: targetDate,
    meals: populatedMeals,
    daily_totals: {
      calories: Number(dayCalories.toFixed(2)),
      protein: Number(dayProtein.toFixed(2)),
      carbs: Number(dayCarbs.toFixed(2)),
      fat: Number(dayFat.toFixed(2)),
      fibre: Number(dayFibre.toFixed(2))
    }
  };
}

/**
 * Log a meal with items
 * @param {number} userId
 * @param {Object} mealData - { meal_date, meal_type, items: [ { food_id, quantity_grams } ] }
 */
async function logMeal(userId, mealData) {
  const { meal_date, meal_type, items } = mealData;
  const targetDate = meal_date || new Date().toISOString().split('T')[0];

  if (!items || items.length === 0) {
    const error = new Error('A meal must contain at least one food item.');
    error.statusCode = 400;
    throw error;
  }

  for (let attempt = 0; ; attempt += 1) {
    const connection = await db.getConnection();

    try {
      await connection.beginTransaction();

      // 1. Calculate scaled nutrition for each item
      let totalCalories = 0;
      let totalProtein = 0;
      let totalCarbs = 0;
      let totalFat = 0;
      let totalFibre = 0;

      const computedItems = [];
      for (const itm of items) {
        let scaled;

        if (itm.custom_food_id) {
          // Custom food — look up from custom_foods, ownership-verified
          const customFood = await getCustomFoodById(userId, itm.custom_food_id);
          const grams = parseFloat(itm.quantity_grams);
          const mult = grams / 100;
          scaled = {
            food_id: null,
            custom_food_id: customFood.custom_food_id,
            food_name: customFood.food_name,
            quantity_grams: grams,
            calories: Number((customFood.calories_per_100g * mult).toFixed(2)),
            protein:  Number((customFood.protein_per_100g  * mult).toFixed(2)),
            carbs:    Number((customFood.carbs_per_100g    * mult).toFixed(2)),
            fat:      Number((customFood.fat_per_100g      * mult).toFixed(2)),
            fibre:    Number((customFood.fibre_per_100g    * mult).toFixed(2))
          };
        } else {
          // Regular food from foods table
          const food = await getFoodById(itm.food_id);
          scaled = scaleNutrition(food, parseFloat(itm.quantity_grams));
          scaled.custom_food_id = null;
        }

        totalCalories += scaled.calories;
        totalProtein  += scaled.protein;
        totalCarbs    += scaled.carbs;
        totalFat      += scaled.fat;
        totalFibre    += scaled.fibre;

        computedItems.push(scaled);
      }

      // 2. Atomically create or increment the category header
      let mealId;
      if (db.activeDriver === 'mysql') {
        const [mealResult] = await connection.query(
          `INSERT INTO meals
         (user_id, meal_date, meal_type, total_calories, total_protein, total_carbs, total_fat, total_fibre)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           meal_id = LAST_INSERT_ID(meal_id),
           total_calories = total_calories + VALUES(total_calories),
           total_protein = total_protein + VALUES(total_protein),
           total_carbs = total_carbs + VALUES(total_carbs),
           total_fat = total_fat + VALUES(total_fat),
           total_fibre = total_fibre + VALUES(total_fibre)`,
          [
            userId,
            targetDate,
            meal_type,
            Number(totalCalories.toFixed(2)),
            Number(totalProtein.toFixed(2)),
            Number(totalCarbs.toFixed(2)),
            Number(totalFat.toFixed(2)),
            Number(totalFibre.toFixed(2))
          ]
        );
        mealId = mealResult.insertId;
      } else {
        const [existingRows] = await connection.query(
          `SELECT meal_id FROM meals
         WHERE user_id = ? AND meal_date = ? AND meal_type = ?
         LIMIT 1`,
          [userId, targetDate, meal_type]
        );
        if (existingRows.length > 0) {
          mealId = existingRows[0].meal_id;
          await connection.query(
            `UPDATE meals SET
             total_calories = total_calories + ?,
             total_protein = total_protein + ?,
             total_carbs = total_carbs + ?,
             total_fat = total_fat + ?,
             total_fibre = total_fibre + ?
           WHERE meal_id = ? AND user_id = ?`,
            [
              Number(totalCalories.toFixed(2)),
              Number(totalProtein.toFixed(2)),
              Number(totalCarbs.toFixed(2)),
              Number(totalFat.toFixed(2)),
              Number(totalFibre.toFixed(2)),
              mealId,
              userId
            ]
          );
        } else {
          const [mealResult] = await connection.query(
            `INSERT INTO meals (user_id, meal_date, meal_type, total_calories, total_protein, total_carbs, total_fat, total_fibre)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              userId,
              targetDate,
              meal_type,
              Number(totalCalories.toFixed(2)),
              Number(totalProtein.toFixed(2)),
              Number(totalCarbs.toFixed(2)),
              Number(totalFat.toFixed(2)),
              Number(totalFibre.toFixed(2))
            ]
          );
          mealId = mealResult.insertId;
        }
      }

      // 3. Insert all meal items
      for (const scaled of computedItems) {
        await connection.query(
          `INSERT INTO meal_items
         (meal_id, food_id, custom_food_id, historical_food_name, quantity_grams, calories, protein, carbs, fat, fibre)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            mealId,
            scaled.food_id || null,
            scaled.custom_food_id || null,
            scaled.food_name,
            scaled.quantity_grams,
            scaled.calories,
            scaled.protein,
            scaled.carbs,
            scaled.fat,
            scaled.fibre
          ]
        );
      }

      await connection.commit();

      return {
        meal_id: mealId,
        user_id: userId,
        meal_date: targetDate,
        meal_type,
        total_calories: Number(totalCalories.toFixed(2)),
        total_protein: Number(totalProtein.toFixed(2)),
        total_carbs: Number(totalCarbs.toFixed(2)),
        total_fat: Number(totalFat.toFixed(2)),
        total_fibre: Number(totalFibre.toFixed(2)),
        items: computedItems
      };
    } catch (error) {
      await connection.rollback();
      if (!isRetryableMealWriteConflict(error) || attempt >= MAX_MEAL_SAVE_RETRIES) {
        throw error;
      }
      const retryNumber = attempt + 1;
      const backoffMs = Math.min(250, 25 * (2 ** attempt)) + Math.floor(Math.random() * 25);
      console.warn(`[Meal Save Retry]: TiDB transaction conflict; retry ${retryNumber}/${MAX_MEAL_SAVE_RETRIES}.`);
      await delay(backoffMs);
    } finally {
      connection.release();
    }
  }
}

/**
 * Delete a logged meal and cascade to its items
 * @param {number} userId
 * @param {number} mealId
 */
async function deleteMeal(userId, mealId) {
  const result = await db.query(
    'DELETE FROM meals WHERE meal_id = ? AND user_id = ?',
    [mealId, userId]
  );

  if (result.affectedRows === 0) {
    const error = new Error('Meal record not found or unauthorized.');
    error.statusCode = 404;
    throw error;
  }

  return { message: 'Meal entry successfully deleted.' };
}

async function updateMealItem(userId, mealItemId, quantityGrams) {
  const grams = Number(quantityGrams);
  if (!Number.isFinite(grams) || grams < 1 || grams > 5000) {
    const error = new Error('Food quantity must be between 1 and 5000 grams.');
    error.statusCode = 400;
    throw error;
  }

  let mealDate;
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(
      `SELECT mi.meal_item_id, mi.meal_id, mi.food_id, mi.custom_food_id,
              m.meal_date,
              mi.quantity_grams,
              f.calories_per_100g AS regular_calories,
              f.protein_per_100g AS regular_protein,
              f.carbs_per_100g AS regular_carbs,
              f.fat_per_100g AS regular_fat,
              f.fibre_per_100g AS regular_fibre,
              cf.calories_per_100g AS custom_calories,
              cf.protein_per_100g AS custom_protein,
              cf.carbs_per_100g AS custom_carbs,
              cf.fat_per_100g AS custom_fat,
              cf.fibre_per_100g AS custom_fibre
       FROM meal_items mi
       JOIN meals m ON m.meal_id = mi.meal_id
       LEFT JOIN foods f ON f.food_id = mi.food_id
       LEFT JOIN custom_foods cf ON cf.custom_food_id = mi.custom_food_id
       WHERE mi.meal_item_id = ? AND m.user_id = ?
       LIMIT 1`,
      [mealItemId, userId]
    );
    if (rows.length === 0) {
      const error = new Error('Meal item not found or unauthorized.');
      error.statusCode = 404;
      throw error;
    }

    const item = rows[0];
    mealDate = item.meal_date;
    const multiplier = grams / 100;
    const caloriesPer100 = item.food_id
      ? Number(item.regular_calories)
      : Number(item.custom_calories);
    const proteinPer100 = item.food_id
      ? Number(item.regular_protein)
      : Number(item.custom_protein);
    const carbsPer100 = item.food_id
      ? Number(item.regular_carbs)
      : Number(item.custom_carbs);
    const fatPer100 = item.food_id
      ? Number(item.regular_fat)
      : Number(item.custom_fat);
    const fibrePer100 = item.food_id
      ? Number(item.regular_fibre)
      : Number(item.custom_fibre);

    const calories = Number((caloriesPer100 * multiplier).toFixed(2));
    const protein = Number((proteinPer100 * multiplier).toFixed(2));
    const carbs = Number((carbsPer100 * multiplier).toFixed(2));
    const fat = Number((fatPer100 * multiplier).toFixed(2));
    const fibre = Number((fibrePer100 * multiplier).toFixed(2));

    await connection.query(
      `UPDATE meal_items
       SET quantity_grams = ?, calories = ?, protein = ?, carbs = ?, fat = ?, fibre = ?
       WHERE meal_item_id = ?`,
      [grams, calories, protein, carbs, fat, fibre, mealItemId]
    );
    await recalculateMealTotals(connection, item.meal_id);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  return getMealsByDate(userId, mealDate);
}

async function deleteMealItem(userId, mealItemId) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(
      `SELECT mi.meal_item_id, mi.meal_id
       FROM meal_items mi
       JOIN meals m ON m.meal_id = mi.meal_id
       WHERE mi.meal_item_id = ? AND m.user_id = ?
       LIMIT 1`,
      [mealItemId, userId]
    );
    if (rows.length === 0) {
      const error = new Error('Meal item not found or unauthorized.');
      error.statusCode = 404;
      throw error;
    }

    const mealId = rows[0].meal_id;
    await connection.query('DELETE FROM meal_items WHERE meal_item_id = ?', [mealItemId]);
    const [remaining] = await connection.query(
      'SELECT COUNT(*) AS item_count FROM meal_items WHERE meal_id = ?',
      [mealId]
    );
    if (Number(remaining[0].item_count) === 0) {
      await connection.query('DELETE FROM meals WHERE meal_id = ? AND user_id = ?', [mealId, userId]);
    } else {
      await recalculateMealTotals(connection, mealId);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  return { message: 'Meal item deleted successfully.' };
}

async function recalculateMealTotals(connection, mealId) {
  const [totalsRows] = await connection.query(
    `SELECT COALESCE(SUM(calories), 0) AS calories,
            COALESCE(SUM(protein), 0) AS protein,
            COALESCE(SUM(carbs), 0) AS carbs,
            COALESCE(SUM(fat), 0) AS fat,
            COALESCE(SUM(fibre), 0) AS fibre
     FROM meal_items WHERE meal_id = ?`,
    [mealId]
  );
  const totals = totalsRows[0];
  await connection.query(
    `UPDATE meals SET total_calories = ?, total_protein = ?, total_carbs = ?, total_fat = ?, total_fibre = ?
     WHERE meal_id = ?`,
    [
      Number(totals.calories),
      Number(totals.protein),
      Number(totals.carbs),
      Number(totals.fat),
      Number(totals.fibre),
      mealId
    ]
  );
}

module.exports = {
  getMealsByDate,
  logMeal,
  deleteMeal,
  updateMealItem,
  deleteMealItem
};
