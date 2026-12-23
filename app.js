// The user interface: one render per change, and a light text update every second.
import * as S from './store.js';
import * as T from './timers.js';
import {
  MIN, esc, at, hhmm, dayOf, clockLeft, words, schedule, currentIndex, planShift, planPull, canStart, readyAt,
  warnings, ovenText, nextOven, nextHob, markdown,
} from './logic.js';

const $ = s => document.querySelector(s);
const P = S.progress, now = S.now;
let plan, recipes;

const ui = { tab: 'now', open: new Set(), search: '', shiftOpen: false, custom: { label: '', min: '' }, sheet: null };

const ICON = {
  now: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  timeline: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  timers: '<circle cx="12" cy="14" r="7.5"/><path d="M12 10v4M9.5 2.5h5M12 2.5v4"/>',
  lists: '<path d="M4 6.5l1.8 1.8L9 5M4 16.5l1.8 1.8L9 15M13 7h7M13 17h7"/>',
  recipes: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11"/>',
  oven: '<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M4 8.5h16M8 6h.01M12 6h.01M8 12.5h8v4.5H8z"/>',
  fixed: '<rect x="5.5" y="10.5" width="13" height="10" rx="2"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>',
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
  tick: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
};
const icon = (n, label = '') =>
  `<svg viewBox="0 0 24 24" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>${ICON[n]}</svg>`;

// ---- Schedule helpers ------------------------------------------------------

const isPlanDay = d => plan.days.some(x => x.date === d);
const items = day => schedule(plan, day, P().shifts);
const ticked = s => !!P().ticks[s.id];

/** Where we are: before / step / evening (done for today) / over, with the relevant lists. */
function situation() {
  const t = now();
  const [d1, d2] = plan.days.map(d => items(d.date));
  const inDay = (all, day) => {
    const i = currentIndex(all, t);
    return { phase: 'step', day, all, i, cur: all[i], next: all.slice(i + 1), end: all[i].end };
  };
  if (t < d1[0].start) return { phase: 'before', first: d1[0], day: plan.days[0].date };
  if (t < d1[d1.length - 1].end) return inDay(d1, plan.days[0].date);
  if (t < d2[0].start) return { phase: 'evening', first: d2[0], done: d1, day: plan.days[0].date };
  if (t < d2[d2.length - 1].end) return inDay(d2, plan.days[1].date);
  return { phase: 'over', done: d2, day: plan.days[1].date };
}

// ---- Shared pieces -----------------------------------------------------------

const timeHtml = it => {
  const a = it.step.approximate ? '~' : '';
  return it.offset
    ? `<s aria-label="planned ${it.step.time}">${a}${it.step.time}</s> <b>${a}${hhmm(it.start)}</b>`
    : `<b>${a}${it.step.time}</b>`;
};
// Live text, refreshed every second by paint().
const live = (kind, ts, extra = '') => `<span data-live="${kind}" data-ts="${ts}" ${extra}>${liveText(kind, ts)}</span>`;
function liveText(kind, ts) {
  const ms = ts - now();
  if (kind === 'left') return clockLeft(ms);
  if (ms <= 0) return 'now';
  return kind === 'in' ? `in ${words(ms)}` : words(ms);
}
const chips = ids => ids.length ? `<div class="chips">${ids.map(id =>
  `<button class="chip" data-act="recipe" data-id="${id}">${icon('recipes')}${esc(shortTitle(id))}</button>`).join('')}</div>` : '';
const SHORT = { breakfast: 'Breakfast', oysters: 'Oysters', 'trout-endive': 'Trout endive', 'fishfree-endive': 'Fish-free endive', devils: 'Devils on horseback', 'scallop-prep': 'Scallop prep', 'scallop-sauce': 'Scallop sauce', 'pea-puree': 'Pea purée', 'crispy-shallots': 'Crispy shallots', 'scallop-sear': 'Scallop searing', burrata: 'Burrata', wellington: 'Wellington', stock: 'Stock', jus: 'Jus', 'horseradish-cream': 'Horseradish cream', 'pommes-puree': 'Pommes purée', 'sprout-salad': 'Sprout salad', carrots: 'Carrots and parsnips', 'red-cabbage': 'Red cabbage', 'pecan-pie': 'Pecan pie', cheese: 'Cheese' };
const shortTitle = id => SHORT[id] || recipes[id]?.title || id;

const mins = m => (m < 5 && m % 1 ? `${m * 60} sec` : `${m} min`);
function timerButtons(step, pulse) {
  if (!step.timers.length) return '';
  return `<div class="timerbtns">${step.timers.map((t, i) => {
    const src = `${step.id}:${i}`;
    const active = P().timers.find(x => x.src === src);
    const was = P().started[src];
    const len = t.maxMinutes ? `${t.minutes} to ${t.maxMinutes} min` : mins(t.minutes);
    if (active) return `<button class="tbtn on" data-act="tab" data-tab="timers">${icon('timers')}<span>${esc(t.label)}</span><b>${active.pausedAt === null ? live('left', T.target(active)) : 'Paused'}</b></button>`;
    return `<button class="tbtn ${pulse && !was ? 'pulse' : ''}" data-act="start" data-src="${src}">${icon('timers')}<span>${esc(t.label)}</span><b>${was ? 'Again, ' : ''}${len}</b></button>`;
  }).join('')}</div>`;
}

