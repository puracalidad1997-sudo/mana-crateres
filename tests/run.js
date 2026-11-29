import assert from 'node:assert/strict';
import * as Sim from '../shared/sim.js';
import { start } from '../server/index.js';

let pass = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('  ✓', name); } catch (e) { console.error('  ✗', name, '\n   ', e.stack); process.exitCode = 1; } };
const mk = () => { const w = Sim.createWorld(); return w; };
const run = (w, n, inp) => { for (let i = 0; i < n; i++) Sim.step(w, inp); };

console.log('Simulación');
await t('movimiento y límites del mundo', () => {
  const w = mk(); const h = Sim.addHero(w, 1, 0);
  run(w, 300, { 1: { mx: -1, my: 0, aim: 0, a: 0, s: 0 } });
  assert.equal(h.x, Sim.HERO.r);
});
await t('las rocas bloquean', () => {
  const w = mk(); const h = Sim.addHero(w, 1, 0); h.x = 700; h.y = 500;
  run(w, 200, { 1: { mx: 1, my: 0, aim: 0, a: 0, s: 0 } });
  assert.ok(h.x <= 740 - Sim.HERO.r + 0.01, 'atravesó la roca: ' + h.x);
});
await t('determinismo: mismos inputs, mismo mundo', () => {
  const a = mk(), b = mk(); [a, b].forEach((w) => { Sim.addHero(w, 1, 0); Sim.addHero(w, 2, 1); });
  for (let i = 0; i < 200; i++) {
    const inp = { 1: { mx: Math.sin(i / 9), my: Math.cos(i / 7), aim: i / 30, a: i % 5 === 0 ? 1 : 0, s: i % 40 === 0 ? 1 : 0 }, 2: { mx: -1, my: 0, aim: 3, a: 1, s: 1 } };
    Sim.step(a, inp); Sim.step(b, inp);
  }
  assert.equal(JSON.stringify(Sim.serialize(a)), JSON.stringify(Sim.serialize(b)));
});
await t('proyectil de maná daña, gasta maná y tiene cooldown', () => {
  const w = mk(); const a = Sim.addHero(w, 1, 0), b = Sim.addHero(w, 2, 1);
  a.x = 700; a.y = 900; b.x = 800; b.y = 900;
  Sim.step(w, { 1: { mx: 0, my: 0, aim: 0, a: 0, s: 1 } });
  assert.ok(a.mana < Sim.HERO.mana); assert.equal(a.cdS > 0, true);
  run(w, 30, { 1: { mx: 0, my: 0, aim: 0, a: 0, s: 1 } });
  assert.ok(b.hp <= Sim.HERO.hp - Sim.SK.dmg + 1, 'hp ' + b.hp);
});
await t('ataque cuerpo a cuerpo y kills/respawn', () => {
  const w = mk(); const a = Sim.addHero(w, 1, 0), b = Sim.addHero(w, 2, 1);
  a.x = 700; a.y = 900; b.x = 725; b.y = 900;
  for (let i = 0; i < 200 && b.dead <= 0; i++) Sim.step(w, { 1: { mx: 0, my: 0, aim: 0, a: 1, s: 0 } });
  assert.ok(b.dead > 0, 'no murió'); assert.equal(a.kills, 1); assert.equal(b.deaths, 1);
  run(w, Sim.TICK * 6, {});
  assert.equal(b.dead, 0); assert.equal(b.hp, Sim.HERO.hp);
});
await t('nexo protegido hasta caer las torres; ganar termina la partida', () => {
  const w = mk(); const a = Sim.addHero(w, 1, 0);
  const nx = w.buildings.find((x) => x.kind === 'nexus' && x.team === 1);
  a.x = nx.x - 40; a.y = nx.y;
  run(w, 60, { 1: { mx: 0, my: 0, aim: 0, a: 1, s: 0 } });
  assert.equal(nx.hp, Sim.NEXUS.hp, 'el nexo debía estar protegido');
  w.buildings.filter((x) => x.kind === 'tower' && x.team === 1).forEach((x) => (x.hp = 0));
  run(w, 3000, { 1: { mx: 0, my: 0, aim: 0, a: 1, s: 0 } });
  assert.equal(w.winner, 0);
});
await t('las torres disparan a héroes enemigos', () => {
  const w = mk(); const a = Sim.addHero(w, 1, 1);
  a.x = 360; a.y = 380; // cerca de la torre del equipo 0
  run(w, 90, {});
  assert.ok(a.hp < Sim.HERO.hp);
});
await t('sanitizeInput rechaza basura', () => {
  assert.equal(Sim.sanitizeInput(null), null);
  assert.equal(Sim.sanitizeInput({ seq: -1 }), null);
  assert.equal(Sim.sanitizeInput({ seq: 1.5 }), null);
  const s = Sim.sanitizeInput({ seq: 3, mx: 99, my: 'x', aim: NaN, a: 1, s: 0 });
  assert.deepEqual(s, { seq: 3, mx: 1, my: 0, aim: 0, a: 1, s: 0 });
});

