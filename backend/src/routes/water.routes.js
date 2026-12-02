const express = require('express');
const router = express.Router();
const waterController = require('../controllers/water.controller');
const authenticateToken = require('../middleware/auth.middleware');
const { body } = require('express-validator');
const validate = require('../middleware/validate');

router.use(authenticateToken);

router.get('/', waterController.getWater);
router.put(
  '/goal',
  body('target_ml')
    .isInt({ min: 1500, max: 4500 })
    .withMessage('Hydration target must be an integer between 1500 and 4500 ml.'),
  validate,
  waterController.updateWaterTarget
);
router.post('/', waterController.addWater);
router.delete('/:id', waterController.deleteWater);

module.exports = router;
