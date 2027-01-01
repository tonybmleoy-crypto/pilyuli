import { WORDS } from './words.js';
import { API, VAPID_PUBLIC } from './config.js';
import { dayItems, nearest, toMin, stageOn, FOOD } from './schedule.js';

/* ---------- state ---------- */
const KEY = 'pilyuli-v1', ALL = [1, 2, 3, 4, 5, 6, 0], DN = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const FORMS = { capsule: 'Капсула', tablet: 'Таблетка', gel: 'Витамин', drops: 'Капли', powder: 'Порошок' };
const DOSE = { capsule: '1 капсула', tablet: '1 таблетка', gel: '1 штука', drops: '10 капель', powder: '1 пакетик' }; // placeholders
const fresh = () => ({ meds: [], log: {}, plan: {}, remind: true, repeat: true, cat: { times: ['09:00', '21:00'], log: {}, remind: true }, push: false, widget: false });
// A copy of the data as it was before the first launch of this version. The app only adds fields, this is insurance.
try { const raw = localStorage.getItem(KEY); if (raw && !localStorage.getItem(KEY + '-before-stages')) localStorage.setItem(KEY + '-before-stages', raw); } catch {}
let S; try { S = { ...fresh(), ...JSON.parse(localStorage.getItem(KEY)) }; } catch { S = fresh(); }
const params = new URLSearchParams(location.search);
let tab = params.get('tab') === 'cat' ? 'cat' : 'meds';
let picked = null; // day opened in the meds list, null = today
let month = null;  // first day of the month in the tracker

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ico = n => `<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;
const plural = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? b : c;
const uid = () => b64(crypto.getRandomValues(new Uint8Array(6)));
const b64 = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/* ---------- dates ---------- */
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = s => new Date(s + 'T12:00:00');
const shift = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
const today = () => iso(new Date());
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const hhmm = () => new Date().toTimeString().slice(0, 5);
const fmt = (s, o) => { const t = day(s).toLocaleDateString('ru-RU', o); return t[0].toUpperCase() + t.slice(1); };

/* ---------- planned items ----------
   Past days are frozen as they were planned, so editing a medicine never rewrites history. */
function freeze() {
  const t = today();
  for (let i = 1; i <= 40; i++) { const d = shift(t, -i); if (S.start && d >= S.start && !S.plan[d]) S.plan[d] = snapshot(d); }
  for (const box of [S.plan, S.log, S.cat.log]) for (const d of Object.keys(box)) if (d < shift(t, -400)) delete box[d];
}
const snapshot = d => dayItems(S, d, day(d).getDay()).map(({ done, ...i }) => ({ ...i, form: S.meds.find(m => i.key.startsWith(m.id + '|'))?.form }));
function items(d, kind) {
  if (S.start && d < S.start) return [];
  const list = (S.plan[d] || snapshot(d)).filter(i => i.kind === kind);
  return list.map(i => ({ ...i, done: kind === 'med' ? S.log[d]?.[i.key] : S.cat.log[d]?.[i.time] }));
}
const score = (d, kind) => { const l = items(d, kind), n = l.filter(i => i.done).length; return { n, of: l.length, full: l.length > 0 && n === l.length }; };
function streak() {
  let n = 0, d = today(); if (!score(d, 'cat').full) d = shift(d, -1);
  while (score(d, 'cat').full) { n++; d = shift(d, -1); } return n;
}

function save(change) {
  freeze(); S.start ||= today(); change?.();
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { toast('Не получилось сохранить: в телефоне кончилось место'); }
  render(); queueSync();
}

/** When a time is moved, today's mark moves with it to the closest free new time. */
function carry(box, prefix, before, after) {
  for (const t of before) {
    if (after.includes(t) || !box?.[prefix + t]) continue;
    const to = nearest(after.filter(a => !before.includes(a)).map(a => ({ time: a, done: box[prefix + a] })), toMin(t));
    if (to) { box[prefix + to.time] = box[prefix + t]; delete box[prefix + t]; }
  }
}

/* ---------- views ---------- */
const word = w => `<svg class="word" viewBox="0 -4 1000 340" role="presentation"><defs><linearGradient id="wg" x1="0" y1="0" x2="0" y2="1"><stop offset=".55" stop-color="#fff"/><stop offset="1" stop-color="#ffd3e2"/></linearGradient></defs><path fill="url(#wg)" d="${WORDS[w]}"/></svg>`;
const stars = '<img class="star s1" src="img/star.webp" alt=""><img class="star s2" src="img/star.webp" alt=""><img class="star s3" src="img/star.webp" alt="">';
const cap = s => s && s[0].toUpperCase() + s.slice(1);
const doseText = i => i.dose ? `${i.name}, ${i.dose}` : i.name;

function until(time) {
  const d = toMin(time) - nowMin();
  if (d < 0) return `Время было в ${time}`; if (d === 0) return 'Прямо сейчас';
  const h = Math.floor(d / 60), m = d % 60; return 'Через ' + [h && `${h} ч`, m && `${m} мин`].filter(Boolean).join(' ');
}
function topBar(text) {
  const on = S.push && permission() === 'granted';
  return `<div class="top">${text ? `<b>${text}</b>` : ''}<span>${fmt(today(), { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      <button class="round left" data-act="settings" aria-label="Настройки">${ico('settings')}</button>
      <button class="round" data-act="reminders" aria-label="Напоминания: ${on ? 'включены' : 'выключены'}">${ico('bell')}${on ? '<i></i>' : ''}</button></div>`;
}
function hero({ title, w, img, cls = '', alt, next, status, button }) {
  return `<section class="hero"><h1 class="sr">${title}</h1>
    ${topBar(next ? until(next.time) : 'Сегодня')}
    <div class="stage">${stars}<img class="who ${cls}" src="img/${img}.webp" alt="${alt}" width="900" height="900"></div>
    ${word(w)}<p class="status">${status}</p>${button || ''}</section>`;
}
const pushLabel = () => S.push && permission() === 'granted' ? 'Включены' : 'Выключены';
const installCard = () => standalone() ? '' : `<button class="install" data-act="install"><img src="icons/icon-192.png" alt=""><span><b>Поставить на экран «Домой»</b><span>Без этого пуши на iPhone не придут</span></span>${ico('next')}</button>`;

const check = (i, d, name, extra = '') => `<button class="check" data-act="check" data-kind="${i.kind}" data-day="${d}" data-key="${esc(i.key)}" data-time="${i.time}" aria-pressed="${!!i.done}" aria-label="${esc(name)}, ${i.time}${extra}">${ico('check')}</button>`;
function row(i, d) {
  const late = d === today() && !i.done && toMin(i.time) < nowMin();
  const how = i.kind === 'med' ? esc(cap([i.dose, FOOD[i.food]].filter(Boolean).join(', '))) : late ? '<span class="late">Ещё не отмечено</span>' : 'Ингаляция';
  const sub = i.done ? `Отмечено в ${i.done}` : how;
  const name = i.kind === 'cat' ? 'Подышать с Люциком' : esc(i.name);
  return `<li><div class="row ${i.done ? 'is-done' : ''}"><span class="time ${late ? 'late' : ''}">${i.time}</span>${i.kind === 'med' ? `<img src="img/form-${i.form || 'capsule'}.webp" alt="">` : ''}
    <span class="t"><b>${name}</b><span>${sub}</span></span>
    ${check(i, d, i.kind === 'cat' ? 'Подышать с Люциком' : i.name, late ? ', время прошло' : '')}</div></li>`;
}
function schedule(m) {
  const days = m.days.length === 7 ? 'каждый день' : ALL.filter(d => m.days.includes(d)).map(d => DN[d].toLowerCase()).join(', ');
  const end = m.end ? (m.end < today() ? ', курс закончен' : `, до\u00a0${dm(m.end)}`) : '';
  return m.paused ? 'На паузе' : `${stageOn(m, today()).times.join(', ')}, ${days}${end}`;
}
const dm = s => day(s).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }).replace(' ', '\u00a0');
/** One line about the next change of the dose, if there is one ahead. */
function ahead(m) {
  const s = m.steps?.find(x => x.from > today()); if (!s || m.paused) return '';
  const now = stageOn(m, today()), same = s.times.join() === now.times.join();
  return `<br><span>С ${dm(s.from)}: ${esc(s.dose)}${same ? '' : ` в ${s.times.join(', ')}`}</span>`;
}

/** What to take next, readable at a glance: once there are medicines, this replaces the big illustration. */
function nextDose(t, list, same, soon) {
  const shell = body => `<section class="hero brief"><h1 class="sr">Пилюли</h1>${topBar('')}${body}</section>`;
  if (!same.length) {
    const d = Array.from({ length: 31 }, (_, i) => shift(t, i + 1)).find(x => items(x, 'med').length), first = d && items(d, 'med'), at = first?.filter(i => i.time === first[0].time);
    return shell(`<div class="rest"><div><p class="big">${list.length ? 'На сегодня всё выпито' : 'Сегодня пить ничего не нужно'}</p>${d ? `<p class="how">${d === shift(t, 1) ? 'Завтра' : cap(dm(d))} в ${at[0].time}: ${esc(at.map(i => i.name).join(', '))}</p>` : ''}</div><img src="img/buddy.webp" alt=""></div>`);
  }
  const d = toMin(same[0].time) - nowMin(), h = Math.floor(Math.abs(d) / 60), m = Math.abs(d) % 60, gap = [h && `${h}\u00a0ч`, m && `${m}\u00a0мин`].filter(Boolean).join(' ');
  const i = same[0], more = same.length - 1, facts = i => `<p class="how"><span>${esc(i.dose || FORMS[i.form])}</span>${i.food ? `<span class="food-tag">${cap(FOOD[i.food])}</span>` : ''}</p>`;
  return shell(`<p class="when">${!d ? `Сейчас, в ${same[0].time}` : d > 0 ? `В ${same[0].time}, через ${gap}` : `В ${same[0].time}, ${gap} назад`}</p>
    <div class="doses"><img src="img/form-${i.form || 'capsule'}.webp" alt=""><div><p class="big">${esc(i.name)}</p>${facts(i)}</div></div>
    <div class="pair"><button class="act ${soon ? '' : 'early'}" data-act="take" data-time="${i.time}" data-key="${esc(i.key)}">${soon ? 'Выпила' : 'Отметить заранее'}</button>${more ? `<button class="act more" data-act="slot" data-time="${i.time}" aria-label="Ещё ${more} в ${i.time}, показать все">Ещё ${more}</button>` : ''}</div>`);
}

/* Everything for one time, in the order of taking. */
const ORDER = ['before', 'with', '', 'after']; // what goes before the meal is taken first
const byFood = (a, b) => ORDER.indexOf(a.food || '') - ORDER.indexOf(b.food || '');
let slot = null; // time shown in the sheet
function slotSheet(time) {
  const t = today(), all = items(t, 'med').filter(i => i.time === time).sort(byFood), left = all.filter(i => !i.done).length;
  const names = { before: 'До еды', with: 'Во время еды', '': 'Когда удобно', after: 'После еды' }, groups = ORDER.map(f => [f, all.filter(i => (i.food || '') === f)]).filter(g => g[1].length);
  const top = slot === time && sheet.open ? sheet.scrollTop : 0;
  open(`Приём в ${time}`, `<div class="body slot"><p class="sub">${left ? `Осталось ${left} из ${all.length}` : 'Всё выпито'}</p>
    ${groups.map(([f, l]) => `<div>${groups.length > 1 || f ? `<h3 class="group">${names[f]}</h3>` : ''}<ul class="rows">${l.map(i => `<li><div class="row ${i.done ? 'is-done' : ''}"><img src="img/form-${i.form || 'capsule'}.webp" alt=""><span class="t"><b>${esc(i.name)}</b><span>${i.done ? `Отмечено в ${i.done}` : esc(i.dose || FORMS[i.form])}</span></span>${check(i, t, i.name)}</div></li>`).join('')}</ul></div>`).join('')}
    <div class="foot">${left ? `<button class="primary" data-act="take" data-time="${time}">Выпила всё</button>` : '<button class="primary" data-act="close">Готово</button>'}</div></div>`);
  slot = time; sheet.scrollTop = top;
}

function medsView() {
  const t = today(), list = items(t, 'med'), left = list.filter(i => !i.done), next = nearest(left, nowMin());
  const same = next ? left.filter(i => i.time === next.time).sort(byFood) : [];
  const soon = next && toMin(next.time) - nowMin() <= 60;
  // The next dose lives in the summary only; the list holds the rest of the day, what needs attention first.
  const rest = left.filter(i => !same.includes(i)), now = nowMin(), done = list.length - left.length;
  const groups = [['Не отмечено', rest.filter(i => toMin(i.time) < now)], ['Позже', rest.filter(i => toMin(i.time) >= now)], ['Выпито', list.filter(i => i.done)]].filter(g => g[1].length);
  const past = Array.from({ length: 7 }, (_, i) => shift(t, i - 7)), old = picked && items(picked, 'med');
  return (S.meds.length ? nextDose(t, list, same, soon) : hero({ title: 'Пилюли', w: 'ПИЛЮЛИ', img: 'buddy', alt: 'Робот-капсула',
    status: 'Добавьте первое лекарство, и я напомню о нём вовремя', button: '<button class="act" data-act="edit">Добавить</button>' })) +
    installCard() +
    (groups.length ? `<section class="card" id="day"><div class="head"><h2>${same.length ? 'Ещё сегодня' : 'Сегодня'}</h2><p class="sub">Выпито ${done} из ${list.length}</p></div>
      ${groups.map(([name, l]) => `${done === list.length ? '' : `<h3 class="group ${name === 'Не отмечено' ? 'late' : ''}">${name}</h3>`}<ul class="rows">${l.map(i => row(i, t)).join('')}</ul>`).join('')}</section>` : '') +
    `<section class="card"><h2>Все лекарства</h2><p class="sub">${S.meds.length ? 'Нажмите, чтобы изменить' : 'Список пока пуст'}</p>
      ${S.meds.length ? `<ul class="rows">${S.meds.map(m => `<li><button class="row" data-act="edit" data-id="${m.id}"><img src="img/form-${m.form}.webp" alt=""><span class="t"><b>${esc(m.name)}</b><span>${[esc(cap([stageOn(m, today()).dose, FOOD[m.food]].filter(Boolean).join(', '))), schedule(m)].filter(Boolean).join('<br>')}</span>${ahead(m)}${m.note ? `<br><span>${esc(m.note)}</span>` : ''}</span>${ico('next')}</button></li>`).join('')}</ul>`
      : `<div class="empty"><img src="img/form-capsule.webp" alt="">Здесь будут названия, дозы и время приёма</div>`}</section>` +
    (S.start && past[6] >= S.start ? `<section class="card"><h2>Прошлые дни</h2><p class="sub">Нажмите на день, чтобы посмотреть или исправить отметки</p>
      <div class="week">${past.map(x => { const s = score(x, 'med'); return `<button data-act="day" data-day="${x}" aria-pressed="${x === picked}" class="${s.full ? 'full' : s.n ? 'part' : ''}" aria-label="${fmt(x, { weekday: 'long', day: 'numeric', month: 'long' })}, ${s.n} из ${s.of}">${DN[day(x).getDay()]}<b>${day(x).getDate()}</b><i></i></button>`; }).join('')}</div>
      ${old ? (old.length ? `<ul class="rows">${old.map(i => row(i, picked)).join('')}</ul>` : `<p class="sub">${cap(dm(picked))} приёмов не было</p>`) : ''}</section>` : '');
}

const extras = d => Object.entries(S.cat.log[d] || {}).filter(([k]) => k[0] === 'x');
function catView() {
  const t = today(), list = items(t, 'cat'), next = nearest(list, nowMin()), n = streak();
  const soon = next && toMin(next.time) - nowMin() <= 60;
  const status = next ? `Подышать с Люциком в ${next.time}` : list.length ? 'Люцик сегодня надышался' : 'Выберите время ингаляций';
  const button = soon ? `<button class="act" data-act="breathe">Подышать</button>` : !list.length ? `<button class="act" data-act="cat-settings">Выбрать время</button>` : '';
  month ||= t.slice(0, 7) + '-01';
  const first = day(month), len = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate(), pad = (first.getDay() + 6) % 7;
  const cells = Array.from({ length: len }, (_, i) => shift(month, i)).map(d => {
    const s = score(d, 'cat'), c = d > t ? 'future' : s.full ? 'full' : s.n ? 'part' : '';
    return `<span class="day ${c} ${d === t ? 'now' : ''}" role="img" aria-label="${fmt(d, { day: 'numeric', month: 'long' })}${d > t ? '' : `, ${s.n} из ${s.of}`}">${day(d).getDate()}${s.full && d <= t ? '<img src="img/star.webp" alt="">' : ''}</span>`;
  }).join('');
  const ex = extras(t);
  return hero({ title: 'Подышать с Люциком', w: 'ЛЮЦИК', img: next ? (soon ? 'lucik-mask' : 'lucik') : list.length ? 'lucik-sleep' : 'lucik', cls: 'cat', alt: 'Люцик', next, status, button }) +
    installCard() +
    `<section class="card" id="day"><div class="head"><h2>Сегодня</h2><button class="link" data-act="cat-settings">Расписание</button></div><p class="sub">${list.length ? `${list.filter(i => i.done).length} из ${list.length} ${plural(list.length, 'ингаляции', 'ингаляций', 'ингаляций')}` : 'Ингаляций нет'}</p>
      <ul class="rows">${list.map(i => row(i, t)).join('')}${ex.map(([k, v]) => `<li><div class="row is-done"><span class="time">${v}</span><span class="t"><b>Дополнительная ингаляция</b></span><button class="icon" data-act="drop-extra" data-key="${k}" aria-label="Убрать ингаляцию в ${v}">${ico('close')}</button></div></li>`).join('')}</ul></section>
    <section class="card" id="cal"><h2>Как дышит Люцик</h2><p class="sub">${n ? `${n} ${plural(n, 'день', 'дня', 'дней')} подряд без пропусков` : 'Звезда за день без пропусков'}</p>
      <div class="month"><button class="icon" data-act="month" data-n="-1" aria-label="Предыдущий месяц">${ico('prev')}</button><b>${fmt(month, { month: 'long', year: 'numeric' }).replace(' г.', '')}</b><button class="icon" data-act="month" data-n="1" aria-label="Следующий месяц" ${month.slice(0, 7) >= t.slice(0, 7) ? 'disabled' : ''}>${ico('next')}</button></div>
      <div class="cal">${ALL.map(d => `<small>${DN[d]}</small>`).join('')}${'<span></span>'.repeat(pad)}${cells}</div></section>`;
}
function render() {
  if (S.cat.off) tab = 'meds';
  $('.dock').classList.toggle('solo', !!S.cat.off);
  $('#app').innerHTML = tab === 'cat' ? catView() : medsView();
  document.querySelectorAll('.tabs button').forEach(b => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  const c = $('#dock-cta'); c.dataset.act = tab === 'cat' ? 'breathe' : 'edit';
  c.innerHTML = tab === 'cat' ? ico('air') + 'Подышать' : ico('plus') + (S.meds.length ? '<span class="sr">Добавить лекарство</span>' : 'Добавить');
  c.classList.toggle('quiet', tab !== 'cat' && S.meds.length > 0);
  const left = items(today(), 'med').concat(items(today(), 'cat')).filter(i => !i.done && toMin(i.time) <= nowMin()).length;
  if (standalone()) left ? navigator.setAppBadge?.(left).catch(() => {}) : navigator.clearAppBadge?.().catch(() => {});
}

/* ---------- sheets ---------- */
const sheet = $('#sheet');
function open(title, body) {
  slot = null;
  sheet.innerHTML = `<header><h2 id="sheet-title" tabindex="-1" autofocus>${title}</h2><button class="icon" data-act="close" aria-label="Закрыть">${ico('close')}</button></header>${body}`;
  if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0;
}
const timeBox = t => `<span class="timebox"><input type="time" name="time" value="${t}" required aria-label="Время"><button type="button" data-act="time-del" aria-label="Убрать время">${ico('close')}</button></span>`;
const timesField = (list, label, k = '') => `<fieldset><legend>${label}</legend><div class="times">${list.map(timeBox).join('')}<button type="button" class="ghost" data-act="time-add">${ico('plus')}Ещё время</button></div><p class="err" id="e-time${k}" role="alert"></p></fieldset>`;
const readTimes = f => [...new Set([...f.querySelectorAll('[name=time]')].map(i => i.value).filter(Boolean))].sort();

/* A course is a list of stages; the first one is stored in the medicine itself, the rest in `steps`. */
let phaseId = 0;
function phase(p, first, form) {
  const k = ++phaseId;
  return `<section class="phase" data-k="${k}"><div class="phase-head"><h3>Этап <span class="num"></span></h3>${first ? '' : `<button type="button" class="drop" data-act="phase-del">Убрать этап</button>`}</div>
    ${first ? '' : `<div class="field"><label for="f-from${k}">С какого дня</label><input class="in" type="date" id="f-from${k}" name="from" value="${p.from}" aria-describedby="e-from${k}"><p class="err" id="e-from${k}" role="alert"></p></div>`}
    <div class="field"><label for="f-dose${k}">Сколько за раз</label><input class="in" id="f-dose${k}" name="dose" maxlength="40" autocomplete="off" placeholder="${DOSE[form]}" value="${esc(p.dose)}" aria-describedby="e-dose${k}"><p class="err" id="e-dose${k}" role="alert"></p></div>
    ${timesField(p.times, 'Когда', k)}</section>`;
}
const phases = () => [...sheet.querySelectorAll('.phase')];
const numberPhases = () => phases().forEach((p, i, all) => { p.querySelector('.num').textContent = i + 1; p.querySelector('.phase-head').hidden = all.length < 2; });
function monthLater(s) { const a = day(s), b = new Date(a.getFullYear(), a.getMonth() + 1, 1, 12), last = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate(); b.setDate(Math.min(a.getDate(), last)); return iso(b); }

function editSheet(id) {
  const m = S.meds.find(x => x.id === id) || { form: 'capsule', times: ['09:00'], days: ALL };
  open(id ? 'Изменить' : 'Новое лекарство', `<form class="body" id="med" data-id="${id || ''}" novalidate>
    <div class="field"><label for="f-name">Название</label><input class="in" id="f-name" name="name" maxlength="80" autocomplete="off" placeholder="Например, магний" value="${esc(m.name)}" aria-describedby="e-name"><p class="err" id="e-name" role="alert"></p></div>
    <fieldset><legend>Вид</legend><div class="forms">${Object.entries(FORMS).map(([k, v]) => `<label><input type="radio" name="form" value="${k}" ${m.form === k ? 'checked' : ''}><span><img src="img/form-${k}.webp" alt="">${v}</span></label>`).join('')}</div></fieldset>
    <fieldset><legend>Как принимать</legend><div class="food">${Object.entries({ '': 'Не важно', before: 'До еды', with: 'Во время', after: 'После еды' }).map(([k, v]) => `<label><input type="radio" name="food" value="${k}" ${(m.food || '') === k ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div></fieldset>
    <div class="two"><div class="field"><label for="f-start">Начало</label><input class="in" type="date" id="f-start" name="start" value="${m.start || today()}"></div>
    <div class="field"><label for="f-end">Конец курса</label><input class="in" type="date" id="f-end" name="end" value="${m.end || ''}" aria-describedby="e-end"></div><p class="err" id="e-end" role="alert"></p></div>
    ${phase(m, true, m.form)}${(m.steps || []).map(s => phase(s, false, m.form)).join('')}
    <div class="add-phase"><button type="button" class="ghost" data-act="phase-add">${ico('plus')}Добавить этап курса</button><p>Если потом изменится доза или время</p></div>
    <fieldset><legend>По каким дням</legend><div class="days">${ALL.map(d => `<label><input type="checkbox" name="day" value="${d}" ${m.days.includes(d) ? 'checked' : ''}><span>${DN[d]}</span></label>`).join('')}</div><p class="err" id="e-day" role="alert"></p></fieldset>
    <div class="field"><label for="f-note">Заметка</label><input class="in" id="f-note" name="note" maxlength="140" autocomplete="off" placeholder="Запить водой" value="${esc(m.note)}"></div>
    ${id ? `<label class="switch"><span>Пауза<small>Не показывать и не напоминать</small></span><input type="checkbox" name="paused" ${m.paused ? 'checked' : ''}></label>` : ''}
    <div><button class="primary">${id ? 'Сохранить' : 'Добавить'}</button>${id ? `<button type="button" class="danger" data-act="delete" data-id="${id}">Удалить лекарство</button>` : ''}</div></form>`);
  numberPhases();
}
function submitMed(f) {
  const d = new FormData(f), days = d.getAll('day').map(Number), name = d.get('name').trim();
  const bad = (sel, msg) => { $(sel).textContent = msg; return !!msg; };
  const start = d.get('start') || today(), end = d.get('end') || '';
  const list = phases().map(p => ({ k: p.dataset.k, from: p.querySelector('[name=from]')?.value, dose: p.querySelector('[name=dose]').value.trim(), times: readTimes(p) }));
  const e = [[bad('#e-name', name ? '' : 'Напишите название'), '#f-name'], [bad('#e-end', end && end < start ? 'Конец курса раньше начала' : ''), '#f-end']];
  list.forEach((p, i) => {
    if (i) e.push([bad(`#e-from${p.k}`, !p.from ? 'Выберите, с какого дня начинается этап' : p.from <= (i > 1 ? list[i - 1].from : start) ? 'Этап должен начаться позже предыдущего' : end && p.from > end ? 'Этап начинается после конца курса' : ''), `#f-from${p.k}`]);
    e.push([bad(`#e-dose${p.k}`, list.length > 1 && !p.dose ? 'Напишите, сколько принимать на этом этапе' : ''), `#f-dose${p.k}`]);
    e.push([bad(`#e-time${p.k}`, p.times.length ? '' : 'Добавьте хотя бы одно время'), `.phase[data-k="${p.k}"] [data-act=time-add]`]);
  });
  e.push([bad('#e-day', days.length ? '' : 'Выберите хотя бы один день'), '[name=day]']);
  const [{ dose, times }, ...rest] = list, steps = rest.map(({ k, ...s }) => s);
  $('#f-name').setAttribute('aria-invalid', !name);
  const first = e.find(x => x[0]); if (first) return sheet.querySelector(first[1]).focus();
  const id = f.dataset.id || uid();
  const m = { id, name, form: d.get('form'), food: d.get('food') || '', dose, times, steps, days, start, end, note: d.get('note').trim(), paused: !!d.get('paused') };
  save(() => { const i = S.meds.findIndex(x => x.id === id); if (i < 0) return S.meds.push(m); carry(S.log[today()], id + '|', stageOn(S.meds[i], today()).times, stageOn(m, today()).times); S.meds[i] = { ...S.meds[i], ...m }; });
  sheet.close(); toast(f.dataset.id ? 'Сохранено' : `${name}: добавлено`);
  navigator.storage?.persist?.();
}

function catSheet() {
  open('Расписание Люцика', `<form class="body" id="cat-form" novalidate>${timesField(S.cat.times, 'Когда дышать')}
    <p class="note">Поставьте время, которое назначил ветеринар.</p><button class="primary">Сохранить</button></form>`);
}

/* ---------- push, widget, install ---------- */
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const permission = () => 'Notification' in window ? Notification.permission : 'unsupported';
const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function installSheet() {
  open('На экран «Домой»', `<div class="body"><ol class="steps"><li><span>Откройте эту страницу в Safari.</span></li><li><span>Нажмите «Поделиться». Если кнопки не видно, она внутри меню рядом с адресом.</span></li><li><span>Нажмите «Показать больше», затем «Добавить на экран “Домой”» и «Добавить».</span></li><li><span>Откройте приложение с новой иконки и включите напоминания.</span></li></ol>
    <p class="note">Добавляйте лекарства уже там: у Safari и у приложения на экране «Домой» отдельные списки.</p></div>`);
}
function settingsSheet() {
  open('Настройки', `<div class="body"><ul class="rows"><li><button class="row" data-act="widget"><span class="ic">${ico('widget')}</span><span class="t"><b>Виджет</b><span>На главный экран</span></span>${ico('next')}</button></li>
    <li><label class="row"><span class="ic">${ico('cat')}</span><span class="t"><b>Раздел с Люциком</b><span>Если выключить, расписание и отметки сохранятся</span></span><span class="switch"><input type="checkbox" data-set="lucik" ${S.cat.off ? '' : 'checked'}></span></label></li></ul></div>`);
}
function remindersSheet() {
  const on = S.push && permission() === 'granted';
  let main;
  if (!API) main = `<p class="note">Сервер пушей ещё не подключён. Список, отметки и трекер уже работают.</p>`;
  else if (!canPush()) main = `<p class="note">${standalone() ? 'Этот телефон не поддерживает пуши для веб-приложений. Нужна iOS 16.4 или новее.' : 'На iPhone пуши работают только из приложения на экране «Домой».'}</p>${standalone() ? '' : '<button class="primary" data-act="install">Как поставить</button>'}`;
  else if (permission() === 'denied') main = `<p class="note">Уведомления запрещены. Откройте «Настройки», «Уведомления», «Пилюли» и разрешите их.</p>`;
  else main = on ? '' : `<p>Приложение пришлёт пуш, даже когда оно закрыто. Для этого расписание, названия лекарств и отметки за последние дни хранятся на сервере.</p><button class="primary" data-act="push-on">Включить пуши</button>`;
  open('Напоминания', `<div class="body">${main}${on ? `<div>
    <label class="switch"><span>Лекарства</span><input type="checkbox" data-set="remind" ${S.remind ? 'checked' : ''}></label>
    ${S.cat.off ? '' : `<label class="switch"><span>Ингаляции Люцика</span><input type="checkbox" data-set="cat" ${S.cat.remind ? 'checked' : ''}></label>`}
    <label class="switch"><span>Напомнить ещё раз<small>Через 15 минут, если не отмечено</small></span><input type="checkbox" data-set="repeat" ${S.repeat ? 'checked' : ''}></label></div>
    <button class="primary" data-act="push-test">Прислать пробный пуш</button><button class="danger" data-act="push-off">Выключить пуши</button>` : ''}</div>`);
}
const secret = k => { let t = localStorage.getItem(k); if (!t) localStorage.setItem(k, t = b64(crypto.getRandomValues(new Uint8Array(32)))); return t; };
async function api(method, path, body) {
  const r = await fetch(API + path, { method, headers: { Authorization: 'Bearer ' + secret('pilyuli-token'), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(r.status); return r.json();
}
const limit = (job, ms) => Promise.race([job, new Promise((_, no) => setTimeout(no, ms, new Error('timeout')))]);
async function subscription(create) {
  if (!canPush()) return null;
  const reg = await limit(navigator.serviceWorker.ready, 10000); const s = await reg.pushManager.getSubscription();
  if (s || !create) return s;
  const key = Uint8Array.from(atob(VAPID_PUBLIC.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  return limit(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }), 20000);
}
async function sync() {
  if (!API || !(S.push || S.widget)) return;
  const t = today(), keep = o => Object.fromEntries([shift(t, -1), t].filter(d => o[d]).map(d => [d, o[d]]));
  const sub = S.push && permission() === 'granted' ? await subscription(true) : null;
  await api('PUT', '/state', { tz: Intl.DateTimeFormat().resolvedOptions().timeZone, widgetToken: secret('pilyuli-widget'), sub: sub?.toJSON() || null,
    state: { meds: S.meds.map(({ note, form, ...m }) => m), log: keep(S.log), remind: S.remind, repeat: S.repeat, cat: { times: S.cat.times, remind: S.cat.remind, off: !!S.cat.off, log: keep(S.cat.log) } } });
  localStorage.removeItem('pilyuli-dirty');
}
let syncTimer;
function queueSync() {
  if (!API || !(S.push || S.widget)) return;
  localStorage.setItem('pilyuli-dirty', '1'); clearTimeout(syncTimer);
  syncTimer = setTimeout(() => sync().catch(() => toast('Нет связи с сервером. Отправлю изменения позже')), 400);
}
async function busy(btn, job, fail) {
  btn.disabled = true; try { await job(); } catch (e) { console.error(e); toast(fail); } finally { btn.disabled = false; }
}

let widgetCode = '';
async function widgetSheet() {
  if (!API) return open('Виджет', `<div class="body"><p class="note">Виджет заработает, когда будет подключён сервер: оттуда он берёт расписание.</p></div>`);
  open('Виджет', `<div class="body"><p>iPhone не разрешает веб-приложениям ставить виджеты, поэтому поможет бесплатное приложение Scriptable из App Store.</p>
    <ol class="steps"><li><span>Установите Scriptable.</span></li><li><span>Нажмите кнопку ниже, чтобы скопировать код.</span></li><li><span>В Scriptable нажмите «+», вставьте код и назовите скрипт «Пилюли».</span></li><li><span>На главном экране добавьте виджет Scriptable, удерживайте его, выберите «Изменить виджет» и скрипт «Пилюли».</span></li></ol>
    <button class="primary" data-act="widget-copy" disabled>Скопировать код</button><p class="note">В коде личный ключ к расписанию, не пересылайте его. iPhone сам решает, когда обновить виджет, обычно раз в 15–30 минут.</p></div>`);
  try { widgetCode = (await (await fetch('widget.js')).text()).replace('__API__', API).replace('__TOKEN__', secret('pilyuli-widget')).replaceAll('__APP__', new URL('./', location.href).href);
    const b = sheet.querySelector('[data-act=widget-copy]'); if (b) b.disabled = false; } catch { toast('Нет связи. Откройте виджет ещё раз, когда появится интернет'); }
}

/* ---------- inhalation ---------- */
let lastBreath = 0;
/** One tap marks it: both hands are busy holding the cat, so there is no timer. */
function breathe() {
  if (Date.now() - lastBreath < 1500) return; // a double tap must not close the next slot too
  lastBreath = Date.now();
  const t = today(), near = nearest(items(t, 'cat').filter(i => toMin(i.time) - nowMin() <= 60), nowMin());
  // It closes the nearest planned slot that is due or missed; with none left it counts as an extra one.
  const key = near ? near.time : 'x' + Date.now();
  save(() => (S.cat.log[t] ||= {})[key] = hhmm());
  toast('Люцик подышал', () => save(() => delete S.cat.log[t][key]));
}

/* ---------- toast ---------- */
let toastTimer, undo;
function toast(text, back) {
  const t = $('#toast'); undo = back; t.innerHTML = `<span>${esc(text)}</span>${back ? '<button data-act="undo">Отменить</button>' : ''}`;
  try { t.hidePopover(); } catch {} t.showPopover?.(); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidePopover?.(), back ? 6000 : 3000);
}

/* ---------- events ---------- */
const acts = {
  tab: b => { tab = b.dataset.tab; picked = month = null; render(); $('#scroll').scrollTop = 0; },
  day: b => { picked = picked === b.dataset.day ? null : b.dataset.day; render(); $(`[data-act=day][data-day="${b.dataset.day}"]`)?.focus({ preventScroll: true }); },
  check: b => { const { kind, day: d, key, time } = b.dataset;
    save(() => { const box = kind === 'med' ? S.log : S.cat.log, k = kind === 'med' ? key : time; box[d] ||= {}; box[d][k] ? delete box[d][k] : box[d][k] = d === today() ? hhmm() : time; });
    if (slot && sheet.open) slotSheet(slot);
    (sheet.open ? sheet : document).querySelector(`.check[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true }); },
  slot: b => slotSheet(b.dataset.time),
  take: b => { const t = today(), keys = items(t, 'med').filter(i => !i.done && (b.dataset.key ? i.key === b.dataset.key : i.time === b.dataset.time)).map(i => i.key); if (sheet.open) sheet.close();
    save(() => { S.log[t] ||= {}; for (const k of keys) S.log[t][k] = hhmm(); }); toast('Отмечено', () => save(() => keys.forEach(k => delete S.log[t][k]))); },
  edit: b => editSheet(b.dataset.id), close: () => sheet.close(), install: installSheet, settings: settingsSheet, reminders: remindersSheet, widget: widgetSheet, 'cat-settings': catSheet,
  delete: b => { const i = S.meds.findIndex(m => m.id === b.dataset.id), m = S.meds[i]; save(() => S.meds.splice(i, 1)); sheet.close(); toast(`${m.name}: удалено`, () => save(() => S.meds.splice(i, 0, m))); },
  'time-add': b => { const all = [...b.parentNode.querySelectorAll('input')]; b.insertAdjacentHTML('beforebegin', timeBox(all.some(i => i.value === '21:00') ? '14:00' : '21:00')); b.closest('fieldset').querySelector('.err').textContent = ''; },
  'phase-add': b => { const all = phases(), last = all.at(-1), form = sheet.querySelector('[name=form]:checked').value;
    last.insertAdjacentHTML('afterend', phase({ from: monthLater(last.querySelector('[name=from]')?.value || $('#f-start').value || today()), dose: '', times: readTimes(last) }, false, form));
    numberPhases(); const p = phases().at(-1); p.scrollIntoView({ block: 'start' }); p.querySelector('[name=dose]').focus({ preventScroll: true }); },
  'phase-del': b => { b.closest('.phase').remove(); numberPhases(); $('[data-act=phase-add]').focus(); },
  'time-del': b => b.parentNode.remove(),
  month: b => { const d = day(month); d.setMonth(d.getMonth() + +b.dataset.n); month = iso(d); render(); $(`[data-act=month][data-n="${b.dataset.n}"]`).focus({ preventScroll: true }); },
  'drop-extra': b => { const t = today(), k = b.dataset.key, v = S.cat.log[t][k]; save(() => delete S.cat.log[t][k]); toast('Убрано', () => save(() => S.cat.log[t][k] = v)); },
  breathe,
  undo: () => { $('#toast').hidePopover(); undo?.(); },
  'push-on': b => busy(b, async () => {
    if (await Notification.requestPermission() !== 'granted') return remindersSheet();
    S.push = true; try { await sync(); } catch (e) { S.push = false; throw e; } save(); remindersSheet(); toast('Пуши включены');
  }, 'Не получилось включить пуши. Проверьте интернет и попробуйте ещё раз'),
  'push-test': b => busy(b, async () => { await sync(); await api('POST', '/test'); toast('Отправлено, пуш придёт через пару секунд'); }, 'Пуш не ушёл. Проверьте интернет и попробуйте ещё раз'),
  'push-off': b => busy(b, async () => {
    if (S.widget) { S.push = false; await sync(); } else await api('DELETE', '/state');
    S.push = false; (await subscription(false))?.unsubscribe(); save(); remindersSheet();
  }, 'Не получилось выключить. Проверьте интернет и попробуйте ещё раз'),
  'widget-copy': b => busy(b, async () => { await navigator.clipboard.writeText(widgetCode); S.widget = true; await sync(); save(); toast('Код скопирован'); }, 'Не получилось. Проверьте интернет и попробуйте ещё раз'),
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) acts[b.dataset.act]?.(b); else if (e.target === sheet && e.clientY < sheet.getBoundingClientRect().top) sheet.close(); });
document.addEventListener('submit', e => { e.preventDefault();
  if (e.target.id === 'med') submitMed(e.target);
  if (e.target.id === 'cat-form') { const t = readTimes(e.target); if (!t.length) return $('#e-time').textContent = 'Добавьте хотя бы одно время'; save(() => { carry(S.cat.log[today()], '', S.cat.times, t); S.cat.times = t; }); sheet.close(); toast('Сохранено'); } });
document.addEventListener('input', e => { const x = e.target.closest?.('.field, fieldset')?.querySelector('.err') || (e.target.name === 'end' || e.target.name === 'start' ? $('#e-end') : null); if (x) x.textContent = ''; e.target.removeAttribute?.('aria-invalid'); });
document.addEventListener('change', e => { if (e.target.name === 'form') sheet.querySelectorAll('[name=dose]').forEach(i => i.placeholder = DOSE[e.target.value]);
  const k = e.target.dataset?.set; if (k) save(() => k === 'lucik' ? S.cat.off = !e.target.checked : k === 'cat' ? S.cat.remind = e.target.checked : S[k] = e.target.checked); });

// iOS pans the page to show a focused field and may forget to pan it back.
const settle = () => setTimeout(() => { if (!document.activeElement?.matches('input')) scrollTo(0, 0); }, 60);
document.addEventListener('focusout', settle); sheet.addEventListener('close', settle); window.visualViewport?.addEventListener('resize', settle);

let lastTick = '';
const refresh = () => { const k = today() + hhmm(); if (k !== lastTick && !document.hidden) { lastTick = k; if (!document.activeElement?.closest('main')) render(); } };
setInterval(refresh, 5000);
document.addEventListener('visibilitychange', () => { if (document.hidden) return; lastTick = ''; picked = null; refresh(); if (S.push || localStorage.getItem('pilyuli-dirty')) sync().catch(() => {}); });
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(console.error);
  navigator.serviceWorker.addEventListener('message', e => { if (e.data?.tab) { tab = e.data.tab; picked = null; render(); $('#scroll').scrollTop = 0; } });
  // A new version has taken over: show it at once if nothing is in progress, otherwise on the next return to the app.
  let had = !!navigator.serviceWorker.controller, fresh = false, touched = false;
  const reload = () => { if (fresh && !sheet.open) location.reload(); };
  addEventListener('pointerdown', () => touched = true, { once: true });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) return had = true; fresh = true; if (!touched) reload(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; reload(); navigator.serviceWorker.getRegistration().then(r => r?.update()).catch(() => {}); });
}
if (params.has('tab')) history.replaceState(null, '', './');
render(); sync().catch(() => {});
