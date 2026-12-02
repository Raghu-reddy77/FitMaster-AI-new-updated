const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const analyticsController = require('../controllers/analytics.controller');
const authenticateToken = require('../middleware/auth.middleware');
const { AI_SERVICE_URL, AI_SERVICE_TIMEOUT, AI_SERVICE_API_KEY } = require('../config/ai-service');

router.get('/static/:filename', authenticateToken, async (req, res, next) => {
  const filename = path.basename(req.params.filename);
  const userChart = filename.match(/^(?:daily_calories|weekly_trends|monthly_trends|weight_history|macro_distribution)_(\d+)\.png$/);
  const modelChart = /^model_(?:loss_curve|accuracy_curve)\.png$/.test(filename);
  if ((!userChart || Number(userChart[1]) !== Number(req.user.userId)) && !modelChart) {
    return res.status(404).json({ success: false, message: 'Chart not found.' });
  }

  try {
    const filePath = path.resolve(__dirname, '../../../ai-service/generated_charts', filename);
    if (fs.existsSync(filePath)) {
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.setHeader('Content-Type', 'image/png');
      return res.sendFile(filePath);
    }

    if (!AI_SERVICE_URL) {
      return res.status(503).json({ success: false, message: 'Analytics service is not configured.' });
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), AI_SERVICE_TIMEOUT);
    try {
      const response = await fetch(`${AI_SERVICE_URL}/analytics/static/${encodeURIComponent(filename)}`, {
        headers: AI_SERVICE_API_KEY ? { 'X-Internal-Api-Key': AI_SERVICE_API_KEY } : {},
        signal: controller.signal
      });
      if (!response.ok) {
        return res.status(response.status === 404 ? 404 : 502).json({
          success: false,
          message: response.status === 404 ? 'Chart not yet generated.' : 'Analytics service could not return the chart.'
        });
      }

      const contentType = response.headers.get('content-type')?.split(';')[0];
      const contentLength = Number(response.headers.get('content-length'));
      if (contentType !== 'image/png' || (contentLength > 0 && contentLength > 10 * 1024 * 1024)) {
        return res.status(502).json({ success: false, message: 'Analytics service returned an invalid chart.' });
      }

      const image = Buffer.from(await response.arrayBuffer());
      if (image.length > 10 * 1024 * 1024) {
        return res.status(502).json({ success: false, message: 'Analytics service returned an oversized chart.' });
      }
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.setHeader('Content-Type', 'image/png');
      return res.send(image);
    } finally {
      clearTimeout(timeoutId);
    }
  } catch (cause) {
    const error = new Error(cause?.name === 'AbortError'
      ? 'Analytics service request timed out.'
      : 'Analytics service is unavailable.');
    error.statusCode = cause?.name === 'AbortError' ? 504 : 502;
    return next(error);
  }
});

router.use(authenticateToken);

router.get('/daily', analyticsController.getDailyChart);
router.get('/weekly', analyticsController.getWeeklyChart);
router.get('/monthly', analyticsController.getMonthlyChart);
router.get('/weight', analyticsController.getWeightChart);
router.get('/nutrition-charts', analyticsController.getAllNutritionCharts);
router.get('/model-performance', analyticsController.getModelPerformance);

module.exports = router;