/** Detail as one short paragraph per sentence: same words, easier to find your place. */
function detailHtml(it) {
  const { step } = it;
  const parts = step.detail.replace(/([.)]) (?=[A-ZÀ-Þ])/g, '$1\n').split('\n');
  let html = parts.map(p => `<p>${esc(p)}</p>`).join('');
  if (step.note) html += `<p class="note">${esc(step.note)}</p>`;
  if (step.constraint) html += `<p class="note">${icon('fixed')} ${esc(step.constraint)}</p>`;
  const ready = !ticked(step) && step.wait && step.ready ? readyAt(step, items(step.day), P()) : 0;
  if (Number.isFinite(ready) && ready > now()) html += `<p class="note warn">Not ready until about ${hhmm(ready)}. ${esc(step.wait)}.</p>`;
  if (it.offset && /\b\d{1,2}:\d\d\b/.test(step.detail)) {
    html += `<p class="note warn">Clock times in this text are the original plan. ${it.offset > 0 ? 'Add' : 'Take off'} ${Math.abs(it.offset)} min.</p>`;
  }
  return `<div class="detail">${html}</div>`;
}
const doneBtn = step => `<button class="btn done ${ticked(step) ? 'is' : ''}" data-act="tick" data-id="${step.id}" aria-pressed="${ticked(step)}">${icon('tick')}${ticked(step) ? 'Done (tap to undo)' : 'Done'}</button>`;
const probe = step => step.probeTargetC
  ? `<div class="probe"><span>Probe target</span><b>${step.probeTargetC.join(' to ')}°C</b></div>` : '';

/** A step row that expands. Used in Up next, Behind and the Timeline. */
function row(it, { key, right = '', cls = '', pulse = false }) {
  const { step } = it, id = `${key}:${step.id}`, open = ui.open.has(id);
  return `<div class="row ${cls} ${ticked(step) ? 'ticked' : ''}" id="row-${id.replace(':', '-')}">
    <div class="rowtop">
      <button class="rowmain" data-act="expand" data-id="${id}" aria-expanded="${open}">
        <span class="meta"><span class="time">${timeHtml(it)}</span>${right}${step.milestone ? `<span class="tag mile">${esc(step.milestone)}</span>` : ''}</span>
        <span class="title">${esc(step.title)}</span>
        ${key === 'tl' ? `<span class="icons">${[
    step.timers.length && icon('timers', 'Has timers'), step.oven.state === 'on' && `${icon('oven', 'Oven on')}<i>${step.oven.tempC}°</i>`,
    step.recipes.length && icon('recipes', 'Has recipes'), step.fixed && `${icon('fixed')}<i>Fixed</i>`].filter(Boolean).join('')}</span>` : ''}
      </button>
      <button class="check" data-act="tick" data-id="${step.id}" role="checkbox" aria-checked="${ticked(step)}" aria-label="Done: ${esc(step.title)}">${icon('tick')}</button>
    </div>
    ${open ? `<div class="rowbody">${probe(step)}${timerButtons(step, pulse)}${detailHtml(it)}${chips(step.recipes)}${doneBtn(step)}</div>` : ''}
  </div>`;
}

// ---- Now -----------------------------------------------------------------------

function soundBanner() {
  const s = S.settings();
  if (!s.sound) return `<button class="btn primary wide" data-act="sound">Enable sound for alarms</button>
    <p class="hint">Alarms only sound while this page is open.</p>`;
  return `<button class="btn wide" data-act="sound" id="rearm" ${T.soundReady() ? 'hidden' : ''}>Tap to switch alarm sound back on</button>`;
}
const openItems = () => plan.openItems.filter(o => !P().dismissed[`open:${o.id}`]).map(o => {
  const open = ui.open.has(`open:${o.id}`);
  if (!open) return `<button class="openline" data-act="expand" data-id="open:${o.id}" aria-expanded="false"><b>Open item:</b> ${esc(o.text)}</button>`;
  return `<div class="banner"><p>${esc(o.text)}</p><div class="btns">
    <button class="btn" data-act="expand" data-id="open:${o.id}" aria-expanded="true">Show less</button>
    <button class="btn" data-act="dismiss" data-id="open:${o.id}">Dismiss</button></div></div>`;
}).join('');

function warningBanner(day) {
  if (!isPlanDay(day)) return '';
  const list = warnings(items(day), day, day === plan.days[1].date, now(), P());
  const key = `warn:${list.join('|')}`;
  if (!list.length || P().dismissed[key]) return '';
  return `<div class="banner alert" role="status"><b>Schedule shifted</b>${list.map(w => `<p>${esc(w)}</p>`).join('')}
    <button class="btn" data-act="dismiss" data-id="${esc(key)}">OK</button></div>`;
}

function shiftControl() {
  const day = dayOf(now());
  if (!isPlanDay(day)) return '';
  const n = P().shifts.length;
  const last = P().shifts[n - 1];
  const sign = m => (m > 0 ? `+${m}` : `−${-m}`);
  if (!ui.shiftOpen) return `<button class="btn wide" data-act="shift-open">Running late?${last ? ` (last change ${sign(last.minutes)} min)` : ''}</button>`;
  return `<section class="card shift"><div class="cardhead"><h2>Running late?</h2><button class="btn" data-act="shift-open">Close</button></div>
    <p class="hint">Gives you longer on this step and moves the steps after it. Fixed and ticked steps stay put.</p>
    <div class="grid">${[5, 10, 15, 30].map(m => `<button class="btn primary" data-act="shift" data-min="${m}">+${m}</button>`).join('')}</div>
    <div class="grid two"><button class="btn" data-act="shift" data-min="-5">−5 min</button><button class="btn" data-act="shift-custom">Other amount</button>
    ${last ? `<button class="btn" data-act="shift-undo">Undo ${sign(last.minutes)}</button><button class="btn" data-act="shift-reset">Reset all shifts</button>` : ''}</div></section>`;
}

