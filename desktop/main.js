// Envoltorio Electron para PC / Steam. (Plantilla: no probada aquí, requiere `npm install` en /desktop.)
// Sirve ./www con un protocolo propio (app://) para que los módulos ES funcionen igual que en la web.
const { app, BrowserWindow, protocol, net } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

app.whenReady().then(() => {
  const root = path.join(__dirname, 'www');
  protocol.handle('app', (req) => {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p === '/' || p === '') p = '/index.html';
    const file = path.normalize(path.join(root, p));
    if (!file.startsWith(root + path.sep)) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  const win = new BrowserWindow({ width: 1280, height: 720, autoHideMenuBar: true, backgroundColor: '#0f1a12', webPreferences: { contextIsolation: true, nodeIntegration: false } });
  win.loadURL('app://game/index.html');
  // Steamworks (logros, amigos, lobbies): añadir más adelante con el paquete "steamworks.js" desde este proceso.
});
app.on('window-all-closed', () => app.quit());
