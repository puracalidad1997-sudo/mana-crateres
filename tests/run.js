import assert from 'node:assert/strict';
import * as Sim from '../shared/sim.js';
import { start } from '../server/index.js';
import { createDuel, insideSolid, MAP, RULES } from '../server/duel.js';
import { World, K } from '../server/world.js';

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


console.log('Reglas del servidor (duelo): movimiento, colisiones y vida');
const mkDuel = () => {
  const log = []; const mkc = (n) => ({ n, g: null });
  const A = mkc('A'), B = mkc('B');
  const duel = createDuel({ send: (c, o) => log.push([c.n, o]) });
  duel.start([A, B], 0);
  const got = (who, k) => log.filter(([n, o]) => n === who && o.k === k);
  const S = (x, y, extra = {}) => ({ k: 's', x, y, d: 2, w: 0, m: 0, z: 0, s: 0, a: 0, o: null, ss: 2.2, sd: 0.28, h: 3, de: 0, bu: 0, fz: 0, fa: 0, hs: 0, wp: 0, i: 0, sh: 0, gd: 0, bw: 0, xb: 0, bc: 0, mn: 0, sl: 0, ca: null, gl: null, th: 0, ...extra });
  return { duel, A, B, log, got, S };
};
// Primer tramo horizontal libre de obstáculos (para caminar sin chocar)
const freeRun = (() => { for (let y = 60; y < MAP.H - 60; y += 10) for (let x0 = 40; x0 < MAP.W - 460; x0 += 10) { let ok = true; for (let x = x0; x <= x0 + 400 && ok; x += 5) if (insideSolid(x, y) || MAP.sol.some((s) => Math.hypot(x - s[0], y - s[1]) < s[2] + 30)) ok = false; if (ok) return { x0, y }; } })();

