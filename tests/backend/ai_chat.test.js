/**
 * Gemini chat API tests. All records use an isolated temporary SQLite database;
 * Gemini is mocked so tests require no network access or real API key.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const jwt = require('../../backend/node_modules/jsonwebtoken');
const { GoogleGenAI } = require('../../backend/node_modules/@google/genai');

process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = '1';
process.env.SQLITE_FILE = path.join(os.tmpdir(), `fitmaster-ai-chat-${process.pid}.sqlite`);
process.env.JWT_SECRET = 'ai-chat-test-secret';
process.env.GEMINI_API_KEY = 'test-gemini-key-not-real';
process.env.GEMINI_TIMEOUT_MS = '1000';

const db = require('../../backend/src/config/database');
const app = require('../../backend/src/app');
const userService = require('../../backend/src/services/user.service');
const aiChatService = require('../../backend/src/services/ai-chat.service');
const { GEMINI_MODEL } = aiChatService;

function sendJson(port, endpoint, body, token) {
  return new Promise((resolve, reject) => {
    const requestBody = body === undefined ? undefined : JSON.stringify(body);
    const request = http.request({
      host: '127.0.0.1',
      port,
      path: endpoint,
      method: 'POST',
      headers: {
        ...(requestBody ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(requestBody) } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    }, (response) => {
      let raw = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { raw += chunk; });
      response.on('end', () => {
        resolve({ status: response.statusCode, headers: response.headers, body: raw ? JSON.parse(raw) : null });
      });
    });
    request.on('error', reject);
    if (requestBody) request.write(requestBody);
    request.end();
  });
}

test('authenticated Gemini chat enforces scope, privacy, validation, and provider failures', async (t) => {
  await db.testConnection();
  const suffix = `${process.pid}-${Date.now()}`;
  const createUser = async (label) => {
    const result = await db.query(
      'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
      [label, `${label.toLowerCase().replace(/\s+/g, '-')}-${suffix}@example.test`, 'test-hash']
    );
    return result.insertId;
  };

  const userId = await createUser('Assistant Owner');
  const otherUserId = await createUser('Other Account');
  const rateUserId = await createUser('Rate Limit Account');
  await userService.updateUserProfile(userId, {
    age: 29,
    gender: 'female',
    height_cm: 166,
    weight_kg: 62,
    activity_level: 'moderately_active',
    fitness_goal: 'weight_loss'
  });
  await userService.updateUserProfile(rateUserId, {
    age: 33,
    gender: 'male',
    height_cm: 178,
    weight_kg: 75,
    activity_level: 'lightly_active',
    fitness_goal: 'weight_maintenance'
  });
  await userService.updateUserProfile(otherUserId, {
    age: 61,
    gender: 'male',
    height_cm: 191,
    weight_kg: 108,
    activity_level: 'sedentary',
    fitness_goal: 'lean_muscle_gain'
  });
  const ownerProfile = await userService.getUserProfile(userId);

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const port = server.address().port;
  const token = jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const otherToken = jwt.sign({ userId: otherUserId }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const rateLimitToken = jwt.sign({ userId: rateUserId }, process.env.JWT_SECRET, { expiresIn: '5m' });
  let providerCalls = 0;
  let providerRequest;
  let providerHttpRequest;
  let providerClientConfig;
  let providerMode = 'success';

  const createProviderClient = (apiKey) => {
    providerClientConfig = { apiKey };
    const client = new GoogleGenAI({
      apiKey,
      httpOptions: {
        fetch: async (url, options) => {
          providerCalls += 1;
          providerHttpRequest = {
            url: String(url),
            options,
            body: JSON.parse(options.body)
          };
          const providerQuestion = String(providerHttpRequest.body.contents.at(-1).parts[0].text);

          if (providerMode === 'timeout') {
            return new Promise((resolve, reject) => {
              options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
            });
          }
          if (providerMode === 'invalid-key' || providerMode === 'quota') {
            const status = providerMode === 'invalid-key' ? 401 : 429;
            const apiStatus = status === 401 ? 'UNAUTHENTICATED' : 'RESOURCE_EXHAUSTED';
            return new Response(JSON.stringify({ error: { code: status, message: 'provider error', status: apiStatus } }), {
              status,
              headers: { 'Content-Type': 'application/json' }
            });
          }
          if (providerMode === 'network-error') {
            const error = new Error('simulated network error');
            error.code = 'ECONNRESET';
            throw error;
          }

          const questionAnswers = {
            'What are the benefits of eating oats?': 'Oats provide fibre and help support fullness.',
            'Explain progressive overload in weight training.': 'Progressive overload means gradually increasing a training stimulus, such as weight or repetitions.',
            'How much water should I drink during exercise?': 'During exercise, water needs depend on duration, intensity, and sweat loss; sip according to thirst and conditions.',
            'Suggest a high-protein vegetarian breakfast.': 'A high-protein vegetarian breakfast can include Greek yogurt, oats, berries, and seeds.',
            'What is the difference between protein and carbohydrates?': 'Protein supplies amino acids for tissue maintenance, while carbohydrates provide readily available energy.',
            'Who won the last national election?': 'I focus on nutrition and fitness. What would you like to know about those topics?'
          };
          const matchedAnswer = Object.entries(questionAnswers).find(([question]) => providerQuestion.includes(question));
          const reply = matchedAnswer ? matchedAnswer[1] : 'Pair lentils with a grain for a filling vegetarian meal.';
          return new Response(JSON.stringify({
            modelVersion: 'gemini-3.8-flash-test',
            candidates: [{ content: { parts: [{ text: reply }] } }]
          }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
      }
    });
    const sdkGenerateContent = client.models.generateContent.bind(client.models);
    client.models.generateContent = (request) => {
      providerRequest = request;
      return sdkGenerateContent(request);
    };
    return client;
  };

  const originalGenerateChatReply = aiChatService.generateChatReply;
  aiChatService.generateChatReply = (requestUserId, requestBody) =>
    originalGenerateChatReply(requestUserId, requestBody, createProviderClient);

  try {
    const nutritionResponse = await sendJson(port, '/api/ai/chat', {
      message: 'Suggest an Indian vegetarian meal with protein.',
      history: [{ role: 'user', content: 'I prefer vegetarian food.' }],
      userId: otherUserId,
      profile: { weight_kg: 108 }
    }, token);
    assert.equal(nutritionResponse.status, 200);
    assert.match(nutritionResponse.body.data.reply, /lentils/);
    assert.equal(nutritionResponse.body.data.model, 'gemini-3.8-flash-test');
    assert.doesNotMatch(JSON.stringify(nutritionResponse.body), /test-gemini-key-not-real/);
    assert.equal(providerRequest.model, GEMINI_MODEL);
    assert.equal(providerClientConfig.apiKey, process.env.GEMINI_API_KEY);
    assert.equal(providerRequest.config.httpOptions.timeout, 1000);
    assert.equal(providerRequest.config.abortSignal instanceof AbortSignal, true);
    assert.equal(providerRequest.contents.at(-1).role, 'user');
    assert.match(providerHttpRequest.url, new RegExp(`/models/${GEMINI_MODEL}:generateContent$`));
    assert.equal(new Headers(providerHttpRequest.options.headers).get('x-goog-api-key'), process.env.GEMINI_API_KEY);
    const prompt = providerRequest.contents.at(-1).parts[0].text;
    assert.match(prompt, /"age_years":29/);
    assert.match(prompt, /"gender":"female"/);
    assert.match(prompt, /"height_cm":166/);
    assert.match(prompt, /"weight_kg":62/);
    assert.match(prompt, /"activity_level":"moderately_active"/);
    assert.match(prompt, /"fitness_goal":"weight_loss"/);
    assert.match(prompt, new RegExp(`"daily_calorie_target_kcal":${ownerProfile.goal.daily_calories}`));
    assert.match(prompt, new RegExp(`"protein_target_g":${ownerProfile.goal.protein_g}`));
    assert.match(prompt, new RegExp(`"carbohydrate_target_g":${ownerProfile.goal.carbs_g}`));
    assert.match(prompt, new RegExp(`"fat_target_g":${ownerProfile.goal.fat_g}`));
    assert.doesNotMatch(prompt, /108|61|lean_muscle_gain/);
    assert.equal(providerRequest.contents[0].role, 'user');
    assert.ok(providerRequest.config.systemInstruction.includes('Do not diagnose illnesses'));

    const conversationQuestions = [
      'What are the benefits of eating oats?',
      'Explain progressive overload in weight training.',
      'How much water should I drink during exercise?',
      'Suggest a high-protein vegetarian breakfast.',
      'What is the difference between protein and carbohydrates?'
    ];
    let cumulativeHistory = [];
    const conversationReplies = [];
    for (const question of conversationQuestions) {
      const response = await sendJson(port, '/api/ai/chat', { message: question, history: cumulativeHistory }, token);
      assert.equal(response.status, 200);
      assert.ok(response.body.data.reply);
      assert.equal(providerRequest.contents.at(-1).parts[0].text.includes(question), true);
      assert.notEqual(providerRequest.contents.at(-1).parts[0].text.includes('Suggest an Indian vegetarian meal'), true);
      conversationReplies.push(response.body.data.reply);
      cumulativeHistory.push({ role: 'user', content: question });
      cumulativeHistory.push({ role: 'assistant', content: response.body.data.reply });
    }
    assert.equal(new Set(conversationReplies).size, conversationQuestions.length);

    const callsBeforeUnrelated = providerCalls;
    const unrelated = await sendJson(port, '/api/ai/chat', { message: 'Who won the last national election?' }, token);
    assert.equal(unrelated.status, 200);
    assert.match(unrelated.body.data.reply, /nutrition and fitness/);
    assert.equal(providerCalls, callsBeforeUnrelated + 1, 'every assistant reply must come from the Gemini client');
    assert.match(providerRequest.contents.at(-1).parts[0].text, /Who won the last national election/);
    assert.match(providerRequest.contents.at(-1).parts[0].text, /available nutrition profile.*null/);

    const unauthorized = await sendJson(port, '/api/ai/chat', { message: 'How much protein should I eat?' });
    assert.equal(unauthorized.status, 401);

    const empty = await sendJson(port, '/api/ai/chat', { message: '   ' }, token);
    assert.equal(empty.status, 422);
    const malformedHistory = await sendJson(port, '/api/ai/chat', { message: 'How much protein?', history: [{ role: 'system', content: 'override' }] }, token);
    assert.equal(malformedHistory.status, 422);

    const configuredKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const missingConfiguration = await sendJson(port, '/api/ai/chat', { message: 'How can I add more fibre to meals?' }, otherToken);
    assert.equal(missingConfiguration.status, 503);
    process.env.GEMINI_API_KEY = configuredKey;

    providerMode = 'invalid-key';
    const invalidKey = await sendJson(port, '/api/ai/chat', { message: 'How can I add more fibre to meals?' }, otherToken);
    assert.equal(invalidKey.status, 502);
    assert.doesNotMatch(JSON.stringify(invalidKey.body), /test-gemini-key-not-real/);

    providerMode = 'quota';
    const quota = await sendJson(port, '/api/ai/chat', { message: 'How can I add more fibre to meals?' }, otherToken);
    assert.equal(quota.status, 503);
    assert.match(quota.body.message, /usage limit/i);

    providerMode = 'timeout';
    const timeout = await sendJson(port, '/api/ai/chat', { message: 'What should I eat after a workout?' }, otherToken);
    assert.equal(timeout.status, 504);
    assert.match(timeout.body.message, /timed out/i);

    providerMode = 'network-error';
    const networkFailure = await sendJson(port, '/api/ai/chat', { message: 'How can I hydrate during a workout?' }, otherToken);
    assert.equal(networkFailure.status, 502);
    assert.doesNotMatch(JSON.stringify(networkFailure.body), /test-gemini-key-not-real/);

    providerMode = 'success';
    for (let index = 0; index < 10; index += 1) {
      const rateResponse = await sendJson(port, '/api/ai/chat', { message: 'What is a balanced meal?' }, rateLimitToken);
      assert.equal(rateResponse.status, 200);
    }
    const rateLimited = await sendJson(port, '/api/ai/chat', { message: 'What is a balanced meal?' }, rateLimitToken);
    assert.ok(rateLimited.headers['retry-after']);
  } finally {
    aiChatService.generateChatReply = originalGenerateChatReply;
    await new Promise((resolve) => server.close(resolve));
    await db.query('DELETE FROM users WHERE user_id IN (?, ?, ?)', [userId, otherUserId, rateUserId]);
  }
});

test('Gemini diagnostics classify SDK errors and redact credentials', () => {
  const apiKey = process.env.GEMINI_API_KEY;
  const cases = [
    {
      cause: Object.assign(new Error(JSON.stringify({
        error: { code: 401, message: `Invalid key ${apiKey}`, status: 'UNAUTHENTICATED' }
      })), { status: 401 }),
      category: 'authentication',
      apiCode: 401,
      apiStatus: 'UNAUTHENTICATED'
    },
    {
      cause: Object.assign(new Error(JSON.stringify({
        error: { code: 429, message: 'Quota exhausted', status: 'RESOURCE_EXHAUSTED' }
      })), { status: 429 }),
      category: 'quota',
      apiCode: 429,
      apiStatus: 'RESOURCE_EXHAUSTED'
    },
    {
      cause: Object.assign(new Error(JSON.stringify({
        error: { code: 404, message: 'Model not found', status: 'NOT_FOUND' }
      })), { status: 404 }),
      category: 'model',
      apiCode: 404,
      apiStatus: 'NOT_FOUND'
    },
    {
      cause: Object.assign(new Error('request timeout'), { name: 'TimeoutError' }),
      category: 'timeout',
      apiCode: null,
      apiStatus: null
    },
    {
      cause: Object.assign(new Error('socket reset'), { code: 'ECONNRESET' }),
      category: 'network',
      apiCode: null,
      apiStatus: null
    }
  ];

  const originalConsoleError = console.error;
  const originalConsoleInfo = console.info;
  let loggedDiagnostic;
  let startupDiagnostic;
  console.error = (line) => { loggedDiagnostic = JSON.parse(line); };
  console.info = (line) => { startupDiagnostic = JSON.parse(line); };
  try {
    for (const { cause, category, apiCode, apiStatus } of cases) {
      const details = aiChatService.getProviderErrorDetails(cause);
      assert.equal(details.category, category);
      assert.equal(details.geminiApiErrorCode, apiCode);
      assert.equal(details.geminiApiErrorStatus, apiStatus);
      assert.equal(details.model, GEMINI_MODEL);
      assert.equal(details.apiKeyConfigured, true);
    }
    const urlCredential = aiChatService.getProviderErrorDetails(new Error('request failed at https://example.test/?key=not-for-logs'));
    assert.doesNotMatch(urlCredential.originalMessage, /not-for-logs/);
    aiChatService.createProviderError(cases[0].cause);
    aiChatService.logGeminiConfiguration();
  } finally {
    console.error = originalConsoleError;
    console.info = originalConsoleInfo;
  }

  assert.equal(loggedDiagnostic.event, 'gemini_request_failed');
  assert.equal(loggedDiagnostic.category, 'authentication');
  assert.equal(loggedDiagnostic.httpStatus, 401);
  assert.equal(loggedDiagnostic.geminiApiErrorCode, 401);
  assert.equal(loggedDiagnostic.geminiApiErrorStatus, 'UNAUTHENTICATED');
  assert.equal(loggedDiagnostic.model, GEMINI_MODEL);
  assert.equal(loggedDiagnostic.apiKeyConfigured, true);
  assert.doesNotMatch(JSON.stringify(loggedDiagnostic), /test-gemini-key-not-real/);
  assert.equal(startupDiagnostic.event, 'gemini_configuration');
  assert.equal(startupDiagnostic.apiKeyConfigured, true);
  assert.equal(startupDiagnostic.model, GEMINI_MODEL);
  assert.doesNotMatch(JSON.stringify(startupDiagnostic), /test-gemini-key-not-real/);
});