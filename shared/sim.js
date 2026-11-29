// =====================================================================
//  SIMULACIÓN COMPARTIDA (cliente + servidor)
//  - Paso fijo (TICK). Sin DOM, sin canvas, sin Math.random: determinista.
//  - El SERVIDOR es la autoridad. El cliente solo la usa para predecir
//    su propio movimiento (moveHero) y para leer las constantes.
//  - Para balancear el juego toca SOLO las constantes de este archivo.
// =====================================================================
export const TICK = 30;
export const DT = 1 / TICK;
export const WORLD = { w: 1600, h: 1000 };

export const HERO   = { r: 11, speed: 105, hp: 100, mana: 100, hpRegen: 1.2, manaRegen: 5, respawn: 5 };
export const ATK    = { cd: 0.55, range: 30, arc: Math.PI * 0.9, dmg: 14 };            // ataque básico (arco cuerpo a cuerpo)
export const SK     = { cd: 3, mana: 30, speed: 280, life: 0.8, dmg: 30, r: 5 };      // habilidad 1: proyectil de maná
export const TOWER  = { hp: 700, r: 16, range: 140, dmg: 12, cd: 1, speed: 220, life: 0.9, pr: 3 };
export const NEXUS  = { hp: 1500, r: 26 };

// Rocas / cráteres: rectángulos [x, y, ancho, alto]. Simétricos respecto a x=800 e y=500.
export const WALLS = [
  [740, 380, 120, 240],
  [480, 180, 90, 90], [1030, 180, 90, 90],
  [480, 730, 90, 90], [1030, 730, 90, 90],
];

// Edificios estáticos (equipo 0 a la izquierda, equipo 1 a la derecha)
export const BUILDINGS = [
  { id: 100, kind: 'nexus', team: 0, x: 110,  y: 500, r: NEXUS.r },
  { id: 101, kind: 'tower', team: 0, x: 360,  y: 330, r: TOWER.r },
  { id: 102, kind: 'tower', team: 0, x: 360,  y: 670, r: TOWER.r },
  { id: 200, kind: 'nexus', team: 1, x: 1490, y: 500, r: NEXUS.r },
  { id: 201, kind: 'tower', team: 1, x: 1240, y: 330, r: TOWER.r },
  { id: 202, kind: 'tower', team: 1, x: 1240, y: 670, r: TOWER.r },
];
export const SPAWN = [[190, 500], [1410, 500]];
export const NOIN = Object.freeze({ mx: 0, my: 0, aim: 0, a: 0, s: 0 });

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r1 = (v) => Math.round(v * 10) / 10;

function angDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

// Saca a una entidad circular de las rocas y de los edificios (determinista).
function pushOut(e, r) {
  for (const [x, y, w, h] of WALLS) {
    const cx = clamp(e.x, x, x + w), cy = clamp(e.y, y, y + h);
    const dx = e.x - cx, dy = e.y - cy, d2 = dx * dx + dy * dy;
    if (d2 < r * r) {
      if (d2 > 1e-6) { const d = Math.sqrt(d2), p = r - d; e.x += (dx / d) * p; e.y += (dy / d) * p; }
      else {
        const l = e.x - x, rr = x + w - e.x, t = e.y - y, b = y + h - e.y, m = Math.min(l, rr, t, b);
        if (m === l) e.x = x - r; else if (m === rr) e.x = x + w + r; else if (m === t) e.y = y - r; else e.y = y + h + r;
      }
    }
  }
  for (const b of BUILDINGS) {
    const dx = e.x - b.x, dy = e.y - b.y, d = Math.hypot(dx, dy), m = r + b.r;
    if (d < m && d > 1e-6) { e.x = b.x + (dx / d) * m; e.y = b.y + (dy / d) * m; }
  }
}