await t('caminar normal (90 px/s, 20 envíos/s) nunca provoca correcciones', () => {
  const { duel, A, got, S } = mkDuel(); A.g.x = A.g.sx = freeRun.x0; A.g.y = A.g.sy = freeRun.y; A.g.t = 0;
  let now = 0, x = freeRun.x0;
  for (let i = 0; i < 80; i++) { now += 50; x += 4.5; const f = duel.state(A, S(x, freeRun.y), now); assert.equal(f.x, x); }
  assert.equal(got('A', 'fix').length, 0);
});
await t('tolera tirones de red (mensajes que llegan de golpe tras un parón)', () => {
  const { duel, A, got, S } = mkDuel(); A.g.x = A.g.sx = freeRun.x0; A.g.y = A.g.sy = freeRun.y; A.g.t = 0;
  let now = 0, x = freeRun.x0;
  for (let i = 0; i < 10; i++) { now += 50; x += 4.5; duel.state(A, S(x, freeRun.y), now); }
  now += 400; x += 36; duel.state(A, S(x, freeRun.y), now); // parón de 400 ms
  now += 5; x += 0.4; duel.state(A, S(x, freeRun.y), now);
  assert.equal(got('A', 'fix').length, 0);
});
await t('hack de velocidad (300 px/s sostenidos): se corrige y la velocidad media queda en lo legal', () => {
  const { duel, A, got, S } = mkDuel(); A.g.x = A.g.sx = freeRun.x0; A.g.y = A.g.sy = freeRun.y; A.g.t = 0;
  let now = 0, x = freeRun.x0, last; const secs = 10;
  for (let i = 0; i < secs * 20; i++) { now += 50; x += 15; last = duel.state(A, S(x, freeRun.y), now); if (last.x < x - 200) x = last.x; } // el cliente "obedece" al corregirse y lo vuelve a intentar
  assert.ok(got('A', 'fix').length >= 3, 'correcciones: ' + got('A', 'fix').length);
  const maxLegal = RULES.bucket + RULES.walk * RULES.tolerance * secs;
  assert.ok(last.x - freeRun.x0 <= maxLegal + 5, `avanzó ${last.x - freeRun.x0} > ${maxLegal}`);
});
await t('teletransporte lejano se rechaza', () => {
  const { duel, A, got, S } = mkDuel(); const f = duel.state(A, S(1500, 1200), 50);
  assert.equal(got('A', 'fix').length, 1); assert.deepEqual([f.x, f.y], RULES.spawn[0]);
});
await t('fuera del mapa se rechaza', () => {
  const { duel, A, got, S } = mkDuel(); duel.state(A, S(-30, 440), 50); assert.equal(got('A', 'fix').length, 1);
});
await t('atravesar un árbol: se corrige tras 3 muestras seguidas dentro', () => {
  const { duel, A, got, S } = mkDuel(); const tr = MAP.sol.find((s) => s[3] && s[2] > 10);
  A.g.x = A.g.sx = tr[0] - 40; A.g.y = A.g.sy = tr[1]; A.g.t = 0;
  let now = 0, x = tr[0] - 40;
  for (let i = 0; i < 12; i++) { now += 50; x += 4.5; duel.state(A, S(x, tr[1]), now); }
  assert.ok(got('A', 'fix').length >= 1); assert.ok(got('A', 'fix')[0][1].x < tr[0] - 10, 'volvió delante del árbol');
});
await t('saltar (z alto) permite pasar por encima de obstáculos bajos; los árboles no', () => {
  const low = MAP.sol.find((s) => !s[3] && !s[4]); const tree = MAP.sol.find((s) => s[3]);
  if (low) { assert.equal(insideSolid(low[0], low[1], 0), true); assert.equal(insideSolid(low[0], low[1], 20), false); }
  assert.equal(insideSolid(tree[0], tree[1], 20), true);
});
await t('si la huella del mapa no coincide, no se comprueban colisiones (sin falsos positivos)', () => {
  const { duel, A, got, S } = mkDuel(); duel.hello(A, { k: 'hi', mh: 1 }); const tr = MAP.sol.find((s) => s[3]);
  A.g.x = A.g.sx = tr[0] - 40; A.g.y = A.g.sy = tr[1]; A.g.t = 0; let now = 0, x = tr[0] - 40;
  for (let i = 0; i < 12; i++) { now += 50; x += 4.5; duel.state(A, S(x, tr[1]), now); }
  assert.equal(got('A', 'fix').length, 0);
  const m2 = mkDuel(); m2.duel.hello(m2.A, { k: 'hi', mh: MAP.hash }); assert.equal(m2.A.g.mapOk, true);
});
await t('caída en un pozo: el juego te recoloca en (400,300) y el servidor lo admite', () => {
  const { duel, A, got, S } = mkDuel(); A.g.x = A.g.sx = 900; A.g.y = A.g.sy = 900; A.g.t = 0;
  duel.state(A, S(900, 900, { fa: 1 }), 50); duel.state(A, S(900, 900, { fa: 1 }), 500);
  const f = duel.state(A, S(400, 300, { fa: 0 }), 1000);
  assert.equal(got('A', 'fix').length, 0); assert.equal(f.x, 400);
  duel.state(A, S(900, 900), 4000); assert.equal(got('A', 'fix').length >= 1, true, 'sin caída previa no se permite');
});
await t('golpe: el servidor resta la vida y avisa a la víctima con su valor', () => {
  const { duel, A, B, got } = mkDuel(); duel.hit(A, B, { k: 'h', a: 1, fi: 0, ic: 0, ef: 0 }, 1000);
  assert.equal(B.g.hp, 2); const m = got('B', 'h')[0][1]; assert.equal(m.hp, 2); assert.equal(m.a, 1); assert.deepEqual([m.x, m.y], [A.g.x, A.g.y]);
});
await t('daño recortado a 0,5–2 y golpes demasiado seguidos ignorados', () => {
  const { duel, A, B } = mkDuel(); duel.hit(A, B, { k: 'h', a: 6, ef: 0 }, 1000); assert.equal(B.g.hp, 1);
  duel.hit(A, B, { k: 'h', a: 6, ef: 0 }, 1100); assert.equal(B.g.hp, 1, 'dos golpes en 100 ms');
  const m = mkDuel(); m.duel.hit(m.A, m.B, { k: 'h', a: 0.01, ef: 0 }, 1000); assert.equal(m.B.g.hp, 2.5);
});
await t('golpe fuera de alcance se ignora', () => {
  const { duel, A, B } = mkDuel(); A.g.x = 0; A.g.y = 0; B.g.x = 1700; B.g.y = 1300; duel.hit(A, B, { k: 'h', a: 1 }, 1000); assert.equal(B.g.hp, 3);
});
await t('escudo: bloquea de frente (sin daño) y no de espaldas', () => {
  const { duel, A, B, got } = mkDuel(); A.g.x = 100; A.g.y = 100; B.g.x = 150; B.g.y = 100; B.g.gd = 1; B.g.dir = 4; // B mira a la izquierda, A está a su izquierda
  duel.hit(A, B, { k: 'h', a: 1, ef: 0 }, 1000); assert.equal(B.g.hp, 3); assert.equal(got('B', 'h')[0][1].bl, 1);
  B.g.dir = 0; duel.hit(A, B, { k: 'h', a: 1, ef: 0 }, 2000); assert.equal(B.g.hp, 2);
});
await t('muerte: el servidor la decide, avisa a ambos y suma la baja al atacante', () => {
  const { duel, A, B, got } = mkDuel(); for (let i = 0; i < 3; i++) duel.hit(A, B, { k: 'h', a: 1, ef: 0 }, 1000 + i * 300);
  assert.equal(B.g.dead, true); assert.equal(got('B', 'die').length, 1); assert.equal(got('A', 'd').length, 1); assert.equal(A.g.kills, 1);
  duel.hit(A, B, { k: 'h', a: 1 }, 5000); assert.equal(got('A', 'd').length, 1, 'no se mata dos veces');
});
await t('no se puede resucitar antes de 3 s; un tramposo "vivo" se ve muerto para el rival', () => {
  const { duel, A, B, got, S } = mkDuel(); for (let i = 0; i < 3; i++) duel.hit(A, B, { k: 'h', a: 1, ef: 0 }, 1000 + i * 300);
  const t0 = B.g.deadAt;
  const f = duel.state(B, S(620, 440, { h: 3, de: 0 }), t0 + 1500); // B dice "estoy vivo"
  assert.equal(f.de, 1); assert.equal(f.h, 0); assert.equal(B.g.dead, true); assert.ok(got('B', 'die').length >= 2, 'se le vuelve a matar');
  const r = duel.state(B, S(620, 440, { h: 3, de: 0 }), t0 + 3100); // reaparece legalmente
  assert.equal(r.de, 0); assert.equal(r.h, 3); assert.equal(B.g.hp, 3); assert.equal(B.g.dead, false);
});
await t('reaparecer lejos del punto de aparición se corrige', () => {
  const { duel, A, B, got, S } = mkDuel(); for (let i = 0; i < 3; i++) duel.hit(A, B, { k: 'h', a: 1, ef: 0 }, 1000 + i * 300);
  const r = duel.state(B, S(1000, 1000, { h: 3 }), B.g.deadAt + 3100); assert.deepEqual([r.x, r.y], RULES.spawn[1]); assert.equal(got('B', 'fix').length, 1);
});
await t('trampa de vida: decir "tengo 3" mientras te golpean no sirve; el daño del entorno sí cuenta', () => {
  const { duel, A, B, got, S } = mkDuel(); duel.hit(A, B, { k: 'h', a: 1, ef: 0 }, 1000);
  for (let i = 0; i < 40; i++) duel.state(B, S(620, 440, { h: 3 }), 1100 + i * 50); // 2 s diciendo "3"
  assert.equal(B.g.hp, 2); assert.ok(got('B', 'hp').length >= 1 && got('B', 'hp')[0][1].hp === 2);
  const m = mkDuel(); m.duel.state(m.B, m.S(620, 440, { h: 2 }), 100); assert.equal(m.B.g.hp, 2, 'pinchos/fuego: sí se acepta');
  const z = mkDuel(); z.duel.state(z.B, z.S(620, 440, { h: 0, de: 1 }), 100); assert.equal(z.B.g.dead, true, 'muerte por el entorno');
});
await t('curarse (cama, gema de hoja): permitido fuera de combate y como mucho 1 corazón cada 1,1 s', () => {
  const { duel, B, S } = mkDuel(); B.g.hp = 1; B.g.lastDmgAt = 0;
  duel.state(B, S(620, 440, { h: 3 }), 10000); assert.equal(B.g.hp, 2);
  duel.state(B, S(620, 440, { h: 3 }), 10500); assert.equal(B.g.hp, 2, 'demasiado pronto');
  duel.state(B, S(620, 440, { h: 3 }), 11200); assert.equal(B.g.hp, 3);
});
await t('Parpadeo: el golpe con efecto 1 hace invulnerable 1 s a la víctima y al atacante no le deja dañar', () => {
  const { duel, A, B } = mkDuel(); duel.hit(A, B, { k: 'h', a: 1, ef: 1 }, 1000); assert.equal(B.g.hp, 2);
  duel.hit(A, B, { k: 'h', a: 1, ef: 0 }, 1500); assert.equal(B.g.hp, 2, 'invulnerable');
  duel.hit(A, B, { k: 'h', a: 1, ef: 0 }, 2100); assert.equal(B.g.hp, 1, 'ya no');
});


