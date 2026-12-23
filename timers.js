// Timers (stored as end timestamps) and the alarm sound.
import { now, progress, save, settings } from './store.js';
import { MIN } from './logic.js';

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function startTimer({ label, minutes, maxMinutes = null, src = null, began = null }) {
  const t = now();
  const timer = {
    id: uid(), label, src, startedAt: t, endAt: t + minutes * MIN,
    maxAt: maxMinutes > minutes ? t + maxMinutes * MIN : null,
    checked: false, // the "check now" alert has fired
    pausedAt: null,
  };
  progress().timers.push(timer);
  if (src) progress().started[src] = began ?? t; // when the cooking really began
  save();
  return timer;
}

/** The moment this timer is counting down to. */
export const target = t => (t.checked ? t.maxAt : t.endAt);
export const left = t => target(t) - (t.pausedAt ?? now());
export const running = () => [...progress().timers].sort((a, b) => left(a) - left(b));

export function addMinutes(id, n) {
  const t = progress().timers.find(x => x.id === id);
  if (!t) return;
  if (!t.checked) t.endAt += n * MIN;
  if (t.maxAt !== null) t.maxAt += n * MIN;
  save();
}

export function togglePause(id) {
  const t = progress().timers.find(x => x.id === id);
  if (!t) return;
  if (t.pausedAt === null) t.pausedAt = now();
  else {
    const gap = now() - t.pausedAt;
    t.endAt += gap;
    if (t.maxAt !== null) t.maxAt += gap;
    t.pausedAt = null;
  }
  save();
}

export function removeTimer(id) {
  const p = progress();
  const t = p.timers.find(x => x.id === id);
  p.timers = p.timers.filter(x => x.id !== id);
  save();
  return t;
}
export const restoreTimer = t => { progress().timers.push(t); save(); };

/** Move timers that are due into the alert queue. Returns true if anything fired. */
export function fireDue() {
  const p = progress(), t0 = now();
  let fired = false;
  for (const t of [...p.timers]) {
    if (t.pausedAt !== null) continue;
    const final = t.maxAt ?? t.endAt;
    const isFinal = t0 >= final;
    if (!isFinal && (t.checked || t0 < t.endAt)) continue;
    const due = isFinal ? final : t.endAt;
    // A final alert replaces this timer's unanswered "check now".
    p.alerts = p.alerts.filter(a => a.timerId !== t.id);
    p.alerts.push({
      id: uid(), timerId: t.id, label: t.label, src: t.src, at: due,
      kind: isFinal ? (t.maxAt ? 'must' : 'done') : 'check',
      maxAt: isFinal ? null : t.maxAt,
      missed: t0 - due > 5000,
    });
    if (isFinal) p.timers = p.timers.filter(x => x.id !== t.id); else t.checked = true;
    fired = true;
  }
  if (fired) { p.alerts.sort((a, b) => a.at - b.at); save(); }
  return fired;
}

export function ackAlert(snoozeMinutes = 0) {
  const p = progress();
  const a = p.alerts.shift();
  save();
  if (a && snoozeMinutes) startTimer({ label: a.label, minutes: snoozeMinutes, src: a.src, began: a.src && p.started[a.src] });
}

// ---- Sound -------------------------------------------------------------------

let ctx = null, loop = null;

/** Must be called from a tap: browsers keep audio locked until then. */
export function unlockSound() {
  try {
    // iOS 17+: play even with the ring/silent switch on silent.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') return ctx.resume().catch(() => {});
  } catch { /* no audio: the overlay and vibration still work */ }
  return Promise.resolve();
}
export const soundReady = () => ctx?.state === 'running';

function beep() {
  navigator.vibrate?.([300, 100, 300]);
  if (!settings().sound || !ctx) return;
  if (ctx.state !== 'running') { ctx.resume().catch(() => {}); return; }
  [0, 0.18, 0.36].forEach((d, i) => {
    const osc = ctx.createOscillator(), gain = ctx.createGain(), t = ctx.currentTime + d;
    osc.type = 'square';
    osc.frequency.value = i % 2 ? 2100 : 2800;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.9, t + 0.01);
    gain.gain.setValueAtTime(0.9, t + 0.12);
    gain.gain.linearRampToValueAtTime(0.0001, t + 0.15);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t); osc.stop(t + 0.16);
  });
}
export function setAlarm(on) {
  if (on && !loop) { beep(); loop = setInterval(beep, 1000); }
  if (!on && loop) { clearInterval(loop); loop = null; navigator.vibrate?.(0); }
}
