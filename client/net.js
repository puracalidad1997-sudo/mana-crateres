// Capa de red mínima sobre WebSocket (JSON). Cambiar a binario o a otro transporte solo afecta a este archivo.
export class Net {
  constructor(handlers) { this.h = handlers; this.ws = null; this.ping = 0; this._pi = 0; }
  connect(url, join) {
    return new Promise((resolve, reject) => {
      let ws; try { ws = new WebSocket(url); } catch (e) { return reject(e); }
      this.ws = ws; let opened = false;
      const to = setTimeout(() => { if (!opened) { try { ws.close(); } catch {} reject(new Error('tiempo agotado')); } }, 8000);
      ws.onopen = () => {
        opened = true; clearTimeout(to);
        ws.send(JSON.stringify({ t: 'join', ...join }));
        this._pi = setInterval(() => this.send({ t: 'ping', ts: performance.now() }), 2000);
        resolve();
      };
      ws.onmessage = (e) => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.t === 'pong') this.ping = Math.round(performance.now() - m.ts);
        this.h.onMsg(m);
      };
      ws.onclose = () => { clearInterval(this._pi); clearTimeout(to); if (!opened) reject(new Error('no se pudo conectar')); else this.h.onClose(); };
      ws.onerror = () => {};
    });
  }
  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  close() { try { this.ws && this.ws.close(); } catch {} }
}
