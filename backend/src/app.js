/**
 * FitMaster AI – Primary Express Application Configuration
 * Integrates CORS, JSON parsers, static client assets, REST API routers, and error middleware.
 */

const express = require('express');
const cors = require('cors');
const path = require('path');
const apiRoutes = require('./routes/index');
const errorHandler = require('./middleware/errorHandler');

const app = express();
const allowedOrigins = (process.env.CLIENT_URL || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

// Security and Cross-Origin Resource Sharing
app.use(cors({
  origin(origin, callback) {
    callback(null, !origin || allowedOrigins.includes(origin));
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

// Request body parsers
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Frontend path
const frontendPath = path.resolve(__dirname, '../../frontend');

// Serve the public landing page before static assets so it is also used at the root URL.
app.get('/', (req, res) => {
  res.sendFile(path.join(frontendPath, 'index.html'));
});

app.get('/index.html', (req, res) => {
  res.sendFile(path.join(frontendPath, 'index.html'));
});

// Serve remaining frontend static assets (CSS, JS, images, other HTML pages)
app.use(express.static(frontendPath));

// API Route Gateway
app.use('/api', apiRoutes);

// Fallback route for API 404s
app.all('/api/*', (req, res) => {
  res.status(404).json({
    success: false,
    message: `API endpoint ${req.method} ${req.originalUrl} not found.`
  });
});

// Centralized Error Handling Middleware
app.use(errorHandler);

module.exports = app;

