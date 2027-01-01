import test from 'node:test'; import assert from 'node:assert/strict';
import { dueNow, widgetData, localNow } from '../site/schedule.js';
import { encrypt, vapid, b64u, unb64u } from './src/push.js';
const all = [0,1,2,3,4,5,6], tz = 'Europe/Moscow', at = s => Date.parse(s + '+03:00');
const base = () => ({ repeat: true, meds: [{ id: 'a', name: 'Магний', dose: '1 шт.', times: ['09:00', '23:55'], days: all }, { id: 'b', name: 'D3', times: ['09:00'], days: [5] }], log: {}, cat: { times: ['21:00'], log: {} } });
test('doses of one time share a push; weekday respected', () => {
  const r = dueNow(base(), tz, at('2027-01-01T09:00:10'), new Set()); assert.equal(r.length, 1); assert.match(r[0].body, /Магний, 1 шт\.; D3/);
  assert.doesNotMatch(dueNow(base(), tz, at('2027-01-02T09:00:10'), new Set())[0].body, /D3/);
});
test('sent, taken and out-of-window doses stay silent', () => {
  const ms = at('2027-01-02T09:01:00'), k = dueNow(base(), tz, ms, new Set())[0].key;
  assert.equal(dueNow(base(), tz, ms, new Set([k])).length, 0);
  const s = base(); s.log['2027-01-02'] = { 'a|09:00': 1 }; assert.equal(dueNow(s, tz, ms, new Set()).length, 0);
  assert.equal(dueNow(base(), tz, at('2027-01-02T09:06:00'), new Set()).length, 0);
  assert.equal(dueNow(base(), tz, at('2027-01-02T08:59:00'), new Set()).length, 0);
});
test('repeat comes in 15 minutes, across midnight too', () => {
  assert.match(dueNow(base(), tz, at('2027-01-02T09:15:00'), new Set())[0].title, /Ещё не отмечено/);
  assert.match(dueNow(base(), tz, at('2027-01-03T00:10:00'), new Set())[0].key, /^2027-01-02\|med\|23:55\|15$/);
  const s = base(); s.repeat = false; assert.equal(dueNow(s, tz, at('2027-01-02T09:15:00'), new Set()).length, 0);
});
test('course dates, pause and muted kinds', () => {
  const s = base(); s.meds[0].end = '2027-01-01'; assert.equal(dueNow(s, tz, at('2027-01-02T09:00:00'), new Set()).length, 0);
  const p = base(); p.meds[0].paused = true; assert.equal(dueNow(p, tz, at('2027-01-02T09:00:00'), new Set()).length, 0);
  const c = base(); c.cat.remind = false; assert.equal(dueNow(c, tz, at('2027-01-02T21:00:00'), new Set()).length, 0);
});
test('course stages change dose and times on their date', () => {
  const s = { ...base(), cat: {}, meds: [{ id: 'a', name: 'Железо', dose: '2 таблетки', food: 'after', times: ['09:00', '21:00'], days: all, start: '2027-01-01', end: '2027-02-28', steps: [{ from: '2027-02-01', dose: '1 таблетка', times: ['10:00'] }] }] };
  const body = t => dueNow(s, tz, at(t), new Set()).map(x => x.body);
  assert.deepEqual(body('2027-01-31T21:00:00'), ['Железо, 2 таблетки, после\u00a0еды']);
  assert.deepEqual(body('2027-02-01T09:00:00'), []); assert.deepEqual(body('2027-02-01T10:00:00'), ['Железо, 1 таблетка, после\u00a0еды']);
  assert.deepEqual(body('2027-02-28T10:00:00'), ['Железо, 1 таблетка, после\u00a0еды']); assert.deepEqual(body('2027-03-01T10:00:00'), []);
  assert.equal(widgetData(s, tz, at('2027-02-01T08:00:00')).meds.total, 1);
});
test('hidden cat section: no pushes, no widget items, medicines intact', () => {
  const s = base(); s.cat.off = true; assert.equal(dueNow(s, tz, at('2027-01-02T21:00:00'), new Set()).length, 0);
  assert.equal(dueNow(s, tz, at('2027-01-02T09:00:00'), new Set()).length, 1);
  const w = widgetData(s, tz, at('2027-01-01T10:00:00')); assert.deepEqual(w.cat, { done: 0, total: 0, next: null, off: true }); assert.equal(w.meds.total, 3);
});
test('cat push, widget and timezone', () => {
  assert.match(dueNow(base(), tz, at('2027-01-02T21:00:00'), new Set())[0].title, /Люциком/);
  const w = widgetData(base(), tz, at('2027-01-01T10:00:00')); assert.equal(w.meds.total, 3); assert.equal(w.meds.next.late, true);
  assert.equal(localNow('Asia/Tokyo', Date.parse('2027-01-01T20:00:00Z')).date, '2027-01-02');
});
test('payload decrypts as a browser would (RFC 8291)', async () => {
  const sub = crypto.subtle, ua = await sub.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await sub.exportKey('raw', ua.publicKey)), auth = crypto.getRandomValues(new Uint8Array(16));
  const m = await encrypt({ keys: { p256dh: b64u(pub), auth: b64u(auth) } }, 'привет');
  const salt = m.slice(0, 16), as = m.slice(21, 86), body = m.slice(86), e = new TextEncoder();
  const hk = async (s, i, info, n) => new Uint8Array(await sub.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: s, info }, await sub.importKey('raw', i, 'HKDF', false, ['deriveBits']), n * 8));
  const sec = new Uint8Array(await sub.deriveBits({ name: 'ECDH', public: await sub.importKey('raw', as, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, ua.privateKey, 256));
  const ikm = await hk(auth, sec, Buffer.concat([e.encode('WebPush: info\0'), pub, as]), 32);
  const key = await sub.importKey('raw', await hk(salt, ikm, e.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt']);
  const t = new Uint8Array(await sub.decrypt({ name: 'AES-GCM', iv: await hk(salt, ikm, e.encode('Content-Encoding: nonce\0'), 12) }, key, body));
  assert.equal(new TextDecoder().decode(t.slice(0, -1)), 'привет'); assert.equal(t.at(-1), 2);
});
test('VAPID token verifies', async () => {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const env = { APP_URL: 'https://example.test', VAPID_PUBLIC: b64u(await crypto.subtle.exportKey('raw', k.publicKey)), VAPID_PRIVATE: (await crypto.subtle.exportKey('jwk', k.privateKey)).d };
  const [h, p, s] = (await vapid('https://web.push.apple.com/x', env)).match(/t=([^,]+)/)[1].split('.');
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k.publicKey, unb64u(s), new TextEncoder().encode(h + '.' + p)));
  assert.equal(JSON.parse(atob(p)).aud, 'https://web.push.apple.com');
});
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs'; import worker, { tick } from './src/index.js';
function d1() {
  const db = new DatabaseSync(':memory:'); db.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'));
  const st = (q, a = []) => ({ bind: (...x) => st(q, x), first: async () => db.prepare(q).get(...a) ?? null, all: async () => ({ results: db.prepare(q).all(...a) }), run: async () => db.prepare(q).run(...a) });
  return { prepare: q => st(q), batch: l => Promise.all(l.map(s => s.run())) };
}
test('nearest dose wins over a missed morning one', () => assert.equal(widgetData(base(), tz, at('2027-01-02T23:00:00')).meds.next.time, '23:55'));
test('full server flow: save, widget, push once, no push when taken, expired subscription', async () => {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']), ua = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const env = { DB: d1(), ALLOWED_ORIGIN: 'https://a.test', APP_URL: 'https://a.test', VAPID_PUBLIC: b64u(await crypto.subtle.exportKey('raw', k.publicKey)), VAPID_PRIVATE: (await crypto.subtle.exportKey('jwk', k.privateKey)).d };
  const T = 'a'.repeat(43), W = 'b'.repeat(43), sub = { endpoint: 'https://web.push.apple.com/x', keys: { p256dh: b64u(await crypto.subtle.exportKey('raw', ua.publicKey)), auth: b64u(new Uint8Array(16)) } };
  const call = (m, p, t, b) => worker.fetch(new Request('https://w.test' + p, { method: m, headers: t ? { Authorization: 'Bearer ' + t } : {}, body: b && JSON.stringify(b) }), env);
  const body = { tz, widgetToken: W, sub, state: base() };
  assert.equal((await call('PUT', '/state', null, body)).status, 401);
  assert.equal((await call('PUT', '/state', T, { ...body, sub: { ...sub, endpoint: 'https://evil.test/x' } })).status, 400);
  const steps = x => ({ ...body, state: { ...base(), meds: [{ ...base().meds[0], steps: x }] } });
  assert.equal((await call('PUT', '/state', T, steps([{ from: 'soon', times: ['09:00'] }]))).status, 400); assert.equal((await call('PUT', '/state', T, steps([{ from: '2027-02-01', times: ['9'] }]))).status, 400);
  assert.equal((await call('PUT', '/state', T, steps([{ from: '2027-02-01', dose: '1', times: ['09:00'] }]))).status, 200);
  assert.equal((await call('PUT', '/state', T, body)).status, 200);
  assert.equal((await call('GET', '/widget', T)).status, 404); assert.equal((await (await call('GET', '/widget', W)).json()).cat.total, 1);
  let calls = 0, status = 201; const real = globalThis.fetch; globalThis.fetch = async () => (calls++, new Response(null, { status }));
  try {
    const ms = at('2027-01-02T09:00:00');
    await tick(env, ms); await tick(env, ms + 60000); assert.equal(calls, 1);
    body.state.log['2027-01-02'] = { 'a|09:00': '09:05' }; await call('PUT', '/state', T, body); await tick(env, ms + 15 * 60000); assert.equal(calls, 1);
    status = 410; await tick(env, at('2027-01-02T21:00:00')); await tick(env, at('2027-01-02T21:01:00')); assert.equal(calls, 2);
  } finally { globalThis.fetch = real; }
  assert.equal((await call('DELETE', '/state', T)).status, 200); assert.equal((await call('GET', '/widget', W)).status, 404);
});