console.log('Mundo compartido (minions, torres, reclutas)');
const mkP = (slot, x, y, extra = {}) => ({ slot, team: slot, x, y, dead: false, safe: false, dir: 0, isP: true, ...extra });
const noEnv = () => { const hits = []; return { hits, env: { hitP: (slot, n, sx, sy) => { hits.push({ slot, n, sx, sy }); return true; } } }; };
const run2 = (w, secs, players = [], env = noEnv().env) => { for (let i = 0; i < Math.round(secs * 30); i++) w.step(1 / 30, players, env); };
const pOut = [mkP(0, 1700, 1350), mkP(1, 1750, 1380)]; // lejos de todo

await t('la primera oleada nace al empezar: 3 carriles × 2 equipos × (2 espadas + 1 arquero) = 18 minions', () => {
  const w = new World(1); run2(w, 3, pOut);
  assert.equal(w.mm.length, 18); assert.equal(w.mm.filter((m) => m.kind === 'archer').length, 6); assert.equal(w.mm.filter((m) => m.team === 0).length, 9);
});
await t('cada 22 s llega otra oleada y nunca se pasa del límite de 54', () => {
  const w = new World(2); run2(w, 3, pOut); const first = w.mm.length;
  run2(w, 22, pOut); assert.ok(w.mm.length > first, 'no llegó la segunda oleada');
  run2(w, 300, pOut); assert.ok(w.mm.length <= K.minionCap + 1, 'minions: ' + w.mm.length);
});
await t('determinista: misma semilla y mismo desarrollo = mismo mundo', () => {
  const a = new World(7), b = new World(7); run2(a, 40, pOut); run2(b, 40, pOut);
  assert.equal(JSON.stringify(a.snapshot()), JSON.stringify(b.snapshot()));
  const c = new World(8); run2(c, 40, pOut); assert.notEqual(JSON.stringify(a.snapshot()), JSON.stringify(c.snapshot()), 'otra semilla, otras vidas');
});
await t('los minions avanzan por su carril hacia la base enemiga (azules → derecha/arriba, rojos al revés)', () => {
  const w = new World(3); run2(w, 2, pOut); const m0 = w.mm.find((m) => m.team === 0 && m.lane === 0), m1 = w.mm.find((m) => m.team === 1 && m.lane === 0);
  const d0 = m0.d, d1 = m1.d; run2(w, 5, pOut);
  assert.ok(m0.d > d0 + 100, 'azul no avanzó'); assert.ok(m1.d < d1 - 100, 'rojo no avanzó');
});
await t('los minions enemigos se pelean entre sí y mueren con el tiempo', () => {
  const w = new World(4); run2(w, 90, pOut);
  assert.ok(w.mm.some((m) => m.dead > 0) || w.mm.some((m) => m.hp < m.max - 0.5), 'nadie se hizo daño');
});
await t('los arqueros disparan flechas y las flechas hacen daño a jugadores enemigos', () => {
  const w = new World(5), { hits, env } = noEnv();
  const m = { id: 9999, mm: 'm', kind: 'archer', ranged: true, team: 0, lane: 2, d: 500, x: 700, y: 700, hp: 3, max: 3, rng: 130, aggro: 150, cdMax: 1.4, spd: 42, cd: 0, atk: 0, dead: 0, lo: 0, flinch: 0, face: 0, mv: 0, fol: -1, fslot: 0 };
  w.mm.push(m); w.waveT = 1e9; const enemy = mkP(1, 780, 700);
  run2(w, 4, [mkP(0, 1700, 1350), enemy], env);
  assert.ok(hits.length >= 1 && hits[0].slot === 1, 'la flecha no alcanzó al jugador rojo: ' + hits.length);
});
await t('las torres disparan a los jugadores del otro equipo y no a los suyos', () => {
  const w = new World(6), { hits, env } = noEnv(); w.waveT = 1e9; const tw0 = w.tw.find((x) => x.team === 0);
  run2(w, 6, [mkP(0, tw0.x + 20, tw0.y + 20), mkP(1, tw0.x - 30, tw0.y + 40)], env);
  assert.ok(hits.length >= 2, 'disparos: ' + hits.length); assert.ok(hits.every((h) => h.slot === 1), 'disparó a su propio equipo');
});
await t('jugador en casa (safe) o muerto no es objetivo', () => {
  const w = new World(6), { hits, env } = noEnv(); w.waveT = 1e9; const tw0 = w.tw.find((x) => x.team === 0);
  run2(w, 6, [mkP(0, 1700, 1350), mkP(1, tw0.x - 30, tw0.y + 40, { safe: true })], env); assert.equal(hits.length, 0);
  run2(w, 6, [mkP(0, 1700, 1350), mkP(1, tw0.x - 30, tw0.y + 40, { dead: true })], env); assert.equal(hits.length, 0);
});
await t('golpe de jugador: valida alcance, equipo, ritmo y daño máximo', () => {
  const w = new World(1); run2(w, 2, pOut); const en = w.mm.find((m) => m.team === 1), al = w.mm.find((m) => m.team === 0);
  const near = mkP(0, en.x + 10, en.y), far = mkP(0, en.x + 800, en.y);
  const hp0 = en.hp;
  assert.equal(w.hit(far, 0, en.id, 1, 1000), false, 'fuera de alcance'); assert.equal(en.hp, hp0);
  assert.equal(w.hit(near, 0, al.id, 1, 1000), false, 'minion de su propio equipo');
  assert.equal(w.hit(near, 0, en.id, 1, 1000), true); assert.ok(Math.abs(en.hp - (hp0 - 1)) < 1e-9);
  assert.equal(w.hit(near, 0, en.id, 1, 1030), false, 'demasiado seguido');
  assert.equal(w.hit(near, 0, en.id, 999, 1200), true); assert.ok(en.hp <= 0 && en.dead > 0, 'daño recortado a 12 y muere');
  assert.equal(w.hit(near, 0, en.id, 1, 2000), false, 'ya está muerto'); assert.equal(w.hit(mkP(0, en.x, en.y, { dead: true }), 0, 12345, 1, 3000), false);
});
await t('un golpe hace retroceder al minion (flinch) y deja de atacar un momento', () => {
  const w = new World(1); run2(w, 2, pOut); const en = w.mm.find((m) => m.team === 1); w.hit(mkP(0, en.x + 10, en.y), 0, en.id, 1, 1000);
  assert.ok(en.flinch > 0);
});
await t('destruir una torre: cae, desaparece tras 2,2 s y su obstáculo se libera', () => {
  const w = new World(1); w.waveT = 1e9; const t0 = w.tw.find((x) => x.team === 1), before = w.solids().length;
  const p = mkP(0, t0.x - 30, t0.y); let now = 1000; for (let i = 0; i < 60 && t0.hp > 0; i++) { w.hit(p, 1, t0.id, 12, now); now += 100; }
  assert.ok(t0.dead > 0); run2(w, 2.5, [mkP(0, 1700, 1350), mkP(1, 1750, 1380)]);
  assert.equal(t0.gone, true); assert.equal(w.solids().length, before - 1);
});
await t('el nexo-base: las torres de los dos equipos son distintas y suman 18', () => {
  const w = new World(1); assert.equal(w.tw.length, 18); assert.equal(w.tw.filter((x) => x.team === 0).length, 9); assert.equal(w.solids().length, 18);
});
await t('reclutar (T): se une el aliado más cercano, te sigue, máx. 4, se suelta, y no se reclutan enemigos ni lejanos', () => {
  const w = new World(1); w.waveT = 1e9;
  const mk = (id, team, x, y) => ({ id, mm: 'm', kind: 'sword', ranged: false, team, lane: 2, d: 600, x, y, hp: 5, max: 5, rng: 24, aggro: 70, cdMax: 0.9, spd: 44, cd: 0, atk: 0, dead: 0, lo: 0, flinch: 0, face: 0, mv: 0, fol: -1, fslot: 0 });
  const p = mkP(0, 800, 800); const a = mk(1, 0, 810, 800), e = mk(2, 1, 805, 800), far = mk(3, 0, 900, 800);
  w.mm.push(a, e, far);
  assert.equal(w.recruit(mkP(0, 790, 100)), 'none', 'lejos de todo');
  assert.equal(w.recruit(p), 'ok'); assert.equal(a.fol, 0); assert.equal(e.fol, -1, 'el enemigo no'); assert.equal(far.fol, -1, 'el lejano no');
  p.x = 1000; p.y = 1000; // el jugador se mueve; el recluta lo sigue
  run2(w, 12, [p, mkP(1, 1700, 1350)]); assert.ok(Math.hypot(a.x - p.x, a.y - p.y) < 60, 'no le sigue: ' + Math.hypot(a.x - p.x, a.y - p.y));
  p.x = 800; p.y = 800; const near = Math.hypot(a.x - p.x, a.y - p.y); assert.ok(near > 100);
  p.x = a.x; p.y = a.y; assert.equal(w.recruit(p), 'rel'); assert.equal(a.fol, -1);
  // máximo 4
  const group = [10, 11, 12, 13, 14].map((i) => mk(i, 0, 1500 + i, 300)); w.mm.push(...group);
  const q = mkP(0, 1500, 300); const results = group.map((g) => { q.x = g.x; q.y = g.y; return w.recruit(q); });
  assert.deepEqual(results, ['ok', 'ok', 'ok', 'ok', 'max']);
  assert.deepEqual(group.slice(0, 4).map((g) => g.fslot).sort(), [0, 1, 2, 3]);
});
await t('un recluta lejos del jugador (>520) se teletransporta a su lado', () => {
  const w = new World(1); w.waveT = 1e9;
  const m = { id: 1, mm: 'm', kind: 'sword', ranged: false, team: 0, lane: 2, d: 600, x: 300, y: 300, hp: 5, max: 5, rng: 24, aggro: 70, cdMax: 0.9, spd: 44, cd: 0, atk: 0, dead: 0, lo: 0, flinch: 0, face: 0, mv: 0, fol: 0, fslot: 0 };
  w.mm.push(m); run2(w, 0.2, [mkP(0, 1200, 1000), mkP(1, 1700, 1350)]); assert.ok(Math.hypot(m.x - 1200, m.y - 1000) < 60);
});
await t('instantánea compacta: forma y tamaño razonables', () => {
  const w = new World(1); run2(w, 3, pOut); const s = w.snapshot();
  assert.equal(s.m.length, 18); assert.equal(s.m[0].length, 13); assert.equal(s.tw.length, 18); assert.ok(Array.isArray(s.b));
  assert.ok(JSON.stringify(s).length < 3500, 'tamaño ' + JSON.stringify(s).length);
});
await t('daño de entorno al jugador (duelo): invulnerable 1,3 s, no si salta alto, escudo bloquea, la muerte llega', () => {
  const { duel, A, got } = mkDuel(); const hit = (n, now, x = 100, y = 100) => duel.envHit(A, n, x, y, now);
  assert.equal(hit(1, 1000), true); assert.equal(A.g.hp, 2); assert.equal(got('A', 'eh')[0][1].hp, 2);
  assert.equal(hit(1, 1500), false, 'invulnerable'); assert.equal(hit(1, 2400), true); assert.equal(A.g.hp, 1);
  A.g.z = 9; assert.equal(hit(1, 5000), false, 'saltando'); A.g.z = 0;
  A.g.gd = 1; A.g.dir = 0; A.g.x = 100; A.g.y = 100; assert.equal(hit(1, 7000, 150, 100), true); assert.equal(got('A', 'eh').at(-1)[1].bl, 1); assert.equal(A.g.hp, 1, 'bloqueado');
  A.g.gd = 0; assert.equal(hit(1, 9000, 150, 100), true); assert.equal(A.g.dead, true); assert.equal(A.g.hp, 0);
  assert.equal(hit(1, 12000), false, 'ya muerto');
});
await t('al reaparecer eres invulnerable 1,5 s', () => {
  const { duel, A, B, S } = mkDuel(); for (let i = 0; i < 3; i++) duel.hit(B, A, { k: 'h', a: 1, ef: 0 }, 1000 + i * 300);
  duel.state(A, S(520, 440, { h: 3 }), A.g.deadAt + 3100); assert.equal(duel.envHit(A, 1, 0, 0, A.g.deadAt + 3200), false);
});
await t('los obstáculos de las torres en pie bloquean (si no, el servidor te dejaría atravesarlas)', () => {
  const w = new World(1), tw = w.tw[0]; assert.equal(insideSolid(tw.x, tw.y - 20, 0, null), false, 'las torres ya no están en el mapa fijo');
  assert.equal(insideSolid(tw.x, tw.y - 20, 0, w.solids()), true);
  tw.gone = true; assert.equal(insideSolid(tw.x, tw.y - 20, 0, w.solids()), false);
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
const goodState = { k: 's', x: 525, y: 440, d: 2, w: 3.1, m: 1, z: 0, s: 0, a: 0, o: null, ss: 2.2, sd: 0.28, h: 3, de: 0, bu: 0, fz: 0, fa: 0, wp: 0, i: 0, sh: 1, gd: 0, bw: 0, xb: 0, bc: 0, mn: 0, sl: 0, ca: null, gl: '#fff', th: 0 };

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
  assert.equal(got.d.x, 525); assert.equal(got.d.sh, 1); assert.equal(got.d.h, 3);
  assert.equal(a.msgs.some((m) => m.t === 'r' && m.d.k === 's'), false); assert.equal(c3.msgs.some((m) => m.t === 'r'), false);
  a.ws.close(); b.ws.close(); c3.ws.close();
});
await t('valida y recorta datos malos: campos fuera de rango, tipos raros, campos extra; teletransportes corregidos', async () => {
  const a = await pc(), b = await pc();
  a.send({ t: 'quick' }); b.send({ t: 'quick' }); await b.until((m) => m.t === 'start');
  a.send({ t: 'r', d: { ...goodState, x: 1e9, y: -1e9, d: 99, h: 999, gl: 'x'.repeat(500), evil: '<script>', __proto__: { a: 1 } } });
  const got = await b.until((m) => m.t === 'r' && m.d.k === 's'); const d = got.d;
  assert.equal(d.d, 7); assert.equal(d.gl.length, 20); assert.equal('evil' in d, false);
  assert.deepEqual([d.x, d.y], [520, 440], 'el rival ve la última posición válida'); assert.equal(d.h, 3, 'la vida que ve el rival la pone el servidor');
  await a.until((m) => m.t === 'r' && m.d.k === 'fix');
  a.send({ t: 'r', d: { k: 's', x: 'hola', y: 1 } }); a.send({ t: 'r', d: { k: 'xx' } }); a.send({ t: 'r', d: null }); a.ws.send('basura');
  await new Promise((r) => setTimeout(r, 150)); assert.equal(b.msgs.filter((m) => m.t === 'r' && m.d.k === 's').length, 1);
  a.ws.close(); b.ws.close();
});
await t('golpes: decide el servidor (daño máx. 2, ritmo limitado) y la víctima recibe su vida real', async () => {
  const a = await pc(), b = await pc();
  a.send({ t: 'quick' }); b.send({ t: 'quick' }); await b.until((m) => m.t === 'start');
  for (let i = 0; i < 20; i++) a.send({ t: 'r', d: { k: 'h', a: 999, fi: 1, ic: 0, x: 5, y: 5, ef: 7 } });
  await new Promise((r) => setTimeout(r, 250));
  const hits = b.msgs.filter((m) => m.t === 'r' && m.d.k === 'h'); assert.equal(hits.length, 1, 'golpes recibidos: ' + hits.length);
  assert.equal(hits[0].d.a, 2); assert.equal(hits[0].d.hp, 1); assert.equal(hits[0].d.ef, 2); assert.deepEqual([hits[0].d.x, hits[0].d.y], [520, 440], 'posición del atacante puesta por el servidor');
  a.ws.close(); b.ws.close();
});
await t('muerte por golpes: el servidor avisa a la víctima ("die") y suma al atacante ("d")', async () => {
  const a = await pc(), b = await pc();
  a.send({ t: 'quick' }); b.send({ t: 'quick' }); await b.until((m) => m.t === 'start');
  const hostIsA = a.msgs.find((m) => m.t === 'start').host === 1; const [atk, vic] = hostIsA ? [a, b] : [b, a];
  for (let i = 0; i < 2; i++) { atk.send({ t: 'r', d: { k: 'h', a: 2, ef: 0 } }); await new Promise((r) => setTimeout(r, 260)); }
  await vic.until((m) => m.t === 'r' && m.d.k === 'die'); await atk.until((m) => m.t === 'r' && m.d.k === 'd' && m.d.c === 1);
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

console.log('Mundo compartido por WebSocket');
const startPair = async () => {
  const a = await pc(), b = await pc(); a.send({ t: 'quick' }); b.send({ t: 'quick' });
  const sa = await a.until((m) => m.t === 'start'), sb = await b.until((m) => m.t === 'start');
  const [host, guest] = sa.host === 1 ? [a, b] : [b, a]; const room = [...srv.relay.rooms.values()].find((r) => r.started && r.players.length === 2);
  return { host, guest, room, all: [a, b] };
};
const lastWs = (c) => c.msgs.filter((m) => m.t === 'r' && m.d.k === 'ws').at(-1)?.d;
await t('al empezar, cada jugador recibe las 18 torres y su equipo (anfitrión azul 0, invitado rojo 1)', async () => {
  const { host, guest, all } = await startPair();
  const wh = await host.until((m) => m.t === 'r' && m.d.k === 'wi'), wg = await guest.until((m) => m.t === 'r' && m.d.k === 'wi');
  assert.equal(wh.d.myTeam, 0); assert.equal(wg.d.myTeam, 1); assert.equal(wh.d.tw.length, 18); assert.deepEqual(wh.d.tw, wg.d.tw);
  all.forEach((c) => c.ws.close());
});
await t('los dos jugadores ven EXACTAMENTE los mismos minions (mismos ids, equipos y vidas) y torres', async () => {
  const { host, guest, all } = await startPair(); await new Promise((r) => setTimeout(r, 3500));
  const sh = lastWs(host), sg = lastWs(guest); assert.ok(sh && sg, 'sin instantáneas');
  assert.ok(sh.m.length >= 18, 'minions: ' + sh.m.length);
  const ids = (s) => s.m.map((m) => m[0]).sort((x, y) => x - y).join(); assert.equal(ids(sh), ids(sg), 'cada uno ve minions distintos');
  const byId = new Map(sg.m.map((m) => [m[0], m])); for (const m of sh.m) { const o = byId.get(m[0]); assert.equal(m[1], o[1]); assert.ok(Math.abs(m[3] - o[3]) < 25 && Math.abs(m[4] - o[4]) < 25, 'posición muy distinta'); }
  assert.equal(sh.tw.length, 18);
  const n0 = host.msgs.filter((m) => m.t === 'r' && m.d.k === 'ws').length; assert.ok(n0 >= 30, 'instantáneas en 3,5 s: ' + n0); // ~15/s
  all.forEach((c) => c.ws.close());
});
await t('un golpe a un minion enemigo lo valida el servidor y su vida baja para los DOS jugadores', async () => {
  const { host, guest, room, all } = await startPair(); await new Promise((r) => setTimeout(r, 2500));
  const en = room.world.mm.find((m) => m.team === 1 && m.dead <= 0); room.players[0].g.x = en.x + 12; room.players[0].g.y = en.y; // el jugador azul junto a un minion rojo
  const hp0 = en.hp; host.send({ t: 'r', d: { k: 'x', ty: 0, id: en.id, a: 1 } }); await new Promise((r) => setTimeout(r, 250));
  const seen = (c) => lastWs(c).m.find((m) => m[0] === en.id); assert.ok(seen(host)[5] < hp0 - 0.5, 'host no lo ve herido'); assert.ok(seen(guest)[5] < hp0 - 0.5, 'el invitado no lo ve herido');
  host.send({ t: 'r', d: { k: 'x', ty: 0, id: en.id, a: 1 } }); host.send({ t: 'r', d: { k: 'x', ty: 0, id: -5, a: 1 } }); host.send({ t: 'r', d: { k: 'x', ty: 0, id: en.id, a: 'mucho' } }); // basura
  all.forEach((c) => c.ws.close());
});
await t('trampa: golpear un minion desde el otro lado del mapa no cuenta', async () => {
  const { host, room, all } = await startPair(); await new Promise((r) => setTimeout(r, 2500));
  const en = room.world.mm.find((m) => m.team === 1); room.players[0].g.x = 100; room.players[0].g.y = 100; en.x = 1500; en.y = 1200; const hp0 = en.hp;
  host.send({ t: 'r', d: { k: 'x', ty: 0, id: en.id, a: 12 } }); await new Promise((r) => setTimeout(r, 200)); assert.equal(en.hp, hp0);
  all.forEach((c) => c.ws.close());
});
await t('una torre enemiga dispara al jugador y el servidor le manda su vida (mensaje "eh"); al rival no le llega', async () => {
  const { host, guest, room, all } = await startPair(); const tw = room.world.tw.find((x) => x.team === 0);
  room.players[1].g.x = tw.x + 40; room.players[1].g.y = tw.y + 30; // el jugador rojo se mete junto a una torre azul
  const eh = await guest.until((m) => m.t === 'r' && m.d.k === 'eh', 4000); assert.equal(eh.d.hp, 2);
  assert.equal(host.msgs.some((m) => m.t === 'r' && m.d.k === 'eh'), false); assert.equal(room.players[1].g.hp, 2);
  all.forEach((c) => c.ws.close());
});
await t('reclutar con T: el servidor responde y el minion pasa a seguirte (lo ven los dos)', async () => {
  const { host, guest, room, all } = await startPair(); await new Promise((r) => setTimeout(r, 2200));
  const al = room.world.mm.find((m) => m.team === 0 && m.dead <= 0); room.players[0].g.x = al.x + 5; room.players[0].g.y = al.y;
  host.send({ t: 'r', d: { k: 'rc' } }); const r = await host.until((m) => m.t === 'r' && m.d.k === 'rcr'); assert.equal(r.d.c, 'ok'); assert.equal(al.fol, 0);
  await new Promise((r2) => setTimeout(r2, 250)); assert.equal(lastWs(guest).m.find((m) => m[0] === al.id)[11], 1, 'el rival lo ve como reclutado por el equipo azul');
  all.forEach((c) => c.ws.close());
});
await t('si el jugador muere por un minion/torre, la partida lo sabe: "eh" con 0 de vida y reaparición válida', async () => {
  const { guest, room, all } = await startPair(); room.players[1].g.hp = 1; const tw = room.world.tw.find((x) => x.team === 0);
  room.players[1].g.x = tw.x + 40; room.players[1].g.y = tw.y + 30;
  const eh = await guest.until((m) => m.t === 'r' && m.d.k === 'eh', 4000); assert.equal(eh.d.hp, 0); assert.equal(room.players[1].g.dead, true);
  all.forEach((c) => c.ws.close());
});

await srv.close();
console.log(`\n${pass} pruebas OK${process.exitCode ? ' — HAY FALLOS' : ''}`);
