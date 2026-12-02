/**
 * FitMaster AI – Interactive Hydration Tracker Client Script
 * Manages water intake logging, dynamic circular wave gauge, interactive goal adjustments,
 * and date-based ledger with backend API as primary store (localStorage as offline cache).
 */

// Use local date to prevent UTC timezone shift (e.g. IST is UTC+5:30)
function getLocalDateStr(d) {
  const dt = d || new Date();
  return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`;
}

let waterDate = getLocalDateStr();
let targetWaterMl = 2500;
let currentWaterData = null;
let targetChangedLocally = false;
let targetChangeVersion = 0;
let targetSaveQueue = Promise.resolve();

document.addEventListener('DOMContentLoaded', async () => {
  // Load water target from backend first; localStorage as quick cache
  await loadTargetFromProfile();

  const dateInput = document.getElementById('water-date-picker');
  if (dateInput) {
    dateInput.value = waterDate;
    dateInput.addEventListener('change', (e) => {
      waterDate = e.target.value;
      loadWaterData();
    });
  }

  document.getElementById('water-prev-day-btn')?.addEventListener('click', () => changeWaterDate(-1));
  document.getElementById('water-next-day-btn')?.addEventListener('click', () => changeWaterDate(1));

  // Quick preset buttons (+150ml, +250ml, +500ml, +750ml)
  document.querySelectorAll('.quick-water-btn').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      const ml = parseInt(e.currentTarget.dataset.ml, 10);
      animateButton(e.currentTarget);
      await logWaterAmount(ml);
    });
  });

  // Goal slider adjuster
  const goalSlider = document.getElementById('water-goal-slider');
  const goalValDisplay = document.getElementById('water-target-slider-val');
  if (goalSlider) {
    goalSlider.value = targetWaterMl;
    if (goalValDisplay) goalValDisplay.textContent = `${targetWaterMl} ml`;

    goalSlider.addEventListener('input', (e) => {
      targetWaterMl = parseInt(e.target.value, 10);
      targetChangedLocally = true;
      targetChangeVersion += 1;
      saveTargetToStorage(targetWaterMl);
      renderWaterUI(currentWaterData || { consumed_ml: 0, logs: [], date: waterDate });
    });

    goalSlider.addEventListener('change', async () => {
      const selectedTarget = targetWaterMl;
      const saveVersion = targetChangeVersion;
      targetSaveQueue = targetSaveQueue.then(async () => {
        try {
          await api.put('/water/goal', { target_ml: selectedTarget });
          if (saveVersion === targetChangeVersion) {
            saveTargetToStorage(selectedTarget);
            showToast('Hydration Target Saved', `Daily goal updated to ${selectedTarget} ml.`, 'success');
          }
        } catch (error) {
          console.warn('Could not save hydration target to backend:', error);
          if (saveVersion === targetChangeVersion) {
            if (api.isNetworkError(error)) {
              showToast('Target Saved Locally', 'The target is updated here but could not be synced to your account.', 'warning');
            } else {
              showToast('Target Not Saved', error.message || 'The target could not be saved to your account.', 'error');
            }
          }
        }
      });
      await targetSaveQueue;
    });
  }

  // Custom water form
  const customForm = document.getElementById('custom-water-form');
  if (customForm) {
    customForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('custom-water-input');
      const ml = parseInt(input.value, 10);
      if (ml > 0) {
        await logWaterAmount(ml);
        input.value = '';
      }
    });
  }

  await loadWaterData();
});

async function loadTargetFromProfile() {
  // Quick cache read first
  const savedProfile = localStorage.getItem('fitmaster_profile');
  if (savedProfile) {
    try {
      const p = JSON.parse(savedProfile);
      const cachedTarget = Number(p.goals?.water_ml);
      if (Number.isFinite(cachedTarget) && cachedTarget > 0) targetWaterMl = cachedTarget;
    } catch (error) {
      console.warn('Could not read cached hydration target:', error);
    }
  }
  // Authoritative source: backend
  try {
    const res = await api.get('/users/profile');
    const savedTarget = Number(res?.data?.goal?.water_ml);
    if (Number.isFinite(savedTarget) && savedTarget > 0) {
      targetWaterMl = savedTarget;
      // Update cache
      const cache = JSON.parse(localStorage.getItem('fitmaster_profile') || '{}');
      if (!cache.goals) cache.goals = {};
      cache.goals.water_ml = targetWaterMl;
      localStorage.setItem('fitmaster_profile', JSON.stringify(cache));
    }
  } catch (e) {
    console.warn('Could not fetch water target from backend:', e);
    if (!api.isNetworkError(e)) {
      showToast('Hydration Target Unavailable', e.message || 'Could not load your saved hydration target.', 'error');
    }
  }
}

function saveTargetToStorage(val) {
  let p = {};
  try {
    p = JSON.parse(localStorage.getItem('fitmaster_profile') || '{}');
  } catch (error) {
    console.warn('Could not read cached profile before saving hydration target:', error);
  }
  if (!p.goals) p.goals = {};
  p.goals.water_ml = val;
  localStorage.setItem('fitmaster_profile', JSON.stringify(p));
}

function animateButton(btn) {
  btn.style.transform = 'scale(0.92)';
  setTimeout(() => { btn.style.transform = ''; }, 180);
}

function changeWaterDate(daysOffset) {
  const d = new Date(waterDate + 'T12:00:00');
  d.setDate(d.getDate() + daysOffset);
  waterDate = getLocalDateStr(d);
  const dateInput = document.getElementById('water-date-picker');
  if (dateInput) dateInput.value = waterDate;
  loadWaterData();
}

/**
 * Load hydration data for selected date — backend is primary
 */
async function loadWaterData() {
  let waterData = null;
  const targetVersion = targetChangeVersion;

  try {
    const res = await api.get(`/water?date=${waterDate}`);
    if (res?.data) {
      waterData = res.data;
      // The profile/goal API owns the target; use this as a fallback only if
      // the profile request failed and the user has not changed the slider.
      const serverTarget = Number(waterData.target_ml);
      if (!targetChangedLocally && targetVersion === targetChangeVersion && Number.isFinite(serverTarget) && serverTarget > 0) {
        targetWaterMl = serverTarget;
        saveTargetToStorage(targetWaterMl);
      }
    }
  } catch (error) {
    if (!api.isNetworkError(error)) {
      console.warn('Could not load hydration data from backend:', error);
      showToast('Hydration Data Unavailable', error.message || 'Could not load hydration records.', 'error');
      return;
    }
    console.warn('Could not load hydration data from backend; using the local cache:', error);
    // LocalStorage fallback (offline mode only)
    const consumed = Number(localStorage.getItem(`fitmaster_water_${waterDate}`) || 0);
    let logs = [];
    try {
      logs = JSON.parse(localStorage.getItem(`fitmaster_water_history_${waterDate}`) || '[]');
    } catch (error) {
      console.warn('Could not read cached hydration history:', error);
    }
    const percentage = targetWaterMl > 0 ? Math.min(100, (consumed / targetWaterMl) * 100) : 0;
    const remaining = Math.max(0, targetWaterMl - consumed);

    waterData = {
      target_ml: targetWaterMl,
      consumed_ml: consumed,
      remaining_ml: remaining,
      percentage,
      logs,
      date: waterDate
    };
  }

  if (waterData) {
    currentWaterData = waterData;
    renderWaterUI(waterData);
  }
}

/**
 * Render circular gauge, stats, and ledger
 */
function renderWaterUI(data) {
  const consumedMl = Number(data.consumed_ml) || 0;
  const targetMl = targetWaterMl;
  const remainingMl = Math.max(0, targetMl - consumedMl);
  const percentage = targetMl > 0 ? Math.min(100, (consumedMl / targetMl) * 100) : 0;
  const displayedPercentage = Number(percentage.toFixed(3));
  const logs = Array.isArray(data.logs) ? data.logs : [];
  const date = data.date || waterDate;

  // Update Badge & Header
  const goalBadge = document.getElementById('water-goal-badge');
  if (goalBadge) goalBadge.textContent = `Daily Goal: ${Math.round(targetMl)} ml ⚙️`;
  const slider = document.getElementById('water-goal-slider');
  if (slider) slider.value = targetMl;
  const sliderValue = document.getElementById('water-target-slider-val');
  if (sliderValue) sliderValue.textContent = `${targetMl} ml`;

  const milestoneBadge = document.getElementById('water-milestone-badge');
  if (milestoneBadge) {
    if (percentage >= 100) {
      milestoneBadge.style.display = 'inline-block';
      milestoneBadge.textContent = percentage >= 150 ? 'Extra Hydrated! 🌊' : 'Goal Achieved! 🎉';
    } else {
      milestoneBadge.style.display = 'none';
    }
  }

  const ledgerDate = document.getElementById('ledger-date-text');
  if (ledgerDate) ledgerDate.textContent = `Logged entries for ${date}`;

  const ledgerCount = document.getElementById('ledger-entry-count');
  if (ledgerCount) ledgerCount.textContent = `${logs.length} ${logs.length === 1 ? 'log' : 'logs'}`;

  // Update Gauge
  const fillLevel = document.getElementById('water-fill-level');
  if (fillLevel) fillLevel.style.height = `${percentage}%`;

  const percentVal = document.getElementById('water-percent-val');
  if (percentVal) percentVal.textContent = `${displayedPercentage}%`;

  const consumedLabel = document.getElementById('water-consumed-label');
  if (consumedLabel) consumedLabel.textContent = `${consumedMl} / ${Math.round(targetMl)} ml`;

  // Update Stats Box
  const consumedNum = document.getElementById('water-consumed-num');
  if (consumedNum) consumedNum.textContent = `${consumedMl} ml`;

  const remainingNum = document.getElementById('water-remaining-num');
  if (remainingNum) remainingNum.textContent = `${remainingMl} ml`;

  // Render History Ledger
  const container = document.getElementById('water-history-container');
  if (!container) return;

  if (logs.length === 0) {
    container.innerHTML = `<div class="empty-meal-placeholder">No water logged for ${date} yet. Click a preset button to begin!</div>`;
    return;
  }

  container.innerHTML = '';
  const sortedLogs = [...logs].reverse();

  sortedLogs.forEach((log) => {
    const timeStr = log.logged_at
      ? new Date(log.logged_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : 'Logged';
    const row = document.createElement('div');
    row.className = 'intake-row';
    row.innerHTML = `
      <div class="intake-meta">
        <span class="intake-icon">💧</span>
        <div>
          <div class="intake-amount">+${log.amount_ml} ml</div>
          <div class="intake-time">${timeStr}</div>
        </div>
      </div>
      <button class="delete-item-btn" title="Delete Entry" onclick="deleteWaterEntry(${log.water_id})" style="background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.3); color: #f87171; border-radius: 6px; padding: 4px 8px; font-size: 13px; cursor: pointer;">✕</button>
    `;
    container.appendChild(row);
  });
}

/**
 * Log fluid intake — backend is primary, localStorage is offline cache
 */
async function logWaterAmount(amountMl) {
  try {
    // API-first: saves to DB, returns fresh totals
    await api.post('/water', {
      amount_ml: amountMl,
      date: waterDate
    });
    showToast('Hydration Logged', `+${amountMl} ml of water recorded!`, 'success');
  } catch (e) {
    if (!api.isNetworkError(e)) {
      showToast('Hydration Not Logged', e.message || 'Could not save this water intake.', 'error');
      return;
    }
    console.warn('API water log failed, saving locally:', e);
    // Offline fallback
    const current = Number(localStorage.getItem(`fitmaster_water_${waterDate}`) || 0);
    localStorage.setItem(`fitmaster_water_${waterDate}`, current + amountMl);
    const history = JSON.parse(localStorage.getItem(`fitmaster_water_history_${waterDate}`) || '[]');
    history.push({ water_id: Date.now(), amount_ml: amountMl, logged_at: new Date().toISOString() });
    localStorage.setItem(`fitmaster_water_history_${waterDate}`, JSON.stringify(history));
    showToast('Hydration Logged (Offline)', `+${amountMl} ml saved locally.`, 'info');
  }

  await loadWaterData();
}

/**
 * Delete hydration log — backend is primary
 */
async function deleteWaterEntry(waterId) {
  try {
    await api.delete(`/water/${waterId}`);
    showToast('Entry Removed', 'Hydration entry deleted.', 'info');
  } catch (e) {
    if (!api.isNetworkError(e)) {
      console.warn('API water delete failed:', e);
      showToast('Entry Not Removed', e.message || 'Could not delete entry.', 'error');
      return;
    }
    // If not a real backend ID (offline mode), remove from localStorage
    let history = JSON.parse(localStorage.getItem(`fitmaster_water_history_${waterDate}`) || '[]');
    const item = history.find((h) => h.water_id == waterId);
    if (item) {
      history = history.filter((h) => h.water_id != waterId);
      localStorage.setItem(`fitmaster_water_history_${waterDate}`, JSON.stringify(history));
      const current = Number(localStorage.getItem(`fitmaster_water_${waterDate}`) || 0);
      localStorage.setItem(`fitmaster_water_${waterDate}`, Math.max(0, current - item.amount_ml));
      showToast('Entry Removed', 'Hydration entry deleted (offline).', 'info');
    } else {
      console.warn('API water delete failed:', e);
      showToast('Error', 'Could not delete entry.', 'error');
      return;
    }
  }

  await loadWaterData();
}

window.deleteWaterEntry = deleteWaterEntry;
window.logWaterAmount = logWaterAmount;
