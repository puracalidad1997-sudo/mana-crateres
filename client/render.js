// Dibujo en pixel art procedural (sin imágenes), a resolución lógica baja y escalado "pixelated".
// >>> Para usar tus sprites reales: sustituye drawHero / drawBuilding / drawGround por tus drawImage. <<<
import { WORLD, WALLS, BUILDINGS, HERO, ATK, SK } from './shared/sim.js';

export const VH = 288; // alto lógico en píxeles de juego
const TEAM = [{ main: '#3b7ddd', dark: '#24509a', light: '#8ec1ff' }, { main: '#d94a4a', dark: '#8f2828', light: '#ffa0a0' }];
const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >> 13)) * 1274126177; return ((h ^ (h >> 16)) >>> 0) / 4294967295; };

export class Renderer {
  constructor(canvas) { this.c = canvas; this.g = canvas.getContext('2d'); this.cam = { x: 0, y: 0 }; this.resize(); addEventListener('resize', () => this.resize()); }
  resize() {
    this.c.height = VH; this.c.width = Math.max(200, Math.round(VH * innerWidth / innerHeight));
    this.g.imageSmoothingEnabled = false;
  }
  toWorld(sx, sy) { return { x: (sx / innerWidth) * this.c.width + this.cam.x, y: (sy / innerHeight) * this.c.height + this.cam.y }; }
  follow(x, y, snap) {
    const tx = Math.min(Math.max(x - this.c.width / 2, 0), Math.max(0, WORLD.w - this.c.width));
    const ty = Math.min(Math.max(y - this.c.height / 2, 0), Math.max(0, WORLD.h - this.c.height));
    if (snap) { this.cam.x = tx; this.cam.y = ty; } else { this.cam.x += (tx - this.cam.x) * 0.2; this.cam.y += (ty - this.cam.y) * 0.2; }
  }

  ground() {
    const g = this.g, cx = Math.round(this.cam.x), cy = Math.round(this.cam.y);
    g.fillStyle = '#2f5a35'; g.fillRect(0, 0, this.c.width, this.c.height);
    const x0 = Math.floor(cx / 16), y0 = Math.floor(cy / 16);
    for (let ty = y0; ty <= y0 + this.c.height / 16 + 1; ty++) for (let tx = x0; tx <= x0 + this.c.width / 16 + 1; tx++) {
      if (tx < 0 || ty < 0 || tx * 16 >= WORLD.w || ty * 16 >= WORLD.h) continue;
      const h = hash(tx, ty), sx = tx * 16 - cx, sy = ty * 16 - cy;
      if ((tx + ty) & 1) { g.fillStyle = '#336039'; g.fillRect(sx, sy, 16, 16); }
      if (h > 0.55) { g.fillStyle = '#3f7a45'; g.fillRect(sx + ((h * 977) % 12 | 0), sy + ((h * 311) % 12 | 0), 2, 2); }
      if (h < 0.012) { g.fillStyle = '#e8dcc0'; g.fillRect(sx + 6, sy + 8, 2, 3); g.fillStyle = '#c0392b'; g.fillRect(sx + 4, sy + 6, 6, 3); }
    }
    // borde del mundo
    g.fillStyle = '#111'; g.fillRect(-cx - 20, -cy - 20, WORLD.w + 40, 20); g.fillRect(-cx - 20, WORLD.h - cy, WORLD.w + 40, 20);
    g.fillRect(-cx - 20, -cy, 20, WORLD.h); g.fillRect(WORLD.w - cx, -cy, 20, WORLD.h);
    // caminos de base
    g.fillStyle = 'rgba(0,0,0,.12)'; for (const t of [0, 1]) g.fillRect((t ? 1300 : 40) - cx, 400 - cy, 260, 200);
    // rocas
    for (const [x, y, w, h] of WALLS) {
      const sx = x - cx, sy = y - cy;
      g.fillStyle = '#4a4a55'; g.fillRect(sx, sy, w, h); g.fillStyle = '#6b6b78'; g.fillRect(sx, sy, w, 6); g.fillRect(sx, sy, 5, h);
      g.fillStyle = '#34343d'; g.fillRect(sx, sy + h - 6, w, 6); g.fillRect(sx + w - 5, sy, 5, h);
    }
  }

