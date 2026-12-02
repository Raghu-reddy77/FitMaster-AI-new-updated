const AI_SERVICE_URL = (process.env.AI_SERVICE_URL ||
  (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:8000')).replace(/\/+$/, '');
const AI_SERVICE_TIMEOUT = Math.min(30000, Math.max(1000, Number(process.env.AI_SERVICE_TIMEOUT) || 10000));
const AI_SERVICE_API_KEY = process.env.AI_SERVICE_API_KEY;

module.exports = { AI_SERVICE_URL, AI_SERVICE_TIMEOUT, AI_SERVICE_API_KEY };