console.log('Servidor (WebSocket real)');
const srv = await start({ port: 0, host: '127.0.0.1' });
const url = `ws://127.0.0.1:${srv.port}/ws`;
const client = (join) => new Promise((resolve, reject) => {
  const ws = new WebSocket(url); const c = { ws, msgs: [], snaps: [] };
  ws.onmessage = (e) => { const m = JSON.parse(e.data); c.msgs.push(m); if (m.t === 'snap') c.snaps.push(m); if (m.t === 'welcome') c.welcome = m; };
  ws.onopen = () => { ws.send(JSON.stringify({ t: 'join', ...join })); };
  ws.onerror = reject;
  c.send = (o) => ws.send(JSON.stringify(o));
  c.until = async (fn, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 20)); } throw new Error('timeout esperando condición'); };
  resolve(c);
});

await t('health + tu juego en / + prototipo en /arena + path traversal bloqueado', async () => {
  const base = `http://127.0.0.1:${srv.port}`;
  const h = await (await fetch(`${base}/health`)).json(); assert.equal(h.ok, true);
  const idx = await fetch(`${base}/`); assert.equal(idx.status, 200); assert.match(await idx.text(), /WebSocket|\/play/);
  const ar = await fetch(`${base}/arena/`); assert.equal(ar.status, 200);
  const js = await fetch(`${base}/arena/shared/sim.js`); assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  for (const bad of ['/arena/shared/..%2fserver%2findex.js', '/..%2fpackage.json', '/arena/..%2fpackage.json', '/%2e%2e/package.json']) {
    const r = await fetch(base + bad); assert.notEqual(r.status, 200, bad);
  }
});
await t('dos jugadores: equipos equilibrados, roster, ping', async () => {
  const a = await client({ name: 'Ana', room: 'TEST' }), b = await client({ name: 'Bob', room: 'TEST' });
  await a.until(() => a.welcome); await b.until(() => b.welcome);
  assert.notEqual(a.welcome.team, b.welcome.team);
  await a.until(() => a.msgs.some((m) => m.t === 'roster' && m.p.length === 2));
  a.send({ t: 'ping', ts: 42 }); await a.until(() => a.msgs.some((m) => m.t === 'pong' && m.ts === 42));
  a.ws.close(); b.ws.close();
});
await t('movimiento autoritativo con ack de secuencia', async () => {
  const a = await client({ name: 'Ana', room: 'MOVE' }); await a.until(() => a.welcome);
  const me = a.welcome.id; const start0 = a.snaps.length;
  await a.until(() => a.snaps.length > 0);
  const first = a.snaps.at(-1).h.find((h) => h[0] === me);
  for (let i = 1; i <= 30; i++) { a.send({ t: 'in', seq: i, mx: 0, my: 1, aim: 0, a: 0, s: 0 }); await new Promise((r) => setTimeout(r, 33)); }
  await a.until(() => a.snaps.at(-1).a >= 30);
  const last = a.snaps.at(-1).h.find((h) => h[0] === me);
  assert.ok(last[2] > first[2] + 50, `no se movió en Y: ${first[2]} -> ${last[2]}`);
  a.ws.close();
});
await t('inputs repetidos/viejos y basura no rompen nada', async () => {
  const a = await client({ name: 'Ana', room: 'JUNK' }); await a.until(() => a.welcome);
  a.ws.send('esto no es json'); a.ws.send('{"t":"in","seq":"x"}'); a.send({ t: 'in', seq: 5, mx: 1e9, my: 'a', aim: NaN });
  a.send({ t: 'in', seq: 5, mx: 1, my: 0, aim: 0 }); a.send({ t: 'in', seq: 2, mx: 1, my: 0, aim: 0 });
  const n = a.snaps.length; await a.until(() => a.snaps.length > n + 2);
  assert.equal(a.snaps.at(-1).a <= 5, true); a.ws.close();
});
await t('sala llena rechaza y el resto sigue en la misma sala', async () => {
  const cs = []; for (let i = 0; i < 6; i++) { const c = await client({ name: 'P' + i, room: 'FULL' }); cs.push(c); await c.until(() => c.welcome); }
  const x = await client({ name: 'Extra', room: 'FULL' }); await x.until(() => x.msgs.some((m) => m.t === 'err'));
  cs.forEach((c) => c.ws.close());
});
await t('matchmaking público junta jugadores en la misma sala', async () => {
  const a = await client({ name: 'A' }), b = await client({ name: 'B' });
  await a.until(() => a.welcome); await b.until(() => b.welcome);
  assert.equal(a.welcome.room, b.welcome.room); a.ws.close(); b.ws.close();
});
await t('las salas vacías se eliminan', async () => {
  await new Promise((r) => setTimeout(r, 300)); assert.equal(srv.rooms.size, 0);
});