function ovenHob(sit) {
  const { all, i } = sit, step = all[i].step, no = nextOven(all, i), nh = nextHob(all, i);
  const rings = [0, 1, 2, 3].map(k => step.rings[k]);
  return `<section class="card kit" aria-label="Oven and hob">
    <div class="oven ${step.oven.state}">${icon('oven')}<div><h2>Oven</h2><p class="big">${esc(ovenText(step.oven))}</p>
      ${step.oven.note ? `<p class="note">${esc(step.oven.note)}</p>` : ''}
      <p class="nextup">${no ? `→ ${esc(no.label)} at ${hhmm(no.at)} (${live('in', no.at)})${no.heats ? '<br><span class="hint">Allow 10 to 15 min to preheat</span>' : ''}` : 'No more oven changes today'}</p></div></div>
    <h2>Hob</h2><div class="rings">${rings.map(r => `<div class="ring ${r ? 'used' : ''}">${r ? esc(r) : 'free'}</div>`).join('')}</div>
    ${step.rings.length > 4 ? `<p class="note warn">${step.rings.length} pans planned for 4 rings: ${esc(step.rings.join(', '))}</p>` : ''}
    <p class="nextup">${nh ? `→ ${esc(nh.label)} at ${hhmm(nh.at)} (${live('in', nh.at)})` : 'No more hob changes today'}</p></section>`;
}

