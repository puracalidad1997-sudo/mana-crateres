// =====================================================================
//  SERVIDOR AUTORITATIVO  (Node.js + ws)
//  - Sirve el cliente web (carpeta /client y /shared) y el WebSocket en /ws
//  - Salas de hasta MAX_PLAYERS (equipos 0 y 1 equilibrados)
//  - Los clientes solo mandan INPUTS; el servidor simula y manda snapshots
// =====================================================================
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import * as Sim from '../shared/sim.js';
import { createRelay } from './relay.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const CFG = {
  maxPlayers: Number(process.env.MAX_PLAYERS) || 6,       // 3v3
  maxRooms: Number(process.env.MAX_ROOMS) || 50,
  maxConnsPerIp: Number(process.env.MAX_CONNS_PER_IP) || 8,
  snapEvery: 2,                                           // 1 snapshot cada 2 ticks (15/s)
  resetAfter: 8,                                          // segundos tras ganar
  trustProxy: process.env.TRUST_PROXY === '1',
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean), // vacío = cualquiera
};

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };

const cleanName = (n) => (String(n ?? '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 14) || 'Jugador');
const randCode = () => { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 4; i++) s += c[Math.floor(Math.random() * c.length)]; return s; };

class Room {
  constructor(code, priv) {
    this.code = code; this.priv = priv;
    this.players = new Map(); this.nextPid = 1;
    this.world = Sim.createWorld(); this.snapN = 0; this.endIn = 0;
  }
  get size() { return this.players.size; }
  roster() { return [...this.players.values()].map((p) => [p.id, p.team, p.name]); }
  broadcast(obj) { const s = JSON.stringify(obj); for (const p of this.players.values()) send(p.ws, s, true); }
  add(p) {
    const c = [0, 0]; for (const q of this.players.values()) c[q.team]++;
    p.team = c[0] <= c[1] ? 0 : 1; p.id = this.nextPid++; p.room = this;
    Sim.addHero(this.world, p.id, p.team, p.name);
    this.players.set(p.id, p);
    send(p.ws, { t: 'welcome', id: p.id, team: p.team, room: this.code, tick: Sim.TICK, roster: this.roster() });
    this.broadcast({ t: 'roster', p: this.roster() });
  }
  remove(p) {
    if (!this.players.delete(p.id)) return;
    Sim.removeHero(this.world, p.id);
    this.broadcast({ t: 'roster', p: this.roster() });
  }
  reset() {
    this.world = Sim.createWorld(); this.endIn = 0;
    for (const p of this.players.values()) { Sim.addHero(this.world, p.id, p.team, p.name); p.queue.length = 0; p.cur = { ...Sim.NOIN }; }
  }
  tick() {
    const inputs = {};
    for (const p of this.players.values()) {
      const nxt = p.queue.shift();
      if (nxt) { p.cur = nxt; p.ack = nxt.seq; }
      inputs[p.id] = p.cur;
    }
    Sim.step(this.world, inputs);
    if (this.world.winner != null) {
      if (!this.endIn) this.endIn = Sim.TICK * CFG.resetAfter;
      if (--this.endIn <= 0) this.reset();
    }
    if (++this.snapN % CFG.snapEvery === 0) this.sendSnap();
  }
  sendSnap() {
    const snap = Sim.serialize(this.world);
    this.world.events = [];
    for (const p of this.players.values()) send(p.ws, JSON.stringify({ t: 'snap', a: p.ack, ...snap }), true);
  }
}

function send(ws, o, raw = false) {
  if (ws.readyState !== 1) return;
  if (ws.bufferedAmount > 1 << 20) return; // cliente lento: no acumular memoria
  try { ws.send(raw ? o : JSON.stringify(o)); } catch { /* socket caído */ }
}

export function start({ port = Number(process.env.PORT) || 8080, host = process.env.HOST || '0.0.0.0' } = {}) {
  const rooms = new Map();
  const ipCount = new Map();

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/health') {
      let players = 0; for (const r of rooms.values()) players += r.size;
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, rooms: rooms.size, players, playRooms: relay.rooms.size }));
    }
    if (url.pathname === '/debug' && process.env.DEBUG_STATE === '1') { // SOLO para pruebas: qué cree el servidor
      const out = [...relay.rooms.values()].map((r) => ({ code: r.code, players: r.players.map((p, i) => ({ slot: i, x: p.g && Math.round(p.g.x), y: p.g && Math.round(p.g.y), hp: p.g && p.g.hp, dead: p.g && p.g.dead, z: p.g && p.g.z, fa: p.g && p.g.fa, pveInv: p.g && Math.round(p.g.pveInv - Date.now()) })), world: r.world && { minions: r.world.mm.length, bolts: r.world.bolts.length, t: Math.round(r.world.t), towersAlive: r.world.tw.filter((t) => !t.gone && !(t.dead > 0)).length } }));
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(out));
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/arena') { res.writeHead(301, { location: '/arena/' }); return res.end(); }
    let allowed, file;
    if (rel.startsWith('/arena/shared/')) { allowed = path.join(ROOT, 'shared'); file = path.normalize(path.join(allowed, rel.slice('/arena/shared/'.length))); }
    else if (rel.startsWith('/arena/')) { allowed = path.join(ROOT, 'client'); file = path.normalize(path.join(allowed, rel === '/arena/' ? 'index.html' : rel.slice('/arena/'.length))); }
    else { allowed = path.join(ROOT, 'public'); file = path.normalize(path.join(allowed, rel === '/' ? 'index.html' : rel)); }
    if (!file.startsWith(allowed + path.sep)) { res.writeHead(403); return res.end('forbidden'); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
      res.end(data);
    });
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 512 });        // /ws   -> prototipo autoritativo (arena)
  const wssPlay = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 }); // /play -> tu juego (relay 1v1)
  const relay = createRelay({ maxRooms: CFG.maxRooms * 4, world: process.env.WORLD !== '0' }); // WORLD=0 desactiva el mundo compartido (solo pruebas)
  server.on('upgrade', (req, socket, head) => {
    const p = new URL(req.url, 'http://x').pathname;
    const target = p === '/ws' ? wss : p === '/play' ? wssPlay : null;
    if (!target) { socket.destroy(); return; }
    target.handleUpgrade(req, socket, head, (ws) => target.emit('connection', ws, req));
  });

  function findRoom(code) {
    if (code) {
      let r = rooms.get(code);
      if (!r) { if (rooms.size >= CFG.maxRooms) return null; r = new Room(code, true); rooms.set(code, r); }
      return r.size < CFG.maxPlayers ? r : null;
    }
    for (const r of rooms.values()) if (!r.priv && r.size < CFG.maxPlayers) return r;
    if (rooms.size >= CFG.maxRooms) return null;
    let c; do c = randCode(); while (rooms.has(c));
    const r = new Room(c, false); rooms.set(c, r); return r;
  }

  // Comprobaciones comunes de conexión: origen permitido y máximo de conexiones por IP. Devuelve función de liberación o null.
  function guard(ws, req) {
    const origin = req.headers.origin;
    if (CFG.allowedOrigins.length && origin && !CFG.allowedOrigins.includes(origin)) { ws.close(1008, 'origin'); return null; }
    const ip = (CFG.trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '?';
    const n = (ipCount.get(ip) || 0) + 1;
    if (n > CFG.maxConnsPerIp) { ws.close(1013, 'too many connections'); return null; }
    ipCount.set(ip, n);
    ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; });
    let done = false;
    return () => { if (done) return; done = true; const left = (ipCount.get(ip) || 1) - 1; if (left <= 0) ipCount.delete(ip); else ipCount.set(ip, left); };
  }

  wssPlay.on('connection', (ws, req) => {
    const release = guard(ws, req); if (!release) return;
    ws.on('close', release);
    relay.onConnection(ws);
  });

  wss.on('connection', (ws, req) => {
    const release = guard(ws, req); if (!release) return;
    const p = { ws, id: 0, team: 0, name: '', room: null, queue: [], cur: { ...Sim.NOIN }, ack: 0, lastSeq: -1, msgs: 0 };
    const joinTimer = setTimeout(() => { if (!p.room) ws.close(1008, 'join timeout'); }, 5000);
    const rate = setInterval(() => { p.msgs = 0; }, 1000);

    ws.on('message', (data) => {
      if (++p.msgs > 150) return ws.close(1008, 'rate');
      let m; try { m = JSON.parse(data.toString()); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'ping') return send(ws, { t: 'pong', ts: typeof m.ts === 'number' ? m.ts : 0 });
      if (m.t === 'join') {
        if (p.room) return;
        const code = typeof m.room === 'string' && /^[A-Za-z0-9]{4,8}$/.test(m.room) ? m.room.toUpperCase() : '';
        const room = findRoom(code);
        if (!room) { send(ws, { t: 'err', m: 'full' }); return ws.close(1013, 'full'); }
        p.name = cleanName(m.name);
        return room.add(p);
      }
      if (m.t === 'in' && p.room) {
        const inp = Sim.sanitizeInput(m);
        if (!inp || inp.seq <= p.lastSeq) return;
        p.lastSeq = inp.seq;
        p.queue.push(inp);
        if (p.queue.length > 8) p.queue.shift();
      }
    });

    ws.on('close', () => {
      clearTimeout(joinTimer); clearInterval(rate);
      release();
      if (p.room) { p.room.remove(p); if (p.room.size === 0) rooms.delete(p.room.code); }
    });
    ws.on('error', () => {});
  });

  // Bucle fijo con acumulador (independiente de los retrasos del timer)
  let last = performance.now(), acc = 0;
  const stepMs = 1000 / Sim.TICK;
  const loop = setInterval(() => {
    const now = performance.now(); acc += now - last; last = now;
    if (acc > 250) acc = 250;
    while (acc >= stepMs) { acc -= stepMs; for (const r of rooms.values()) r.tick(); relay.step(Date.now()); }
  }, 5);

  const hb = setInterval(() => { for (const ws of [...wss.clients, ...wssPlay.clients]) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, 15000);

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const actual = server.address().port;
      resolve({
        port: actual, rooms, relay,
        close: () => new Promise((r) => { clearInterval(loop); clearInterval(hb); for (const ws of [...wss.clients, ...wssPlay.clients]) ws.terminate(); wss.close(); wssPlay.close(); server.close(() => r()); }),
      });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start().then((s) => console.log(`Mana MOBA servidor en http://localhost:${s.port}  (WebSocket: /ws)`));
}
