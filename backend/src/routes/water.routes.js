const express = require('express');
const router = express.Router();
const waterController = require('../controllers/water.controller');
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
  waterController.getWater
);
router.put(
  '/goal',
  body('target_ml')
    .isInt({ min: 1500, max: 4500 })
    .withMessage('Hydration target must be an integer between 1500 and 4500 ml.'),
  validate,
  waterController.updateWaterTarget
);
router.post(
  '/',
  body('amount_ml').isInt({ min: 20, max: 5000 })
    .withMessage('Water intake must be an integer between 20 and 5000 ml.'),
  body('date').optional({ checkFalsy: true }).custom(isValidDateString)
    .withMessage('Date must be a valid YYYY-MM-DD date.'),
  validate,
  waterController.addWater
);
router.delete('/:id', param('id').isInt({ min: 1 }), validate, waterController.deleteWater);

module.exports = router;
