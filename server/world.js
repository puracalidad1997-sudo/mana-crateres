// =====================================================================
//  MUNDO COMPARTIDO DEL SERVIDOR  (Etapa 1: oleadas, minions, torres, flechas y reclutas)
//
//  Hay UN solo mundo por partida, simulado aquí. Los navegadores solo lo dibujan
//  (reciben instantáneas 15 veces por segundo). Es un port fiel de la lógica del
//  módulo MOBA de tu juego (stepMinion / stepTower / stepBolts / wave / recToggle).
//
//  Equipos: el anfitrión es el equipo 0 (azul) y el invitado el equipo 1 (rojo).
//  Fuera de esta etapa (por ahora): cráteres/huecos (los minions no caen en ellos),
//  aturdir/ralentizar y los efectos de las gemas sobre minions/torres.
// =====================================================================
import { MAP } from './duel.js';

export const K = {
  waveEvery: 22, minionCap: 54, spawnGap: 0.9,
  towerHp: 36, towerRng: 150, towerCd: 1.6, towerBoltDmg: 2, towerBoltSpeed: 250,
  deadFor: 2.2, flinch: 0.18,
  hitRange: 450,        // alcance máx. para que un golpe de jugador cuente (cuerpo a cuerpo y a distancia)
  hitGapMs: 90,         // tiempo mínimo entre golpes del mismo jugador al mismo minion/torre
  maxHit: 12,           // daño máximo por golpe
  recMax: 4, recRange: 34, recLeash: 230, recTp: 520,
  fslot: [[-24, 14], [24, 14], [-42, -4], [42, -4]],
  kinds: { sword: { hp: 5, rng: 24, aggro: 70, cdMax: 0.9, spd: 44, lo: 9 }, archer: { hp: 3, rng: 130, aggro: 150, cdMax: 1.4, spd: 42, lo: 16 } },
};

const mulberry32 = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const fwd = (m) => (m.team === 0 ? 1 : -1);
const LANES = MAP.lanes;
const laneLen = (l) => { let n = 0; const P = LANES[l]; for (let k = 0; k < P.length - 1; k++) n += Math.hypot(P[k + 1][0] - P[k][0], P[k + 1][1] - P[k][1]); return n; };
const LEN = LANES.map((_, l) => laneLen(l));
function lanePos(l, d) {
  const P = LANES[l];
  for (let k = 0; k < P.length - 1; k++) {
    const a = P[k], b = P[k + 1], n = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d <= n || k === P.length - 2) { const f = Math.max(0, Math.min(1, d / n)); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; }
    d -= n;
  }
}
function laneFrame(m) {
  const p = lanePos(m.lane, m.d), a = lanePos(m.lane, Math.max(0, m.d - 5)), b = lanePos(m.lane, Math.min(LEN[m.lane], m.d + 5));
  const tx = b[0] - a[0], ty = b[1] - a[1], n = Math.hypot(tx, ty) || 1;
  return { x: p[0], y: p[1], tx: tx / n, ty: ty / n, nx: -ty / n, ny: tx / n };
}
function moveBy(m, tx, ty, sp, dt) {
  const dx = tx - m.x, dy = ty - m.y, d = Math.hypot(dx, dy); if (d < 1) return 0;
  const st = Math.min(sp * dt, d); m.x += (dx / d) * st; m.y += (dy / d) * st; m.face = Math.atan2(dy, dx); return d - st;
}
function syncLane(m) { // al soltar a un recluta: su avance por el carril se pone donde está
  const L = LEN[m.lane]; let best = m.d, bd = 1e9;
  for (let d = Math.max(0, m.d - 220); d <= Math.min(L, m.d + 220); d += 8) { const p = lanePos(m.lane, d), q = Math.hypot(p[0] - m.x, p[1] - m.y); if (q < bd) { bd = q; best = d; } }
  m.d = Math.max(0, Math.min(L, best + fwd(m) * 18));
}
// Pared que detiene las flechas (los mismos obstáculos que MAPA.arrowHit: árboles y paredes, nunca torres/bases)
const ARROW_WALLS = MAP.sol.filter((s) => !s[5] && (s[3] || s[4]));
function arrowHitsWall(b) {
  const gx = b.x, gy = b.y + 8, pts = [[gx, gy]];
  if (b.px !== undefined) pts.push([(gx + b.px) / 2, (gy + b.py) / 2]);
  b.px = gx; b.py = gy;
  for (const [x, y] of pts) for (const s of ARROW_WALLS) {
    if (Math.abs(x - s[0]) > s[2] + 3 || Math.abs(y - s[1]) > s[2] + 3) continue;
    if (Math.hypot(x - s[0], y - s[1]) < s[2] + 1) return true;
  }
  return false;
}

