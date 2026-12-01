// =====================================================================
//  RELAY DE PARTIDAS 1v1 PARA TU JUEGO (ruta WebSocket /play)
//  - Salas de 2 jugadores: partida rápida, sala con código y lista pública.
//  - Tu juego sigue dibujando y moviendo a tu héroe en el navegador; el servidor
//    empareja, reenvía y VALIDA cada mensaje (tipos, rangos, ritmo, tamaño).
//  - ESCALÓN 1 (server/duel.js): el servidor es dueño de la vida, el daño, las muertes
//    y comprueba movimiento y colisiones. Siguientes escalones: espada, proyectiles...
// =====================================================================
import { createDuel, inHouse } from './duel.js';
import { World } from './world.js';
const MAP = { w: 1800, h: 1400 };
const num = (v, lo, hi, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const bit = (v) => (v ? 1 : 0);
const CODE_CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randCode = () => { let s = ''; for (let i = 0; i < 4; i++) s += CODE_CH[Math.floor(Math.random() * CODE_CH.length)]; return s; };

// ---- limpieza de cada tipo de mensaje del juego (lista blanca de campos) ----
function cleanState(d) {
  if (typeof d.x !== 'number' || typeof d.y !== 'number' || !Number.isFinite(d.x) || !Number.isFinite(d.y)) return null;
  const o = {
    k: 's', x: num(d.x, -50, MAP.w + 50), y: num(d.y, -50, MAP.h + 50), d: num(d.d, 0, 7) | 0, w: num(d.w, 0, 1e6), m: bit(d.m),
    z: num(d.z, -200, 200), s: num(d.s, 0, 10), a: num(d.a, -20, 20), o: d.o == null ? null : num(d.o, -20, 20), ss: num(d.ss, 0, 20, 2.2), sd: num(d.sd, 0.01, 5, 0.28),
    h: num(d.h, 0, 10), de: bit(d.de), bu: bit(d.bu), fz: bit(d.fz), fa: bit(d.fa), wp: num(d.wp, 0, 50) | 0, i: bit(d.i),
    hs: bit(d.hs), sh: bit(d.sh), gd: bit(d.gd), bw: bit(d.bw), xb: bit(d.xb), bc: num(d.bc, 0, 10), mn: bit(d.mn), sl: bit(d.sl), ca: d.ca == null ? null : num(d.ca, -20, 20),
    gl: typeof d.gl === 'string' ? d.gl.slice(0, 20) : null, th: 0,
  };
  if (Array.isArray(d.th) && d.th.length >= 4) o.th = [num(d.th[0], -50, MAP.w + 50), num(d.th[1], -50, MAP.h + 50), num(d.th[2], -50, 50), num(d.th[3], 0, 20) | 0];
  return o;
}
function cleanGame(d, st) {
  if (!d || typeof d !== 'object') return null;
  if (d.k === 's') return cleanState(d);
  if (d.k === 'h') { // golpe: máx. 1 cada 120 ms por jugador
    const now = Date.now(); if (now - st.lastHit < 120) return null; st.lastHit = now;
    return { k: 'h', a: num(d.a, 0, 6), fi: bit(d.fi), ic: bit(d.ic), x: num(d.x, -50, MAP.w + 50), y: num(d.y, -50, MAP.h + 50), ef: num(d.ef, 0, 2) | 0 };
  }
  if (d.k === 'd') return { k: 'd', c: bit(d.c) };            // el servidor lo ignora (él decide las muertes)
  if (d.k === 'hi') return { k: 'hi', mh: Number.isInteger(d.mh) && d.mh >= 0 && d.mh < 2 ** 32 ? d.mh : -1 }; // huella del mapa del cliente
  if (d.k === 'rs') return { k: 'rs' };
  if (d.k === 'x') { // golpe del jugador a un minion (ty 0) o torre (ty 1) del mundo compartido
    if (!Number.isInteger(d.id) || d.id < 0 || d.id > 1e6) return null;
    return { k: 'x', ty: bit(d.ty), id: d.id, a: num(d.a, 0, 12) };
  }
  if (d.k === 'rc') return { k: 'rc' };                    // tecla T: reclutar / soltar minion
  if (d.k === 'c') { // trozo de skin (texto base64 en partes)
    if (!Number.isInteger(d.id) || !Number.isInteger(d.i) || !Number.isInteger(d.n) || d.n < 1 || d.n > 60 || d.i < 0 || d.i >= d.n) return null;
    if (typeof d.d !== 'string' || d.d.length > 12500) return null;
    return { k: 'c', id: d.id, i: d.i, n: d.n, d: d.d };
  }
  return null;
}

export function createRelay({ maxRooms = 200, world = true } = {}) {
  const rooms = new Map(); // code -> { code, pub, players: [conn] , started }
  const gameSend = (c, o) => send(c, { t: 'r', d: o });
  const duel = createDuel({ send: gameSend });
  const send = (c, o) => { if (c.ws.readyState === 1 && c.ws.bufferedAmount < (4 << 20)) try { c.ws.send(typeof o === 'string' ? o : JSON.stringify(o)); } catch { /* caído */ } };

  function leave(c) {
    const r = c.room; if (!r) return;
    c.room = null;
    r.players = r.players.filter((p) => p !== c);
    for (const p of r.players) { p.room = null; send(p, { t: 'left' }); } // la partida de 2 termina para el otro
    rooms.delete(r.code);
  }
  const newRoom = (pub) => {
    if (rooms.size >= maxRooms) return null;
    let code; do code = randCode(); while (rooms.has(code));
    const r = { code, pub: !!pub, players: [], started: false }; rooms.set(code, r); return r;
  };
  function place(c, r) {
    r.players.push(c); c.room = r;
    if (r.players.length === 2) {
      r.started = true;
      duel.start(r.players);
      if (world) {
        r.world = new World((Math.random() * 2 ** 31) | 0); r.worldTick = 0;
        r.players.forEach((p, i) => gameSend(p, { k: 'wi', myTeam: i, tw: r.world.towerList() })); // el cliente reconstruye sus torres con estos datos
      }
      r.players.forEach((p, i) => send(p, { t: 'start', host: i === 0 ? 1 : 0, code: r.code }));
    }
  }
  // Jugadores tal como los ve el mundo compartido (posición validada por el servidor)
  const worldPlayers = (r) => r.players.map((p, i) => ({ slot: i, team: i, x: p.g.x, y: p.g.y, dead: p.g.dead, safe: inHouse(p.g.x, p.g.y), dir: p.g.dir, isP: true }));
  const publicList = () => [...rooms.values()].filter((r) => r.pub && !r.started && r.players.length === 1).map((r) => ({ code: r.code, n: 'Sala ' + r.code }));

  function onMessage(c, raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    switch (m.t) {
      case 'r': { // dato de juego para el rival
        const r = c.room; if (!r || !r.started) return;
        const clean = cleanGame(m.d, c); if (!clean) return;
        const other = r.players.find((p) => p !== c); if (!other) return;
        const now = Date.now();
        switch (clean.k) {
          case 'hi': duel.hello(c, clean); return;                       // huella del mapa (no se reenvía)
          case 'd': return;                                               // las muertes las decide el servidor
          case 'h': duel.hit(c, other, clean, now); return;               // el servidor decide el daño
          case 's': { const fwd = duel.state(c, clean, now, r.world ? r.world.solids() : null); if (fwd) gameSend(other, fwd); return; } // estado validado
          case 'x': if (r.world) r.world.hit(worldPlayers(r)[c.g.slot], clean.ty, clean.id, clean.a, now); return;       // golpe a minion/torre: lo valida el mundo
          case 'rc': if (r.world) gameSend(c, { k: 'rcr', c: r.world.recruit(worldPlayers(r)[c.g.slot]) }); return;       // reclutar/soltar
          default: gameSend(other, clean);                                // 'rs' y trozos de skin
        }
      }
      case 'ping': return send(c, { t: 'pong', ts: typeof m.ts === 'number' ? m.ts : 0 });
      case 'list': return send(c, { t: 'rooms', rooms: publicList() });
      case 'leave': return leave(c);
      case 'quick': {
        if (c.room) leave(c);
        const wait = [...rooms.values()].find((r) => r.pub && !r.started && r.players.length === 1);
        if (wait) return place(c, wait);
        const r = newRoom(true); if (!r) return send(c, { t: 'err', m: 'busy' });
        r.players.push(c); c.room = r; return send(c, { t: 'waiting' });
      }
      case 'create': {
        if (c.room) leave(c);
        const r = newRoom(m.pub); if (!r) return send(c, { t: 'err', m: 'busy' });
        r.players.push(c); c.room = r; return send(c, { t: 'created', code: r.code, pub: r.pub });
      }
      case 'join': {
        if (c.room) leave(c);
        const code = typeof m.code === 'string' ? m.code.toUpperCase() : '';
        const r = rooms.get(code);
        if (!r) return send(c, { t: 'err', m: 'noroom' });
        if (r.started || r.players.length >= 2) return send(c, { t: 'err', m: 'full' });
        return place(c, r);
      }
    }
  }

  const WORLD_DT = 1 / 30;
  return {
    rooms,
    // Avanza el mundo compartido de todas las partidas en marcha (30 veces/s) y envía instantáneas (15 veces/s)
    step(now = Date.now()) {
      for (const r of rooms.values()) {
        if (!r.world || !r.started || r.players.length < 2) continue;
        const players = worldPlayers(r);
        r.world.step(WORLD_DT, players, { hitP: (slot, n, sx, sy) => duel.envHit(r.players[slot], n, sx, sy, now) });
        if ((++r.worldTick & 1) === 0) { const snap = { k: 'ws', ...r.world.snapshot() }; r.players.forEach((p) => gameSend(p, snap)); }
      }
    },
    onConnection(ws) {
      const c = { ws, room: null, lastHit: 0, tokens: 200, bytes: 1 << 20, t0: Date.now() };
      // límites: ~120 mensajes/s y ~600 KB/s (los trozos de skin van en ráfagas)
      const refill = setInterval(() => { c.tokens = Math.min(200, c.tokens + 120); c.bytes = Math.min(1 << 20, c.bytes + 600000); }, 1000);
      ws.on('message', (data) => {
        const raw = data.toString();
        c.tokens--; c.bytes -= raw.length;
        if (c.tokens < 0 || c.bytes < 0) return ws.close(1008, 'rate');
        onMessage(c, raw);
      });
      ws.on('close', () => { clearInterval(refill); leave(c); });
      ws.on('error', () => {});
    },
  };
}
