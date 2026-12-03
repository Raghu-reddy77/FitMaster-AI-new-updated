const { isEmail } = require('validator');

function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : email;
}

function isValidGmailAddress(email) {
  const normalizedEmail = normalizeEmail(email);
  return typeof normalizedEmail === 'string' &&
    isEmail(normalizedEmail, { allow_utf8_local_part: false }) &&
    normalizedEmail.endsWith('@gmail.com');
}

function isStrongPassword(password) {
  return typeof password === 'string' &&
    password.length >= 8 &&
    password.length <= 64 &&
    !/\s/.test(password) &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password);
}

module.exports = {
  normalizeEmail,
  isValidGmailAddress,
  isStrongPassword
};
