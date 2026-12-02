/**
 * FitMaster AI – Custom Food Routes
 * Mounted at /api/foods/custom (registered BEFORE the generic food routes in index.js)
 */

const express = require('express');
const router = express.Router();
const customFoodController = require('../controllers/customFood.controller');
const authenticateToken = require('../middleware/auth.middleware');
const { body, param } = require('express-validator');
const validate = require('../middleware/validate');

router.use(authenticateToken);

// Estimation endpoint (no ID param, must be declared before /:id routes)
const customFoodFields = [
  body('food_name').isString().trim().notEmpty().isLength({ max: 120 })
    .withMessage('Food name must be between 1 and 120 characters.'),
  ...['calories_per_100g', 'protein_per_100g', 'carbs_per_100g', 'fat_per_100g', 'fibre_per_100g']
    .map((field) => body(field).optional().isFloat({ min: 0, max: 10000 })
      .withMessage(`${field} must be a number between 0 and 10000.`)),
  body('serving_size').optional().isString().isLength({ max: 80 }),
  body('serving_weight_g').optional().isFloat({ min: 1, max: 10000 }),
  body('unit').optional().isIn(['grams', 'ml', 'servings']),
  body('ingredients').optional().isArray({ max: 100 }),
  body('ingredients').optional().custom((ingredients) => Array.isArray(ingredients) && ingredients.every((ingredient) =>
    ingredient &&
    typeof ingredient.name === 'string' &&
    ingredient.name.trim().length > 0 &&
    ingredient.name.trim().length <= 120 &&
    Number.isFinite(Number(ingredient.quantity_g)) &&
    Number(ingredient.quantity_g) >= 0.1 &&
    Number(ingredient.quantity_g) <= 10000
  )).withMessage('Each ingredient must include a name and quantity between 0.1 and 10000 grams.'),
  body('is_estimated').optional().isBoolean().toBoolean()
];

router.post(
  '/estimate',
  body('food_name').optional().isString().trim().isLength({ max: 120 }),
  body('ingredients').optional().isArray({ max: 100 }),
  body('ingredients').optional().custom((ingredients) => Array.isArray(ingredients) && ingredients.every((ingredient) =>
    ingredient &&
    typeof ingredient.name === 'string' &&
    ingredient.name.trim().length > 0 &&
    ingredient.name.trim().length <= 120 &&
    Number.isFinite(Number(ingredient.quantity_g)) &&
    Number(ingredient.quantity_g) >= 0.1 &&
    Number(ingredient.quantity_g) <= 10000
  )).withMessage('Each ingredient must include a name and quantity between 0.1 and 10000 grams.'),
  validate,
  customFoodController.estimateNutrition
);

// CRUD
router.get('/', customFoodController.listCustomFoods);
router.post('/', customFoodFields, validate, customFoodController.createCustomFood);
router.put(
  '/:id',
  param('id').isInt({ min: 1 }),
  body().custom((value) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0)
    .withMessage('At least one custom food field must be provided.'),
  body('food_name').optional().isString().trim().notEmpty().isLength({ max: 120 }),
  ...customFoodFields.slice(1),
  validate,
  customFoodController.updateCustomFood
);
router.delete('/:id', param('id').isInt({ min: 1 }), validate, customFoodController.deleteCustomFood);

module.exports = router;