export class World {
  constructor(seed = 1) {
    this.rnd = mulberry32(seed);
    this.t = 0; this.waveT = 0; this.nextId = 1;
    this.spawnQ = []; this.mm = []; this.bolts = []; this.lastHit = new Map();
    this.tw = MAP.towers.map((a, i) => ({ id: i, team: a[0], lane: a[1], x: a[2], y: a[3], hp: K.towerHp, max: K.towerHp, cd: 0, dead: 0, gone: false, mm: 't' }));
  }

  towerList() { return MAP.towers; }
  // Obstáculos de las torres que siguen en pie (para la comprobación de colisiones de los jugadores)
  solids() { return this.tw.filter((t) => !t.gone).map((t) => [t.x, t.y - 20, 22, 0, 1, 1]); }

  // ---------- oleadas ----------
  wave() {
    const KD = ['sword', 'sword', 'archer'];
    LANES.forEach((_, l) => { for (let k = 0; k < 3; k++) [0, 1].forEach((team) => this.spawnQ.push({ t: k * K.spawnGap, team, l, kind: KD[k] })); });
  }
  spawnMinion(team, l, kind) {
    if (this.mm.length > K.minionCap) return;
    const kd = K.kinds[kind], sw = kind === 'sword', d = team === 0 ? 70 : LEN[l] - 70, p = lanePos(l, d), hp = kd.hp * (0.9 + this.rnd() * 0.25);
    this.mm.push({ id: this.nextId++, mm: 'm', kind, ranged: !sw, team, lane: l, d, x: p[0], y: p[1], hp, max: hp, rng: kd.rng, aggro: kd.aggro, cdMax: kd.cdMax, spd: kd.spd,
      cd: 0.3, atk: 0, dead: 0, lo: (this.rnd() < 0.5 ? -1 : 1) * kd.lo, flinch: 0, face: team === 0 ? -0.8 : 0.8, mv: 0, fol: -1, fslot: 0 });
  }

  // ---------- daño ----------
  dmgMM(t, a) { if (t.dead > 0 || t.gone) return; t.hp -= a; if (t.hp <= 0) { t.hp = 0; t.dead = K.deadFor; } }

  // Enemigos candidatos (minions, torres y jugadores del otro equipo), de más cerca a más lejos
  foes(m, range, players) {
    const out = [];
    for (const o of this.mm) if (o.team !== m.team && !(o.dead > 0)) { const d = Math.hypot(o.x - m.x, o.y - m.y); if (d < range) out.push([d, o]); }
    for (const o of this.tw) if (o.team !== m.team && !(o.dead > 0) && !o.gone) { const d = Math.hypot(o.x - m.x, o.y - m.y); if (d < range + 20) out.push([d, o]); }
    for (const p of players) if (p.team !== m.team && !p.dead && !p.safe) { const d = Math.hypot(p.x - m.x, p.y - m.y); if (d < range) out.push([d, p]); }
    out.sort((a, b) => a[0] - b[0]);
    return out;
  }

  fireArrow(m, tx, ty) {
    const a = Math.atan2(ty - (m.y - 10), tx - m.x) + (this.rnd() - 0.5) * 0.14;
    this.bolts.push({ k: 'arrow', x: m.x, y: m.y - 10, vx: Math.cos(a) * 320, vy: Math.sin(a) * 320, a, life: 1, team: m.team, dmg: 1 });
  }

