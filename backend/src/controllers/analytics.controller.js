const {
  getDailyProgress,
  getWeeklyProgress,
  getMonthlyProgress,
  getWeightHistory
} = require('../services/progress.service');
const { AI_SERVICE_URL, AI_SERVICE_TIMEOUT, AI_SERVICE_API_KEY } = require('../config/ai-service');

async function requestAIService(endpoint, options = {}) {
  if (!AI_SERVICE_URL) {
    const error = new Error('Analytics service is not configured.');
    error.statusCode = 503;
    throw error;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), AI_SERVICE_TIMEOUT);

  try {
    let response;
    try {
      response = await fetch(`${AI_SERVICE_URL}${endpoint}`, {
        ...options,
        headers: {
          ...options.headers,
          ...(AI_SERVICE_API_KEY ? { 'X-Internal-Api-Key': AI_SERVICE_API_KEY } : {})
        },
        signal: controller.signal
      });
    } catch (cause) {
      const error = new Error(cause?.name === 'AbortError'
        ? 'Analytics service request timed out.'
        : 'Analytics service is unavailable.');
      error.statusCode = cause?.name === 'AbortError' ? 504 : 502;
      throw error;
    }

    if (!response.ok) {
      const error = new Error(`Analytics service returned HTTP ${response.status}.`);
      error.statusCode = 502;
      throw error;
    }

    let data;
    try {
      data = await response.json();
    } catch {
      const error = new Error('Analytics service returned an invalid response.');
      error.statusCode = 502;
      throw error;
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      const error = new Error('Analytics service returned an invalid response.');
      error.statusCode = 502;
      throw error;
    }
    return data;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function requestChartGeneration(chartType, userId, data) {
  const result = await requestAIService('/analytics/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chart_type: chartType, user_id: userId, data })
  });
  if (result.status !== 'success' || typeof result.chart_url !== 'string') {
    const error = new Error('Analytics service returned an incomplete chart response.');
    error.statusCode = 502;
    throw error;
  }
  return result;
}

async function getDailyChart(req, res, next) {
  try {
    const userId = req.user.userId;
    const progress = await getDailyProgress(userId);
    const chartInfo = await requestChartGeneration('daily_calories', userId, progress);
    return res.json({
      success: true,
      message: 'Daily chart metadata.',
      data: { chart_url: chartInfo.chart_url, progress }
    });
  } catch (error) {
    next(error);
  }
}

async function getWeeklyChart(req, res, next) {
  try {
    const userId = req.user.userId;
    const weeklyData = await getWeeklyProgress(userId);
    const chartInfo = await requestChartGeneration(
      'weekly_trends',
      userId,
      weeklyData.filter((record) => record.has_meals)
    );
    return res.json({
      success: true,
      message: 'Weekly trends chart metadata.',
      data: { chart_url: chartInfo.chart_url, weeklyData }
    });
  } catch (error) {
    next(error);
  }
}

async function getMonthlyChart(req, res, next) {
  try {
    const userId = req.user.userId;
    const monthlyData = await getMonthlyProgress(userId);
    const chartInfo = await requestChartGeneration('monthly_trends', userId, monthlyData);
    return res.json({
      success: true,
      message: 'Monthly trends chart metadata.',
      data: { chart_url: chartInfo.chart_url, monthlyData }
    });
  } catch (error) {
    next(error);
  }
}

async function getWeightChart(req, res, next) {
  try {
    const userId = req.user.userId;
    const weightData = await getWeightHistory(userId);
    const chartInfo = await requestChartGeneration('weight_history', userId, weightData);
    return res.json({
      success: true,
      message: 'Weight chart metadata.',
      data: { chart_url: chartInfo.chart_url, weightData }
    });
  } catch (error) {
    next(error);
  }
}

async function getAllNutritionCharts(req, res, next) {
  try {
    const userId = req.user.userId;
    const [daily, weekly, monthly, weight] = await Promise.all([
      getDailyProgress(userId),
      getWeeklyProgress(userId),
      getMonthlyProgress(userId),
      getWeightHistory(userId)
    ]);
    const charts = await Promise.all([
      requestChartGeneration('daily_calories', userId, daily),
      requestChartGeneration('weekly_trends', userId, weekly.filter((record) => record.has_meals)),
      requestChartGeneration('monthly_trends', userId, monthly),
      requestChartGeneration('weight_history', userId, weight),
      requestChartGeneration('macro_distribution', userId, daily)
    ]);
    return res.json({
      success: true,
      message: 'Nutrition charts generated.',
      data: {
        daily_chart: charts[0].chart_url,
        weekly_chart: charts[1].chart_url,
        monthly_chart: charts[2].chart_url,
        weight_chart: charts[3].chart_url,
        macro_chart: charts[4].chart_url
      }
    });
  } catch (error) {
    next(error);
  }
}

async function getModelPerformance(req, res, next) {
  try {
    const evaluationData = await requestAIService('/analytics/model-evaluation');
    if (evaluationData.status !== 'success' || !evaluationData.charts) {
      const error = new Error('Analytics service returned incomplete model performance data.');
      error.statusCode = 502;
      throw error;
    }
    return res.json({
      success: true,
      message: 'Machine Learning model performance and charts.',
      data: evaluationData
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getDailyChart,
  getWeeklyChart,
  getMonthlyChart,
  getWeightChart,
  getAllNutritionCharts,
  getModelPerformance
};