  building(b, hp, maxhp) {
    const g = this.g, x = Math.round(b.x - this.cam.x), y = Math.round(b.y - this.cam.y), T = TEAM[b.team], dead = hp <= 0;
    if (b.kind === 'tower') {
      g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(x - 12, y + 10, 24, 6);
      g.fillStyle = dead ? '#3a3a3a' : '#7a7a86'; g.fillRect(x - 10, y - 8, 20, 20);
      g.fillStyle = dead ? '#2a2a2a' : '#5a5a66'; g.fillRect(x - 10, y + 8, 20, 4);
      if (!dead) { g.fillStyle = T.main; g.fillRect(x - 12, y - 16, 24, 8); g.fillStyle = T.light; g.fillRect(x - 12, y - 16, 24, 2); g.fillStyle = '#ffe27a'; g.fillRect(x - 2, y - 22, 4, 6); }
    } else {
      g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(x - 22, y + 18, 44, 8);
      g.fillStyle = dead ? '#333' : '#555563'; g.fillRect(x - 20, y + 6, 40, 14);
      if (!dead) { g.fillStyle = T.dark; g.fillRect(x - 10, y - 20, 20, 26); g.fillStyle = T.main; g.fillRect(x - 6, y - 24, 12, 26); g.fillStyle = '#d9f6ff'; g.fillRect(x - 3, y - 20, 4, 12); }
    }
    if (!dead) this.bar(x, y - (b.kind === 'nexus' ? 32 : 26), 28, hp / maxhp, T.main);
  }

  bar(x, y, w, f, col) { const g = this.g; g.fillStyle = '#000'; g.fillRect(x - w / 2 - 1, y - 1, w + 2, 5); g.fillStyle = '#400'; g.fillRect(x - w / 2, y, w, 3); g.fillStyle = col; g.fillRect(x - w / 2, y, Math.max(0, Math.round(w * f)), 3); }

