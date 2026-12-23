// State in localStorage under one key, and the app clock (real or simulated).

const KEY = 'xmas-companion-v1';
const SIM_KEY = 'xmas-companion-sim-offset'; // sessionStorage: a rehearsal never outlives the tab

const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const arr = v => (Array.isArray(v) ? v : []);
const num = Number.isFinite;

function cleanProgress(p) {
  p = obj(p);
  return {
    ticks: obj(p.ticks), prep: obj(p.prep), equip: obj(p.equip),
    started: obj(p.started),       // timer buttons already used, "stepId:index"
    dismissed: obj(p.dismissed),   // open items and warnings
    shifts: arr(p.shifts).filter(s => s && typeof s.fromStepId === 'string' && num(s.minutes) && Array.isArray(s.moved))
      .map(s => ({ ...s, by: s.by && Object.values(obj(s.by)).every(num) ? s.by : undefined })),
    timers: arr(p.timers).filter(t => t && t.id && num(t.endAt) && (t.maxAt === null || num(t.maxAt)) && (t.pausedAt === null || num(t.pausedAt)))
      .map(t => ({ ...t, label: String(t.label) })),
    alerts: arr(p.alerts).filter(a => a && a.id && num(a.at)).map(a => ({ ...a, label: String(a.label) })),
  };
}

function clean(s) {
  s = obj(s);
  const o = obj(s.settings);
  return {
    v: 1,
    settings: {
      theme: o.theme === 'light' ? 'light' : 'dark',
      size: ['normal', 'large', 'xl'].includes(o.size) ? o.size : 'normal',
      wake: o.wake !== false, sound: o.sound === true,
    },
    live: cleanProgress(s.live),
    sim: cleanProgress(s.sim), // rehearsal progress, kept apart from the real thing
  };
}

function load() {
  try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return clean(null); }
}

export let state = load();
export const settings = () => state.settings;
export const progress = () => (isSim() ? state.sim : state.live);

export let storageOk = true;
export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); storageOk = true; } catch { storageOk = false; }
}
export const reload = () => { state = load(); };
export const resetProgress = () => { state[isSim() ? 'sim' : 'live'] = cleanProgress(null); save(); };
export const exportText = () => JSON.stringify(state);
export function importText(text) {
  const raw = JSON.parse(text);
  if (!raw || typeof raw !== 'object' || (!raw.live && !raw.settings)) throw new Error('Not a saved state');
  state = clean(raw);
  save();
}

// ---- Clock -----------------------------------------------------------------
// Simulated time runs forward from the chosen moment; timers use the same clock.

let simOffset = null;
export const isSim = () => simOffset !== null;
export const now = () => Date.now() + (simOffset || 0);

const keepSim = () => {
  try { isSim() ? sessionStorage.setItem(SIM_KEY, simOffset) : sessionStorage.removeItem(SIM_KEY); } catch { /* fine */ }
};
/** Jump to a time. The first jump into a rehearsal starts with a clean slate. */
export function setSim(ts, fresh = !isSim()) {
  simOffset = ts - Date.now();
  if (fresh) { state.sim = cleanProgress(null); save(); }
  keepSim();
}
export function stripNowParam() {
  if (new URLSearchParams(location.search).has('now')) history.replaceState(history.state, '', location.pathname);
}
export function endSim() { simOffset = null; keepSim(); stripNowParam(); }

(function initClock() {
  const param = new URLSearchParams(location.search).get('now');
  const reloaded = performance.getEntriesByType?.('navigation')[0]?.type === 'reload';
  let saved = null;
  try { saved = sessionStorage.getItem(SIM_KEY); } catch { /* fine */ }
  // On a reload keep the running simulated clock, so timers stay correct.
  if (reloaded && saved !== null && num(Number(saved))) { simOffset = Number(saved); return; }
  const ts = param ? new Date(param).getTime() : NaN;
  if (num(ts)) setSim(ts, true); else keepSim();
})();
