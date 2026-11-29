// Entrada unificada: teclado+ratón, táctil (2 joysticks + botón) y mando.
// Todo se traduce al mismo formato: { mx, my, aim, a, s }
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

export class Input {
  constructor(canvas) {
    this.keys = new Set(); this.mouse = { x: 0, y: 0, has: false }; this.mb = 0; this.lastAim = 0;
    this.touch = isTouch; this.L = null; this.R = null; this.sk = false;
    const typing = (e) => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
    addEventListener('keydown', (e) => { if (typing(e)) return; this.keys.add(e.code); if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mb = 0; });
    canvas.addEventListener('mousemove', (e) => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.has = true; });
    canvas.addEventListener('mousedown', (e) => { this.mb |= 1 << e.button; this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.has = true; });
    addEventListener('mouseup', (e) => { this.mb &= ~(1 << e.button); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    if (isTouch) this.setupTouch();
  }

  setupTouch() {
    document.body.classList.add('touch');
    const stick = (zone, ring, knob, key) => {
      const R = 56;
      zone.addEventListener('pointerdown', (e) => {
        if (this[key]) return; zone.setPointerCapture(e.pointerId);
        this[key] = { id: e.pointerId, ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 };
        ring.style.display = knob.style.display = 'block';
        ring.style.left = e.clientX - R + 'px'; ring.style.top = e.clientY - R + 'px';
        knob.style.left = e.clientX - 22 + 'px'; knob.style.top = e.clientY - 22 + 'px';
      });
      zone.addEventListener('pointermove', (e) => {
        const s = this[key]; if (!s || s.id !== e.pointerId) return;
        let dx = e.clientX - s.ox, dy = e.clientY - s.oy; const l = Math.hypot(dx, dy);
        if (l > R) { dx = (dx / l) * R; dy = (dy / l) * R; }
        s.dx = dx / R; s.dy = dy / R;
        knob.style.left = s.ox + dx - 22 + 'px'; knob.style.top = s.oy + dy - 22 + 'px';
      });
      const end = (e) => { const s = this[key]; if (!s || s.id !== e.pointerId) return; this[key] = null; ring.style.display = knob.style.display = 'none'; };
      zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
    };
    const $ = (id) => document.getElementById(id);
    stick($('zl'), $('ringL'), $('knobL'), 'L');
    stick($('zr'), $('ringR'), $('knobR'), 'R');
    const b = $('btnS');
    b.addEventListener('pointerdown', (e) => { this.sk = true; b.setPointerCapture(e.pointerId); });
    const up = () => { this.sk = false; };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
  }

  // px,py: posición del jugador en el mundo; toWorld: pantalla -> mundo
  sample(px, py, toWorld) {
    const k = this.keys;
    let mx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let my = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    let a = (this.mb & 1) || k.has('KeyJ') ? 1 : 0;
    let s = (this.mb & 4) || k.has('KeyQ') || k.has('KeyK') || k.has('Space') ? 1 : 0;
    let aimSet = false, aim = this.lastAim;

    if (this.L) { mx += this.L.dx; my += this.L.dy; }
    if (this.R) { if (Math.hypot(this.R.dx, this.R.dy) > 0.15) { aim = Math.atan2(this.R.dy, this.R.dx); aimSet = true; } a = 1; }
    if (this.sk) s = 1;

    const gp = (navigator.getGamepads && navigator.getGamepads()[0]) || null;
    if (gp) {
      const dz = (v) => (Math.abs(v) < 0.2 ? 0 : v);
      mx += dz(gp.axes[0] || 0); my += dz(gp.axes[1] || 0);
      const rx = gp.axes[2] || 0, ry = gp.axes[3] || 0;
      if (Math.hypot(rx, ry) > 0.35) { aim = Math.atan2(ry, rx); aimSet = true; }
      if (gp.buttons[7]?.pressed || gp.buttons[0]?.pressed) a = 1;
      if (gp.buttons[6]?.pressed || gp.buttons[2]?.pressed) s = 1;
    }
    if (!aimSet && this.mouse.has && !this.touch) { const w = toWorld(this.mouse.x, this.mouse.y); aim = Math.atan2(w.y - py, w.x - px); aimSet = true; }
    if (!aimSet && (mx || my) && !this.mouse.has) aim = Math.atan2(my, mx); // solo teclado: apunta hacia donde camina
    this.lastAim = aim;

    const l = Math.hypot(mx, my); if (l > 1) { mx /= l; my /= l; }
    const q = (v) => Math.round(v * 100) / 100;
    return { mx: q(mx), my: q(my), aim: q(aim), a, s };
  }
}
