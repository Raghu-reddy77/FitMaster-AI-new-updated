/**
 * FitMaster AI – Interactive Progress Analytics Controller
 * Renders client-side Chart.js interactive charts (Macronutrients, Weight Trajectory, Hydration)
 * and manages interactive weigh-in logging and history.
 * Backend API is the primary store; localStorage is offline cache only.
 */

// Use local date to prevent UTC timezone shift
function getLocalDateStr(d) {
  const dt = d || new Date();
  return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`;
}

function normalizeHistoryDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return getLocalDateStr(value);
  }

  const raw = String(value ?? '').trim();
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const [, year, month, day] = isoMatch;
    const parsed = new Date(`${year}-${month}-${day}T00:00:00Z`);
    return parsed.toISOString().slice(0, 10) === `${year}-${month}-${day}` ? `${year}-${month}-${day}` : null;
  }

  const slashMatch = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (slashMatch) {
    const [, day, month, year] = slashMatch;
    const parsed = new Date(`${year}-${month}-${day}T00:00:00Z`);
    return parsed.toISOString().slice(0, 10) === `${year}-${month}-${day}` ? `${year}-${month}-${day}` : null;
  }
  return null;
}

function formatHistoryDate(value) {
  const date = normalizeHistoryDate(value);
  if (!date) return '—';
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

function normalizeWeighIns(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    const date = normalizeHistoryDate(row.recorded_date ?? row.recordedDate ?? row.date);
    const weight = Number(row.weight_kg ?? row.weightKg);
    const id = row.weight_id ?? row.id;
    if (!date || id === undefined || id === null || !Number.isFinite(weight) || weight <= 0) return null;
    return {
      id,
      date,
      weight_kg: weight,
      notes: row.notes || ''
    };
  }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date) || Number(a.id) - Number(b.id));
}

function calculateHydrationFulfillmentRate(days) {
  const trackedDays = (Array.isArray(days) ? days : []).filter((day) => {
    const consumed = Number(day.consumed);
    const target = Number(day.target);
    return Number.isFinite(consumed) && Number.isFinite(target) && target > 0;
  });
  if (trackedDays.length === 0) return null;

  const fulfilledDays = trackedDays.filter((day) => Number(day.consumed) >= Number(day.target)).length;
  return Math.round((fulfilledDays / trackedDays.length) * 100);
}

let activeTab = 'macros';
let activeChartInstance = null;
let weighInsData = [];
let weeklyNutritionData = [];
let weeklyWaterData = [];
let targetGoals = { calories: 2000, protein: 140, carbs: 220, fat: 60, water: 2500 };

document.addEventListener('DOMContentLoaded', async () => {
  // Set default measurement date to today
  const dateInput = document.getElementById('weight-date');
  if (dateInput) {
    dateInput.value = getLocalDateStr();
  }

  await loadTargetGoals();
  await loadAnalyticsData();
});

async function loadTargetGoals() {
  // Quick cache read first
  const saved = localStorage.getItem('fitmaster_profile');
  if (saved) {
    try {
      const p = JSON.parse(saved);
      if (p.goals) {
        if (p.goals.daily_calories) targetGoals.calories = p.goals.daily_calories;
        if (p.goals.protein_g) targetGoals.protein = p.goals.protein_g;
        if (p.goals.carbs_g) targetGoals.carbs = p.goals.carbs_g;
        if (p.goals.fat_g) targetGoals.fat = p.goals.fat_g;
        if (p.goals.water_ml) targetGoals.water = p.goals.water_ml;
      }
    } catch (e) {
      console.warn('Target goals parse:', e);
    }
  }

  // Authoritative source: backend
  try {
    const res = await api.get('/users/profile');
    if (res?.data?.goal) {
      const g = res.data.goal;
      if (g.daily_calories) targetGoals.calories = g.daily_calories;
      if (g.protein_g) targetGoals.protein = g.protein_g;
      if (g.carbs_g) targetGoals.carbs = g.carbs_g;
      if (g.fat_g) targetGoals.fat = g.fat_g;
      if (g.water_ml) targetGoals.water = g.water_ml;
      // Update cache
      const cache = JSON.parse(localStorage.getItem('fitmaster_profile') || '{}');
      cache.goals = { daily_calories: g.daily_calories, protein_g: g.protein_g, carbs_g: g.carbs_g, fat_g: g.fat_g, water_ml: g.water_ml };
      localStorage.setItem('fitmaster_profile', JSON.stringify(cache));
    }
  } catch (e) {
    console.warn('Could not load goals from backend:', e);
  }

  const kpiCal = document.getElementById('kpi-target-calories');
  const kpiP = document.getElementById('kpi-target-protein');
  if (kpiCal) kpiCal.textContent = Math.round(targetGoals.calories);
  if (kpiP) kpiP.textContent = Math.round(targetGoals.protein);
}

/**
 * Switch tabs interactively
 */
window.switchAnalyticsTab = function(tabName) {
  activeTab = tabName;

  document.querySelectorAll('.analytics-tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.chart === tabName);
  });

  renderActiveChart();
};

/**
 * Fetch data from backend as primary source
 */
async function loadAnalyticsData() {
  // Weight and nutrition history must be server records for the authenticated user.
  try {
    const res = await api.get('/progress/weight');
    weighInsData = normalizeWeighIns(res?.data);
  } catch (error) {
    console.warn('Could not load authenticated weigh-in history:', error);
    weighInsData = [];
  }

  // Weekly hydration fills zero-intake dates only when actual water history exists.
  await buildWeeklyNutritionData();

  // 3. Update KPI cards
  updateKPISummaries();

  // 4. Render weigh-in table
  renderWeighInTable();

  // 5. Render interactive chart
  renderActiveChart();
}

async function buildWeeklyNutritionData() {
  weeklyNutritionData = [];
  weeklyWaterData = [];

  try {
    // Use backend /progress/weekly endpoint (returns 7 days)
    const res = await api.get(
      `/progress/weekly?end_date=${encodeURIComponent(getLocalDateStr())}&include_empty_days=true`
    );
    const rows = Array.isArray(res?.data) ? res.data : [];

    rows.filter((row) => row.has_meals).forEach((row) => {
      const dayName = new Date(row.day_date + 'T12:00:00').toLocaleDateString([], { weekday: 'short' });
      weeklyNutritionData.push({
        date: row.day_date,
        day: dayName,
        calories: row.calories || 0,
        protein: row.protein || 0,
        carbs: row.carbs || 0,
        fat: row.fat || 0
      });
    });

    if (rows.some((row) => row.has_water)) {
      rows.forEach((row) => {
        const dayName = new Date(row.day_date + 'T12:00:00').toLocaleDateString([], { weekday: 'short' });
        weeklyWaterData.push({
          date: row.day_date,
          day: dayName,
          consumed: Number(row.water) || 0,
          target: row.targets?.water_ml ?? 2500
        });
      });
    }
  } catch (e) {
    console.warn('Could not load authenticated nutrition history:', e);
  }
}

function updateKPISummaries() {
  // Average calories & protein (from backend data)
  const validDays = weeklyNutritionData;
  const avgCal = validDays.length > 0 ? Math.round(validDays.reduce((s, d) => s + d.calories, 0) / validDays.length) : 0;
  const avgP = validDays.length > 0 ? Math.round(validDays.reduce((s, d) => s + d.protein, 0) / validDays.length) : 0;

  const kpiCal = document.getElementById('kpi-avg-calories');
  const kpiP = document.getElementById('kpi-avg-protein');
  if (kpiCal) kpiCal.textContent = avgCal > 0 ? `${avgCal} kcal` : '— kcal';
  if (kpiP) kpiP.textContent = avgP > 0 ? `${avgP} g` : '— g';

  // Weight
  const kpiWeight = document.getElementById('kpi-current-weight');
  const kpiWeightChange = document.getElementById('kpi-weight-change');
  if (weighInsData.length > 0) {
    const sorted = normalizeWeighIns(weighInsData);
    const latest = sorted[sorted.length - 1];
    const previous = sorted[sorted.length - 2];

    if (kpiWeight) kpiWeight.textContent = `${latest.weight_kg} kg`;
    if (kpiWeightChange) {
      if (previous) {
        const diff = (latest.weight_kg - previous.weight_kg).toFixed(1);
        const sign = diff > 0 ? '+' : '';
        kpiWeightChange.textContent = `${sign}${diff} kg since previous measurement`;
        kpiWeightChange.style.color = diff < 0 ? '#10b981' : (diff > 0 ? '#60a5fa' : 'var(--text-muted)');
      } else {
        kpiWeightChange.textContent = 'One measurement recorded';
        kpiWeightChange.style.color = 'var(--text-muted)';
      }
    }
  } else {
    if (kpiWeight) kpiWeight.textContent = '— kg';
    if (kpiWeightChange) kpiWeightChange.textContent = 'No weigh-ins logged yet';
  }

  // Hydration rate
  const rate = calculateHydrationFulfillmentRate(weeklyWaterData);
  const kpiHydration = document.getElementById('kpi-hydration-rate');
  if (kpiHydration) kpiHydration.textContent = rate === null ? '—%' : `${rate}%`;
}

/**
 * Render Chart.js interactive charts
 */
function renderActiveChart() {
  const canvas = document.getElementById('interactiveChartCanvas');
  if (!canvas) return;

  if (activeChartInstance) {
    activeChartInstance.destroy();
  }

  const ctx = canvas.getContext('2d');

  if (activeTab === 'macros') {
    if (weeklyNutritionData.length === 0) {
      drawChartEmptyState(ctx, canvas, 'No calorie or macronutrient history recorded yet.');
      return;
    }
    const labels = weeklyNutritionData.map((d) => formatHistoryDate(d.date));
    const calories = weeklyNutritionData.map((d) => d.calories);
    const protein = weeklyNutritionData.map((d) => d.protein);
    const carbs = weeklyNutritionData.map((d) => d.carbs);
    const fat = weeklyNutritionData.map((d) => d.fat);

    activeChartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: 'Calories (kcal)', data: calories, backgroundColor: 'rgba(16, 185, 129, 0.7)', borderColor: '#10b981', borderWidth: 1.5, borderRadius: 6, yAxisID: 'y' },
          { label: 'Protein (g)', data: protein, backgroundColor: 'rgba(59, 130, 246, 0.7)', borderColor: '#3b82f6', borderWidth: 1.5, borderRadius: 6, yAxisID: 'y1' },
          { label: 'Carbs (g)', data: carbs, backgroundColor: 'rgba(245, 158, 11, 0.7)', borderColor: '#f59e0b', borderWidth: 1.5, borderRadius: 6, yAxisID: 'y1' },
          { label: 'Fats (g)', data: fat, backgroundColor: 'rgba(244, 63, 94, 0.7)', borderColor: '#f43f5e', borderWidth: 1.5, borderRadius: 6, yAxisID: 'y1' }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: '#cbd5e1', font: { family: 'Inter', size: 12 } } },
          tooltip: { backgroundColor: '#0d1424', titleColor: '#ffffff', bodyColor: '#cbd5e1', borderColor: 'rgba(255, 255, 255, 0.1)', borderWidth: 1 }
        },
        scales: {
          x: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(255, 255, 255, 0.04)' } },
          y: { type: 'linear', position: 'left', title: { display: true, text: 'Calories (kcal)', color: '#10b981' }, ticks: { color: '#94a3b8' }, grid: { color: 'rgba(255, 255, 255, 0.04)' } },
          y1: { type: 'linear', position: 'right', title: { display: true, text: 'Macronutrients (g)', color: '#60a5fa' }, ticks: { color: '#94a3b8' }, grid: { drawOnChartArea: false } }
        }
      }
    });
  } else if (activeTab === 'weight') {
    const sorted = normalizeWeighIns(weighInsData);
    const labels = sorted.map((d) => formatHistoryDate(d.date));
    const weights = sorted.map((d) => d.weight_kg);

    if (sorted.length === 0) {
      drawChartEmptyState(ctx, canvas, 'No weight measurements recorded yet. Log your first weigh-in below.');
      return;
    }

    activeChartInstance = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: 'Bodyweight (kg)',
          data: weights,
          borderColor: '#10b981',
          backgroundColor: 'rgba(16, 185, 129, 0.15)',
          borderWidth: 3,
          fill: true,
          tension: 0.35,
          pointBackgroundColor: '#10b981',
          pointBorderColor: '#ffffff',
          pointRadius: 6,
          pointHoverRadius: 8
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: '#cbd5e1', font: { family: 'Inter', size: 12 } } },
          tooltip: {
            backgroundColor: '#0d1424', titleColor: '#ffffff', bodyColor: '#cbd5e1',
            borderColor: 'rgba(16, 185, 129, 0.4)', borderWidth: 1,
            callbacks: { label: (context) => `Weight: ${context.parsed.y} kg` }
          }
        },
        scales: {
          x: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(255, 255, 255, 0.04)' } },
          y: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(255, 255, 255, 0.04)' }, title: { display: true, text: 'Weight (kg)', color: '#10b981' } }
        }
      }
    });
  } else if (activeTab === 'water') {
    if (weeklyWaterData.length === 0) {
      drawChartEmptyState(ctx, canvas, 'No hydration history recorded yet.');
      return;
    }
    const labels = weeklyWaterData.map((d) => formatHistoryDate(d.date));
    const consumed = weeklyWaterData.map((d) => d.consumed);
    const targets = weeklyWaterData.map((d) => d.target);

    activeChartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: 'Water Intake (ml)', data: consumed, backgroundColor: 'rgba(6, 182, 212, 0.75)', borderColor: '#06b6d4', borderWidth: 1.5, borderRadius: 6 },
          { type: 'line', label: 'Daily Target (ml)', data: targets, borderColor: '#3b82f6', borderWidth: 2, borderDash: [5, 5], pointRadius: 0, fill: false }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: '#cbd5e1', font: { family: 'Inter', size: 12 } } },
          tooltip: { backgroundColor: '#0d1424', titleColor: '#ffffff', bodyColor: '#cbd5e1', borderColor: 'rgba(6, 182, 212, 0.4)', borderWidth: 1 }
        },
        scales: {
          x: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(255, 255, 255, 0.04)' } },
          y: { ticks: { color: '#94a3b8' }, grid: { color: 'rgba(255, 255, 255, 0.04)' }, title: { display: true, text: 'Volume (ml)', color: '#06b6d4' } }
        }
      }
    });
  }
}

function drawChartEmptyState(ctx, canvas, message) {
  ctx.fillStyle = '#94a3b8';
  ctx.font = '14px Inter';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(message, canvas.width / 2, canvas.height / 2, canvas.width - 40);
}

/**
 * Render historical weight table
 */
function renderWeighInTable() {
  const tbody = document.getElementById('weight-history-tbody');
  const countLabel = document.getElementById('weight-count-label');
  if (!tbody) return;

  const validEntries = normalizeWeighIns(weighInsData);
  if (countLabel) countLabel.textContent = `${validEntries.length} entries`;

  if (validEntries.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--text-muted); padding: 20px;">No weigh-ins logged yet. Use the form below to record your first entry!</td></tr>`;
    return;
  }

  // Sort latest first
  const sorted = [...validEntries].sort((a, b) => b.date.localeCompare(a.date) || Number(b.id) - Number(a.id));

  tbody.innerHTML = sorted.map((entry, idx) => {
    const nextEntry = sorted[idx + 1]; // older entry
    let deltaStr = '--';
    let deltaColor = 'var(--text-muted)';

    if (nextEntry) {
      const diff = (entry.weight_kg - nextEntry.weight_kg).toFixed(1);
      if (diff > 0) {
        deltaStr = `+${diff} kg`;
        deltaColor = '#60a5fa';
      } else if (diff < 0) {
        deltaStr = `${diff} kg`;
        deltaColor = '#10b981';
      } else {
        deltaStr = '0.0 kg';
      }
    }

    return `
      <tr>
        <td style="font-weight: 600; color: #ffffff;">${formatHistoryDate(entry.date)}</td>
        <td style="font-family: var(--font-heading); font-weight: 700; color: var(--primary-light);">${entry.weight_kg} kg</td>
        <td style="font-weight: 600; color: ${deltaColor};">${deltaStr}</td>
        <td style="color: var(--text-muted); font-size: 13px;">${entry.notes || '—'}</td>
        <td>
          <button onclick="deleteWeighIn(${entry.id})" style="background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.3); color: #f87171; border-radius: 6px; padding: 3px 8px; font-size: 12px; cursor: pointer;" title="Delete record">✕</button>
        </td>
      </tr>
    `;
  }).join('');
}