const undone = list => list.filter(it => !ticked(it.step));
function behind(list, text) {
  const late = undone(list);
  if (!late.length) return '';
  const open = ui.open.has('behind');
  return `<div class="behind"><button class="btn wide" data-act="expand" data-id="behind" aria-expanded="${open}">${late.length} ${text(late.length)}</button>
    ${open ? late.map(it => row(it, { key: 'bh' })).join('') : ''}</div>`;
}
/** Current step ticked before its time is up: what can be started now, and what has to wait. */
function aheadCard(sit) {
  const { cur, all, day } = sit, t = now();
  const next = all.find(it => it.start > t && !ticked(it.step));
  if (!ticked(cur.step) || !next || next.start - t < 2 * MIN || P().dismissed[`ahead:${cur.step.id}`]) return '';
  const can = canStart(all, t, P()).slice(0, 3);
  const loose = undone(all.filter(it => it.start < cur.start)).length;
  const prepDay = day === plan.days[0].date;
  const pull = prepDay && pullPlan(all);
  const finish = pull && schedule(plan, day, [...P().shifts, pull]).at(-1).end;
  const waits = next.step.wait && !can.includes(next);
  return `<section class="card ahead-card"><h2>You're ${live('words', next.start)} ahead</h2>
    <p>Next is ${esc(next.step.title)} at ${hhmm(next.start)}.${waits ? ` It has to wait: ${esc(lower(next.step.wait))}.` : ''}</p>
    ${can.length ? `<h3>Safe to start now</h3>${can.map(it => row(it, { key: 'ah' }) + (typeof it.step.early === 'string' ? `<p class="hint">${esc(it.step.early)}.</p>` : '')).join('')}`
    : '<p class="hint">Nothing else is ready to start, so take a break.</p>'}
    ${loose ? '<p class="hint">Tick any earlier steps you have finished: they can unlock more.</p>' : ''}
    ${pull ? `<p class="hint">Moving steps up leaves anything still cooking, cooling or chilling until it's ready. Prep would finish at ${hhmm(finish)}.</p>` : prepDay ? '' : '<p class="hint">Service times stay the same.</p>'}
    <div class="btns">${pull ? `<button class="btn primary" data-act="pull">Move steps up</button>` : ''}<button class="btn" data-act="dismiss" data-id="ahead:${cur.step.id}">${pull ? 'Keep times' : 'OK'}</button></div></section>`;
}
/** A timer that matters was never started: offer it, counted from the step's start. */
function forgotten() {
  const day = dayOf(now()), t = now();
  if (!isPlanDay(day)) return '';
  return items(day).flatMap(it => it.step.timers.map((tm, i) => {
    const src = `${it.step.id}:${i}`, due = it.start + tm.minutes * MIN;
    if (!tm.critical || P().started[src] || P().dismissed[`late:${src}`] || t < it.start + 2 * MIN || t > due + 30 * MIN) return '';
    const more = due - t > MIN;
    return `<div class="banner alert"><b>Timer not started: ${esc(tm.label)}</b>
      <p>${more ? `Planned to be due at ${hhmm(due)}. If it went in later, start the full timer from its step.` : `This was due at ${hhmm(due)}. Check it now.`}</p>
      <div class="btns">${more ? `<button class="btn primary" data-act="start-late" data-src="${src}">Start, due ${hhmm(due)}</button>` : ''}<button class="btn" data-act="dismiss" data-id="late:${src}">Not needed</button></div></div>`;
  })).join('');
}
const lower = s => s[0].toLowerCase() + s.slice(1);
/** The 24th only. Null unless something moves by 5 minutes or more. */
function pullPlan(all) {
  const t = now(), p = P();
  const sh = planPull(all, t, p, all.filter(it => it.start > t && !it.step.fixed && !ticked(it.step)));
  return sh && sh.minutes <= -5 ? sh : null;
}

const prepCount = () => {
  const total = plan.prepList.reduce((n, g) => n + g.items.length, 0);
  const done = plan.prepList.reduce((n, g, i) => n + g.items.filter((_, k) => P().prep[`${i}:${k}`]).length, 0);
  return { total, done };
};

function viewNow() {
  const sit = situation(), today = dayOf(now());
  let html = soundBanner() + forgotten() + openItems() + warningBanner(today);

  if (sit.phase === 'before') {
    return html + `<section class="card hero"><h1>Prep starts in ${live('words', sit.first.start)}</h1></section>
      <h2 class="sec">First step</h2>${row(sit.first, { key: 'up' })}`;
  }
  if (sit.phase === 'evening') {
    const pc = prepCount(), done = sit.done.filter(it => ticked(it.step)).length;
    return html + `<section class="card hero"><h1>Done for today</h1>
      <p class="stat"><b>${done} of ${sit.done.length}</b> steps ticked</p><p class="stat"><b>${pc.done} of ${pc.total}</b> prep list items ticked</p>
      <p>${esc(sit.first.step.title)} starts ${live('in', sit.first.start)}.</p></section>
      ${behind(sit.done, n => `step${n > 1 ? 's' : ''} not ticked`)}
      ${today === sit.day ? shiftControl() : ''}${prepSection()}`;
  }
  if (sit.phase === 'over') {
    return html + `<section class="card hero"><h1>Enjoy it</h1><p>That was the last step. Merry Christmas!</p></section>
      ${behind(sit.done, n => `step${n > 1 ? 's' : ''} not ticked`)}`;
  }

  const { cur, next, all, end } = sit, step = cur.step;
  html += behind(all.filter(it => it.start <= cur.start && it !== cur && all.indexOf(it) < all.indexOf(cur)),
    n => `earlier step${n > 1 ? 's' : ''} not done`);
  // Breakfast ends at 11:00 but the next step is 12:30: show the gap as free time.
  html += aheadCard(sit);
  const free = now() >= end && next.length;
  html += `<section class="card current ${ticked(step) ? 'ticked' : ''}">
    <div class="meta"><span class="time">${timeHtml(cur)}</span>${step.milestone ? `<span class="tag mile">${esc(step.milestone)}</span>` : ''}${step.isBreak ? '<span class="tag">Break</span>' : ''}</div>
    <h1>${esc(step.title)}</h1>
    <p class="left">${free ? `<b>Free time</b> until ${hhmm(next[0].start)}` : `<b>${live('left', end)}</b> left in this step`}</p>
    <div class="bar" role="presentation"><i data-from="${cur.start}" data-to="${end}"></i></div>
    ${probe(step)}${timerButtons(step, !ticked(step))}${detailHtml(cur)}${chips(step.recipes)}${doneBtn(step)}</section>`;
  html += ovenHob(sit) + shiftControl();
  html += `<h2 class="sec">Up next</h2>${next.slice(0, 2).map(it => row(it, { key: 'up', right: live('in', it.start, 'class="in"') })).join('') || '<p class="hint">Nothing more today.</p>'}`;
  if (sit.day === plan.days[0].date && now() >= at(sit.day, '17:30')) html += prepSection();
  return html;
}

// ---- Other tabs ------------------------------------------------------------------

function viewTimeline() {
  const sit = situation();
  return warningBanner(dayOf(now())) + shiftControl() + plan.days.map(d => `<section class="day"><h2 class="dayhead">${esc(d.label)}</h2>
    ${items(d.date).map(it => row(it, {
    key: 'tl', cls: sit.cur?.step === it.step ? 'cur' : '', right: sit.cur?.step === it.step ? '<span class="tag now">Now</span>' : '',
  })).join('')}</section>`).join('');
}

function viewTimers() {
  return `<section class="card"><h2>New timer</h2>
    <label for="tlabel">Label</label><input id="tlabel" data-bind="label" placeholder="Timer" autocomplete="off" enterkeyhint="done" value="${esc(ui.custom.label)}">
    <h3>Start now</h3><div class="grid five">${[1, 5, 10, 15, 30].map(m => `<button class="btn primary" data-act="quick" data-min="${m}" aria-label="Start ${m} minutes">${m}</button>`).join('')}</div>
    <label for="tmin">Other minutes</label><div class="inline"><input id="tmin" data-bind="min" inputmode="decimal" autocomplete="off" value="${esc(ui.custom.min)}"><button class="btn primary" data-act="custom">Start</button></div></section>
    <h2 class="sec">Running</h2><div id="tlist"></div>
    <p class="hint">Alarms only sound while this page is open on screen. If you lock the phone or switch app, a missed alarm shows when you come back.</p>`;
}

const checkItem = (kind, key, text) => {
  const on = !!P()[kind][key];
  return `<button class="item ${on ? 'on' : ''}" role="checkbox" aria-checked="${on}" data-act="item" data-kind="${kind}" data-key="${key}"><span class="box">${icon('tick')}</span><span>${esc(text)}</span></button>`;
};
function prepSection() {
  const c = prepCount();
  return `<section class="lists"><h2 class="sec">Prep list <small>${c.done} of ${c.total}</small></h2><p class="hint">Check at the end of the 24th.</p>
    ${plan.prepList.map((g, i) => `<h3>${esc(g.group)}</h3>${g.items.map((t, k) => checkItem('prep', `${i}:${k}`, t)).join('')}`).join('')}</section>`;
}
function viewLists() {
  const done = plan.equipment.filter((_, i) => P().equip[i]).length;
  return `${prepSection()}<section class="lists"><h2 class="sec">Equipment <small>${done} of ${plan.equipment.length}</small></h2>
    ${plan.equipment.map((t, i) => checkItem('equip', i, t)).join('')}</section>`;
}

const plain = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function recipeList() {
  const q = plain(ui.search.trim());
  const hits = plan.recipes.filter(r => plain(`${r.title} ${r.markdown}`).includes(q));
  hits.sort((a, b) => plain(b.title).includes(q) - plain(a.title).includes(q)); // title matches first
  return hits.map(r => `<button class="rlink" data-act="recipe" data-id="${r.id}">${esc(r.title)}</button>`).join('')
    || `<p class="hint">No recipe mentions “${esc(ui.search)}”.</p>`;
}
const viewRecipes = () => `<label for="search">Search recipes and ingredients</label>
  <input id="search" type="search" data-bind="search" autocomplete="off" enterkeyhint="search" value="${esc(ui.search)}"><div id="rlist">${recipeList()}</div>`;

function settingsHtml() {
  const s = S.settings(), n = new Date(now());
  const pick = (key, opts) => `<div class="grid ${opts.length === 2 ? 'two' : 'three'}">${opts.map(([v, l]) =>
    `<button class="btn ${s[key] === v ? 'sel' : ''}" aria-pressed="${s[key] === v}" data-act="set" data-key="${key}" data-val='${JSON.stringify(v)}'>${l}</button>`).join('')}</div>`;
  const local = new Date(n - n.getTimezoneOffset() * MIN).toISOString().slice(0, 16);
  return `<h3>Theme</h3>${pick('theme', [['dark', 'Dark'], ['light', 'Light']])}
    <h3>Text size</h3>${pick('size', [['normal', 'Normal'], ['large', 'Large'], ['xl', 'Extra large']])}
    <h3>Keep the screen awake</h3>${pick('wake', [[true, 'On'], [false, 'Off']])}<p class="hint" id="wakestate">${esc(wakeText())}</p>
    <h3>Alarm sound</h3>${pick('sound', [[true, 'On'], [false, 'Off']])}
    <button class="btn wide" data-act="test-alarm">Test alarm</button>
    <p class="hint">Alarms only sound while this page is open on screen. Turn the volume up; on iPhone, take the phone off silent.</p>
    <h3>Time travel (for testing)</h3>
    <label for="simtime">Pretend the time is</label><input id="simtime" type="datetime-local" value="${local}">
    <div class="grid two"><button class="btn" data-act="sim-set">Go to this time</button><button class="btn" data-act="sim-end" ${S.isSim() ? '' : 'disabled'}>Back to real time</button>
    <button class="btn" data-act="sim-nudge" data-min="-15">−15 min</button><button class="btn" data-act="sim-nudge" data-min="15">+15 min</button></div>
    <p class="hint">The pretend clock keeps running and drives timers too. Ticks, timers and shifts made in pretend time are kept apart from your real ones.</p>
    <h3>Backup</h3><div class="grid two"><button class="btn" data-act="export">Export state</button><button class="btn" data-act="import">Import state</button></div>
    <label for="statebox">Saved state (paste here, then Import)</label><textarea id="statebox" rows="3" autocomplete="off" spellcheck="false"></textarea>
    <h3>Reset</h3><button class="btn danger wide" data-act="reset">Reset all ${S.isSim() ? 'pretend-time ' : ''}progress</button>`;
}

// ---- Rendering ----------------------------------------------------------------------

const VIEWS = { now: viewNow, timeline: viewTimeline, timers: viewTimers, lists: viewLists, recipes: viewRecipes };
const TABS = [['now', 'Now'], ['timeline', 'Timeline'], ['timers', 'Timers'], ['lists', 'Lists'], ['recipes', 'Recipes']];
let shownTab = null, lastKey = '';

/** Changes only when the schedule position does, so the page redraws then and not every second. */
function positionKey() {
  const s = situation();
  return [s.phase, s.cur?.step.id, s.all?.[s.i].step.id, s.phase === 'step' && now() >= s.end, dayOf(now()), now() >= at(plan.days[0].date, '17:30'), forgotten().length].join();
}

function render() {
  // These two hold text inputs, and their moving parts are drawn separately.
  if (!(shownTab === ui.tab && ['timers', 'recipes'].includes(ui.tab))) {
    const active = document.activeElement;
    const sel = $('#main').contains(active) && active.dataset?.act
      ? ['act', 'id', 'key', 'src', 'min'].filter(k => active.dataset[k]).map(k => `[data-${k}="${CSS.escape(active.dataset[k])}"]`).join('') : '';
    $('#main').innerHTML = VIEWS[ui.tab]();
    if (sel) $(`#main ${sel}`)?.focus({ preventScroll: true });
  }
  if (shownTab !== ui.tab) {
    $('#tabs').innerHTML = TABS.map(([id, l]) => `<button data-act="tab" data-tab="${id}" ${id === ui.tab ? 'aria-current="page"' : ''}>${icon(id)}<span>${l}</span></button>`).join('');
    shownTab = ui.tab;
    if (ui.tab === 'timeline') $('.row.cur')?.scrollIntoView({ block: 'center' }); else scrollTo(0, 0);
  }
  lastKey = positionKey();
  renderTimers();
  renderAlarm();
  document.documentElement.dataset.theme = S.settings().theme;
  document.documentElement.dataset.size = S.settings().size;
  paint();
}