console.log('Relay de tu juego (/play)');
const purl = `ws://127.0.0.1:${srv.port}/play`;
const pc = () => new Promise((resolve, reject) => {
  const ws = new WebSocket(purl); const c = { ws, msgs: [] };
  ws.onmessage = (e) => c.msgs.push(JSON.parse(e.data));
  ws.onopen = () => resolve(c); ws.onerror = reject;
  c.send = (o) => ws.send(JSON.stringify(o));
  c.find = (fn) => c.msgs.find(fn);
  c.until = async (fn, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = c.msgs.find(fn); if (f) return f; await new Promise((r) => setTimeout(r, 15)); } throw new Error('timeout'); };
  c.closed = () => new Promise((r) => { if (ws.readyState === 3) r(); else ws.onclose = () => r(); });
});
const goodState = { k: 's', x: 100, y: 200, d: 2, w: 3.1, m: 1, z: 0, s: 0, a: 0, o: null, ss: 2.2, sd: 0.28, h: 3, de: 0, bu: 0, fz: 0, fa: 0, wp: 0, i: 0, sh: 1, gd: 0, bw: 0, xb: 0, bc: 0, mn: 0, sl: 0, ca: null, gl: '#fff', th: 0 };

await t('partida rápida: 2 jugadores se emparejan; uno es anfitrión', async () => {
  const a = await pc(), b = await pc();
  a.send({ t: 'quick' }); await a.until((m) => m.t === 'waiting');
  b.send({ t: 'quick' });
  const sa = await a.until((m) => m.t === 'start'), sb = await b.until((m) => m.t === 'start');
  assert.notEqual(sa.host, sb.host); assert.equal(sa.code, sb.code);
  a.ws.close(); b.ws.close();
});
await t('reenvía el estado del juego al rival (y solo al rival)', async () => {
  const a = await pc(), b = await pc(), c3 = await pc();
  a.send({ t: 'quick' }); b.send({ t: 'quick' }); await a.until((m) => m.t === 'start'); await b.until((m) => m.t === 'start');
  a.send({ t: 'r', d: goodState });
  const got = await b.until((m) => m.t === 'r' && m.d.k === 's');
  assert.equal(got.d.x, 100); assert.equal(got.d.sh, 1);
  assert.equal(a.msgs.some((m) => m.t === 'r'), false); assert.equal(c3.msgs.some((m) => m.t === 'r'), false);
  a.ws.close(); b.ws.close(); c3.ws.close();
});
await t('valida y recorta datos malos: coordenadas fuera de rango, tipos raros, campos extra', async () => {
  const a = await pc(), b = await pc();
  a.send({ t: 'quick' }); b.send({ t: 'quick' }); await b.until((m) => m.t === 'start');
  a.send({ t: 'r', d: { ...goodState, x: 1e9, y: -1e9, d: 99, h: 999, gl: 'x'.repeat(500), evil: '<script>', __proto__: { a: 1 } } });
  const got = await b.until((m) => m.t === 'r'); const d = got.d;
  assert.equal(d.x, 1850); assert.equal(d.y, -50); assert.equal(d.d, 7); assert.equal(d.h, 10); assert.equal(d.gl.length, 20); assert.equal('evil' in d, false);
  a.send({ t: 'r', d: { k: 's', x: 'hola', y: 1 } }); a.send({ t: 'r', d: { k: 'xx' } }); a.send({ t: 'r', d: null }); a.ws.send('basura');
  await new Promise((r) => setTimeout(r, 150)); assert.equal(b.msgs.filter((m) => m.t === 'r').length, 1);
  a.ws.close(); b.ws.close();
});
await t('golpes: se limita el ritmo y el daño máximo', async () => {
  const a = await pc(), b = await pc();
  a.send({ t: 'quick' }); b.send({ t: 'quick' }); await b.until((m) => m.t === 'start');
  for (let i = 0; i < 20; i++) a.send({ t: 'r', d: { k: 'h', a: 999, fi: 1, ic: 0, x: 5, y: 5, ef: 7 } });
  await new Promise((r) => setTimeout(r, 200));
  const hits = b.msgs.filter((m) => m.t === 'r' && m.d.k === 'h'); assert.ok(hits.length >= 1 && hits.length <= 2, 'golpes recibidos: ' + hits.length);
  assert.equal(hits[0].d.a, 6); assert.equal(hits[0].d.ef, 2);
  a.ws.close(); b.ws.close();
});
await t('trozos de skin: se reenvían los válidos y se descartan los inválidos', async () => {
  const a = await pc(), b = await pc();
  a.send({ t: 'quick' }); b.send({ t: 'quick' }); await b.until((m) => m.t === 'start');
  a.send({ t: 'r', d: { k: 'c', id: 7, i: 0, n: 2, d: 'A'.repeat(12000) } });
  a.send({ t: 'r', d: { k: 'c', id: 7, i: 5, n: 2, d: 'x' } });
  a.send({ t: 'r', d: { k: 'c', id: 7, i: 1, n: 2, d: 'B'.repeat(13000) } });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(b.msgs.filter((m) => m.t === 'r' && m.d.k === 'c').length, 1);
  a.ws.close(); b.ws.close();
});
await t('sala con código: crear, unirse, sala llena y código inexistente', async () => {
  const a = await pc(), b = await pc(), c3 = await pc(), d4 = await pc();
  a.send({ t: 'create', pub: 0 }); const cr = await a.until((m) => m.t === 'created'); assert.match(cr.code, /^[A-Z0-9]{4}$/);
  d4.send({ t: 'join', code: 'ZZZZ' }); await d4.until((m) => m.t === 'err' && m.m === 'noroom');
  b.send({ t: 'join', code: cr.code.toLowerCase() }); await a.until((m) => m.t === 'start'); await b.until((m) => m.t === 'start');
  c3.send({ t: 'join', code: cr.code }); await c3.until((m) => m.t === 'err' && m.m === 'full');
  [a, b, c3, d4].forEach((x) => x.ws.close());
});
await t('salas públicas aparecen en la lista y las privadas no', async () => {
  const a = await pc(), b = await pc(), v = await pc();
  a.send({ t: 'create', pub: 1 }); const pubr = await a.until((m) => m.t === 'created');
  b.send({ t: 'create', pub: 0 }); const privr = await b.until((m) => m.t === 'created');
  v.send({ t: 'list' }); const l = await v.until((m) => m.t === 'rooms');
  assert.ok(l.rooms.some((r) => r.code === pubr.code)); assert.equal(l.rooms.some((r) => r.code === privr.code), false);
  [a, b, v].forEach((x) => x.ws.close());
});
await t('si un jugador se va, el rival recibe "left" y las salas se limpian', async () => {
  const a = await pc(), b = await pc();
  a.send({ t: 'quick' }); b.send({ t: 'quick' }); await b.until((m) => m.t === 'start');
  a.send({ t: 'leave' }); await b.until((m) => m.t === 'left');
  b.ws.close(); await new Promise((r) => setTimeout(r, 200)); assert.equal(srv.relay.rooms.size, 0);
  a.ws.close();
});
await t('exceso de mensajes por segundo desconecta al abusador', async () => {
  const a = await pc(); a.send({ t: 'quick' });
  for (let i = 0; i < 600; i++) a.ws.send('{"t":"ping","ts":1}');
  await Promise.race([a.closed(), new Promise((_, rj) => setTimeout(() => rj(new Error('no se cortó')), 3000))]);
});

await srv.close();
console.log(`\n${pass} pruebas OK${process.exitCode ? ' — HAY FALLOS' : ''}`);
