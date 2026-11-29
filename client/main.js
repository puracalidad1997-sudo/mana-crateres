import { TICK, DT, HERO, moveHero } from './shared/sim.js';
import { serverUrl } from './config.js';
import { Net } from './net.js';
import { Input } from './input.js';
import { Renderer } from './render.js';
import { BUILDINGS } from './shared/sim.js';

const $ = (id) => document.getElementById(id);
const canvas = $('c'), menu = $('menu'), statusEl = $('status');
const renderer = new Renderer(canvas), input = new Input(canvas);
const INTERP_MS = 110;       // los demás jugadores se dibujan 110 ms "en el pasado" para que se vean suaves
const store = { get: (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
$('name').value = store.get('mana.name');
$('room').value = store.get('mana.room');

const net = new Net({ onMsg, onClose });
let inGame = false, myId = 0, myTeam = 0, roomCode = '', roster = new Map();
let snaps = [], seq = 0, pending = [], pred = { x: 0, y: 0 }, camSnap = true, deadAt = 0, wasDead = false;
let fxList = [], prevPos = new Map(), acc = 0, lastT = performance.now();
const bhp = {};

function parseSnap(m) {
  const hm = new Map();
  for (const a of m.h) hm.set(a[0], { id: a[0], team: roster.get(a[0])?.team ?? 0, x: a[1], y: a[2], aim: a[3], hp: a[4], mana: a[5], dead: a[6], cdA: a[7], cdS: a[8], kills: a[9], deaths: a[10] });
  return { t: performance.now(), a: m.a, hm, p: m.p, b: m.b, ev: m.ev, win: m.win };
}

function onMsg(m) {
  if (m.t === 'welcome') {
    myId = m.id; myTeam = m.team; roomCode = m.room; roster = new Map(m.roster.map((r) => [r[0], { team: r[1], name: r[2] }]));
    snaps = []; pending = []; seq = 0; camSnap = true; inGame = true; menu.classList.add('off');
  } else if (m.t === 'roster') {
    roster = new Map(m.p.map((r) => [r[0], { team: r[1], name: r[2] }]));
  } else if (m.t === 'snap') {
    const s = parseSnap(m); snaps.push(s); if (snaps.length > 30) snaps.shift();
    s.b.forEach((hp, i) => { bhp[BUILDINGS[i].id] = hp; });
    const now = performance.now();
    for (const e of s.ev) {
      if (e[0] === 'hit') fxList.push({ k: 'hit', x: e[1], y: e[2], v: Math.round(e[3]), t0: now, dur: 600 });
      else if (e[0] === 'swing') fxList.push({ k: 'swing', x: e[1], y: e[2], a: e[3], t0: now, dur: 150 });
      else if (e[0] === 'bd') { const b = BUILDINGS.find((x) => x.id === e[1]); if (b) fxList.push({ k: 'bd', x: b.x, y: b.y, t0: now, dur: 900 }); }
      else if (e[0] === 'kill') fxList.push({ k: 'kill', x: e[3], y: e[4], t0: now, dur: 500 });
    }
    // Reconciliación: partimos de la posición autoritativa y re-aplicamos los inputs aún no confirmados
    const me = s.hm.get(myId);
    if (me) {
      pending = pending.filter((i) => i.seq > s.a);
      pred.x = me.x; pred.y = me.y;
      if (!me.dead) for (const i of pending) moveHero(pred, i.mx, i.my, DT);
      if (me.dead && !wasDead) deadAt = now; wasDead = !!me.dead;
    }
  } else if (m.t === 'err') {
    statusEl.textContent = m.m === 'full' ? 'La sala está llena.' : 'Error del servidor.';
  }
}

function onClose() {
  inGame = false; snaps = []; menu.classList.remove('off'); $('play').disabled = false;
  statusEl.textContent = 'Desconectado del servidor.';
}

async function play() {
  const name = $('name').value.trim(), room = $('room').value.trim();
  store.set('mana.name', name); store.set('mana.room', room);
  $('play').disabled = true; statusEl.textContent = 'Conectando…';
  try { await net.connect(serverUrl(), { name, room }); statusEl.textContent = ''; }
  catch (e) { statusEl.textContent = 'No se pudo conectar (' + e.message + ').'; $('play').disabled = false; }
}
$('play').onclick = play;
addEventListener('keydown', (e) => { if (e.key === 'Enter' && !inGame && !$('play').disabled) play(); });

// Un input por tick fijo, igual que el servidor
function tickInput() {
  const me = snaps.length ? snaps[snaps.length - 1].hm.get(myId) : null;
  const dead = me && me.dead;
  const s = input.sample(pred.x, pred.y, (x, y) => renderer.toWorld(x, y));
  const inp = dead ? { mx: 0, my: 0, aim: s.aim, a: 0, s: 0 } : s;
  seq++;
  net.send({ t: 'in', seq, ...inp });
  if (!dead) { moveHero(pred, inp.mx, inp.my, DT); pending.push({ seq, mx: inp.mx, my: inp.my }); }
  if (pending.length > 60) pending.shift();
}

function interpolated(now) {
  const latest = snaps[snaps.length - 1], rt = now - INTERP_MS;
  let A = snaps[0], B = null;
  for (let i = snaps.length - 1; i >= 0; i--) if (snaps[i].t <= rt) { A = snaps[i]; B = snaps[i + 1] || null; break; }
  const f = B ? Math.min(1, Math.max(0, (rt - A.t) / (B.t - A.t || 1))) : 0;
  const out = [];
  for (const h of latest.hm.values()) {
    const a = A.hm.get(h.id) || h, b = (B && B.hm.get(h.id)) || a;
    let da = b.aim - a.aim; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    out.push({ ...h, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, aim: a.aim + da * f });
  }
  return out;
}

function frame(now) {
  requestAnimationFrame(frame);
  const dtMs = Math.min(100, now - lastT); lastT = now;
  if (inGame) { acc += dtMs / 1000; while (acc >= DT) { acc -= DT; tickInput(); } }
  renderer.g.setTransform(1, 0, 0, 1, 0, 0);

  if (!inGame || !snaps.length) {
    renderer.follow(800 - 0, 500, true); renderer.ground();
    for (const b of BUILDINGS) renderer.building(b, 1, 1);
    return;
  }
  const latest = snaps[snaps.length - 1], heroes = interpolated(now), meAuth = latest.hm.get(myId);
  const me = meAuth ? { ...meAuth, x: pred.x, y: pred.y } : null;
  renderer.follow(pred.x, pred.y, camSnap); camSnap = false;
  renderer.ground();
  BUILDINGS.forEach((b) => { const st = bhp[b.id]; renderer.building(b, st ?? 1, b.kind === 'nexus' ? 1500 : 700); });

  const drawList = heroes.map((h) => (h.id === myId && me ? me : h)).sort((a, b) => a.y - b.y);
  for (const h of drawList) {
    const p = prevPos.get(h.id), moving = p ? Math.hypot(h.x - p.x, h.y - p.y) > 0.05 : false;
    prevPos.set(h.id, { x: h.x, y: h.y });
    renderer.hero(h, roster.get(h.id)?.name, h.id === myId, moving, now);
  }
  const age = Math.min(0.12, (now - latest.t) / 1000);
  for (const p of latest.p) renderer.proj({ team: p[1], kind: p[6] }, p[2] + p[4] * age, p[3] + p[5] * age);
  fxList = fxList.filter((f) => now - f.t0 < f.dur);
  renderer.fx(fxList, now);

  const score = [0, 0]; for (const h of latest.hm.values()) { const t = roster.get(h.id)?.team; if (t === 0 || t === 1) score[t] += h.kills; }
  renderer.hud({ me, myId, myTeam, heroes: [...heroes.map((h) => (h.id === myId && me ? me : h))], bhp, score, ping: net.ping, room: roomCode, win: latest.win, respawnIn: Math.max(0, HERO.respawn - (now - deadAt) / 1000) });
}
requestAnimationFrame(frame);

// Útil para depurar desde la consola del navegador
window.__game = { net, get snaps() { return snaps; }, TICK };