function renderTimers() {
  const list = T.running();
  const html = list.map(t => {
    const paused = t.pausedAt !== null, end = T.target(t);
    const note = paused ? 'Paused' : t.checked ? `Must be done ${hhmm(t.maxAt)}` : t.maxAt ? `Check ${hhmm(t.endAt)}, latest ${hhmm(t.maxAt)}` : `Ends ${hhmm(end)}`;
    return `<div class="timer ${paused ? 'paused' : ''} ${t.checked ? 'checked' : ''}"><div class="tinfo"><div class="tlabel">${esc(t.label)}</div>
      <div class="tline"><span class="digits" ${paused ? '' : `data-live="left" data-ts="${end}"`}>${clockLeft(T.left(t))}</span><span class="tnote">${note}</span></div></div>
      <button data-act="t-add" data-id="${t.id}" aria-label="Add 1 minute to ${esc(t.label)}">+1</button>
      <button data-act="t-pause" data-id="${t.id}" aria-label="${paused ? 'Resume' : 'Pause'} ${esc(t.label)}">${paused ? '▶\uFE0E' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v12M15 6v12"/></svg>'}</button>
      <button data-act="t-del" data-id="${t.id}" aria-label="Dismiss ${esc(t.label)}">✕</button></div>`;
  }).join('');
  $('#tray').innerHTML = html && `${list.length > 2 ? `<div class="traycount">${list.length} timers, soonest first. Scroll for more.</div>` : ''}<div class="trayscroll">${html}</div>`;
  if ($('#tlist')) $('#tlist').innerHTML = html || '<p class="hint">No timers running.</p>';
}

