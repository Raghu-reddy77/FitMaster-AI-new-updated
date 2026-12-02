const express = require('express');
const router = express.Router();
const nutritionController = require('../controllers/nutrition.controller');
const authenticateToken = require('../middleware/auth.middleware');
const { body } = require('express-validator');
const validate = require('../middleware/validate');

router.use(authenticateToken);

router.get('/goals', nutritionController.getGoals);
router.post(
  '/calculate',
  body('age').optional().isInt({ min: 12, max: 120 }),
  body('gender').optional().isIn(['male', 'female', 'other']),
  body('height_cm').optional().isFloat({ min: 50, max: 280 }),
  body('weight_kg').optional().isFloat({ min: 25, max: 350 }),
  body('activity_level').optional().isIn(['sedentary', 'lightly_active', 'moderately_active', 'very_active', 'extra_active']),
  body('fitness_goal').optional().isIn(['weight_loss', 'weight_maintenance', 'lean_muscle_gain']),
  validate,
  nutritionController.calculateGoals
);

module.exports = router;
