import { api, setUnauthorizedHandler } from "./api.js";
import { renderBodyHeatmap } from "./bodymap.js";
import { renderBarChart, renderLineChart, renderStackedKcalChart } from "./charts.js";
import { formatFriendlyDate, openCalendarModal } from "./datepicker.js";
import { getExerciseMeta, renderExerciseSVG } from "./exercise_visuals.js";

const KG_TO_LB = 2.20462262;

const state = {
  view: "dashboard",
  theme: localStorage.getItem("sl_theme") || "light",
  meta: { muscles: [], defaults: { bodyweight_kg: 70, daily_bmr_kcal: 1750 } },
  exercises: [],
  sessions: [],
  activeSession: null,
  lastCache: {},
  // Dashboard filters
  periodPreset: "all", // week | 4w | month | all | custom
  startDate: "",
  endDate: "",
  onlyActiveMuscles: false,
  selectedChartExercise: "",
  // Catalog filters
  catalogSearch: "",
  catalogGroup: "All",
  // Rest timer
  timerSeconds: 0,
  timerRunning: false,
  timerInterval: null,
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toast(msg) {
  const el = $("#toastRoot");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add("hidden"), 2600);
}

function fmtDateISO(d) {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  return `${yr}-${mo}-${da}`;
}

function fmtNowTime() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function calcDurationMin(startTime, endTime) {
  if (!startTime || !endTime) return null;
  const [sh, sm] = startTime.split(":").map(Number);
  const [eh, em] = endTime.split(":").map(Number);
  if ([sh, sm, eh, em].some(isNaN)) return null;
  let diff = eh * 60 + em - (sh * 60 + sm);
  if (diff < 0) diff += 24 * 60;
  return diff > 0 ? diff : null;
}

function getSessionDates() {
  return (state.sessions || []).map((s) => s.date).filter(Boolean);
}

function computePresetDates(preset) {
  const now = new Date();
  if (preset === "all") return { start: "", end: "" };
  if (preset === "week") {
    const day = now.getDay();
    const diff = day === 0 ? 6 : day - 1;
    const mon = new Date(now);
    mon.setDate(now.getDate() - diff);
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    return { start: fmtDateISO(mon), end: fmtDateISO(sun) };
  }
  if (preset === "4w") {
    const start = new Date(now);
    start.setDate(now.getDate() - 27);
    return { start: fmtDateISO(start), end: fmtDateISO(now) };
  }
  if (preset === "month") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return { start: fmtDateISO(start), end: fmtDateISO(end) };
  }
  return { start: state.startDate, end: state.endDate };
}

/* ==================== THEME ==================== */
function applyTheme() {
  document.documentElement.setAttribute("data-theme", state.theme);
  localStorage.setItem("sl_theme", state.theme);
  const isDark = state.theme === "dark";
  $$(".theme-icon").forEach((el) => (el.textContent = isDark ? "☀️" : "🌙"));
  $$(".theme-label").forEach((el) => (el.textContent = isDark ? "Light mode" : "Dark mode"));
}

function toggleTheme() {
  state.theme = state.theme === "dark" ? "light" : "dark";
  applyTheme();
}

/* ==================== REST TIMER ==================== */
function fmtTimer(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function playBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 880;
    gain.gain.value = 0.12;
    osc.start();
    setTimeout(() => {
      osc.stop();
      ctx.close();
    }, 220);
  } catch (_) {}
}

function updateTimerUI() {
  const txt = fmtTimer(state.timerSeconds);
  const disp = $("#restTimerDisplay");
  if (disp) {
    disp.textContent = txt;
    disp.classList.toggle("running", state.timerRunning);
  }
  const pill = $("#mobileTimerPill");
  const pillTxt = $("#mobileTimerText");
  if (pill && pillTxt) {
    pillTxt.textContent = txt;
    pill.classList.toggle("hidden", !state.timerRunning && state.timerSeconds === 0);
  }
}

function startTimer(seconds) {
  clearInterval(state.timerInterval);
  if (typeof seconds === "number") state.timerSeconds = seconds;
  if (state.timerSeconds <= 0) state.timerSeconds = 120;
  state.timerRunning = true;
  updateTimerUI();
  state.timerInterval = setInterval(() => {
    state.timerSeconds -= 1;
    if (state.timerSeconds <= 0) {
      state.timerSeconds = 0;
      state.timerRunning = false;
      clearInterval(state.timerInterval);
      playBeep();
      toast("⏱️ Rest complete — ready for your next set!");
    }
    updateTimerUI();
  }, 1000);
}

function stopTimer(reset = false) {
  clearInterval(state.timerInterval);
  state.timerRunning = false;
  if (reset) state.timerSeconds = 0;
  updateTimerUI();
}

/* ==================== MODAL HELPERS ==================== */
function openModal(html) {
  const root = $("#modalRoot");
  root.innerHTML = `<div class="modal">${html}</div>`;
  root.classList.remove("hidden");
  root.onclick = (e) => {
    if (e.target === root) closeModal();
  };
}

function closeModal() {
  const root = $("#modalRoot");
  root.classList.add("hidden");
  root.innerHTML = "";
}

/* ==================== NAVIGATION ==================== */
function setView(view) {
  state.view = view;
  $$("[data-view]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === view);
  });
  renderCurrentView();
}

async function renderCurrentView() {
  const container = $("#viewContainer");
  container.innerHTML = `<div class="empty-state"><p>Loading...</p></div>`;
  try {
    if (state.view === "dashboard") await renderDashboard(container);
    else if (state.view === "train") await renderTrain(container);
    else if (state.view === "history") await renderHistory(container);
    else if (state.view === "catalog") await renderCatalog(container);
  } catch (err) {
    container.innerHTML = `<div class="card"><h3>Error</h3><p>${esc(err.message)}</p></div>`;
  }
}