let testAlert = null, alarmShown = 0, movedAt = 0;
function renderAlarm() {
  const el = $('#alarm'), a = testAlert || P().alerts[0];
  T.setAlarm(!!a);
  el.hidden = !a;
  $('#main').inert = $('#sheet').inert = $('#foot').inert = $('#top').inert = !!a;
  if (!a) { el.dataset.id = ''; return; }
  const more = testAlert ? 0 : P().alerts.length - 1;
  const head = a.missed ? `Missed: ended at ${hhmm(a.at)}` : { check: 'Check now', must: 'Must be done', done: 'Time’s up', test: 'Test alarm' }[a.kind];
  el.innerHTML = `<p class="ahead">${head}</p><h1 id="alarm-label">${esc(a.label)}</h1>
    ${a.missed && a.kind === 'check' ? '<p>Check now</p>' : ''}${a.kind === 'check' ? `<p>Must be done by ${hhmm(a.maxAt)}</p>` : ''}
    ${more ? `<p>${more} more alarm${more > 1 ? 's' : ''} waiting</p>` : ''}
    <button class="ok" data-act="ok">OK</button>
    ${a.kind === 'done' || a.kind === 'must' ? '<div class="grid two"><button class="btn" data-act="ok" data-min="1">1 more min</button><button class="btn" data-act="ok" data-min="5">5 more min</button></div>' : ''}`;
  if (el.dataset.id !== a.id) { el.dataset.id = a.id; alarmShown = Date.now(); el.querySelector('.ok').focus(); }
}

/** Every second: text only. */
function paint() {
  const t = now(), d = new Date(t);
  $('#clock').textContent = hhmm(t);
  const day = plan.days.find(x => x.date === dayOf(t));
  $('#daylabel').textContent = day ? day.label : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#simbadge').hidden = !S.isSim();
  $('#simbadge').textContent = 'SIMULATED TIME';
  document.querySelectorAll('[data-live]').forEach(el => {
    const s = liveText(el.dataset.live, Number(el.dataset.ts));
    if (el.textContent !== s) el.textContent = s;
  });
  document.querySelectorAll('.bar i').forEach(el => {
    const { from, to } = el.dataset;
    el.style.width = `${Math.min(100, Math.max(0, (t - from) / (to - from) * 100))}%`;
  });
  if ($('#rearm')) $('#rearm').hidden = T.soundReady();
  $('#mute').hidden = !P().timers.length || (S.settings().sound && T.soundReady());
}

function tick() {
  const fired = T.fireDue();
  if (fired || positionKey() !== lastKey) { movedAt = Date.now(); render(); } else paint();
  if (!lock && Date.now() - wakeTried > 30000) syncWake(); // battery saver can drop it while the page is open
}

let toastTimer, toastUndo;
function toast(text, undo) {
  toastUndo = undo;
  $('#toast').innerHTML = `<span>${esc(text)}</span>${undo ? '<button class="btn" data-act="toast-undo">Undo</button>' : ''}`;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, undo ? 8000 : 5000);
}

// ---- Sheet (recipes and settings). The phone's back button closes it. -------------------

function openSheet(kind, id) {
  const first = !ui.sheet;
  ui.sheet = { kind, id, from: document.activeElement };
  drawSheet();
  $('#sheet').hidden = false;
  document.body.classList.add('locked');
  $('#sheet').scrollTop = 0;
  $('#sheet-title').focus({ preventScroll: true });
  if (first) history.pushState({ sheet: true }, '');
}
function drawSheet() {
  const { kind, id } = ui.sheet, r = recipes[id];
  $('#sheet-title').textContent = kind === 'recipe' ? r.title : 'Settings';
  $('#sheet-body').className = kind;
  $('#sheet-body').innerHTML = kind === 'recipe'
    ? `<p class="hint">Tap an underlined time to start a timer.</p>${markdown(r.markdown)}` : settingsHtml();
}
function hideSheet() {
  const from = ui.sheet?.from;
  ui.sheet = null;
  $('#sheet').hidden = true;
  document.body.classList.remove('locked');
  if (from?.isConnected) from.focus({ preventScroll: true });
}
addEventListener('popstate', () => { if (ui.sheet) hideSheet(); if (!S.isSim()) S.stripNowParam(); });

// ---- Wake lock --------------------------------------------------------------------------

let lock = null, lockBusy = false, wakeTried = 0;
const wakeText = () => !S.settings().wake ? 'The screen may switch off.'
  : lock ? 'On: the screen will stay awake.'
    : 'wakeLock' in navigator ? 'Not active yet. It starts when you tap the page; low power mode can block it.' : 'This browser can’t keep the screen awake. Change auto-lock in your phone’s settings.';
