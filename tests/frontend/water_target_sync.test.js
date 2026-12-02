/**
 * Water Tracker client target synchronization tests.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('slider changes immediately recalculate hydration and persist through the API', async () => {
  const elements = new Map();
  const getElement = (id) => {
    if (!elements.has(id)) {
      elements.set(id, {
        addEventListener(event, handler) {
          this[`on${event}`] = handler;
        },
        style: {},
        classList: { toggle() {} },
        dataset: {},
        value: '',
        textContent: '',
        innerHTML: ''
      });
    }
    return elements.get(id);
  };
  let onReady;
  let savedTarget = null;
  const storage = new Map();
  const context = {
    document: {
      addEventListener(event, handler) {
        if (event === 'DOMContentLoaded') onReady = handler;
      },
      getElementById: getElement,
      querySelectorAll: () => []
    },
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value)
    },
    api: {
      async get(endpoint) {
        if (endpoint === '/users/profile') return { data: { goal: { water_ml: 2500 } } };
        return { data: { target_ml: 2500, consumed_ml: 0, logs: [], date: '2026-12-02' } };
      },
      async put(endpoint, body) {
        assert.equal(endpoint, '/water/goal');
        savedTarget = body.target_ml;
      }
    },
    window: {},
    showToast() {},
    console,
    setTimeout
  };

  const scriptPath = path.join(__dirname, '../../frontend/js/water-tracker.js');
  vm.runInNewContext(fs.readFileSync(scriptPath, 'utf8'), context);
  await onReady();

  const slider = getElement('water-goal-slider');
  slider.value = '3200';
  slider.oninput({ target: slider });

  assert.equal(getElement('water-target-slider-val').textContent, '3200 ml');
  assert.equal(getElement('water-goal-badge').textContent, 'Daily Goal: 3200 ml ⚙️');
  assert.equal(getElement('water-remaining-num').textContent, '3200 ml');
  assert.equal(getElement('water-percent-val').textContent, '0%');

  await slider.onchange();
  assert.equal(savedTarget, 3200);

  context.renderWaterUI({ target_ml: 2500, consumed_ml: 500, logs: [], date: '2026-12-02' });
  assert.equal(getElement('water-consumed-label').textContent, '500 / 3200 ml');
  assert.equal(getElement('water-remaining-num').textContent, '2700 ml');
  assert.equal(getElement('water-percent-val').textContent, '15.625%');
  assert.equal(getElement('water-fill-level').style.height, '15.625%');
});