/* ==================== VIEW 1: DASHBOARD ==================== */
async function renderDashboard(container) {
  const { start, end } = computePresetDates(state.periodPreset);
  const data = await api.getDashboard(start, end);
  const { kpis, muscle_volume, exercise_summary, session_series, weekly_series, period } = data;

  if (!state.selectedChartExercise && exercise_summary.length > 0) {
    state.selectedChartExercise = exercise_summary[0].exercise_id;
  }

  const filteredMuscles = state.onlyActiveMuscles
    ? muscle_volume.filter((m) => m.effective_sets > 0)
    : muscle_volume;

  const isMultiWeek = period.weeks_span > 1.2;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Training Dashboard</h1>
        <p class="page-subtitle">Fractional effective volume, strength progression (e1RM) &amp; physiological energy expenditure</p>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
        <div class="pill-group" id="periodPills">
          ${[
            ["week", "This Week"],
            ["4w", "Last 4 Wks"],
            ["month", "This Month"],
            ["all", "All Time"],
            ["custom", "Custom"],
          ]
            .map(([k, lbl]) => `<button class="pill ${state.periodPreset === k ? "active" : ""}" data-preset="${k}">${lbl}</button>`)
            .join("")}
        </div>
        <button class="btn btn-primary" id="btnOpenCoachDash">✨ Today's Coach</button>
        <button class="btn btn-emerald" id="quickStartWorkout">+ Log Workout</button>
      </div>
    </div>

    ${
      state.periodPreset === "custom"
        ? `
      <div class="card" style="margin-bottom:16px;display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end">
        <div class="field" style="min-width:170px">
          <label>From</label>
          <button type="button" class="date-trigger-btn" id="btnCustomStart">
            <span>${esc(formatFriendlyDate(state.startDate))}</span><span>📅</span>
          </button>
        </div>
        <div class="field" style="min-width:170px">
          <label>To</label>
          <button type="button" class="date-trigger-btn" id="btnCustomEnd">
            <span>${esc(formatFriendlyDate(state.endDate))}</span><span>📅</span>
          </button>
        </div>
        <button class="btn btn-primary" id="applyCustomDates">Apply</button>
      </div>
    `
        : ""
    }

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Total Calories</div>
        <div class="kpi-value">${kpis.total_kcal.toLocaleString()} <span style="font-size:13px;font-weight:600;color:var(--text-muted)">kcal</span></div>
        <div class="kpi-meta">Act: ${kpis.active_kcal} · Rest: ${kpis.rest_kcal} · EPOC: ${kpis.epoc_kcal}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Volume Load</div>
        <div class="kpi-value">${Math.round(kpis.volume_load_kg).toLocaleString()} <span style="font-size:13px;font-weight:600;color:var(--text-muted)">kg</span></div>
        <div class="kpi-meta">${kpis.sessions_count} ${kpis.sessions_count === 1 ? "session" : "sessions"} logged</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Effective Sets</div>
        <div class="kpi-value">${kpis.effective_sets}</div>
        <div class="kpi-meta">of ${kpis.total_sets} total sets (RIR ≤ 3)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Avg RIR</div>
        <div class="kpi-value">${kpis.avg_rir !== null ? kpis.avg_rir : "—"}</div>
        <div class="kpi-meta">Effective sets only</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Active Work</div>
        <div class="kpi-value">${kpis.active_kcal.toLocaleString()} <span style="font-size:13px;font-weight:600;color:var(--text-muted)">kcal</span></div>
        <div class="kpi-meta">${kpis.total_kcal > 0 ? Math.round((kpis.active_kcal / kpis.total_kcal) * 100) : 0}% of total kcal</div>
      </div>
    </div>

    <div class="grid-dash-main">
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Muscle Activation Map</div>
            <div class="card-sub">Hover or tap any muscle to inspect exercises worked</div>
          </div>
        </div>
        <div id="bodyHeatmapMount"></div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Fractional Effective Volume</div>
            <div class="card-sub">Optimal zone: 10–20 sets/wk ${isMultiWeek ? `(avg across ${period.weeks_span} wks)` : ""}</div>
          </div>
          <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--text-muted);cursor:pointer">
            <input type="checkbox" id="toggleActiveMuscles" ${state.onlyActiveMuscles ? "checked" : ""} />
            Worked only
          </label>
        </div>
        <div class="muscle-list" id="muscleListBox">
          ${
            filteredMuscles.length === 0
              ? `<div class="empty-state"><p>No muscle stimulus in this period.</p></div>`
              : filteredMuscles
                  .map((m) => {
                    const val = isMultiWeek ? m.weekly_sets : m.effective_sets;
                    const pct = Math.min(100, (val / 24) * 100);
                    const cls =
                      m.status === "Optimal" ? "optimal" : m.status === "High (>20)" ? "high" : m.status === "Low (<10)" ? "low" : "none";
                    const badgeCls = `badge-${cls}`;
                    return `
                      <div class="muscle-row" data-muscle-row="${esc(m.isolated_muscle)}">
                        <div class="muscle-name">${esc(m.isolated_muscle)}<span class="muscle-group-tag">${esc(m.muscle_group)}</span></div>
                        <div class="bar-track" title="${val} sets/wk (Total: ${m.effective_sets})">
                          <div class="bar-zone-marker" style="left:${(10 / 24) * 100}%"></div>
                          <div class="bar-zone-marker" style="left:${(20 / 24) * 100}%"></div>
                          <div class="bar-fill ${cls}" style="width:${pct}%"></div>
                        </div>
                        <div class="num" style="text-align:right;font-weight:700;font-size:12.5px">${val}</div>
                        <div style="text-align:right"><span class="badge ${badgeCls}">${esc(m.status)}</span></div>
                      </div>
                    `;
                  })
                  .join("")
          }
        </div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Strength Progression (Max e1RM)</div>
            <div class="card-sub">Historical trend by exercise</div>
          </div>
          <select id="chartExerciseSelect" style="max-width:230px">
            ${
              exercise_summary.length === 0
                ? `<option value="">No exercises</option>`
                : exercise_summary
                    .map(
                      (e) => `
                <option value="${esc(e.exercise_id)}" ${e.exercise_id === state.selectedChartExercise ? "selected" : ""}>${esc(e.exercise_name)}</option>
              `
                    )
                    .join("")
            }
          </select>
        </div>
        <div id="e1rmChart" class="chart-wrap"></div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Energy Expenditure per Session (kcal)</div>
            <div class="card-sub">Mechanical work, rest &amp; EPOC breakdown</div>
          </div>
        </div>
        <div id="kcalChart" class="chart-wrap"></div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Weekly Effective Sets</div>
            <div class="card-sub">Weekly consistency over the selected range</div>
          </div>
        </div>
        <div id="weeklyChart" class="chart-wrap"></div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Bodyweight Trend</div>
            <div class="card-sub">Logged per session (kg)</div>
          </div>
        </div>
        <div id="bwChart" class="chart-wrap"></div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <div class="card-title">Exercise Performance &amp; Energy</div>
          <div class="card-sub">Click any row to inspect its e1RM progression chart</div>
        </div>
      </div>
      ${
        exercise_summary.length === 0
          ? `<div class="empty-state"><p>No sets logged in this period.</p></div>`
          : `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Exercise</th>
                <th>Type</th>
                <th style="text-align:right">Max e1RM</th>
                <th style="text-align:right">Max Weight</th>
                <th style="text-align:right">Eff. Sets</th>
                <th style="text-align:right">Volume</th>
                <th style="text-align:right">Total Kcal</th>
              </tr>
            </thead>
            <tbody>
              ${exercise_summary
                .map(
                  (e) => `
                <tr class="clickable" data-ex-row="${esc(e.exercise_id)}">
                  <td><strong>${esc(e.exercise_name)}</strong></td>
                  <td><span class="badge ${e.type === "Compound" ? "badge-info" : "badge-indigo"}">${esc(e.type)}</span></td>
                  <td class="num" style="text-align:right;font-weight:700">${e.max_e1rm > 0 ? `${e.max_e1rm} kg` : "—"}</td>
                  <td class="num" style="text-align:right">${e.max_weight > 0 ? `${e.max_weight} kg` : "BW"}</td>
                  <td class="num" style="text-align:right">${e.effective_sets}</td>
                  <td class="num" style="text-align:right">${Math.round(e.volume_kg).toLocaleString()} kg</td>
                  <td class="num" style="text-align:right">${e.total_kcal}</td>
                </tr>
              `
                )
                .join("")}
            </tbody>
          </table>
        </div>
      `
      }
    </div>
  `;

  $$("#periodPills .pill", container).forEach((btn) => {
    btn.onclick = () => {
      state.periodPreset = btn.dataset.preset;
      if (state.periodPreset === "custom" && !state.startDate) {
        const d = computePresetDates("4w");
        state.startDate = d.start;
        state.endDate = d.end;
      }
      renderDashboard(container);
    };
  });

  $("#btnCustomStart", container)?.addEventListener("click", () => {
    openCalendarModal({
      value: state.startDate,
      highlightedDates: getSessionDates(),
      title: "Start Date",
      onSelect: (iso) => {
        state.startDate = iso;
        renderDashboard(container);
      },
    });
  });

  $("#btnCustomEnd", container)?.addEventListener("click", () => {
    openCalendarModal({
      value: state.endDate,
      highlightedDates: getSessionDates(),
      title: "End Date",
      onSelect: (iso) => {
        state.endDate = iso;
        renderDashboard(container);
      },
    });
  });

  $("#applyCustomDates", container)?.addEventListener("click", () => {
    renderDashboard(container);
  });

  const bodyMount = $("#bodyHeatmapMount", container);
  if (bodyMount) {
    const bodyMapApi = renderBodyHeatmap(bodyMount, muscle_volume, {
      isMultiWeek,
      onSelectMuscle: (muscleName) => {
        $$("[data-muscle-row]", container).forEach((row) => {
          row.classList.toggle("highlighted", row.dataset.muscleRow === muscleName);
        });
      },
    });
    $$("[data-muscle-row]", container).forEach((row) => {
      row.addEventListener("mouseenter", () => {
        const m = row.dataset.muscleRow;
        $$("[data-muscle-row]", container).forEach((r) => r.classList.toggle("highlighted", r === row));
        bodyMapApi.highlightExternal(m);
      });
    });
  }

  $("#toggleActiveMuscles", container)?.addEventListener("change", (e) => {
    state.onlyActiveMuscles = e.target.checked;
    renderDashboard(container);
  });

  $("#btnOpenCoachDash", container)?.addEventListener("click", () => openCoachModal());
  $("#quickStartWorkout", container)?.addEventListener("click", () => setView("train"));

  renderStackedKcalChart($("#kcalChart", container), session_series);
  renderBarChart($("#weeklyChart", container), weekly_series, {
    labelKey: "week_start",
    valueKey: "effective_sets",
    unit: "effective sets",
    color: "#10b981",
  });
  renderLineChart($("#bwChart", container), session_series, {
    labelKey: "date",
    valueKey: "bodyweight_kg",
    unit: "kg",
    color: "#3b82f6",
    emptyText: "Log sessions to track bodyweight over time",
  });

  async function loadExerciseChart(exId) {
    const el = $("#e1rmChart", container);
    if (!exId) {
      el.innerHTML = `<div class="empty-state"><p>Select an exercise to view progression.</p></div>`;
      return;
    }
    const prog = await api.getExerciseProgression(exId);
    renderLineChart(el, prog.points || [], {
      labelKey: "date",
      valueKey: "max_e1rm",
      unit: "kg e1RM",
      color: "#10b981",
    });
  }

  await loadExerciseChart(state.selectedChartExercise);

  $("#chartExerciseSelect", container)?.addEventListener("change", (e) => {
    state.selectedChartExercise = e.target.value;
    loadExerciseChart(state.selectedChartExercise);
  });

  $$("[data-ex-row]", container).forEach((tr) => {
    tr.onclick = () => {
      state.selectedChartExercise = tr.dataset.exRow;
      const sel = $("#chartExerciseSelect", container);
      if (sel) sel.value = state.selectedChartExercise;
      loadExerciseChart(state.selectedChartExercise);
      $("#e1rmChart", container)?.scrollIntoView({ behavior: "smooth", block: "center" });
    };
  });
}

/* ==================== VIEW 2: WORKOUT LOGGER ==================== */
async function ensureActiveSession() {
  state.sessions = await api.getSessions();
  if (state.activeSession) {
    const fresh = await api.getSession(state.activeSession.id).catch(() => null);
    if (fresh) {
      state.activeSession = fresh;
      return;
    }
  }
  if (state.sessions.length > 0) {
    state.activeSession = await api.getSession(state.sessions[0].id);
  } else {
    state.activeSession = null;
  }
}

async function renderTrain(container) {
  await ensureActiveSession();
  const sess = state.activeSession;

  if (!sess) {
    container.innerHTML = `
      <div class="card empty-state">
        <h3>Start your first workout</h3>
        <p style="margin-bottom:16px">Add exercises freely as you train and track volume, e1RM, and kcal in real time.</p>
        <button class="btn btn-emerald" id="btnCreateFirstSession">+ New Session</button>
      </div>
    `;
    $("#btnCreateFirstSession", container).onclick = () => openNewSessionModal();
    return;
  }

  const groups = [];
  const groupMap = new Map();
  for (const s of sess.sets) {
    if (!groupMap.has(s.exercise_id)) {
      const g = { exercise_id: s.exercise_id, exercise_name: s.exercise_name, type: s.type, sets: [] };
      groupMap.set(s.exercise_id, g);
      groups.push(g);
    }
    groupMap.get(s.exercise_id).sets.push(s);
  }

  await Promise.all(
    groups.map(async (g) => {
      const key = `${sess.id}:${g.exercise_id}`;
      if (!state.lastCache[key]) {
        state.lastCache[key] = await api.getLastExerciseSets(g.exercise_id, sess.id);
      }
    })
  );

  const exById = Object.fromEntries(state.exercises.map((e) => [e.id, e]));

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Workout Logger</h1>
        <p class="page-subtitle">Freestyle exercise-by-exercise tracking with live bioenergetics</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <select id="sessionSwitch" style="max-width:220px">
          ${state.sessions
            .map((s) => `<option value="${esc(s.id)}" ${s.id === sess.id ? "selected" : ""}>${esc(formatFriendlyDate(s.date))} · ${esc(s.title || s.id)}</option>`)
            .join("")}
        </select>
        <button class="btn btn-primary" id="btnOpenCoachTrain">✨ Today's Coach</button>
        <button class="btn btn-emerald" id="btnNewSession">+ New Session</button>
      </div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <div class="session-banner">
        <div class="field">
          <label>Date</label>
          <button type="button" class="date-trigger-btn" id="btnSessDate">
            <span>${esc(formatFriendlyDate(sess.date))}</span><span>📅</span>
          </button>
          <input type="hidden" id="sessDate" value="${esc(sess.date)}" />
        </div>
        <div class="field"><label>Title / Focus</label><input type="text" id="sessTitle" value="${esc(sess.title)}" placeholder="e.g. Quad-focused leg session" /></div>
        <div class="field">
          <label>Start Time</label>
          <div class="time-input-row">
            <input type="time" id="sessStartTime" value="${esc(sess.start_time || "")}" />
            <button type="button" class="btn btn-ghost btn-xs" id="btnStampStart" title="Set current time">Now</button>
          </div>
        </div>
        <div class="field">
          <label>End Time</label>
          <div class="time-input-row">
            <input type="time" id="sessEndTime" value="${esc(sess.end_time || "")}" />
            <button type="button" class="btn btn-emerald btn-xs" id="btnStampEnd" title="Mark session end now">End</button>
          </div>
        </div>
      </div>
      <div class="session-banner-secondary">
        <div class="field"><label>Bodyweight (kg)</label><input type="number" step="0.1" id="sessBw" value="${sess.bodyweight_kg}" /></div>
        <div class="field"><label>Daily BMR (kcal)</label><input type="number" step="10" id="sessBmr" value="${sess.daily_bmr_kcal}" /></div>
        <div class="field"><label>Duration (min)</label><input type="number" step="1" id="sessDur" value="${sess.duration_min}" /></div>
        <div class="field"><label>Notes</label><input type="text" id="sessNotes" value="${esc(sess.notes)}" placeholder="Energy, sleep, soreness..." /></div>
        <button class="btn btn-secondary btn-sm" id="btnSaveSessionMeta" style="height:36px">Save</button>
      </div>
    </div>

    <div class="live-strip">
      <div class="live-metrics">
        <div class="live-metric"><span>Effective Sets</span><strong class="num">${sess.summary.effective_sets} / ${sess.summary.total_sets}</strong></div>
        <div class="live-metric"><span>Volume Load</span><strong class="num">${Math.round(sess.summary.volume_load_kg).toLocaleString()} kg</strong></div>
        <div class="live-metric"><span>Total Energy</span><strong class="num">${sess.summary.total_kcal} kcal</strong></div>
      </div>
      <div class="timer-box">
        <div class="timer-label-stack">
          <span>Rest Timer</span>
          <small>Between sets</small>
        </div>
        <div id="restTimerDisplay" class="timer-display num ${state.timerRunning ? "running" : ""}">${fmtTimer(state.timerSeconds)}</div>
        <button class="btn btn-ghost btn-xs" data-timer="90">1:30</button>
        <button class="btn btn-ghost btn-xs" data-timer="120">2:00</button>
        <button class="btn btn-ghost btn-xs" data-timer="180">3:00</button>
        <button class="btn btn-secondary btn-xs" id="btnToggleTimer">${state.timerRunning ? "Pause" : "Start"}</button>
        <button class="btn btn-ghost btn-xs" id="btnResetTimer">↺</button>
      </div>
    </div>

    <div id="exerciseCards">
      ${
        groups.length === 0
          ? `
        <div class="card empty-state" style="margin-bottom:14px">
          <h3>Session ready</h3>
          <p>Add your first exercise below to start logging sets.</p>
        </div>
      `
          : groups
              .map((g) => {
                const ex = exById[g.exercise_id];
                const musclesTxt = ex?.muscles?.map((m) => `${m.isolated_muscle} (${m.volume_factor})`).join(" · ") || "";
                const last = state.lastCache[`${sess.id}:${g.exercise_id}`];
                const lastHtml = last?.sets?.length
                  ? `<div class="last-ref"><strong>Last time (${esc(formatFriendlyDate(last.session.date))}):</strong> ${last.sets
                      .filter((x) => !x.is_warmup)
                      .slice(0, 4)
                      .map((x) => `<span class="num">${x.weight_kg}kg×${x.reps} @RIR${x.rir}</span>`)
                      .join(" · ")}</div>`
                  : "";

                return `
          <div class="exercise-card" data-ex-card="${esc(g.exercise_id)}">
            <div class="exercise-card-head">
              <div style="display:flex;gap:10px;align-items:center;min-width:0">
                <div class="ex-thumb-box sm">${ex ? renderExerciseSVG(ex, 34) : ""}</div>
                <div style="min-width:0">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                    <strong style="font-size:15.5px">${esc(g.exercise_name)}</strong>
                    <span class="badge ${g.type === "Compound" ? "badge-info" : "badge-indigo"}">${esc(g.type)}</span>
                  </div>
                  ${musclesTxt ? `<div class="card-sub" style="margin-top:3px">${esc(musclesTxt)}</div>` : ""}
                </div>
              </div>
              <button class="btn btn-emerald btn-sm" data-add-set="${esc(g.exercise_id)}">+ Set</button>
            </div>
            ${lastHtml}
            <div class="set-grid-head">
              <div>#</div>
              <div>Type</div>
              <div>Weight</div>
              <div>Reps</div>
              <div>RIR</div>
              <div>Rest(m)</div>
              <div>Metrics</div>
              <div style="text-align:right">Actions</div>
            </div>
            ${g.sets
              .map((s) => {
                const unit = s.input_unit || "kg";
                const displayWeight = unit === "lb" ? Math.round(s.weight_kg * KG_TO_LB * 10) / 10 : s.weight_kg;
                return `
                <div class="set-row ${s.is_warmup ? "is-warmup" : ""}" data-set-id="${s.id}">
                  <div class="set-col-num num" style="font-weight:700;text-align:center"><span class="mobile-set-prefix">Set </span>${s.set_num}</div>
                  <div class="set-col-warmup">
                    <button class="warmup-btn ${s.is_warmup ? "active" : ""}" data-toggle-warmup="${s.id}" title="Toggle Warmup (W) / Working (T)">${s.is_warmup ? "W" : "T"}</button>
                  </div>
                  <div class="set-col-weight set-field-wrap">
                    <span class="mobile-field-label">Weight</span>
                    <div class="weight-cell">
                      <input class="set-input" type="number" inputmode="decimal" step="0.5" data-field="weight" value="${displayWeight}" aria-label="Weight" />
                      <button class="unit-btn" data-toggle-unit="${s.id}" title="Toggle kg / lb">${unit}</button>
                    </div>
                  </div>
                  <div class="set-col-reps set-field-wrap">
                    <span class="mobile-field-label">Reps</span>
                    <input class="set-input" type="number" inputmode="numeric" step="1" data-field="reps" value="${s.reps}" aria-label="Reps" />
                  </div>
                  <div class="set-col-rir set-field-wrap">
                    <span class="mobile-field-label">RIR</span>
                    <input class="set-input" type="number" inputmode="decimal" step="0.5" min="0" max="10" data-field="rir" value="${s.rir}" aria-label="RIR" />
                  </div>
                  <div class="set-col-rest set-field-wrap">
                    <span class="mobile-field-label">Rest (m)</span>
                    <input class="set-input" type="number" inputmode="decimal" step="0.5" min="0" data-field="rest_min" value="${s.rest_min}" aria-label="Rest minutes" />
                  </div>
                  <div class="set-metrics-inline num">
                    <span>e1RM: <b>${s.e1rm_kg}</b> · ${s.total_kcal} kcal</span>
                    ${s.effective_set ? `<span class="badge badge-optimal">Effective</span>` : `<span class="badge badge-none">Non-eff.</span>`}
                  </div>
                  <div class="set-actions">
                    <button class="btn btn-ghost btn-xs" data-dup-set="${s.id}" title="Duplicate set">⧉</button>
                    <button class="btn btn-danger btn-xs" data-del-set="${s.id}" title="Delete set">✕</button>
                  </div>
                </div>
              `;
              })
              .join("")}
          </div>
        `;
              })
              .join("")
      }
    </div>

    <button class="btn btn-primary btn-full" id="btnAddExercise" style="padding:13px;font-size:14.5px">
      + Add Exercise to Session
    </button>
  `;

  $("#sessionSwitch", container).onchange = async (e) => {
    state.activeSession = await api.getSession(e.target.value);
    renderTrain(container);
  };
  $("#btnOpenCoachTrain", container).onclick = () => openCoachModal();
  $("#btnNewSession", container).onclick = () => openNewSessionModal();

  const persistSessionMeta = async (msg = "Session updated") => {
    const start_time = $("#sessStartTime", container).value;
    const end_time = $("#sessEndTime", container).value;
    const autoDur = calcDurationMin(start_time, end_time);
    const durVal = autoDur !== null ? autoDur : Number($("#sessDur", container).value);
    state.activeSession = await api.updateSession(sess.id, {
      date: $("#sessDate", container).value,
      title: $("#sessTitle", container).value,
      start_time,
      end_time,
      bodyweight_kg: Number($("#sessBw", container).value),
      daily_bmr_kcal: Number($("#sessBmr", container).value),
      duration_min: durVal,
      notes: $("#sessNotes", container).value,
    });
    toast(msg);
    renderTrain(container);
  };

  $("#btnSessDate", container).onclick = () => {
    openCalendarModal({
      value: $("#sessDate", container).value,
      highlightedDates: getSessionDates(),
      title: "Session Date",
      onSelect: (iso) => {
        $("#sessDate", container).value = iso;
        persistSessionMeta(`Date updated: ${formatFriendlyDate(iso)}`);
      },
    });
  };

  $("#btnStampStart", container).onclick = () => {
    $("#sessStartTime", container).value = fmtNowTime();
    persistSessionMeta(`Start time set: ${$("#sessStartTime", container).value}`);
  };

  $("#btnStampEnd", container).onclick = () => {
    $("#sessEndTime", container).value = fmtNowTime();
    persistSessionMeta(`Session finished at ${$("#sessEndTime", container).value}`);
  };

  const syncDurationPreview = () => {
    const d = calcDurationMin($("#sessStartTime", container).value, $("#sessEndTime", container).value);
    if (d !== null) $("#sessDur", container).value = d;
  };
  $("#sessStartTime", container).onchange = syncDurationPreview;
  $("#sessEndTime", container).onchange = syncDurationPreview;

  $("#btnSaveSessionMeta", container).onclick = () => persistSessionMeta();

  $$("[data-timer]", container).forEach((b) => {
    b.onclick = () => {
      startTimer(Number(b.dataset.timer));
      $("#btnToggleTimer", container).textContent = "Pause";
    };
  });
  $("#btnToggleTimer", container).onclick = () => {
    if (state.timerRunning) {
      stopTimer(false);
      $("#btnToggleTimer", container).textContent = "Start";
    } else {
      startTimer(state.timerSeconds || 120);
      $("#btnToggleTimer", container).textContent = "Pause";
    }
  };
  $("#btnResetTimer", container).onclick = () => {
    stopTimer(true);
    $("#btnToggleTimer", container).textContent = "Start";
  };

  $("#btnAddExercise", container).onclick = () => openExercisePickerModal(sess.id);

  $$("[data-add-set]", container).forEach((btn) => {
    btn.onclick = async () => {
      const exId = btn.dataset.addSet;
      const g = groupMap.get(exId);
      const prev = g?.sets?.[g.sets.length - 1];
      await api.addSet(sess.id, {
        exercise_id: exId,
        is_warmup: false,
        weight_kg: prev ? prev.weight_kg : 20,
        input_unit: prev ? prev.input_unit : "kg",
        reps: prev ? prev.reps : 10,
        rir: prev ? prev.rir : 2,
        rest_min: prev ? prev.rest_min : 2,
      });
      if (prev?.rest_min) startTimer(Math.round(prev.rest_min * 60));
      state.activeSession = await api.getSession(sess.id);
      renderTrain(container);
    };
  });

  $$(".set-row", container).forEach((row) => {
    const setId = Number(row.dataset.setId);
    const setObj = sess.sets.find((x) => x.id === setId);

    const saveRow = async (overrides = {}) => {
      const unit = overrides.input_unit || setObj.input_unit || "kg";
      const rawWeight = Number($('[data-field="weight"]', row).value);
      const reps = Number($('[data-field="reps"]', row).value);
      const rir = Number($('[data-field="rir"]', row).value);
      const rest_min = Number($('[data-field="rest_min"]', row).value);
      await api.updateSet(setId, {
        weight: rawWeight,
        input_unit: unit,
        reps,
        rir,
        rest_min,
        is_warmup: overrides.is_warmup !== undefined ? overrides.is_warmup : setObj.is_warmup,
      });
      state.activeSession = await api.getSession(sess.id);
      renderTrain(container);
    };

    $$("input", row).forEach((inp) => {
      inp.onchange = () => saveRow();
    });

    $("[data-toggle-warmup]", row).onclick = () => saveRow({ is_warmup: !setObj.is_warmup });

    $("[data-toggle-unit]", row).onclick = async () => {
      const nextUnit = (setObj.input_unit || "kg") === "kg" ? "lb" : "kg";
      await api.updateSet(setId, { input_unit: nextUnit, weight_kg: setObj.weight_kg });
      state.activeSession = await api.getSession(sess.id);
      renderTrain(container);
    };

    $("[data-dup-set]", row).onclick = async () => {
      await api.addSet(sess.id, {
        exercise_id: setObj.exercise_id,
        is_warmup: false,
        weight_kg: setObj.weight_kg,
        input_unit: setObj.input_unit || "kg",
        reps: setObj.reps,
        rir: setObj.rir,
        rest_min: setObj.rest_min,
      });
      if (setObj.rest_min) startTimer(Math.round(setObj.rest_min * 60));
      state.activeSession = await api.getSession(sess.id);
      renderTrain(container);
    };

    $("[data-del-set]", row).onclick = async () => {
      await api.deleteSet(setId);
      state.activeSession = await api.getSession(sess.id);
      renderTrain(container);
    };
  });
}