/**
 * Handle new weigh-in submission — backend is primary
 */
window.handleWeightSubmit = async function(e) {
  e.preventDefault();

  const date = document.getElementById('weight-date').value;
  const weight = parseFloat(document.getElementById('weight-kg').value);
  const notes = document.getElementById('weight-notes').value.trim();

  if (!date || isNaN(weight)) {
    showToast('Invalid Data', 'Please enter a valid date and bodyweight.', 'warning');
    return;
  }

  try {
    // Backend is primary — saves to weight_history table
    const res = await api.post('/progress/weight', { recorded_date: date, weight_kg: weight, notes });
    await loadAnalyticsData();
    showToast('Weigh-In Saved', `${weight} kg recorded for ${date}!`, 'success');
  } catch (err) {
    console.warn('Backend weight log failed:', err);
    showToast('Weigh-In Not Saved', err.message || 'Could not save your measurement. Please try again.', 'error');
  }

  document.getElementById('weight-notes').value = '';
};

/**
 * Delete weigh-in — backend is primary
 */
window.deleteWeighIn = async function(id) {
  try {
    await api.delete(`/progress/weight/${id}`);
    await loadAnalyticsData();
  } catch (err) {
    console.warn('Backend weight delete failed:', err);
    showToast('Record Not Removed', err.message || 'Could not delete the measurement.', 'error');
    return;
  }

  showToast('Record Removed', 'Weigh-in entry removed.', 'info');
};

window.loadAnalyticsData = loadAnalyticsData;
