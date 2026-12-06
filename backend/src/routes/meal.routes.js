const express = require('express');
const router = express.Router();
const mealController = require('../controllers/meal.controller');
const authenticateToken = require('../middleware/auth.middleware');
const { body, param, query } = require('express-validator');
const validate = require('../middleware/validate');
const { isValidDateString } = require('../validators/common.validator');

router.use(authenticateToken);

router.get(
  '/',
  query('date').optional({ checkFalsy: true }).custom(isValidDateString)
    .withMessage('Date must be a valid YYYY-MM-DD date.'),
  validate,
  mealController.getMeals
);
router.post(
  '/',
  body('meal_date').optional({ checkFalsy: true }).custom(isValidDateString)
    .withMessage('Meal date must be a valid YYYY-MM-DD date.'),
  body('meal_type').isIn(['breakfast', 'lunch', 'dinner', 'snacks'])
    .withMessage('Meal type must be breakfast, lunch, dinner, or snacks.'),
  body('items').isArray({ min: 1, max: 50 })
    .withMessage('A meal must contain between 1 and 50 food items.'),
  body('items').custom((items) => Array.isArray(items) && items.every((item) => {
    if (!item || typeof item !== 'object') return false;
    const hasFoodId = item.food_id !== undefined && item.food_id !== null;
    const hasCustomFoodId = item.custom_food_id !== undefined && item.custom_food_id !== null;
    const selectedId = hasFoodId ? item.food_id : item.custom_food_id;
    return hasFoodId !== hasCustomFoodId && Number.isInteger(Number(selectedId)) && Number(selectedId) > 0;
  })).withMessage('Each food item must reference exactly one valid food or custom food.'),
  body('items.*.quantity_grams').isFloat({ min: 1, max: 5000 })
    .withMessage('Food quantity must be between 1 and 5000 grams.'),
  validate,
  mealController.logMeal
);
router.delete('/:id', param('id').isInt({ min: 1 }), validate, mealController.deleteMeal);
router.put(
  '/items/:id',
  param('id').isInt({ min: 1 }),
  body('quantity_grams').isFloat({ min: 1, max: 5000 }),
  validate,
  mealController.updateMealItem
);
router.delete('/items/:id', param('id').isInt({ min: 1 }), validate, mealController.deleteMealItem);

module.exports = router;
