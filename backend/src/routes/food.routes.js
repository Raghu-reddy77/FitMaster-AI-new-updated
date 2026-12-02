const express = require('express');
const router = express.Router();
const foodController = require('../controllers/food.controller');
const authenticateToken = require('../middleware/auth.middleware');
const { param, query } = require('express-validator');
const validate = require('../middleware/validate');

router.use(authenticateToken);

router.get(
  '/',
  query('page').optional().isInt({ min: 1, max: 10000 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('category').optional().isString().isLength({ max: 100 }),
  validate,
  foodController.getFoods
);
router.get(
  '/search',
  query('q').optional().isString().isLength({ max: 100 }),
  query('category').optional().isString().isLength({ max: 100 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('offset').optional().isInt({ min: 0, max: 10000 }),
  validate,
  foodController.searchFoods
);
router.get('/categories', foodController.getCategories);
router.get('/:id', param('id').isInt({ min: 1 }), validate, foodController.getFoodById);

module.exports = router;
