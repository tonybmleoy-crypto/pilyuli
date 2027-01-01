import { dueNow, widgetData } from '../../site/schedule.js';
import { send } from './push.js';

const MAX_BODY = 200_000, MAX_DEVICES = 20;
const PUSH_HOSTS = /^https:\/\/([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;
const TOKEN = /^[A-Za-z0-9_-]{40,64}$/;
const hash = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');

function valid(b) {
  const time = t => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  try { new Intl.DateTimeFormat('en', { timeZone: b.tz }); } catch { return false; }
  return typeof b.tz === 'string' && TOKEN.test(b.widgetToken) && b.state && Array.isArray(b.state.meds)
    && b.state.meds.every(m => typeof m.id === 'string' && typeof m.name === 'string' && Array.isArray(m.times) && m.times.every(time) && Array.isArray(m.days)
      && (m.steps === undefined || (Array.isArray(m.steps) && m.steps.every(s => /^\d{4}-\d\d-\d\d$/.test(s?.from) && Array.isArray(s.times) && s.times.every(time)))))
    && (b.state.cat?.times || []).every(time)
    && (!b.sub || (PUSH_HOSTS.test(b.sub.endpoint) && b.sub.keys?.p256dh && b.sub.keys?.auth));
}

export default {
  async fetch(req, env) {
    const cors = { 'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE', Vary: 'Origin' };
    const json = (o, status = 200) => Response.json(o, { status, headers: { ...cors, 'Cache-Control': 'no-store' } });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
    if (!TOKEN.test(token)) return json({ error: 'unauthorized' }, 401);
    const id = await hash(token), path = new URL(req.url).pathname, db = env.DB;

    if (req.method === 'GET' && path === '/widget') {
      const d = await db.prepare('SELECT state, tz FROM devices WHERE widget = ?').bind(id).first();
      return d ? json(widgetData(JSON.parse(d.state), d.tz, Date.now())) : json({ error: 'not found' }, 404);
    }
    if (req.method === 'PUT' && path === '/state') {
      const text = await req.text();
      if (text.length > MAX_BODY) return json({ error: 'too large' }, 413);
      let b; try { b = JSON.parse(text); } catch { return json({ error: 'bad json' }, 400); }
      if (!valid(b)) return json({ error: 'bad state' }, 400);
      const known = await db.prepare('SELECT 1 FROM devices WHERE id = ?').bind(id).first();
      if (!known && (await db.prepare('SELECT COUNT(*) n FROM devices').first()).n >= MAX_DEVICES) return json({ error: 'full' }, 403);
      await db.prepare(`INSERT INTO devices (id, widget, tz, state, sub, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        ON CONFLICT(id) DO UPDATE SET widget = ?2, tz = ?3, state = ?4, sub = ?5, updated = ?6`)
        .bind(id, await hash(b.widgetToken), b.tz, JSON.stringify(b.state), b.sub ? JSON.stringify(b.sub) : null, Date.now()).run();
      return json({ ok: true });
    }
    if (req.method === 'POST' && path === '/test') {
      const d = await db.prepare('SELECT sub FROM devices WHERE id = ?').bind(id).first();
      if (!d?.sub) return json({ error: 'no subscription' }, 404);
      const r = await send(JSON.parse(d.sub), { title: 'Пуши работают', body: 'Напомню про таблетки и Люцика вовремя.', url: './', tag: 'test' }, env);
      return json({ ok: r.ok, status: r.status }, r.ok ? 200 : 502);
    }
    if (req.method === 'DELETE' && path === '/state') {
      await db.batch([db.prepare('DELETE FROM sent WHERE device = ?').bind(id), db.prepare('DELETE FROM devices WHERE id = ?').bind(id)]);
      return json({ ok: true });
    }
    return json({ error: 'not found' }, 404);
  },

  async scheduled(event, env, ctx) { ctx.waitUntil(tick(env, event.scheduledTime)); },
};

export async function tick(env, ms) {
  const db = env.DB;
  const { results } = await db.prepare('SELECT id, tz, state, sub FROM devices WHERE sub IS NOT NULL').all();
  for (const d of results) try {
    const sentRows = await db.prepare('SELECT key FROM sent WHERE device = ? AND at > ?').bind(d.id, ms - 864e5).all();
    for (const { key, ...msg } of dueNow(JSON.parse(d.state), d.tz, ms, new Set(sentRows.results.map(r => r.key)))) {
      const r = await send(JSON.parse(d.sub), msg, env);
      if (r.ok) await db.prepare('INSERT OR IGNORE INTO sent (device, key, at) VALUES (?, ?, ?)').bind(d.id, key, ms).run();
      else {
        console.error('push failed', r.status);
        if (r.status === 404 || r.status === 410) { await db.prepare('UPDATE devices SET sub = NULL WHERE id = ?').bind(d.id).run(); break; }
      }
    }
  } catch (e) { console.error('device failed', e.message); }
  if (new Date(ms).getUTCMinutes() === 0) await db.prepare('DELETE FROM sent WHERE at < ?').bind(ms - 2 * 864e5).run();
}
