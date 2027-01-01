// Виджет «Пилюли» для Scriptable
const API = '__API__', TOKEN = '__TOKEN__', APP = '__APP__';
const fm = FileManager.local(), cache = fm.joinPath(fm.documentsDirectory(), 'pilyuli.json'), pic = fm.joinPath(fm.documentsDirectory(), 'lucik.png');
let d, old = false;
try {
  const r = new Request(API + '/widget'); r.headers = { Authorization: 'Bearer ' + TOKEN }; r.timeoutInterval = 10;
  d = await r.loadJSON(); if (!d.meds) throw new Error(d.error);
  fm.writeString(cache, JSON.stringify(d));
} catch (e) { old = true; if (fm.fileExists(cache)) d = JSON.parse(fm.readString(cache)); }
let img = null;
try { if (!fm.fileExists(pic)) fm.writeImage(pic, await new Request(APP + 'icons/icon-192.png').loadImage()); img = fm.readImage(pic); } catch (e) {}

const w = new ListWidget(), white = new Color('#ffffff'), small = config.widgetFamily === 'small' || !config.widgetFamily;
const g = new LinearGradient(); g.colors = [new Color('#d9054f'), new Color('#b5003f')]; g.locations = [0, 1]; w.backgroundGradient = g;
w.url = APP; w.setPadding(14, 14, 14, 14);
const text = (to, s, font, lines = 1) => { const t = to.addText(s); t.font = font; t.textColor = white; t.lineLimit = lines; t.minimumScaleFactor = .7; return t; };
function block(to, title, x, name) {
  const c = to.addStack(); c.layoutVertically();
  text(c, x.total ? `${title}: ${x.done} из ${x.total}` : title, Font.semiboldSystemFont(12));
  if (x.next) { text(c, x.next.time, Font.heavySystemFont(small ? 22 : 28)); text(c, name(x.next), Font.mediumSystemFont(13)); }
  else text(c, x.total ? 'На сегодня всё' : 'Ничего нет', Font.boldSystemFont(16), 2);
}
if (!d) text(w, 'Нет связи с «Пилюлями». Откройте приложение.', Font.semiboldSystemFont(14), 4);
else {
  const row = w.addStack(); small ? row.layoutVertically() : row.layoutHorizontally(); row.centerAlignContent();
  block(row, 'Пилюли', d.meds, n => n.late ? 'Не отмечено: ' + n.name : n.name);
  if (!d.cat.off) { row.addSpacer(small ? 8 : null); block(row, 'Люцик', d.cat, n => n.late ? 'Ещё не дышал' : 'Подышать'); }
  if (!small && img) { row.addSpacer(); const i = row.addImage(img); i.imageSize = new Size(76, 76); i.cornerRadius = 20; }
  if (old) { w.addSpacer(4); text(w, 'Данные от ' + d.date, Font.systemFont(10)); }
}
w.refreshAfterDate = new Date(Date.now() + 15 * 60000);
if (config.runsInWidget) Script.setWidget(w); else await w.presentMedium();
Script.complete();
