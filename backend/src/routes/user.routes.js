const express = require('express');
const router = express.Router();
const userController = require('../controllers/user.controller');
const authenticateToken = require('../middleware/auth.middleware');
const { profileValidator } = require('../validators/user.validator');
const validate = require('../middleware/validate');
const { query } = require('express-validator');
const { isValidDateString } = require('../validators/common.validator');

router.use(authenticateToken);

router.get(
  '/profile',
  query('date').optional({ checkFalsy: true }).custom(isValidDateString)
    .withMessage('Date must be a valid YYYY-MM-DD date.'),
  validate,
  userController.getProfile
);
router.put('/profile', profileValidator, validate, userController.updateProfile);

module.exports = router;