  stepMinion(m, dt, players, env) {
    m.cd = Math.max(0, m.cd - dt); m.atk = Math.max(0, m.atk - dt); m.mv = 0;
    if (m.flinch > 0) { m.flinch -= dt; const f = laneFrame(m); m.x -= f.tx * fwd(m) * 45 * dt; m.y -= f.ty * fwd(m) * 45 * dt; return; }
    const fl = this.foes(m, m.aggro, players); let tg = fl.length ? fl[0][1] : null;
    const owner = m.fol >= 0 ? players[m.fol] : null;
    if (owner) {
      const pd = Math.hypot(owner.x - m.x, owner.y - m.y), so = K.fslot[m.fslot || 0];
      if (pd > K.recTp) { m.x = owner.x + so[0]; m.y = owner.y + so[1]; } // se quedó muy lejos: reaparece junto al jugador
      else if (tg && pd > K.recLeash) tg = null;                         // no se aleja demasiado persiguiendo enemigos
    }
    if (tg) {
      const tx = tg.x, ty = tg.y, dx = tx - m.x, dy = ty - m.y, d = Math.hypot(dx, dy) || 1, isT = tg.mm === 't'; m.face = Math.atan2(dy, dx);
      if (m.ranged) {
        if (d < 60) { m.x -= (dx / d) * m.spd * 1.1 * dt; m.y -= (dy / d) * m.spd * 1.1 * dt; m.mv = 1; }
        else if (d > m.rng) { moveBy(m, tx, ty, m.spd, dt); m.mv = 1; }
        if (d <= m.rng && d >= 36 && m.cd <= 0) { m.cd = m.cdMax; m.atk = 0.3; this.fireArrow(m, tx, ty); }
      } else {
        const reach = m.rng + (isT ? 24 : 0);
        if (d > reach - 4) { moveBy(m, tx, ty, m.spd * 1.1, dt); m.mv = 1; }
        else if (m.cd <= 0) { m.cd = m.cdMax; m.atk = 0.28; if (tg.isP) env.hitP(tg.slot, 1, m.x, m.y); else this.dmgMM(tg, isT ? 0.6 : 1); }
      }
    } else if (owner) { // seguir al jugador (su sitio en la formación)
      const so = K.fslot[m.fslot || 0], gx = owner.x + so[0], gy = owner.y + so[1], dd = Math.hypot(gx - m.x, gy - m.y);
      if (dd > 8) { moveBy(m, gx, gy, m.spd * (dd > 90 ? 2.3 : 1.25), dt); m.mv = 1; }
      else m.face = (owner.dir || 0) * Math.PI / 4;
    } else {
      m.d = Math.max(0, Math.min(LEN[m.lane], m.d + fwd(m) * m.spd * dt));
      const f = laneFrame(m); moveBy(m, f.x + f.nx * m.lo, f.y + f.ny * m.lo, m.spd * 1.6, dt); m.mv = 1;
    }
  }

  stepTower(t, dt, players) {
    t.cd = Math.max(0, t.cd - dt);
    if (t.cd > 0) return;
    const fl = this.foes({ x: t.x, y: t.y, team: t.team }, K.towerRng, players); let tg = null;
    for (const [, o] of fl) if (!o.isP) { tg = o; break; } // prefiere minions/torres antes que jugadores
    if (!tg && fl.length) tg = fl[0][1];
    if (tg) this.bolts.push({ k: 'bolt', x: t.x, y: t.y - 72, tgP: tg.isP ? tg.slot : -1, tg: tg.isP ? null : tg, team: t.team, dmg: K.towerBoltDmg, sp: K.towerBoltSpeed, src: [t.x, t.y], life: 0 }), t.cd = K.towerCd;
  }

  stepBolts(dt, players, env) {
    const keep = [];
    for (const b of this.bolts) {
      if (b.k === 'bolt') {
        const P = b.tgP >= 0 ? players[b.tgP] : null, tg = P || b.tg;
        if (!tg || (!P && (tg.dead > 0 || tg.gone))) continue;
        const tx = tg.x, ty = tg.y - (P ? 8 : 12), dx = tx - b.x, dy = ty - b.y, d = Math.hypot(dx, dy) || 1, st = b.sp * dt;
        if (d <= st + 4) { if (P) env.hitP(P.slot, 1, b.src[0], b.src[1]); else this.dmgMM(tg, b.dmg); continue; }
        b.x += (dx / d) * st; b.y += (dy / d) * st; b.vx = (dx / d) * b.sp; b.vy = (dy / d) * b.sp; b.life += dt;
        if (b.life > 3) continue;
        keep.push(b);
      } else {
        b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
        let gone = b.life <= 0 || arrowHitsWall(b);
        if (!gone) {
          for (const o of this.mm) if (o.team !== b.team && !(o.dead > 0) && Math.hypot(o.x - b.x, o.y - 8 - b.y) < 9) { this.dmgMM(o, b.dmg); gone = true; break; }
          if (!gone) for (const o of this.tw) if (o.team !== b.team && !(o.dead > 0) && !o.gone && Math.hypot(o.x - b.x, o.y - 20 - b.y) < 16) { this.dmgMM(o, b.dmg * 0.5); gone = true; break; }
          if (!gone) for (const p of players) if (p.team !== b.team && !p.dead && !p.safe && Math.hypot(p.x - b.x, p.y - 8 - b.y) < 9) { env.hitP(p.slot, 1, b.x - b.vx * 0.05, b.y - b.vy * 0.05); gone = true; break; }
        }
        if (!gone) keep.push(b);
      }
    }
    this.bolts = keep;
  }

