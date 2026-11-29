// Copia TU JUEGO (carpeta /public) a ./www  (la usan Capacitor para Android y Electron para PC/Steam).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'www');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'public'), out, { recursive: true });
const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
if (/const SERVER_URL='';/.test(html)) console.warn('AVISO: SERVER_URL está vacío en public/index.html. Para Android/PC ponlo a wss://tu-servidor/play antes de empaquetar.');
console.log('www/ listo.');
