/**
 * FitMaster AI – Authentication Service
 * Handles user registration, password encryption via bcryptjs, and JWT generation.
 */

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/database');
const { JWT_SECRET, JWT_EXPIRES_IN } = require('../config/jwt');
const { normalizeEmail, isValidGmailAddress, isStrongPassword } = require('../utils/authRules');

/**
 * Register a new user
 * @param {string} name
 * @param {string} email
 * @param {string} password
 * @param {string} confirmPassword
 * @returns {Promise<Object>} Created user payload and JWT token
 */
async function registerUser(name, email, password, confirmPassword) {
  const normalizedEmail = normalizeEmail(email);
  const normalizedName = typeof name === 'string' ? name.trim() : name;
  if (!isValidGmailAddress(normalizedEmail)) {
    const error = new Error('Please enter a valid Gmail address.');
    error.statusCode = 422;
    throw error;
  }
  if (!isStrongPassword(password)) {
    const error = new Error('Password must be 8–64 characters, include uppercase and lowercase letters, a number, and a special character, and contain no spaces.');
    error.statusCode = 422;
    throw error;
  }
  if (password !== confirmPassword) {
    const error = new Error('Passwords do not match.');
    error.statusCode = 422;
    throw error;
  }

  // Check if email already registered
  const existing = await db.query('SELECT user_id FROM users WHERE email = ?', [normalizedEmail]);
  if (existing && existing.length > 0) {
    const error = new Error('An account with this email address already exists.');
    error.statusCode = 409;
    throw error;
  }

  // Hash password using bcrypt salt cost factor 10
  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash(password, salt);

  // Insert user
  let result;
  try {
    result = await db.query(
      'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
      [normalizedName, normalizedEmail, passwordHash]
    );
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY' || error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      const duplicateError = new Error('An account with this email address already exists.');
      duplicateError.statusCode = 409;
      throw duplicateError;
    }
    throw error;
  }

  const userId = result.insertId;

  // Generate JWT token
  const token = jwt.sign(
    { userId, email: normalizedEmail, name: normalizedName },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN, algorithm: 'HS256' }
  );

  return {
    user: {
      userId,
      name: normalizedName,
      email: normalizedEmail
    },
    token
  };
}

/**
 * Authenticate existing user credentials
 * @param {string} email
 * @param {string} password
 * @returns {Promise<Object>} Authenticated user payload and JWT token
 */
async function loginUser(email, password) {
  const normalizedEmail = normalizeEmail(email);
  const users = await db.query(
    'SELECT user_id, name, email, password_hash FROM users WHERE email = ?',
    [normalizedEmail]
  );

  if (!users || users.length === 0) {
    const error = new Error('Invalid email or password.');
    error.statusCode = 401;
    throw error;
  }

  const user = users[0];
  const isMatch = await bcrypt.compare(password, user.password_hash);

  if (!isMatch) {
    const error = new Error('Invalid email or password.');
    error.statusCode = 401;
    throw error;
  }

  const token = jwt.sign(
    { userId: user.user_id, email: user.email, name: user.name },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN, algorithm: 'HS256' }
  );

  return {
    user: {
      userId: user.user_id,
      name: user.name,
      email: user.email
    },
    token
  };
}

async function getSessionUser(userId) {
  const users = await db.query(
    'SELECT user_id, name, email FROM users WHERE user_id = ?',
    [userId]
  );
  if (!users || users.length === 0) {
    const error = new Error('Authentication session is no longer valid. Please log in again.');
    error.statusCode = 401;
    throw error;
  }

  const user = users[0];
  return {
    userId: user.user_id,
    name: user.name,
    email: user.email
  };
}

module.exports = {
  registerUser,
  loginUser,
  getSessionUser
};