  // Avanza el mundo un paso. players: [{slot,team,x,y,dead,safe,dir,isP:true}]. env.hitP(slot,n,srcX,srcY) aplica daño a un jugador.
  step(dt, players, env) {
    this.t += dt;
    this.waveT -= dt; if (this.waveT <= 0) { this.wave(); this.waveT = K.waveEvery; }
    for (let i = this.spawnQ.length - 1; i >= 0; i--) { this.spawnQ[i].t -= dt; if (this.spawnQ[i].t <= 0) { const s = this.spawnQ.splice(i, 1)[0]; this.spawnMinion(s.team, s.l, s.kind); } }
    for (let i = this.mm.length - 1; i >= 0; i--) {
      const m = this.mm[i];
      if (m.dead > 0) { m.dead -= dt; if (m.dead <= 0) this.mm.splice(i, 1); continue; }
      this.stepMinion(m, dt, players, env);
    }
    for (const t of this.tw) {
      if (t.gone) continue;
      if (t.dead > 0) { t.dead -= dt; if (t.dead <= 0) t.gone = true; continue; }
      this.stepTower(t, dt, players);
    }
    this.stepBolts(dt, players, env);
  }

  // ---------- acciones de los jugadores ----------
  // Un jugador dice que ha golpeado a un minion (ty=0) o a una torre (ty=1). El servidor valida y aplica el daño.
  hit(p, ty, id, a, now) {
    if (!p || p.dead) return false;
    const e = ty ? this.tw[id] : this.mm.find((m) => m.id === id);
    if (!e || e.dead > 0 || e.gone || e.team === p.team) return false;
    if (Math.hypot(p.x - e.x, p.y - e.y) > K.hitRange + (ty ? 30 : 0)) return false;
    const key = p.slot + ':' + ty + ':' + id, last = this.lastHit.get(key) ?? -1e12;
    if (now - last < K.hitGapMs) return false;
    this.lastHit.set(key, now); if (this.lastHit.size > 400) for (const [k, v] of this.lastHit) if (now - v > 2000) this.lastHit.delete(k);
    this.dmgMM(e, Math.max(0.05, Math.min(K.maxHit, a)));
    if (!ty && e.flinch <= 0 && !(e.dead > 0)) e.flinch = K.flinch;
    return true;
  }

  // Tecla T: recluta al minion aliado más cercano o suelta al reclutado más cercano. Devuelve 'ok' | 'max' | 'rel' | 'none'.
  recruit(p) {
    if (!p || p.dead || p.safe) return 'none';
    const near = (mine) => { let best = null, bd = 1e9; for (const m of this.mm) { if (m.team !== p.team || m.dead > 0 || (m.fol === p.slot) !== mine || (!mine && m.fol >= 0)) continue; const d = Math.hypot(m.x - p.x, (m.y - p.y) * 1.2); if (d < K.recRange && d < bd) { bd = d; best = m; } } return best; };
    const a = near(false), f = near(true);
    if (a) {
      const mineList = this.mm.filter((m) => m.fol === p.slot && !(m.dead > 0));
      if (mineList.length >= K.recMax) return 'max';
      const used = new Set(mineList.map((m) => m.fslot)); let sl = 0; while (used.has(sl)) sl++;
      a.fol = p.slot; a.fslot = sl; return 'ok';
    }
    if (f) { f.fol = -1; syncLane(f); return 'rel'; }
    return 'none';
  }

  // Instantánea compacta para los clientes
  snapshot() {
    const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100, c = (v) => Math.max(0, Math.round(v * 100));
    return {
      m: this.mm.map((m) => [m.id, m.team, m.ranged ? 1 : 0, r1(m.x), r1(m.y), r2(m.hp), r2(m.max), r2(m.face), m.mv, c(m.atk), c(m.cd), m.fol + 1, c(m.dead)]),
      tw: this.tw.map((t) => [r2(t.hp), c(t.dead), t.gone ? 1 : 0]),
      b: this.bolts.map((b) => [b.k === 'arrow' ? 0 : 1, b.team, r1(b.x), r1(b.y), Math.round(b.vx || 0), Math.round(b.vy || 0), 0]),
    };
  }
}