// Movimiento de un héroe. Lo usa el servidor Y la predicción del cliente: debe ser idéntico.
export function moveHero(h, mx, my, dt) {
  const l = Math.hypot(mx, my);
  if (l > 1) { mx /= l; my /= l; }
  h.x += mx * HERO.speed * dt;
  h.y += my * HERO.speed * dt;
  pushOut(h, HERO.r);
  h.x = clamp(h.x, HERO.r, WORLD.w - HERO.r);
  h.y = clamp(h.y, HERO.r, WORLD.h - HERO.r);
}

export function createWorld() {
  return {
    tick: 0, nextId: 1000, winner: null, events: [], projs: [], heroes: {},
    buildings: BUILDINGS.map((b) => ({ ...b, hp: b.kind === 'nexus' ? NEXUS.hp : TOWER.hp, maxhp: b.kind === 'nexus' ? NEXUS.hp : TOWER.hp, cd: 0 })),
  };
}

function spawnPos(id, team) {
  return [SPAWN[team][0], SPAWN[team][1] + ((id % 5) - 2) * 22];
}

export function addHero(w, id, team, name = '') {
  const [x, y] = spawnPos(id, team);
  w.heroes[id] = { id, team, name, x, y, aim: team === 0 ? 0 : Math.PI, hp: HERO.hp, mana: HERO.mana, cdA: 0, cdS: 0, dead: 0, kills: 0, deaths: 0 };
  return w.heroes[id];
}
export function removeHero(w, id) { delete w.heroes[id]; }

const shielded = (w, b) => b.kind === 'nexus' && w.buildings.some((o) => o.team === b.team && o.kind === 'tower' && o.hp > 0);

function damage(w, t, dmg, ownerId) {
  if (t.kind) {
    t.hp = Math.max(0, t.hp - dmg);
    w.events.push(['hit', t.x, t.y, dmg]);
    if (t.hp <= 0) {
      w.events.push(['bd', t.id]);
      if (t.kind === 'nexus' && w.winner == null) w.winner = 1 - t.team;
    }
    return;
  }
  t.hp -= dmg;
  w.events.push(['hit', t.x, t.y - 8, dmg]);
  if (t.hp <= 0) {
    t.hp = 0; t.dead = HERO.respawn; t.deaths++;
    const o = w.heroes[ownerId]; if (o) o.kills++;
    w.events.push(['kill', t.id, ownerId, t.x, t.y]);
  }
}

function spawnProj(w, team, owner, x, y, ang, speed, life, dmg, r, kind) {
  w.projs.push({ id: w.nextId++, team, owner, x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, life, dmg, r, kind });
}

function melee(w, h) {
  h.cdA = ATK.cd;
  w.events.push(['swing', h.x, h.y, h.aim]);
  for (const t of Object.values(w.heroes)) {
    if (t.team === h.team || t.dead > 0) continue;
    const dx = t.x - h.x, dy = t.y - h.y, d = Math.hypot(dx, dy);
    if (d <= ATK.range + HERO.r && (d < HERO.r || Math.abs(angDiff(Math.atan2(dy, dx), h.aim)) <= ATK.arc / 2)) damage(w, t, ATK.dmg, h.id);
  }
  for (const b of w.buildings) {
    if (b.team === h.team || b.hp <= 0) continue;
    if (Math.hypot(b.x - h.x, b.y - h.y) <= ATK.range + b.r && !shielded(w, b)) damage(w, b, ATK.dmg, h.id);
  }
}

function respawn(h) {
  const [x, y] = spawnPos(h.id, h.team);
  h.x = x; h.y = y; h.hp = HERO.hp; h.mana = HERO.mana; h.dead = 0; h.cdA = 0; h.cdS = 0;
}

