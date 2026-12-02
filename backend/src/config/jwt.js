const crypto = require('crypto');

const configuredSecret = process.env.JWT_SECRET;
const isValidProductionSecret = configuredSecret &&
  configuredSecret.length >= 32 &&
  !configuredSecret.startsWith('replace_with_') &&
  configuredSecret !== 'fitmaster_super_secret_jwt_key_2026_academic_project';
const JWT_SECRET = process.env.NODE_ENV === 'production'
  ? (isValidProductionSecret ? configuredSecret : null)
  : (configuredSecret || crypto.randomBytes(32).toString('hex'));
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

module.exports = { JWT_SECRET, JWT_EXPIRES_IN };
