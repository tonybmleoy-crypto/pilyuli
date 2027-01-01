// Pure schedule logic. Shared rules: times are local "HH:MM", days use 0 = Sunday.
export function localNow(tz, ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(ms).map(x => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`;
  return { date, minutes: +p.hour * 60 + +p.minute, dow: new Date(date + 'T00:00:00Z').getUTCDay() };
}
export const toMin = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);

export const isActive = (m, date, dow) =>
  !m.paused && (!m.start || date >= m.start) && (!m.end || date <= m.end) && m.days.includes(dow);

/** Dose and times valid on a date. A course may change them: `steps` is sorted by `from`, the medicine itself is the first stage. */
export const stageOn = (m, date) => (m.steps || []).reduce((a, s) => s.from <= date ? s : a, m);
export const FOOD = { before: 'до\u00a0еды', with: 'во\u00a0время\u00a0еды', after: 'после\u00a0еды' };

/** Every planned item of a day with its done flag. */
export function dayItems(state, date, dow) {
  const taken = state.log?.[date] || {};
  const out = [];
  for (const m of state.meds || []) {
    if (!isActive(m, date, dow)) continue;
    const { times, dose } = stageOn(m, date);
    for (const t of times) out.push({ kind: 'med', key: `${m.id}|${t}`, time: t, name: m.name, dose: dose || '', food: m.food || '', done: !!taken[`${m.id}|${t}`] });
  }
  const done = state.cat?.log?.[date] || {};
  if (!state.cat?.off) for (const t of state.cat?.times || []) out.push({ kind: 'cat', key: `cat|${t}`, time: t, done: !!done[t] });
  return out.sort((a, b) => a.time.localeCompare(b.time));
}

/** The open item closest to now: in the evening a missed morning dose must not hide the evening one. */
export const nearest = (list, minutes) => list.filter(i => !i.done)
  .reduce((a, b) => !a || Math.abs(toMin(b.time) - minutes) < Math.abs(toMin(a.time) - minutes) ? b : a, null);

const WINDOW = 5; // a late cron tick still delivers, an old dose does not
/** Notifications to send at this minute. `sent` is a Set of keys already delivered. */
export function dueNow(state, tz, ms, sent) {
  const out = [];
  const waves = state.repeat ? [0, 15] : [0];
  for (const wave of waves) {
    // Shift the clock back so that a repeat after midnight still belongs to its own day.
    const now = localNow(tz, ms - wave * 60000);
    const groups = new Map();
    for (const it of dayItems(state, now.date, now.dow)) {
      const late = now.minutes - toMin(it.time);
      if (it.done || late < 0 || late >= WINDOW) continue;
      if (it.kind === 'cat' ? state.cat?.remind === false : state.remind === false) continue;
      const key = `${now.date}|${it.kind}|${it.time}|${wave}`;
      if (sent.has(key)) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(it);
    }
    for (const [key, items] of groups) out.push({ key, ...message(items, wave), tag: key.replace(/\|\d+$/, '') });
  }
  return out;
}

function message(items, wave) {
  if (items[0].kind === 'cat') return {
    title: wave ? 'Люцик всё ещё ждёт' : 'Пора подышать с Люциком', body: `Ингаляция в ${items[0].time}`, url: './?tab=cat',
  };
  const list = items.map(i => [i.name, i.dose, FOOD[i.food]].filter(Boolean).join(', ')).join('; ');
  return { title: wave ? `Ещё не отмечено: ${items[0].time}` : `Пора принять: ${items[0].time}`, body: list, url: './?tab=meds' };
}

/** Compact data for the home screen widget. */
export function widgetData(state, tz, ms) {
  const now = localNow(tz, ms);
  const items = dayItems(state, now.date, now.dow);
  const meds = items.filter(i => i.kind === 'med'), cat = items.filter(i => i.kind === 'cat');
  const pick = list => { const n = nearest(list, now.minutes); return n ? { time: n.time, name: n.name, dose: n.dose, late: toMin(n.time) < now.minutes } : null; };
  return { date: now.date, meds: { done: meds.filter(i => i.done).length, total: meds.length, next: pick(meds) },
    cat: { done: cat.filter(i => i.done).length, total: cat.length, next: pick(cat), off: !!state.cat?.off } };
}