// Avanza el mundo UN tick. inputs: { [heroId]: {mx,my,aim,a,s} }
export function step(w, inputs, dt = DT) {
  w.tick++;
  if (w.winner != null) return;

  for (const h of Object.values(w.heroes)) {
    if (h.dead > 0) { h.dead -= dt; if (h.dead <= 0) respawn(h); continue; }
    const inp = inputs[h.id] || NOIN;
    h.cdA = Math.max(0, h.cdA - dt);
    h.cdS = Math.max(0, h.cdS - dt);
    h.hp = Math.min(HERO.hp, h.hp + HERO.hpRegen * dt);
    h.mana = Math.min(HERO.mana, h.mana + HERO.manaRegen * dt);
    h.aim = inp.aim;
    moveHero(h, inp.mx, inp.my, dt);
    if (inp.a && h.cdA <= 0) melee(w, h);
    if (inp.s && h.cdS <= 0 && h.mana >= SK.mana) {
      h.cdS = SK.cd; h.mana -= SK.mana;
      spawnProj(w, h.team, h.id, h.x, h.y, h.aim, SK.speed, SK.life, SK.dmg, SK.r, 1);
    }
  }

  // Torres: disparan al héroe enemigo más cercano en rango
  for (const b of w.buildings) {
    if (b.kind !== 'tower' || b.hp <= 0) continue;
    b.cd = Math.max(0, b.cd - dt);
    if (b.cd > 0) continue;
    let best = null, bd = TOWER.range;
    for (const t of Object.values(w.heroes)) {
      if (t.team === b.team || t.dead > 0) continue;
      const d = Math.hypot(t.x - b.x, t.y - b.y);
      if (d < bd) { bd = d; best = t; }
    }
    if (best) {
      b.cd = TOWER.cd;
      spawnProj(w, b.team, b.id, b.x, b.y, Math.atan2(best.y - b.y, best.x - b.x), TOWER.speed, TOWER.life, TOWER.dmg, TOWER.pr, 2);
    }
  }

  // Proyectiles
  const keep = [];
  for (const p of w.projs) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    if (p.life <= 0 || p.x < 0 || p.y < 0 || p.x > WORLD.w || p.y > WORLD.h) continue;
    let dead = false;
    for (const [x, y, ww, hh] of WALLS) if (p.x >= x - p.r && p.x <= x + ww + p.r && p.y >= y - p.r && p.y <= y + hh + p.r) { dead = true; break; }
    if (!dead) for (const t of Object.values(w.heroes)) {
      if (t.team === p.team || t.dead > 0) continue;
      if (Math.hypot(t.x - p.x, t.y - p.y) < HERO.r + p.r) { damage(w, t, p.dmg, p.owner); dead = true; break; }
    }
    if (!dead) for (const b of w.buildings) {
      if (b.team === p.team || b.hp <= 0) continue;
      if (Math.hypot(b.x - p.x, b.y - p.y) < b.r + p.r) { if (!shielded(w, b)) damage(w, b, p.dmg, p.owner); dead = true; break; }
    }
    if (!dead) keep.push(p);
  }
  w.projs = keep;
}

// Formato compacto que viaja por la red. El cliente lo interpreta en main.js
export function serialize(w) {
  return {
    k: w.tick,
    h: Object.values(w.heroes).map((h) => [h.id, r1(h.x), r1(h.y), Math.round(h.aim * 100) / 100, Math.round(h.hp), Math.round(h.mana), h.dead > 0 ? 1 : 0, r1(h.cdA), r1(h.cdS), h.kills, h.deaths]),
    p: w.projs.map((p) => [p.id, p.team, r1(p.x), r1(p.y), Math.round(p.vx), Math.round(p.vy), p.kind]),
    b: w.buildings.map((b) => Math.round(b.hp)),
    ev: w.events.map((e) => e.map((v) => (typeof v === 'number' ? r1(v) : v))),
    win: w.winner,
  };
}

// Valida y normaliza un input recibido por red (nunca se confía en el cliente)
export function sanitizeInput(m) {
  const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : 0);
  if (!m || typeof m !== 'object') return null;
  const seq = Number.isInteger(m.seq) && m.seq >= 0 && m.seq < 2 ** 31 ? m.seq : -1;
  if (seq < 0) return null;
  return { seq, mx: num(m.mx, -1, 1), my: num(m.my, -1, 1), aim: num(m.aim, -7, 7), a: m.a ? 1 : 0, s: m.s ? 1 : 0 };
}