function openNewSessionModal() {
  const defs = state.meta.defaults || { bodyweight_kg: 70, daily_bmr_kcal: 1750 };
  let pickedDate = fmtDateISO(new Date());
  const nowTime = fmtNowTime();
  openModal(`
    <div class="modal-header">
      <h3>New Training Session</h3>
      <button class="icon-btn" id="mClose">✕</button>
    </div>
    <div class="modal-body" style="display:grid;gap:12px">
      <div class="grid-2" style="margin-bottom:0">
        <div class="field">
          <label>Date</label>
          <button type="button" class="date-trigger-btn" id="nsDateBtn">
            <span id="nsDateLabel">${esc(formatFriendlyDate(pickedDate))}</span><span>📅</span>
          </button>
        </div>
        <div class="field"><label>Title / Focus</label><input type="text" id="nsTitle" placeholder="e.g. Upper Push, Legs, Full Body" /></div>
      </div>
      <div class="grid-2" style="margin-bottom:0">
        <div class="field">
          <label>Start Time</label>
          <input type="time" id="nsStartTime" value="${nowTime}" />
        </div>
        <div class="field">
          <label>End Time (optional — mark when done)</label>
          <input type="time" id="nsEndTime" value="" />
        </div>
      </div>
      <div class="grid-2" style="margin-bottom:0">
        <div class="field"><label>Bodyweight (kg)</label><input type="number" step="0.1" id="nsBw" value="${defs.bodyweight_kg}" /></div>
        <div class="field"><label>Daily BMR (kcal)</label><input type="number" step="10" id="nsBmr" value="${defs.daily_bmr_kcal}" /></div>
      </div>
      <div class="field"><label>Notes (optional)</label><input type="text" id="nsNotes" placeholder="Readiness, goal, notes..." /></div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-ghost" id="mCancel">Cancel</button>
      <button class="btn btn-emerald" id="mConfirm">Create Session</button>
    </div>
  `);
  $("#mClose").onclick = closeModal;
  $("#mCancel").onclick = closeModal;
  $("#nsDateBtn").onclick = () => {
    openCalendarModal({
      value: pickedDate,
      highlightedDates: getSessionDates(),
      title: "Workout Date",
      onSelect: (iso) => {
        pickedDate = iso;
        const lbl = $("#nsDateLabel");
        if (lbl) lbl.textContent = formatFriendlyDate(iso);
      },
    });
  };
  $("#mConfirm").onclick = async () => {
    const start_time = $("#nsStartTime").value;
    const end_time = $("#nsEndTime").value;
    const created = await api.createSession({
      date: pickedDate,
      title: $("#nsTitle").value.trim() || "Workout",
      start_time,
      end_time,
      bodyweight_kg: Number($("#nsBw").value),
      daily_bmr_kcal: Number($("#nsBmr").value),
      notes: $("#nsNotes").value.trim(),
    });
    state.activeSession = created;
    state.meta.defaults = { bodyweight_kg: created.bodyweight_kg, daily_bmr_kcal: created.daily_bmr_kcal };
    closeModal();
    toast("Session created");
    setView("train");
  };
}

