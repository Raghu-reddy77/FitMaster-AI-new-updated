const express = require('express');
const router = express.Router();
const progressController = require('../controllers/progress.controller');
const authenticateToken = require('../middleware/auth.middleware');
const { body, param, query } = require('express-validator');
const validate = require('../middleware/validate');
const { isValidDateString } = require('../validators/common.validator');

router.use(authenticateToken);

router.get(
  '/daily',
  query('date').optional({ checkFalsy: true }).custom(isValidDateString)
    .withMessage('Date must be a valid YYYY-MM-DD date.'),
  validate,
  progressController.getDaily
);
router.get(
  '/weekly',
  query('end_date').optional({ checkFalsy: true }).custom(isValidDateString)
    .withMessage('End date must be a valid YYYY-MM-DD date.'),
  query('include_empty_days').optional().isBoolean().toBoolean(),
  validate,
  progressController.getWeekly
);
router.get(
  '/monthly',
  query('end_date').optional({ checkFalsy: true }).custom(isValidDateString)
    .withMessage('End date must be a valid YYYY-MM-DD date.'),
  validate,
  progressController.getMonthly
);
router.get('/weight', progressController.getWeight);
router.post(
  '/weight',
  body('weight_kg').isFloat({ min: 30, max: 300 })
    .withMessage('Weight must be between 30 and 300 kg.'),
  body('recorded_date').optional({ checkFalsy: true }).custom(isValidDateString)
    .withMessage('Measurement date must be a valid YYYY-MM-DD date.'),
  body('notes').optional().isString().isLength({ max: 500 })
    .withMessage('Notes must be 500 characters or fewer.'),
  validate,
  progressController.logWeight
);
router.delete('/weight/:id', param('id').isInt({ min: 1 }), validate, progressController.deleteWeight);

module.exports = router;
