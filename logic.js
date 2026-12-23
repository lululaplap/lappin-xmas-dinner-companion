// Pure logic: times, shifts, warnings, oven/hob look-ahead, recipe Markdown.
// Nothing in here touches the DOM or storage.

export const MIN = 60000;
const pad = n => String(n).padStart(2, '0');

export const esc = s => String(s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const at = (day, hhmm) => new Date(`${day}T${hhmm}:00`).getTime(); // device-local time
export const hhmm = ts => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const dayOf = ts => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/** Countdown digits: 4:05, 1:04:05. */
export function clockLeft(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/** Words: 12 min, 1 h 20 min. Rounds up. */
export function words(ms) {
  const m = Math.max(0, Math.ceil(ms / MIN));
  const h = Math.floor(m / 60);
  return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}

/**
 * One day's steps with shifts applied, in start order:
 * [{ step, planned, start, end, offset, extended }]
 */
export function schedule(plan, day, shifts) {
  const items = plan.steps.filter(s => s.day === day).map(step => {
    const planned = at(day, step.time);
    let offset = 0, extended = 0;
    for (const sh of shifts) {
      if (sh.moved.includes(step.id)) offset += sh.by?.[step.id] ?? sh.minutes; // `by`: steps moved by different amounts
      if (sh.fromStepId === step.id && !sh.moved.includes(step.id)) extended += sh.minutes;
    }
    return { step, planned, offset, extended, start: planned + offset * MIN };
  });
  items.sort((a, b) => a.start - b.start); // stable, so equal times keep data order
  items.forEach((it, i) => {
    const next = items[i + 1];
    const slack = (it.offset + it.extended) * MIN;
    if (it.step.endTime) it.end = at(day, it.step.endTime) + slack;
    else if (next) it.end = next.start;
    else it.end = it.planned + 30 * MIN + slack;
  });
  return items;
}

/** Index of the last step that has started, or -1. */
export function currentIndex(items, now) {
  let i = items.length - 1;
  while (i >= 0 && items[i].start > now) i--;
  return i;
}

/**
 * Work out a "running late" shift without applying it.
 * The current step stays where it is (and lasts longer); later unticked steps move.
 * A delay before a fixed step (breakfast, before the pie window) stops at that
 * step, so it is absorbed by the gap instead of moving dinner.
 */
export function planShift(items, now, minutes, p) {
  if (!items.length || !minutes) return null;
  const cur = currentIndex(items, now);
  const ref = items[Math.max(cur, 0)];
  let later = items.slice(cur + 1);
  if (!ref.step.fixed) {
    const stop = later.findIndex(it => it.step.fixed);
    if (stop >= 0) later = later.slice(0, stop);
  }
  const moving = later.filter(it => !it.step.fixed && !p.ticks[it.step.id]);
  if (minutes < 0) {
    if (moving.length) return planPull(items, now, p, moving, -minutes);
    minutes = Math.max(minutes, -Math.ceil((ref.end - now) / MIN)); // never end before now
    if (minutes >= 0) return null;
  }
  const stretches = ref.step.endTime || ref === items[items.length - 1];
  if (!moving.length && !stretches) return null;
  return { fromStepId: ref.step.id, minutes, appliedAt: now, moved: moving.map(it => it.step.id) };
}

// ---- Getting ahead ---------------------------------------------------------
// A step's `ready` lists what it waits for: { step } must be finished, or
// { step, minutes, timer? } must have been going that long.

/**
 * When everything a step waits for will be ready. Infinity if something isn't finished.
 * With `starts` (new times being planned), order already guarantees that, so only waits count.
 */
export function readyAt(step, items, p, starts) {
  let t = 0;
  for (const r of step.ready || []) {
    const from = items.find(it => it.step.id === r.step), done = p.ticks[r.step];
    if (!from) continue;
    if (!r.minutes) { if (!done && !starts) t = Infinity; continue; }
    const timer = from.step.timers[r.timer], began = timer && p.started[`${r.step}:${r.timer}`];
    // Best evidence first: the real timer, then the scheduled start (or the tick, if ticked before that).
    if (began) t = Math.max(t, began + (timer.maxMinutes || timer.minutes) * MIN);
    else t = Math.max(t, Math.min(starts?.[r.step] ?? from.start, done || Infinity) + r.minutes * MIN);
  }
  return t;
}

/** Unticked later steps that are safe to start now. */
export const canStart = (items, now, p) => items.filter(({ step, start }) =>
  start > now && !p.ticks[step.id] && !step.fixed && !step.isBreak
  && (step.early || step.ready) && readyAt(step, items, p) <= now);

/**
 * Move steps earlier, in order, each by as much as it can: not before now, not on top
 * of the step before, and not before what it waits for is ready. Never moves one later.
 */
export function planPull(items, now, p, moving, most = Infinity) {
  const from = Math.floor(now / MIN) * MIN, starts = {}, by = {};
  const byPlan = [...items].sort((a, b) => a.planned - b.planned);
  let free = from;
  for (const it of moving) {
    const next = byPlan[byPlan.indexOf(it) + 1];
    const ready = Math.ceil(readyAt(it.step, items, p, starts) / MIN) * MIN;
    const start = Math.min(it.start, Math.max(free, ready, it.start - most * MIN));
    starts[it.step.id] = start;
    if (start < it.start) by[it.step.id] = Math.round((start - it.start) / MIN);
    free = start + (next ? next.planned - it.planned : 0);
  }
  const moved = Object.keys(by);
  if (!moved.length) return null;
  const ref = items[Math.max(0, currentIndex(items, now))];
  return { fromStepId: ref.step.id, minutes: Math.min(...Object.values(by)), appliedAt: now, moved, by };
}

const windowIn = (day, text) => {
  const m = /(\d\d:\d\d) to (\d\d:\d\d)/.exec(text || '');
  return m && [at(day, m[1]), at(day, m[2])];
};

/** Plain-English warnings about the shifted schedule. */
export function warnings(items, day, isDinnerDay, now, p) {
  const out = [];
  const moved = items.filter(it => it.offset || it.extended);
  if (!moved.length) return out;

  const miles = items.filter(it => it.step.milestone && it.offset);
  if (miles.length) {
    out.push(miles.map(it =>
      `${it.step.milestone.replace(/ served$/, '')} now ${hhmm(it.start)} (planned ${it.step.time}).`).join(' '));
  }
  if (isDinnerDay && miles.some(it => it.offset > 30)) out.push('Consider telling guests.');

  // Moving the schedule doesn't stop what is already in the oven.
  for (const it of moved) {
    const d = it.step.due, from = d && items.find(x => x.step.id === d.step);
    if (!d || p.ticks[it.step.id] || from.start > now) continue;
    const due = (p.started[`${d.step}:${d.timer}`] || from.start) + d.minutes * MIN;
    if (it.start > due) out.push(`${d.text} at ${hhmm(due)}.`);
  }

  const clashes = new Map();
  for (const f of items.filter(it => it.step.fixed)) {
    const win = windowIn(day, f.step.constraint);
    const kitchen = win && /kitchen/i.test(f.step.constraint);
    if (win && !kitchen && f.end > win[1] && f.end !== f.planned) {
      out.push(`“${f.step.title}” could now run to ${hhmm(f.end)}. ${f.step.constraint}.`);
    }
    const [from, to] = kitchen ? win : [f.start, f.end];
    for (const it of moved) {
      if (it.step.fixed || clashes.has(it.step.id)) continue;
      if (it.start < to && it.end > from) {
        clashes.set(it.step.id, `“${it.step.title}” now runs ${hhmm(it.start)} to ${hhmm(it.end)}, into a fixed time: ${f.step.constraint || f.step.title}.`);
      }
    }
  }
  out.push(...clashes.values());

  const last = items[items.length - 1];
  if (!isDinnerDay && last.end !== at(day, last.step.endTime || last.step.time)) {
    out.push(`Prep now finishes at ${hhmm(last.end)}.`);
  }
  return out;
}

export const ovenText = o => o.state === 'off' ? 'OFF'
  : [`${o.tempC}°C ${o.mode || ''}`.trim(), o.contents.join(', ') || 'empty'].join(' · ');
const ovenKey = o => o.state === 'off' ? 'off' : `${o.tempC}|${o.contents.join('|')}`;

export function nextOven(items, i) {
  const now = items[i].step.oven;
  const it = items.slice(i + 1).find(x => ovenKey(x.step.oven) !== ovenKey(now));
  if (!it) return null;
  const o = it.step.oven;
  const sameTemp = o.state === now.state && o.tempC === now.tempC;
  const heats = o.state === 'on' && (now.state === 'off' || o.tempC > now.tempC);
  return {
    at: it.start, heats,
    label: o.state === 'off' ? 'OFF' : sameTemp ? (o.contents.join(', ') || 'empty') : `${o.tempC}°C`,
  };
}

export function nextHob(items, i) {
  const now = items[i].step.rings;
  for (const it of items.slice(i + 1)) {
    const add = it.step.rings.filter(r => !now.includes(r));
    const off = now.filter(r => !it.step.rings.includes(r));
    if (add.length || off.length) {
      return { at: it.start, label: [...add.map(r => `+ ${r}`), ...off.map(r => `${r} off`)].join(', ') };
    }
  }
  return null;
}

// ---- Recipes -------------------------------------------------------------

const toNumber = s => {
  const m = /^(\d*)(½|¼|¾)?$/.exec(s);
  return m ? Number(m[1] || 0) + ({ '½': 0.5, '¼': 0.25, '¾': 0.75 }[m[2]] || 0) : Number(s);
};
const N = '(?:\\d+[½¼¾]?|[½¼¾])';
const HIGHLIGHT = new RegExp(`(${N})(?: to (${N}))? (seconds?|minutes?|hours?)|\\d+(?: to \\d+)?°C`, 'g');

/** Escape, then bold temperatures and turn durations into timer buttons. */
function inline(text) {
  return esc(text).replace(HIGHLIGHT, (all, a, b, unit) => {
    if (!unit) return `<strong>${all}</strong>`;
    const mins = toNumber(b || a) * (unit[0] === 's' ? 1 / 60 : unit[0] === 'h' ? 60 : 1);
    return `<button class="dur" data-act="recipe-timer" data-min="${mins}" aria-label="Start a timer: ${all}">${all}</button>`;
  });
}

/** Headings, "- " and "1. " lists, paragraphs, and the one table (cheese), drawn as cards. */
export function markdown(src) {
  const lines = src.split('\n');
  let html = '', list = '', head = null;
  const close = () => { if (list) html += `</${list}>`; list = ''; };
  lines.forEach((raw, i) => {
    const line = raw.trim();
    const m = /^(- |1\. |\d+\. )(.*)/.exec(line);
    if (m) {
      const tag = m[1] === '- ' ? 'ul' : 'ol';
      if (list !== tag) { close(); html += `<${tag}>`; list = tag; }
      html += `<li>${inline(m[2])}</li>`;
      return;
    }
    close();
    if (line[0] === '|') {
      const cells = line.split('|').slice(1, -1).map(c => c.trim());
      if (cells.every(c => /^:?-+:?$/.test(c))) return;
      if (!head) { head = cells; return; }
      html += `<div class="rowcard"><h3>${esc(cells[0])}</h3>` +
        cells.slice(1).map((c, k) => `<p><b>${esc(head[k + 1])}:</b> ${inline(c)}</p>`).join('') + '</div>';
      return;
    }
    head = null;
    if (!line) return;
    const h = /^#+ (.*)/.exec(line);
    // "Duxelles" / "Assembly": a short bare line directly above a list is a sub-heading.
    const bare = line.length < 30 && !/[.:]$/.test(line) && /^(- |1\. )/.test(lines[i + 1] || '');
    html += h || bare ? `<h3>${esc(h ? h[1] : line)}</h3>` : `<p>${inline(line)}</p>`;
  });
  close();
  return html;
}
