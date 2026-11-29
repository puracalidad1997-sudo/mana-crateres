// Dirección del servidor.
//  - Web servida por el propio servidor: dejar SERVER_URL vacío (usa el mismo host).
//  - Android (Capacitor) y PC (Electron): poner aquí la URL pública, p. ej. 'wss://juego.tudominio.com/ws'
//  - Pruebas: se puede sobrescribir con ?server=ws://IP:8080/ws
export const SERVER_URL = '';

export function serverUrl() {
  const q = new URLSearchParams(location.search).get('server');
  if (q) return q;
  if (SERVER_URL) return SERVER_URL;
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  }
  return 'ws://localhost:8080/ws';
}