async function syncWake() {
  wakeTried = Date.now();
  const want = S.settings().wake && document.visibilityState === 'visible';
  if (want && !lock && !lockBusy && 'wakeLock' in navigator) {
    lockBusy = true;
    try {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; paintWake(); });
    } catch { lock = null; }
    lockBusy = false;
    if (!S.settings().wake) lock?.release();
  } else if (!want && lock) await lock.release().catch(() => {});
  paintWake();
}
function paintWake() {
  const on = S.settings().wake;
  $('#wake').innerHTML = `${icon(on ? 'sun' : 'moon')}<span>${!on ? 'Can sleep' : lock ? 'Awake' : 'Not awake'}</span>`;
  $('#wake').classList.toggle('warn', on && !lock);
  $('#wake').setAttribute('aria-pressed', on);
  $('#wake').setAttribute('aria-label', `Keep the screen awake. ${wakeText()}`);
  if ($('#wakestate')) $('#wakestate').textContent = wakeText();
}

// ---- Actions ------------------------------------------------------------------------------

function applyShift(minutes) {
  const day = dayOf(now()), all = items(day);
  const sh = planShift(all, now(), minutes, P());
  if (!sh) { toast(minutes < 0 ? 'Nothing can move earlier yet: the next step is due, or still needs its time.' : 'No steps left to move.'); return; }
  if (minutes < 0) { // earlier service is a bigger decision than later prep
    const after = schedule(plan, day, [...P().shifts, sh]);
    const serve = after.filter(it => it.step.milestone && sh.moved.includes(it.step.id)).map(it => `${it.step.milestone} at ${hhmm(it.start)}`);
    if (serve.length && !confirm(`This moves service earlier: ${serve.join(', ')}. Move it?`)) return;
  }
  P().shifts.push(sh);
  S.save();
  const n = sh.moved.length, by = `${Math.abs(sh.minutes)} min ${sh.minutes > 0 ? 'later' : 'earlier'}`;
  const dinner = all.some(it => it.step.anchor && !sh.moved.includes(it.step.id));
  toast(`${n ? `${n} step${n > 1 ? 's' : ''} moved ${by}.` : `This step now ends ${by}.`}${dinner && now() < at(day, '12:30') ? ' Dinner times unchanged.' : ''}`);
}

const stepById = id => plan.steps.find(s => s.id === id);
function startCustom(minutes) {
  const label = ui.custom.label.trim() || `${minutes} min timer`;
  T.startTimer({ label, minutes });
  ui.custom = { label: '', min: '' };
  $('#tlabel').value = ''; $('#tmin').value = '';
  toast(`Started: ${label}`);
}

const ACTIONS = {
  tab(d) { ui.tab = d.tab; if (d.tab !== shownTab) ui.open.delete('behind'); },
  tick(d) {
    const p = P();
    if (p.ticks[d.id]) delete p.ticks[d.id]; else p.ticks[d.id] = now();
    S.save();
  },
  item(d) { const o = P()[d.kind]; if (o[d.key]) delete o[d.key]; else o[d.key] = 1; S.save(); },
  expand(d) { if (!ui.open.delete(d.id)) ui.open.add(d.id); },
  dismiss(d) { P().dismissed[d.id] = 1; S.save(); },
  start(d) {
    const [id, i] = d.src.split(':'), t = stepById(id).timers[i];
    const made = T.startTimer({ label: t.label, minutes: t.minutes, maxMinutes: t.maxMinutes, src: d.src });
    toast(`Started: ${t.label}`, () => { T.removeTimer(made.id); delete P().started[d.src]; S.save(); });
  },
  'start-late'(d) {
    const [id, i] = d.src.split(':'), tm = stepById(id).timers[i], it = items(stepById(id).day).find(x => x.step.id === id);
    T.startTimer({ label: tm.label, minutes: (it.start + tm.minutes * MIN - now()) / MIN, src: d.src, began: it.start });
    toast(`Started: ${tm.label}`);
  },
  quick(d) { startCustom(Number(d.min)); },
  custom() {
    const m = Number(ui.custom.min.replace(',', '.'));
    if (m > 0 && m <= 1440) startCustom(m); else toast('Enter the minutes as a number, such as 12 or 1.5.');
  },
  't-add'(d) { T.addMinutes(d.id, 1); },
  't-pause'(d) { T.togglePause(d.id); },
  't-del'(d) { const t = T.removeTimer(d.id); if (t) toast(`Dismissed: ${t.label}`, () => T.restoreTimer(t)); },
  'recipe-timer'(d) {
    const label = recipes[ui.sheet.id].title, m = Number(d.min);
    const made = T.startTimer({ label, minutes: m });
    toast(`Started: ${label}, ${m < 1 ? `${Math.round(m * 60)} sec` : `${m} min`}`, () => T.removeTimer(made.id));
  },
  ok(d) { if (testAlert) testAlert = null; else T.ackAlert(Number(d.min || 0)); },
  recipe(d) { openSheet('recipe', d.id); },
  settings() { if (!ui.sheet) openSheet('settings'); },
  'close-sheet'() { history.back(); },
  'shift-open'() { ui.shiftOpen = !ui.shiftOpen; },
  shift(d) { applyShift(Number(d.min)); },
  'shift-custom'() {
    const v = prompt('How many minutes late? Use a minus number to move steps earlier.');
    if (v === null) return;
    const m = Math.round(Number(v.replace('−', '-')));
    if (m && Math.abs(m) <= 600) applyShift(m); else toast('Enter a whole number of minutes, up to 600.');
  },
  'shift-undo'() { P().shifts.pop(); S.save(); toast('Last shift undone.'); },
  'shift-reset'() { if (confirm('Put every step back to its planned time?')) { P().shifts = []; S.save(); } },
  pull() {
    const sh = pullPlan(items(dayOf(now())));
    if (!sh) return;
    P().shifts.push(sh); S.save();
    toast(`${sh.moved.length} step${sh.moved.length > 1 ? 's' : ''} moved up.`, () => { P().shifts = P().shifts.filter(x => x !== sh); S.save(); });
  },
  'toast-undo'() { toastUndo?.(); toastUndo = null; $('#toast').hidden = true; },
  wake() { S.settings().wake = !S.settings().wake; S.save(); syncWake(); toast(S.settings().wake ? 'Keeping the screen awake.' : 'The screen may now switch off.'); },
  sound() { S.settings().sound = true; S.save(); T.unlockSound().then(render); },
  set(d) { S.settings()[d.key] = JSON.parse(d.val); S.save(); if (d.key === 'wake') syncWake(); if (d.key === 'sound') T.unlockSound(); redrawSettings(); },
  'test-alarm'() { S.settings().sound = true; S.save(); T.unlockSound(); testAlert = { id: 'test', kind: 'test', label: 'This is how a timer will sound' }; redrawSettings(); },
  'sim-set'() { const ts = new Date($('#simtime').value).getTime(); if (Number.isFinite(ts)) { S.setSim(ts); jumped(); } else toast('Pick a date and time first.'); },
  'sim-nudge'(d) { S.setSim(now() + d.min * MIN); jumped(); },
  'sim-end'() { S.endSim(); jumped(); },
  export() {
    const text = S.exportText();
    $('#statebox').value = text;
    (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => toast('State copied to the clipboard.'), () => { $('#statebox').select(); toast('Couldn’t copy automatically. Copy the text in the box.'); });
  },
  import() {
    const text = $('#statebox').value.trim();
    if (!text) { toast('Paste a saved state into the box first.'); return; }
    if (!confirm('Replace everything on this phone with the pasted state?')) return;
    try { S.importText(text); jumped(); toast('State imported.'); } catch { toast('That isn’t a saved state, so nothing changed.'); }
  },
  reset() {
    if (!confirm('Clear all ticks, lists, timers and shifts? This can’t be undone.')) return;
    S.resetProgress(); jumped(); toast('All progress cleared.');
  },
};
function redrawSettings() { const y = $('#sheet').scrollTop; if (ui.sheet?.kind === 'settings') drawSheet(); $('#sheet').scrollTop = y; paintWake(); }
function jumped() { T.fireDue(); redrawSettings(); }