function openExercisePreviewModal(ex, onAdd) {
  const meta = getExerciseMeta(ex);
  openModal(`
    <div class="modal-header">
      <h3>${esc(ex.name)}</h3>
      <button class="icon-btn" id="mClose">✕</button>
    </div>
    <div class="modal-body" style="display:flex;flex-direction:column;gap:14px">
      <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
        <div class="ex-thumb-box lg">${renderExerciseSVG(ex, 96)}</div>
        <div style="flex:1;min-width:180px">
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">
            <span class="badge ${ex.type === "Compound" ? "badge-info" : "badge-indigo"}">${esc(ex.type)}</span>
            <span class="badge badge-none">${esc(ex.modality)}</span>
          </div>
          <p style="font-size:13.5px;margin-bottom:8px">${esc(meta.cue)}</p>
          <div style="display:flex;gap:5px;flex-wrap:wrap">
            ${(ex.muscles || [])
              .map((m) => `<span class="badge ${m.role === "Primary" ? "badge-optimal" : "badge-none"}">${esc(m.isolated_muscle)} (${m.volume_factor})</span>`)
              .join("")}
          </div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;text-align:center;background:var(--surface-2);padding:10px;border-radius:10px;font-size:12px">
        <div><span style="color:var(--text-muted);display:block">ROM</span><strong class="num">${ex.displacement_m} m</strong></div>
        <div><span style="color:var(--text-muted);display:block">k_BW</span><strong class="num">${ex.k_bodyweight}</strong></div>
        <div><span style="color:var(--text-muted);display:block">Efficiency</span><strong class="num">${ex.efficiency_eta}</strong></div>
        <div><span style="color:var(--text-muted);display:block">Eccentric</span><strong class="num">${ex.eccentric_factor}×</strong></div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-ghost" id="mCancel">Back</button>
      ${onAdd ? `<button class="btn btn-emerald" id="mAddFromPreview">+ Add to Workout</button>` : ""}
    </div>
  `);
  $("#mClose").onclick = closeModal;
  $("#mCancel").onclick = closeModal;
  if (onAdd) {
    $("#mAddFromPreview").onclick = onAdd;
  }
}

