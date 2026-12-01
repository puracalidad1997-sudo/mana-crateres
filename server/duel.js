// =====================================================================
//  REGLAS AUTORITATIVAS DEL DUELO  (Escalón 1: movimiento, colisiones y vida)
//
//  Tu juego sigue moviendo a tu héroe en el navegador (así responde al instante),
//  pero el SERVIDOR comprueba cada posición y es el ÚNICO dueño de:
//    - la vida (HP) de cada jugador y quién muere,
//    - el daño de cada golpe (alcance, ritmo, escudo, parpadeo),
//    - cuándo se puede reaparecer.
//  Si un cliente se mueve de forma imposible (teletransporte, velocidad extra,
//  atravesar árboles/rocas/paredes) el servidor lo devuelve a su última
//  posición válida ("rubberband") y no se la enseña al rival.
// =====================================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const MAP = JSON.parse(fs.readFileSync(path.join(here, '..', 'shared', 'map-v31.json'), 'utf8'));

export const RULES = {
  maxHp: 3,
  respawnMs: 3000,                 // el juego tarda 3,4 s; el servidor exige ≥ 3,0 s
  spawn: [[520, 440], [620, 440]], // igual que el cliente: anfitrión / invitado
  walk: 90,                        // px/s base (arma en mano ≤ 90; quemado ×1,35; prisa ×1,6)
  tolerance: 1.25,                 // margen sobre la velocidad legal
  bucket: 280,                     // "mochila" de distancia: cubre embestidas (dash) y empujones
  slack: 3,                        // px de margen por redondeos
  hitGapMs: 200,                   // tiempo mínimo entre dos golpes recibidos
  hitRange: 520,                   // alcance máximo de cualquier golpe (cuerpo a cuerpo y a distancia)
  blinkMs: 1000,                   // invulnerabilidad del "Parpadeo"
  healGapMs: 1100,                 // curación máx. 1 corazón cada 1,1 s (cama / gema de hoja)...
  combatLockMs: 3000,              // ...y solo si llevas 3 s sin recibir daño
  penetration: 0.6,                // cuánto puede "entrar" en un obstáculo por lag antes de contar como atravesarlo
  clipSamples: 3,                  // muestras seguidas dentro de un obstáculo para considerarlo trampa
  fixGapMs: 40,                    // casi un aviso por cada posición inválida (cuesta ~1 KB/s): si no, el tramposo sigue andando entre avisos
  bounds: { x0: 20, x1: MAP.W - 20, y0: 30, y1: MAP.H - 20 },
  fallLanding: [400, 300],         // al caer en un pozo el juego te recoloca aquí
  pveInvMs: 1300,                  // tras un golpe de minion/torre eres invulnerable 1,3 s (como en el juego)
  respawnInvMs: 1500,              // y 1,5 s al reaparecer
  blockInvMs: 500,                 // tras bloquear con el escudo, 0,5 s
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function newGuard(slot, now) {
  const [x, y] = RULES.spawn[slot === 0 ? 0 : 1];
  return {
    slot, hp: RULES.maxHp, dead: false, deadAt: 0, kills: 0,
    x, y, sx: x, sy: y, t: now, tokens: RULES.bucket, clip: 0,
    gd: 0, dir: 2, mapOk: true, fallAt: 0,
    blinkUntil: 0, pveInv: 0, z: 0, fa: 0, lastDmgAt: -1e12, lastHealAt: -1e12, lastFixAt: -1e12, lastHpMsgAt: -1e12, lastDieAt: -1e12,
  };
}

// ¿Está el punto dentro de/encima de una casa? (el juego usa allí otro sistema: escalera y azotea)
export function inHouse(x, y) {
  for (const h of MAP.houses) if (x >= h[0] - 12 && x <= h[0] + h[1] + 12 && y >= h[2] - h[3] - 12 && y <= h[2] + 20) return true;
  return false;
}

// ¿Está el punto dentro de un obstáculo del mapa? (los árboles y paredes bloquean siempre;
// el resto solo si el jugador no está saltando alto, igual que MAP.collide del juego).
// `extra`: obstáculos dinámicos (las torres que siguen en pie), mismo formato que MAP.sol.
export function insideSolid(x, y, z = 0, extra = null) {
  if (inHouse(x, y)) return false;
  const low = z > 14;
  for (const list of extra ? [MAP.sol, extra] : [MAP.sol]) {
    for (const s of list) {
      if (low && !s[3] && !s[4]) continue;
      if (Math.hypot(x - s[0], y - s[1]) < (s[2] + 7) * RULES.penetration) return true;
    }
  }
  return false;
}

export function createDuel({ send }) {
  // send(conn, objetoDeJuego): envía un mensaje {k:...} a ese jugador
  function kill(c, killer, now) {
    const g = c.g;
    g.dead = true; g.hp = 0; g.deadAt = now; g.lastDieAt = now;
    send(c, { k: 'die' });
    if (killer) { killer.g.kills++; send(killer, { k: 'd', c: 1 }); } // el que mata suma al marcador
  }

  return {
    start(players, now = Date.now()) {
      players.forEach((c, i) => { c.g = newGuard(i, now); });
    },

    // El cliente avisa de la "huella" de su mapa: si no coincide con el del servidor,
    // no se comprueban colisiones (evita falsos positivos si cambias el mapa y olvidas exportarlo).
    hello(c, d) { c.g.mapOk = d.mh === MAP.hash; },

    // Estado del jugador (20 veces/s). Devuelve lo que se debe reenviar al rival (ya corregido) o null.
    state(c, d, now = Date.now(), extra = null) {
      const g = c.g;
      g.gd = d.gd; g.dir = d.d; g.z = d.z; g.fa = d.fa;

      // 1) Muerto en el servidor: no se puede "resucitar" antes de tiempo
      if (g.dead) {
        if (d.de || now - g.deadAt < RULES.respawnMs) {
          if (!d.de && now - g.lastDieAt > 1000) { g.lastDieAt = now; send(c, { k: 'die' }); }
          return { ...d, x: g.x, y: g.y, h: 0, de: 1 };
        }
        // reaparición válida
        const [sx, sy] = RULES.spawn[g.slot === 0 ? 0 : 1];
        let nx = d.x, ny = d.y;
        if (Math.hypot(nx - sx, ny - sy) > 60) { nx = sx; ny = sy; send(c, { k: 'fix', x: sx, y: sy }); }
        g.dead = false; g.hp = RULES.maxHp; g.x = g.sx = nx; g.y = g.sy = ny; g.t = now; g.tokens = RULES.bucket; g.clip = 0; g.lastDmgAt = -1e12; g.pveInv = now + RULES.respawnInvMs;
        return { ...d, x: nx, y: ny, h: g.hp, de: 0 };
      }

      // 2) Vida: el cliente puede perderla (pinchos, fuego, bichos del mapa), pero no ganarla a su antojo
      const eps = 0.01;
      if (d.h < g.hp - eps) { g.hp = Math.max(0, d.h); g.lastDmgAt = now; }
      else if (d.h > g.hp + eps) {
        if (now - g.lastDmgAt > RULES.combatLockMs && now - g.lastHealAt >= RULES.healGapMs) {
          g.hp = Math.min(RULES.maxHp, g.hp + 1, d.h); g.lastHealAt = now;
        } else if (now - g.lastHpMsgAt > 300) { g.lastHpMsgAt = now; send(c, { k: 'hp', hp: g.hp }); }
      }
      if (g.hp <= 0) { // murió por el entorno (el cliente ya lo sabe)
        g.dead = true; g.hp = 0; g.deadAt = now; g.lastDieAt = now;
        return { ...d, x: g.x, y: g.y, h: 0, de: 1 };
      }

      // 3) Movimiento: límites, velocidad máxima y obstáculos
      const dt = Math.max(0, (now - g.t) / 1000); g.t = now;
      const rate = RULES.walk * (d.bu ? 1.35 : 1) * (d.hs ? 1.6 : 1) * RULES.tolerance;
      g.tokens = Math.min(RULES.bucket, g.tokens + rate * dt);
      const B = RULES.bounds; let ok = true;
      if (d.x < B.x0 - 4 || d.x > B.x1 + 4 || d.y < B.y0 - 4 || d.y > B.y1 + 4) ok = false;
      const dist = Math.hypot(d.x - g.x, d.y - g.y);
      const landed = g.fallAt && now - g.fallAt < 2500 && Math.hypot(d.x - RULES.fallLanding[0], d.y - RULES.fallLanding[1]) < 15;
      if (ok) {
        if (landed) { g.tokens = RULES.bucket; g.fallAt = 0; }
        else if (dist > g.tokens + RULES.slack) ok = false;
        else g.tokens = Math.max(0, g.tokens - dist);
      }
      if (d.fa) g.fallAt = now;
      let inside = false;
      if (ok && g.mapOk) {
        inside = insideSolid(d.x, d.y, d.z, extra);
        if (inside) { if (++g.clip >= RULES.clipSamples) ok = false; } else g.clip = 0;
      }
      if (!ok) { // rubberband
        if (now - g.lastFixAt > RULES.fixGapMs) { g.lastFixAt = now; send(c, { k: 'fix', x: g.sx, y: g.sy }); }
        g.x = g.sx; g.y = g.sy; g.clip = 0;
        return { ...d, x: g.sx, y: g.sy, h: g.hp, de: 0 };
      }
      g.x = d.x; g.y = d.y; if (!inside) { g.sx = d.x; g.sy = d.y; }
      return { ...d, x: g.x, y: g.y, h: g.hp, de: 0 };
    },

    // Daño del entorno compartido (minion, flecha o torre) contra un jugador. Devuelve true si le ha afectado.
    // Mismas reglas que hitP del juego: invulnerable 1,3 s tras un golpe, saltando alto (z>=6) o cayendo no te alcanzan,
    // dentro de una casa (azotea/escalera) tampoco, y el escudo bloquea de frente.
    envHit(c, n, sx, sy, now = Date.now()) {
      const g = c.g;
      if (g.dead || now < g.pveInv || g.z >= 6 || g.fa || inHouse(g.x, g.y)) return false;
      const ang = g.dir * Math.PI / 4;
      if (g.gd && Math.cos(ang) * (sx - g.x) + Math.sin(ang) * (sy - g.y) > 0) { // el escudo bloquea de frente
        g.pveInv = now + RULES.blockInvMs; send(c, { k: 'eh', bl: 1, x: sx, y: sy }); return true;
      }
      g.hp = Math.max(0, g.hp - n); g.lastDmgAt = now; g.pveInv = now + RULES.pveInvMs;
      send(c, { k: 'eh', hp: g.hp, x: sx, y: sy });
      if (g.hp <= 0) { g.dead = true; g.deadAt = now; g.lastDieAt = now; } // el cliente ya muere con "eh" (hp 0)
      return true;
    },

    // Golpe del atacante `a` contra `v`. El servidor decide si cuenta y cuánto daña.
    hit(a, v, d, now = Date.now()) {
      const A = a.g, V = v.g;
      if (A.dead || V.dead) return;
      if (now < A.blinkUntil || now < V.blinkUntil) return;           // Parpadeo: ni daña ni recibe
      if (now - V.lastDmgAt < RULES.hitGapMs) return;                  // ritmo máximo de golpes
      if (Math.hypot(A.x - V.x, A.y - V.y) > RULES.hitRange) return;   // alcance
      const dmg = clamp(d.a, 0.5, 2);
      const ang = V.dir * Math.PI / 4;
      if (V.gd && Math.cos(ang) * (A.x - V.x) + Math.sin(ang) * (A.y - V.y) > 0) { // el escudo bloquea de frente
        send(v, { k: 'h', a: 0, bl: 1, fi: 0, ic: 0, ef: 0, x: A.x, y: A.y });
        return;
      }
      V.hp = Math.max(0, V.hp - dmg); V.lastDmgAt = now;
      if (d.ef === 1) V.blinkUntil = now + RULES.blinkMs;
      send(v, { k: 'h', a: dmg, fi: d.fi, ic: d.ic, ef: d.ef, x: A.x, y: A.y, hp: V.hp }); // posición del atacante = la del servidor
      if (V.hp <= 0) kill(v, a, now);
    },
  };
}