/** Ignore taps aimed at something that has just changed, and accidental double taps. */
let lastTap = { key: '', at: 0 };
function strayTap(b) {
  const t = Date.now(), { act, id, key, kind, src } = b.dataset;
  if (act === 'ok') return t - alarmShown < 700;
  if (['tick', 'start', 'shift'].includes(act) && t - movedAt < 600) return true;
  if (!['tick', 'item', 'start', 'shift'].includes(act)) return false;
  const k = [act, id, kind, key, src].join();
  const again = k === lastTap.key && t - lastTap.at < 450;
  lastTap = { key: k, at: t };
  return again;
}
document.addEventListener('click', e => {
  // Any tap can re-arm sound and the wake lock after a reload.
  if (S.settings().sound && !T.soundReady()) T.unlockSound().then(paint);
  if (S.settings().wake && !lock) syncWake();
  const b = e.target.closest('[data-act]');
  if (!b || !ACTIONS[b.dataset.act] || strayTap(b)) return;
  const finishing = b.matches('.current .done');
  ACTIONS[b.dataset.act](b.dataset);
  render();
  if (finishing) $('.ahead-card')?.scrollIntoView({ block: 'start' }); // it appears above the button
  if (!S.storageOk) toast('This browser isn’t saving your progress. Leave private browsing, or free up space.');
});
document.addEventListener('input', e => {
  const k = e.target.dataset.bind;
  if (k === 'search') { ui.search = e.target.value; $('#rlist').innerHTML = recipeList(); } else if (k) ui.custom[k] = e.target.value;
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && ui.sheet && $('#alarm').hidden) history.back();
  if (e.key === 'Enter' && e.target.matches('input')) e.target.blur();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (S.settings().sound) T.unlockSound().then(paint);
  syncWake();
  tick();
});
addEventListener('storage', () => { S.reload(); render(); }); // another tab changed something

// ---- Start ----------------------------------------------------------------------------------

async function start() {
  try {
    const res = await fetch('plan-data.json');
    if (!res.ok) throw new Error(res.status);
    plan = await res.json();
  } catch {
    $('#main').innerHTML = '<div class="banner alert"><p>Couldn’t load the plan. Check the connection and reload.</p></div>';
    return;
  }
  recipes = Object.fromEntries(plan.recipes.map(r => [r.id, r]));
  if (history.state?.sheet) history.replaceState(null, ''); // reloaded with a sheet open
  new ResizeObserver(() => document.documentElement.style.setProperty('--foot', `${$('#foot').offsetHeight}px`)).observe($('#foot'));
  new ResizeObserver(() => document.documentElement.style.setProperty('--top', `${$('#top').offsetHeight}px`)).observe($('#top'));
  T.fireDue();
  render();
  syncWake();
  const beat = () => { tick(); setTimeout(beat, 1000 - (now() % 1000) + 5); };
  beat();
  navigator.storage?.persist?.().catch(() => {});
  if ('serviceWorker' in navigator) {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) toast('Updated. Reload when it suits you.'); });
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
start();