function openExercisePickerModal(sessionId) {
  let query = "";
  let group = "All";
  const groups = ["All", "Legs", "Chest", "Back", "Shoulders", "Arms", "Core"];

  const addPickedExercise = async (exId) => {
    const last = await api.getLastExerciseSets(exId, sessionId);
    const ref = last?.sets?.find((x) => !x.is_warmup) || last?.sets?.[0];
    await api.addSet(sessionId, {
      exercise_id: exId,
      is_warmup: false,
      weight_kg: ref ? ref.weight_kg : 20,
      input_unit: ref ? ref.input_unit : "kg",
      reps: ref ? ref.reps : 10,
      rir: ref ? ref.rir : 2,
      rest_min: ref ? ref.rest_min : 2,
    });
    state.activeSession = await api.getSession(sessionId);
    state.exercises = await api.getExercises();
    closeModal();
    renderTrain($("#viewContainer"));
  };

  const renderList = () => {
    const q = query.toLowerCase().trim();
    const list = state.exercises
      .filter((ex) => {
        if (group !== "All" && !ex.muscles.some((m) => m.muscle_group === group)) return false;
        if (!q) return true;
        const meta = getExerciseMeta(ex);
        return (
          meta.searchText.includes(q) ||
          ex.muscles.some((m) => m.isolated_muscle.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => (b.sets_logged || 0) - (a.sets_logged || 0) || a.name.localeCompare(b.name));

    const container = $("#pickerList");
    container.innerHTML =
      list
        .slice(0, 60)
        .map((ex) => {
          const meta = getExerciseMeta(ex);
          return `
            <div class="picker-item-wrap">
              <button class="picker-item" data-pick-ex="${esc(ex.id)}">
                <div style="display:flex;gap:10px;align-items:center;min-width:0;flex:1">
                  <div class="ex-thumb-box">${renderExerciseSVG(ex, 44)}</div>
                  <div style="min-width:0;flex:1">
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                      <span style="font-weight:650">${esc(ex.name)}</span>
                      ${ex.sets_logged > 0 ? `<span class="badge badge-optimal" style="font-size:10px;padding:1px 6px">Recent</span>` : ""}
                    </div>
                    <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
                      ${esc(meta.cue)}
                    </div>
                    <div style="font-size:11px;color:var(--text-soft);margin-top:2px">
                      ${ex.muscles.map((m) => m.isolated_muscle).join(", ") || "Unmapped"} · ${esc(ex.modality)}
                    </div>
                  </div>
                </div>
              </button>
              <button type="button" class="picker-info-btn" data-preview-ex="${esc(ex.id)}" title="Preview illustration & muscles">ⓘ</button>
            </div>
          `;
        })
        .join("") || `<div class="empty-state"><p>No exercises found. Try searching by muscle or equipment.</p></div>`;

    $$("[data-pick-ex]", container).forEach((btn) => {
      btn.onclick = () => addPickedExercise(btn.dataset.pickEx);
    });
    $$("[data-preview-ex]", container).forEach((btn) => {
      btn.onclick = () => {
        const ex = state.exercises.find((x) => x.id === btn.dataset.previewEx);
        if (ex) openExercisePreviewModal(ex, () => addPickedExercise(ex.id));
      };
    });
  };

  openModal(`
    <div class="modal-header">
      <h3>Add Exercise</h3>
      <button class="icon-btn" id="mClose">✕</button>
    </div>
    <div class="modal-body">
      <div style="display:flex;gap:8px;margin-bottom:10px">
        <input type="search" id="pickerSearch" placeholder="Search name, muscle, or movement (e.g. Squat, Row, Curl, Press)..." style="flex:1" autofocus />
        <button class="btn btn-secondary btn-sm" id="btnNewExFromPicker">+ New</button>
      </div>
      <div class="pill-group" id="pickerGroups">
        ${groups.map((g) => `<button class="pill ${g === "All" ? "active" : ""}" data-grp="${g}">${g}</button>`).join("")}
      </div>
      <div id="pickerList" class="picker-list"></div>
    </div>
  `);

  $("#mClose").onclick = closeModal;
  $("#pickerSearch").oninput = (e) => {
    query = e.target.value;
    renderList();
  };
  $$("#pickerGroups .pill").forEach((b) => {
    b.onclick = () => {
      group = b.dataset.grp;
      $$("#pickerGroups .pill").forEach((x) => x.classList.toggle("active", x === b));
      renderList();
    };
  });
  $("#btnNewExFromPicker").onclick = () => openExerciseEditorModal(null, () => openExercisePickerModal(sessionId));
  renderList();
}

/* ==================== SMART DAILY WORKOUT COACH ==================== */
async function openCoachModal() {
  let focus = "auto";
  let count = 5;
  let plan = null;
  let removedIds = new Set();

  const renderCoachBody = async () => {
    const body = $("#coachBody");
    body.innerHTML = `<div class="empty-state"><p>Analyzing your last 7 days of volume &amp; recovery...</p></div>`;
    plan = await api.getRecommendation(focus, count);
    removedIds = new Set();
    drawPlan();
  };

  const drawPlan = () => {
    const body = $("#coachBody");
    const activeExs = (plan?.exercises || []).filter((e) => !removedIds.has(e.exercise_id));

    body.innerHTML = `
      <div class="coach-banner">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
          <strong style="font-size:15px">Recommended: ${esc(plan.recommended_focus)}</strong>
          <span class="badge badge-optimal">~${plan.estimated_duration_min} min · ${activeExs.reduce((a, b) => a + b.suggested_sets, 0)} sets</span>
        </div>
        <p style="font-size:12.5px;color:var(--text-muted)">${esc(plan.reason_summary)}</p>
        ${
          plan.projected_impact?.length
            ? `
          <div class="coach-impact-row">
            ${plan.projected_impact
              .map(
                (p) =>
                  `<span class="badge badge-info">${esc(p.isolated_muscle)}: ${p.before_7d} → <b>${p.after_7d}</b></span>`
              )
              .join("")}
          </div>
        `
            : ""
        }
      </div>

      <div style="display:flex;flex-direction:column;gap:8px">
        ${
          activeExs.length === 0
            ? `<div class="empty-state"><p>No exercises left in plan. Pick another focus or regenerate.</p></div>`
            : activeExs
                .map((ex, i) => {
                  const fullEx = state.exercises.find((x) => x.id === ex.exercise_id) || ex;
                  return `
            <div class="coach-ex-card">
              <div class="ex-thumb-box">${renderExerciseSVG(fullEx, 44)}</div>
              <div style="flex:1;min-width:0">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                  <strong style="font-size:14px">${i + 1}. ${esc(ex.name)}</strong>
                  <button class="btn btn-ghost btn-xs" data-drop-rec="${esc(ex.exercise_id)}" title="Remove from plan">✕</button>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin:4px 0">
                  <span class="badge badge-optimal">${ex.suggested_sets} sets × ${esc(ex.rep_range)} reps @ RIR ${ex.suggested_rir}</span>
                  <span class="badge badge-none">${esc(ex.modality)}</span>
                  <span class="badge badge-none">Rest ${ex.suggested_rest_min}m</span>
                </div>
                <div style="font-size:11.5px;color:var(--text-muted)">${esc(ex.why)}</div>
                <div style="font-size:11.5px;color:var(--primary);margin-top:3px">💡 ${esc(ex.overload_tip)}</div>
              </div>
            </div>
          `;
                })
                .join("")
        }
      </div>
    `;

    $$("[data-drop-rec]", body).forEach((btn) => {
      btn.onclick = () => {
        removedIds.add(btn.dataset.dropRec);
        drawPlan();
      };
    });
  };

  openModal(`
    <div class="modal-header">
      <div>
        <h3>✨ Today's Workout Coach</h3>
        <div style="font-size:11.5px;color:var(--text-muted)">Built from your last 7 days of fractional volume &amp; recovery</div>
      </div>
      <button class="icon-btn" id="mClose">✕</button>
    </div>
    <div class="modal-body">
      <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;margin-bottom:12px">
        <div class="pill-group" id="coachFocusPills">
          ${[
            ["auto", "Auto"],
            ["upper", "Upper"],
            ["lower", "Lower"],
            ["push", "Push"],
            ["pull", "Pull"],
            ["full", "Full Body"],
          ]
            .map(([k, lbl]) => `<button class="pill ${k === focus ? "active" : ""}" data-cf="${k}">${lbl}</button>`)
            .join("")}
        </div>
        <div class="pill-group" id="coachCountPills">
          ${[4, 5, 6, 7]
            .map((n) => `<button class="pill ${n === count ? "active" : ""}" data-cc="${n}">${n} ex</button>`)
            .join("")}
        </div>
      </div>
      <div id="coachBody"></div>
    </div>
    <div class="modal-footer" style="flex-wrap:wrap">
      <button class="btn btn-ghost" id="mCancel">Close</button>
      ${state.activeSession ? `<button class="btn btn-secondary" id="btnAppendCoach">Add to Current Session</button>` : ""}
      <button class="btn btn-emerald" id="btnStartCoachSession">Start New Session</button>
    </div>
  `);

  $("#mClose").onclick = closeModal;
  $("#mCancel").onclick = closeModal;

  $$("#coachFocusPills .pill").forEach((b) => {
    b.onclick = () => {
      focus = b.dataset.cf;
      $$("#coachFocusPills .pill").forEach((x) => x.classList.toggle("active", x === b));
      renderCoachBody();
    };
  });

  $$("#coachCountPills .pill").forEach((b) => {
    b.onclick = () => {
      count = Number(b.dataset.cc);
      $$("#coachCountPills .pill").forEach((x) => x.classList.toggle("active", x === b));
      renderCoachBody();
    };
  });

  const applyPlanToSession = async (sessionId) => {
    const activeExs = (plan?.exercises || []).filter((e) => !removedIds.has(e.exercise_id));
    for (const ex of activeExs) {
      await api.addSet(sessionId, {
        exercise_id: ex.exercise_id,
        is_warmup: false,
        weight_kg: ex.suggested_weight_kg,
        input_unit: ex.input_unit || "kg",
        reps: ex.suggested_reps,
        rir: ex.suggested_rir,
        rest_min: ex.suggested_rest_min,
      });
    }
    state.activeSession = await api.getSession(sessionId);
    state.sessions = await api.getSessions();
    state.exercises = await api.getExercises();
    closeModal();
    toast("Workout plan loaded — ready to lift!");
    setView("train");
  };

  $("#btnStartCoachSession").onclick = async () => {
    if (!plan) return;
    const defs = state.meta.defaults || { bodyweight_kg: 70, daily_bmr_kcal: 1750 };
    const created = await api.createSession({
      date: fmtDateISO(new Date()),
      title: plan.recommended_focus,
      start_time: fmtNowTime(),
      bodyweight_kg: defs.bodyweight_kg,
      daily_bmr_kcal: defs.daily_bmr_kcal,
      notes: `Coach plan (${plan.focus_key})`,
    });
    await applyPlanToSession(created.id);
  };

  $("#btnAppendCoach")?.addEventListener("click", async () => {
    if (!plan || !state.activeSession) return;
    await applyPlanToSession(state.activeSession.id);
  });

  renderCoachBody();
}

/* ==================== EXPORT MODAL ==================== */
function openExportModal() {
  let preset = "7d"; // 7d | 30d | month | all | custom
  const now = new Date();
  const todayISO = fmtDateISO(now);
  const weekAgo = new Date(now);
  weekAgo.setDate(now.getDate() - 6);
  let customStart = fmtDateISO(weekAgo);
  let customEnd = todayISO;

  const resolveRange = () => {
    const today = new Date();
    const end = fmtDateISO(today);
    if (preset === "all") return { start: "", end: "" };
    if (preset === "7d") {
      const s = new Date(today);
      s.setDate(today.getDate() - 6);
      return { start: fmtDateISO(s), end };
    }
    if (preset === "30d") {
      const s = new Date(today);
      s.setDate(today.getDate() - 29);
      return { start: fmtDateISO(s), end };
    }
    if (preset === "month") {
      const s = new Date(today.getFullYear(), today.getMonth(), 1);
      const e = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      return { start: fmtDateISO(s), end: fmtDateISO(e) };
    }
    return { start: customStart, end: customEnd };
  };

  const buildExportUrl = (format) => {
    const { start, end } = resolveRange();
    const q = new URLSearchParams();
    if (start) q.set("start", start);
    if (end) q.set("end", end);
    const qs = q.toString();
    return `/api/export/${format}${qs ? "?" + qs : ""}`;
  };

  const renderExportBody = () => {
    const { start, end } = resolveRange();
    const matchedSessions = (state.sessions || []).filter((s) => {
      if (start && s.date < start) return false;
      if (end && s.date > end) return false;
      return true;
    });
    const totalSets = matchedSessions.reduce((acc, s) => acc + (s.total_sets || 0), 0);

    const rangeLabel =
      !start && !end
        ? "All recorded history"
        : `${formatFriendlyDate(start)} – ${formatFriendlyDate(end)}`;

    $("#exportBody").innerHTML = `
      <div class="pill-group" id="exportPresetPills" style="margin-bottom:14px">
        ${[
          ["7d", "Last 7 Days"],
          ["30d", "Last 30 Days"],
          ["month", "This Month"],
          ["all", "All Time"],
          ["custom", "Custom Range"],
        ]
          .map(([k, lbl]) => `<button type="button" class="pill ${preset === k ? "active" : ""}" data-ep="${k}">${lbl}</button>`)
          .join("")}
      </div>

      ${
        preset === "custom"
          ? `
        <div class="grid-2" style="margin-bottom:14px">
          <div class="field">
            <label>From</label>
            <button type="button" class="date-trigger-btn" id="expStartBtn">
              <span>${esc(formatFriendlyDate(customStart))}</span><span>📅</span>
            </button>
          </div>
          <div class="field">
            <label>To</label>
            <button type="button" class="date-trigger-btn" id="expEndBtn">
              <span>${esc(formatFriendlyDate(customEnd))}</span><span>📅</span>
            </button>
          </div>
        </div>
      `
          : ""
      }

      <div style="background:var(--surface-2);border:1px solid var(--border);border-radius:12px;padding:12px 14px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <div>
          <div style="font-size:11.5px;color:var(--text-muted);font-weight:600;text-transform:uppercase">Selected Period</div>
          <div style="font-weight:700;font-size:14px;margin-top:2px">${esc(rangeLabel)}</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <span class="badge ${matchedSessions.length > 0 ? "badge-optimal" : "badge-low"}">
            ${matchedSessions.length} ${matchedSessions.length === 1 ? "session" : "sessions"}
          </span>
          <span class="badge badge-none">${totalSets} sets</span>
        </div>
      </div>
    `;

    $("#btnDownloadCsv").href = buildExportUrl("csv");
    $("#btnDownloadJson").href = buildExportUrl("json");

    $$("#exportPresetPills .pill").forEach((b) => {
      b.onclick = () => {
        preset = b.dataset.ep;
        renderExportBody();
      };
    });

    $("#expStartBtn")?.addEventListener("click", () => {
      openCalendarModal({
        value: customStart,
        highlightedDates: getSessionDates(),
        title: "Export Start Date",
        onSelect: (iso) => {
          customStart = iso;
          if (customEnd && customStart > customEnd) customEnd = customStart;
          renderExportBody();
        },
      });
    });

    $("#expEndBtn")?.addEventListener("click", () => {
      openCalendarModal({
        value: customEnd,
        highlightedDates: getSessionDates(),
        title: "Export End Date",
        onSelect: (iso) => {
          customEnd = iso;
          if (customStart && customEnd < customStart) customStart = customEnd;
          renderExportBody();
        },
      });
    });
  };

  openModal(`
    <div class="modal-header">
      <div>
        <h3>Export Training History</h3>
        <div style="font-size:11.5px;color:var(--text-muted)">Choose a date range and format (CSV or JSON)</div>
      </div>
      <button class="icon-btn" id="mClose">✕</button>
    </div>
    <div class="modal-body" id="exportBody"></div>
    <div class="modal-footer" style="flex-wrap:wrap">
      <button class="btn btn-ghost" id="mCancel">Close</button>
      <a id="btnDownloadJson" href="/api/export/json" class="btn btn-secondary" download>Download JSON</a>
      <a id="btnDownloadCsv" href="/api/export/csv" class="btn btn-emerald" download>Download CSV</a>
    </div>
  `);

  $("#mClose").onclick = closeModal;
  $("#mCancel").onclick = closeModal;
  renderExportBody();
}

/* ==================== VIEW 3: HISTORY ==================== */
async function renderHistory(container) {
  state.sessions = await api.getSessions();

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Session History</h1>
        <p class="page-subtitle">Review, edit, or export your logged workouts</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-secondary" id="histExportBtn">⬇ Export Data</button>
        <button class="btn btn-emerald" id="histNewSession">+ New Session</button>
      </div>
    </div>

    ${
      state.sessions.length === 0
        ? `<div class="card empty-state"><h3>No sessions logged yet</h3></div>`
        : `
      <div style="display:flex;flex-direction:column;gap:12px">
        ${state.sessions
          .map(
            (s) => `
          <div class="card" style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:14px;align-items:center">
            <div style="min-width:220px;flex:1">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <strong style="font-size:15.5px">${esc(s.title || s.id)}</strong>
                <span class="badge badge-info">${esc(formatFriendlyDate(s.date))}</span>
                ${s.start_time || s.end_time ? `<span class="badge badge-indigo">🕒 ${esc(s.start_time || "--:--")} – ${esc(s.end_time || "--:--")}</span>` : ""}
                <span class="badge badge-none">${s.bodyweight_kg} kg BW · ${s.duration_min} min</span>
              </div>
              <div class="card-sub" style="margin-top:6px">
                ${s.exercise_names.length ? esc(s.exercise_names.join(" · ")) : "No exercises logged"}
              </div>
            </div>
            <div class="live-metrics" style="gap:16px">
              <div class="live-metric"><span>Eff. Sets</span><strong class="num">${s.effective_sets}</strong></div>
              <div class="live-metric"><span>Volume</span><strong class="num">${Math.round(s.volume_load_kg).toLocaleString()} kg</strong></div>
              <div class="live-metric"><span>Calories</span><strong class="num">${s.total_kcal} kcal</strong></div>
            </div>
            <div style="display:flex;gap:8px">
              <button class="btn btn-primary btn-sm" data-open-sess="${esc(s.id)}">Open / Edit</button>
              <button class="btn btn-danger btn-sm" data-del-sess="${esc(s.id)}">Delete</button>
            </div>
          </div>
        `
          )
          .join("")}
      </div>
    `
    }
  `;

  $("#histExportBtn", container).onclick = () => openExportModal();
  $("#histNewSession", container).onclick = () => openNewSessionModal();

  $$("[data-open-sess]", container).forEach((b) => {
    b.onclick = async () => {
      state.activeSession = await api.getSession(b.dataset.openSess);
      setView("train");
    };
  });

  $$("[data-del-sess]", container).forEach((b) => {
    b.onclick = async () => {
      if (!confirm("Delete this session and all its logged sets?")) return;
      await api.deleteSession(b.dataset.delSess);
      if (state.activeSession?.id === b.dataset.delSess) state.activeSession = null;
      toast("Session deleted");
      renderHistory(container);
    };
  });
}

/* ==================== VIEW 4: CATALOG ==================== */
async function renderCatalog(container) {
  state.exercises = await api.getExercises();
  const groups = ["All", "Legs", "Chest", "Back", "Shoulders", "Arms", "Core"];
  const q = state.catalogSearch.toLowerCase().trim();

  const filtered = state.exercises.filter((ex) => {
    if (state.catalogGroup !== "All" && !ex.muscles.some((m) => m.muscle_group === state.catalogGroup)) return false;
    if (!q) return true;
    const meta = getExerciseMeta(ex);
    return (
      meta.searchText.includes(q) ||
      ex.muscles.some((m) => m.isolated_muscle.toLowerCase().includes(q))
    );
  });

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Exercise Catalog (${state.exercises.length})</h1>
        <p class="page-subtitle">Biomechanical parameters &amp; fractional muscle volume factors</p>
      </div>
      <button class="btn btn-emerald" id="btnNewExercise">+ New Exercise</button>
    </div>

    <div class="card" style="margin-bottom:14px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between">
      <input type="search" id="catSearch" value="${esc(state.catalogSearch)}" placeholder="Search exercise or muscle..." style="min-width:240px;flex:1" />
      <div class="pill-group" id="catGroups">
        ${groups.map((g) => `<button class="pill ${state.catalogGroup === g ? "active" : ""}" data-grp="${g}">${g}</button>`).join("")}
      </div>
    </div>

    <div class="card">
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Exercise</th>
              <th>Type / Modality</th>
              <th>Muscles (Factor)</th>
              <th style="text-align:right">ROM (m)</th>
              <th style="text-align:right">k_BW</th>
              <th style="text-align:right">η</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map(
                (ex) => `
              <tr>
                <td>
                  <div style="display:flex;gap:10px;align-items:center">
                    <div class="ex-thumb-box sm" style="cursor:pointer" data-cat-preview="${esc(ex.id)}" title="Preview exercise">${renderExerciseSVG(ex, 34)}</div>
                    <div>
                      <strong>${esc(ex.name)}</strong>
                      <div style="font-size:11px;color:var(--text-muted)">${esc(getExerciseMeta(ex).cue)}</div>
                    </div>
                  </div>
                </td>
                <td>
                  <span class="badge ${ex.type === "Compound" ? "badge-info" : "badge-indigo"}">${esc(ex.type)}</span>
                  <span class="badge badge-none">${esc(ex.modality)}</span>
                </td>
                <td style="font-size:12px">
                  ${
                    ex.muscles
                      .map((m) => `<span class="badge ${m.role === "Primary" ? "badge-optimal" : "badge-none"}" style="margin:2px">${esc(m.isolated_muscle)} ${m.volume_factor}</span>`)
                      .join("") || `<span class="badge badge-low">Unmapped</span>`
                  }
                </td>
                <td class="num" style="text-align:right">${ex.displacement_m}</td>
                <td class="num" style="text-align:right">${ex.k_bodyweight}</td>
                <td class="num" style="text-align:right">${ex.efficiency_eta}</td>
                <td style="text-align:right"><button class="btn btn-ghost btn-xs" data-edit-ex="${esc(ex.id)}">Edit</button></td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;

  $("#btnNewExercise", container).onclick = () => openExerciseEditorModal(null, () => renderCatalog(container));
  $("#catSearch", container).oninput = (e) => {
    state.catalogSearch = e.target.value;
    renderCatalog(container);
  };
  $$("#catGroups .pill", container).forEach((b) => {
    b.onclick = () => {
      state.catalogGroup = b.dataset.grp;
      renderCatalog(container);
    };
  });
  $$("[data-edit-ex]", container).forEach((b) => {
    b.onclick = () => {
      const ex = state.exercises.find((x) => x.id === b.dataset.editEx);
      openExerciseEditorModal(ex, () => renderCatalog(container));
    };
  });
  $$("[data-cat-preview]", container).forEach((b) => {
    b.onclick = () => {
      const ex = state.exercises.find((x) => x.id === b.dataset.catPreview);
      if (ex) openExercisePreviewModal(ex, null);
    };
  });
}

function openExerciseEditorModal(existing, onSaved) {
  const ex = existing || {
    id: "",
    name: "",
    type: "Compound",
    modality: "Free Weight",
    displacement_m: 0.5,
    k_bodyweight: 0.0,
    efficiency_eta: 0.21,
    eccentric_factor: 1.3,
    muscles: [{ isolated_muscle: "Quads", role: "Primary", volume_factor: 1.0 }],
  };

  let muscleRows = ex.muscles.map((m) => ({ ...m }));

  const renderMuscleRows = () => {
    const box = $("#exMusclesBox");
    box.innerHTML = muscleRows
      .map(
        (m, idx) => `
      <div style="display:grid;grid-template-columns:1fr 110px 80px 34px;gap:8px;align-items:center;margin-bottom:8px">
        <select data-m-iso="${idx}">
          ${state.meta.muscles
            .map((opt) => `<option value="${esc(opt.isolated_muscle)}" ${opt.isolated_muscle === m.isolated_muscle ? "selected" : ""}>${esc(opt.isolated_muscle)} (${esc(opt.muscle_group)})</option>`)
            .join("")}
        </select>
        <select data-m-role="${idx}">
          <option value="Primary" ${m.role === "Primary" ? "selected" : ""}>Primary</option>
          <option value="Secondary" ${m.role === "Secondary" ? "selected" : ""}>Secondary</option>
        </select>
        <input type="number" step="0.1" min="0.1" max="1" data-m-vf="${idx}" value="${m.volume_factor}" />
        <button class="btn btn-danger btn-xs" data-m-del="${idx}">✕</button>
      </div>
    `
      )
      .join("");

    $$("[data-m-iso]", box).forEach((el) => (el.onchange = () => (muscleRows[el.dataset.mIso].isolated_muscle = el.value)));
    $$("[data-m-role]", box).forEach((el) => (el.onchange = () => (muscleRows[el.dataset.mRole].role = el.value)));
    $$("[data-m-vf]", box).forEach((el) => (el.onchange = () => (muscleRows[el.dataset.mVf].volume_factor = Number(el.value))));
    $$("[data-m-del]", box).forEach(
      (el) =>
        (el.onclick = () => {
          muscleRows.splice(Number(el.dataset.mDel), 1);
          renderMuscleRows();
        })
    );
  };

  openModal(`
    <div class="modal-header">
      <h3>${existing ? "Edit Exercise" : "New Exercise"}</h3>
      <button class="icon-btn" id="mClose">✕</button>
    </div>
    <div class="modal-body" style="display:grid;gap:12px">
      <div class="field"><label>Exercise Name</label><input type="text" id="exName" value="${esc(ex.name)}" placeholder="e.g. Bulgarian Split Squat" /></div>
      <div class="grid-2" style="margin-bottom:0">
        <div class="field">
          <label>Type</label>
          <select id="exType">
            <option value="Compound" ${ex.type === "Compound" ? "selected" : ""}>Compound</option>
            <option value="Isolation" ${ex.type === "Isolation" ? "selected" : ""}>Isolation</option>
          </select>
        </div>
        <div class="field">
          <label>Modality</label>
          <select id="exModality">
            ${["Free Weight", "Machine", "Cable", "Bodyweight"]
              .map((m) => `<option value="${m}" ${ex.modality === m ? "selected" : ""}>${m}</option>`)
              .join("")}
          </select>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">
        <div class="field"><label>ROM (m)</label><input type="number" step="0.05" id="exDisp" value="${ex.displacement_m}" /></div>
        <div class="field"><label>k_BW</label><input type="number" step="0.05" id="exKbw" value="${ex.k_bodyweight}" /></div>
        <div class="field"><label>Efficiency η</label><input type="number" step="0.01" id="exEta" value="${ex.efficiency_eta}" /></div>
        <div class="field"><label>Eccentric</label><input type="number" step="0.05" id="exEcc" value="${ex.eccentric_factor}" /></div>
      </div>
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <label style="font-size:12px;font-weight:700;color:var(--text-muted)">Target Muscles &amp; Volume Factor (0.1 – 1.0)</label>
          <button class="btn btn-secondary btn-xs" id="btnAddMuscleRow">+ Muscle</button>
        </div>
        <div id="exMusclesBox"></div>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-ghost" id="mCancel">Cancel</button>
      <button class="btn btn-emerald" id="mSaveEx">Save Exercise</button>
    </div>
  `);

  $("#mClose").onclick = closeModal;
  $("#mCancel").onclick = closeModal;
  $("#btnAddMuscleRow").onclick = () => {
    muscleRows.push({ isolated_muscle: "Glutes", role: "Secondary", volume_factor: 0.5 });
    renderMuscleRows();
  };
  $("#mSaveEx").onclick = async () => {
    const name = $("#exName").value.trim();
    if (!name) return toast("Please enter an exercise name");
    await api.saveExercise({
      id: existing ? existing.id : undefined,
      name,
      type: $("#exType").value,
      modality: $("#exModality").value,
      displacement_m: Number($("#exDisp").value),
      k_bodyweight: Number($("#exKbw").value),
      efficiency_eta: Number($("#exEta").value),
      eccentric_factor: Number($("#exEcc").value),
      muscles: muscleRows,
    });
    state.exercises = await api.getExercises();
    closeModal();
    toast("Exercise saved");
    if (onSaved) onSaved();
  };
  renderMuscleRows();
}

/* ==================== AUTH & BOOTSTRAP ==================== */
function showAuthScreen(show) {
  $("#authScreen").classList.toggle("hidden", !show);
  $(".app-shell").classList.toggle("hidden", show);
}

function updateAuthUI(auth) {
  const isCloud = auth.mode === "supabase" && auth.authenticated;
  $("#authUserBox").classList.toggle("hidden", !isCloud);
  $("#btnLogoutMobile").classList.toggle("hidden", !isCloud);
  if (isCloud && auth.user?.email) {
    $("#authUserEmail").textContent = auth.user.email;
  }
}

async function loadAppData() {
  const [meta, exercises, sessions] = await Promise.all([api.getMeta(), api.getExercises(), api.getSessions()]);
  state.meta = meta;
  state.exercises = exercises;
  state.sessions = sessions;
  renderCurrentView();
}

async function handleLogout() {
  await api.logout();
  state.activeSession = null;
  state.lastCache = {};
  updateAuthUI({ mode: "supabase", authenticated: false });
  showAuthScreen(true);
  toast("Signed out");
}

async function init() {
  applyTheme();
  $$(".theme-toggle-btn").forEach((btn) => (btn.onclick = toggleTheme));
  $$("[data-view]").forEach((btn) => (btn.onclick = () => setView(btn.dataset.view)));
  $("#mobileTimerPill").onclick = () => setView("train");
  $("#btnOpenExportSidebar")?.addEventListener("click", () => openExportModal());
  $("#btnLogoutDesktop").onclick = handleLogout;
  $("#btnLogoutMobile").onclick = handleLogout;

  setUnauthorizedHandler(() => {
    showAuthScreen(true);
  });

  $("#loginForm").onsubmit = async (e) => {
    e.preventDefault();
    const errEl = $("#loginError");
    const btn = $("#loginSubmitBtn");
    errEl.classList.add("hidden");
    btn.disabled = true;
    btn.textContent = "Signing in...";
    try {
      const email = $("#loginEmail").value.trim();
      const password = $("#loginPassword").value;
      const res = await api.login(email, password);
      $("#loginPassword").value = "";
      updateAuthUI({ mode: "supabase", authenticated: true, user: res.user });
      showAuthScreen(false);
      await loadAppData();
    } catch (err) {
      errEl.textContent = err.message || "Invalid credentials";
      errEl.classList.remove("hidden");
    } finally {
      btn.disabled = false;
      btn.textContent = "Sign In";
    }
  };

  const auth = await api.getAuthStatus();
  updateAuthUI(auth);
  if (auth.mode === "supabase" && !auth.authenticated) {
    showAuthScreen(true);
    return;
  }
  showAuthScreen(false);
  await loadAppData();
}

init();