  hero(h, name, isMe, moving, now) {
    const g = this.g, x = Math.round(h.x - this.cam.x), y = Math.round(h.y - this.cam.y), T = TEAM[h.team];
    if (h.dead) { g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(x - 6, y + 2, 12, 4); g.fillStyle = T.dark; g.fillRect(x - 6, y - 2, 12, 5); return; }
    const bob = moving ? ((now / 110) | 0) % 2 : 0, fx = Math.cos(h.aim) >= 0 ? 1 : -1;
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x - 6, y + 6, 12, 4);
    g.fillStyle = '#2b2b3a'; g.fillRect(x - 4, y + 2, 3, 5 - bob); g.fillRect(x + 1, y + 2, 3, 4 + bob);
    g.fillStyle = T.main; g.fillRect(x - 5, y - 6 - bob, 10, 9); g.fillStyle = T.light; g.fillRect(x - 5, y - 6 - bob, 10, 2);
    g.fillStyle = '#f0c8a0'; g.fillRect(x - 4, y - 13 - bob, 8, 7); g.fillStyle = '#3a2a22'; g.fillRect(x - 4, y - 14 - bob, 8, 3);
    g.fillStyle = '#111'; g.fillRect(x + (fx > 0 ? 1 : -3), y - 10 - bob, 2, 2);
    const wx = x + Math.round(Math.cos(h.aim) * 11), wy = y - 3 + Math.round(Math.sin(h.aim) * 11);
    g.fillStyle = '#cfd3da'; g.fillRect(wx - 1, wy - 1, 3, 3); g.fillStyle = '#7a4a22'; g.fillRect(x + Math.round(Math.cos(h.aim) * 6), y - 3 + Math.round(Math.sin(h.aim) * 6), 2, 2);
    this.bar(x, y - 21 - bob, 20, h.hp / HERO.hp, isMe ? '#5ee06a' : T.main);
    g.fillStyle = '#4aa8ff'; g.fillRect(x - 10, y - 17 - bob, Math.round(20 * h.mana / HERO.mana), 1);
    g.font = '7px monospace'; g.textAlign = 'center'; g.fillStyle = '#000'; g.fillText(name || '', x + 1, y - 24 - bob + 1); g.fillStyle = isMe ? '#fff7a8' : '#fff'; g.fillText(name || '', x, y - 24 - bob);
  }

  proj(p, x, y) {
    const g = this.g, sx = Math.round(x - this.cam.x), sy = Math.round(y - this.cam.y);
    if (p.kind === 1) { g.fillStyle = 'rgba(120,200,255,.35)'; g.fillRect(sx - 6, sy - 6, 12, 12); g.fillStyle = '#7fd0ff'; g.fillRect(sx - 4, sy - 4, 8, 8); g.fillStyle = '#fff'; g.fillRect(sx - 2, sy - 2, 4, 4); }
    else { g.fillStyle = TEAM[p.team].light; g.fillRect(sx - 2, sy - 2, 4, 4); g.fillStyle = '#fff'; g.fillRect(sx - 1, sy - 1, 2, 2); }
  }

  fx(list, now) {
    const g = this.g, cx = this.cam.x, cy = this.cam.y;
    for (const f of list) {
      const t = (now - f.t0) / f.dur, x = Math.round(f.x - cx), y = Math.round(f.y - cy);
      g.globalAlpha = Math.max(0, 1 - t);
      if (f.k === 'hit') { g.font = 'bold 8px monospace'; g.textAlign = 'center'; g.fillStyle = '#000'; g.fillText(f.v, x + 1, y - 10 - t * 14 + 1); g.fillStyle = '#ffe27a'; g.fillText(f.v, x, y - 10 - t * 14); }
      else if (f.k === 'swing') { g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(x, y - 3, ATK.range, f.a - ATK.arc / 2, f.a + ATK.arc / 2); g.stroke(); }
      else if (f.k === 'bd' || f.k === 'kill') { g.fillStyle = f.k === 'bd' ? '#ffb347' : '#fff'; const r = 6 + t * 26; for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; g.fillRect(Math.round(x + Math.cos(a) * r) - 2, Math.round(y + Math.sin(a) * r) - 2, 4, 4); } }
    }
    g.globalAlpha = 1;
  }

  hud(s) {
    const g = this.g, W = this.c.width, H = this.c.height, me = s.me;
    g.font = '8px monospace'; g.textAlign = 'center';
    // marcador
    g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(W / 2 - 40, 3, 80, 13);
    g.fillStyle = TEAM[0].light; g.fillText(String(s.score[0]), W / 2 - 20, 13); g.fillStyle = '#fff'; g.fillText('K', W / 2, 13); g.fillStyle = TEAM[1].light; g.fillText(String(s.score[1]), W / 2 + 20, 13);
    g.textAlign = 'left'; g.fillStyle = '#fff'; g.fillText(`${s.ping} ms  sala ${s.room}`, 4, 10);
    if (me) {
      const bw = 90, bx = W / 2 - bw / 2, by = H - 24;
      g.fillStyle = '#000'; g.fillRect(bx - 1, by - 1, bw + 2, 18); g.fillStyle = '#400'; g.fillRect(bx, by, bw, 7); g.fillStyle = '#5ee06a'; g.fillRect(bx, by, Math.round(bw * me.hp / HERO.hp), 7);
      g.fillStyle = '#123'; g.fillRect(bx, by + 8, bw, 7); g.fillStyle = '#4aa8ff'; g.fillRect(bx, by + 8, Math.round(bw * me.mana / HERO.mana), 7);
      const sx = bx + bw + 8, ready = me.cdS <= 0 && me.mana >= SK.mana;
      g.fillStyle = '#000'; g.fillRect(sx - 1, by - 1, 18, 18); g.fillStyle = ready ? '#7fd0ff' : '#345'; g.fillRect(sx, by, 16, 16);
      if (me.cdS > 0) { g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(sx, by, 16, Math.round(16 * me.cdS / SK.cd)); }
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText('Q', sx + 8, by + 12);
    }
    // minimapa
    const mw = 80, mh = Math.round(mw * WORLD.h / WORLD.w), mx = W - mw - 4, my = 4, k = mw / WORLD.w;
    g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(mx - 1, my - 1, mw + 2, mh + 2); g.fillStyle = '#2f5a35'; g.fillRect(mx, my, mw, mh);
    g.fillStyle = '#555'; for (const [x, y, w, h] of WALLS) g.fillRect(mx + x * k, my + y * k, w * k, h * k);
    for (const b of BUILDINGS) { if ((s.bhp[b.id] ?? 1) <= 0) continue; g.fillStyle = TEAM[b.team].main; g.fillRect(mx + b.x * k - 2, my + b.y * k - 2, b.kind === 'nexus' ? 5 : 3, b.kind === 'nexus' ? 5 : 3); }
    for (const h of s.heroes) { if (h.dead) continue; g.fillStyle = h.id === s.myId ? '#fff' : TEAM[h.team].light; g.fillRect(mx + h.x * k - 1, my + h.y * k - 1, 3, 3); }
    if (me && me.dead) { g.textAlign = 'center'; g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(W / 2 - 70, H / 2 - 12, 140, 22); g.fillStyle = '#fff'; g.fillText('Reapareces en ' + Math.ceil(s.respawnIn) + ' s', W / 2, H / 2 + 3); }
    if (s.win != null) {
      g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect(0, H / 2 - 24, W, 48); g.font = 'bold 18px monospace'; g.textAlign = 'center';
      g.fillStyle = s.win === s.myTeam ? '#ffe27a' : '#ff8a8a'; g.fillText(s.win === s.myTeam ? '¡VICTORIA!' : 'DERROTA', W / 2, H / 2 + 6);
    }
  }
}
