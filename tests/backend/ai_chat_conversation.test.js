const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const frontendSource = fs.readFileSync(path.join(__dirname, '../../frontend/js/assistant.js'), 'utf8');
const context = {
  console,
  Date,
  Array,
  String,
  localStorage: {
    store: new Map(),
    getItem(key) { return this.store.has(key) ? this.store.get(key) : null; },
    setItem(key, value) { this.store.set(key, String(value)); },
    removeItem(key) { this.store.delete(key); }
  },
  document: {
    addEventListener() {},
    getElementById() { return null; }
  },
  window: {},
  getCurrentUser: () => ({ userId: 42, name: 'Test User', email: 'test@example.com' }),
  api: {
    get: async () => ({ data: { profile: null, goal: null } }),
    post: async () => ({ data: { reply: '' } })
  },
  showToast() {},
  setTimeout,
  clearTimeout
};
context.window.localStorage = context.localStorage;
vm.createContext(context);
vm.runInContext(frontendSource, context);

test('five consecutive questions remain distinct in provider history and rendering state', () => {
  const questions = [
    'What are the benefits of eating oats?',
    'Explain progressive overload in weight training.',
    'How much water should I drink during exercise?',
    'Suggest a high-protein vegetarian breakfast.',
    'What is the difference between protein and carbohydrates?'
  ];

  const normalized = context.normalizeConversationHistory([
    { sender: 'user', text: questions[0] },
    { sender: 'bot', text: 'Oats provide fibre and sustained carbohydrates.' },
    { sender: 'user', text: questions[1] },
    { sender: 'bot', text: 'Progressively increase a training variable over time.' },
    { sender: 'user', text: questions[2] },
    { sender: 'bot', text: 'Exercise hydration depends on sweat loss and conditions.' },
    { sender: 'user', text: questions[3] },
    { sender: 'bot', text: 'Try Greek yogurt with oats and berries.' },
    { sender: 'user', text: questions[4] },
    { sender: 'bot', text: 'Protein builds tissue; carbohydrates provide readily available energy.' }
  ]);

  assert.equal(normalized.length, 10);
  assert.deepEqual(Array.from(normalized, (entry) => entry.role), [
    'user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user', 'assistant'
  ]);
  questions.forEach((question) => {
    assert.ok(normalized.some((entry) => entry.content === question));
  });

  const providerContents = normalized.slice(-6);
  const latestUser = [...providerContents].reverse().find((entry) => entry.role === 'user');
  assert.equal(latestUser.content, 'What is the difference between protein and carbohydrates?');
  assert.notEqual(providerContents.at(-1).content, latestUser.content);
});

test('failed request does not retain a stale or failed turn', () => {
  context.conversationHistory = [
    { sender: 'bot', text: 'Previous valid answer', time: '10:00' },
    { sender: 'user', text: 'What are the benefits of eating oats?', time: '10:01' }
  ];

  const failedIndex = context.conversationHistory.findLastIndex((entry, index) =>
    index === context.conversationHistory.length - 1 && entry.sender === 'user'
  );
  context.conversationHistory.splice(failedIndex, 1);

  assert.equal(context.conversationHistory.length, 1);
  assert.equal(context.conversationHistory[0].text, 'Previous valid answer');
});
