const { body } = require('express-validator');
const { isEmail } = require('validator');
const { normalizeEmail, isValidGmailAddress, isStrongPassword } = require('../utils/authRules');

const registerValidator = [
  body('name')
    .trim()
    .notEmpty().withMessage('Name is required.')
    .isLength({ min: 2, max: 100 }).withMessage('Name must be between 2 and 100 characters.'),
  body('email')
    .customSanitizer(normalizeEmail)
    .notEmpty().withMessage('Email is required.')
    .custom(isValidGmailAddress).withMessage('Please enter a valid Gmail address.'),
  body('password')
    .notEmpty().withMessage('Password is required.')
    .custom(isStrongPassword)
    .withMessage('Password must be 8–64 characters, include uppercase and lowercase letters, a number, and a special character, and contain no spaces.'),
  body('confirmPassword')
    .notEmpty().withMessage('Please confirm your password.')
    .custom((value, { req }) => value === req.body.password)
    .withMessage('Passwords do not match.')
];

const loginValidator = [
  body('email')
    .customSanitizer(normalizeEmail)
    .notEmpty().withMessage('Email is required.')
    .custom((email) => isEmail(email))
    .withMessage('Please provide a valid email address.'),
  body('password')
    .notEmpty().withMessage('Password is required.')
];

module.exports = {
  registerValidator,
  loginValidator
};
