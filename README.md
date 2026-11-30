# Mana Cráteres — tu juego online

Tu juego completo (`public/index.html`, versión v31: sprites, mapa, armas, skins, controles, minions, tienda…) conectado a un **servidor propio** en lugar de PeerJS. Funciona en web, y se empaqueta para Android (Capacitor) y PC/Steam (Electron).

## Arrancar

```bash
npm install
npm start        # http://localhost:8080
```
Abre la dirección en dos pestañas → botón **🌐 Online** → **⚡ Partida rápida** en las dos. También puedes **Crear sala** (te da un código de 4 letras y un enlace) o elegir una de las **Salas públicas**.
Desde el móvil (mismo wifi): `http://IP-DE-TU-PC:8080`.

```bash
npm test         # 44 pruebas (simulación, reglas del duelo, servidor, relay)
```

## Qué hay en cada carpeta

```
public/index.html        TU JUEGO (v31). Cambios respecto al original: sin PeerJS, cliente WebSocket propio
                         (busca "salas por servidor propio") y 4 ajustes pequeños para obedecer al servidor
                         (corrección de posición, vida, muerte y escudo). El modo manual (WebRTC) sigue como respaldo.
server/index.js          Servidor Node: sirve el juego, WebSockets, límites por IP, /health.
server/relay.js          Salas 1v1 (/play): emparejamiento, lista pública, validación de mensajes.
server/duel.js           ESCALÓN 1: reglas autoritativas (vida, daño, muertes, movimiento, colisiones).
shared/map-v31.json      Mapa REAL de tu juego (341 obstáculos y 2 casas) exportado para el servidor.
shared/ client/          Prototipo autoritativo completo (/arena/): base de los siguientes escalones.
scripts/export-map.py    Vuelve a exportar el mapa si cambias árboles, rocas o casas (ver abajo).
tests/run.js             44 pruebas automáticas (npm test).
tests/e2e-real-game.py   Prueba con TU juego real en 2 navegadores, con juego limpio y con trampas (desarrollo).
```

## Escalón 1 (hecho): el servidor decide movimiento, colisiones y vida

Tu juego sigue moviendo a tu héroe en el navegador (responde al instante), pero el servidor **comprueba cada posición** y es el **único dueño de la vida y la muerte**:

- **Vida y daño:** cada golpe lo evalúa el servidor (alcance máx., ritmo mínimo entre golpes, daño recortado a 0,5–2, escudo de frente, invulnerabilidad del Parpadeo) y le manda a la víctima su vida real. Un cliente que se "cure" a la fuerza es corregido.
- **Muerte y reaparición:** el servidor decide quién muere, avisa a ambos, suma la baja al atacante y no deja reaparecer antes de 3 s. Un tramposo que dice "estoy vivo" se ve muerto para el rival.
- **Movimiento:** velocidad máxima según tu estado (andar, quemado, prisa) con una "mochila" de 280 px que cubre embestidas, gancho y empujones; límites del mapa; y no se pueden atravesar árboles ni paredes. Si algo es imposible, el servidor te devuelve a tu última posición válida y no se la enseña al rival.
- **Daño del entorno** (minions, torres, pinchos, fuego): sigue calculándolo cada cliente y el servidor lo acepta (solo puede *bajar* tu vida). Curarte (cama, gema de hoja) se permite fuera de combate, como mucho 1 corazón cada 1,1 s.
- **Seguridad ante cambios del mapa:** el cliente manda una huella de su mapa. Si no coincide con `shared/map-v31.json`, el servidor desactiva solo la comprobación de colisiones (en vez de expulsar a jugadores legítimos).

**Si cambias el mapa** (árboles, rocas, casas): `pip install playwright && playwright install chromium && python scripts/export-map.py` y sube el nuevo `shared/map-v31.json`.

**Límites conocidos de este escalón** (se cubren en los siguientes):
- Un tramposo puede moverse algo más rápido que lo normal (hasta ~1,25× tu velocidad máxima legal) y esquivar el daño *del entorno* (minions, pinchos). El daño entre jugadores no.
- Quién golpea y con qué arma aún lo decide el cliente atacante (el servidor limita alcance, ritmo y daño, pero no verifica el arma ni las gemas). Es el Escalón 2.
- 1 contra 1.

## Siguientes escalones

1. ~~Movimiento, colisiones y vida~~ ✅
2. **Espada:** golpes, gemas y efectos de fuego/hielo calculados por el servidor.
3. **Proyectiles:** arco, ballesta, espadas lanzadas y bombas.
4. **Torres, minions y reclutas** del mapa MOBA (hoy los simula cada cliente).
5. **Mecánicas extra:** escudo, salto, látigo, gancho, tienda, según cuáles importen online.
6. **Más de 2 jugadores** por partida (3v3).

## Android (Play Store) con Capacitor

1. En `public/index.html` pon `const SERVER_URL='wss://tu-servidor/play';`
2. ```bash
   npm run build:www
   npm i -D @capacitor/core @capacitor/cli @capacitor/android
   npx cap add android
   npx cap sync android
   npx cap open android      # Android Studio: probar y generar el AAB firmado
   ```
3. Play Store pide AAB firmado, política de privacidad y ficha. Para que la edición de skins (subir PNG) funcione en la app, se usa el selector de archivos del sistema, que Capacitor ya soporta.

## PC / Steam con Electron

```bash
cd desktop && npm install && npm start     # probar
npm run dist                                # empaquetar
```
Misma `SERVER_URL` que en Android. Steam: cuenta Steamworks, subir con SteamPipe, e integrar logros/amigos con `steamworks.js` en `desktop/main.js` más adelante.

## Desplegar el servidor

```bash
docker build -t mana-server . && docker run -p 8080:8080 mana-server
```
Funciona en Fly.io, Railway, Render o cualquier VPS con Node 20+. Variables: `PORT`, `MAX_ROOMS`, `MAX_CONNS_PER_IP` (8), `TRUST_PROXY=1` (detrás de proxy/Cloudflare), `ALLOWED_ORIGINS` (orígenes permitidos separados por comas; vacío = cualquiera). Pon HTTPS delante: el juego usará `wss://` automáticamente. Salud: `GET /health`.

## Estado real

- **Probado aquí:** 44 pruebas automáticas y la prueba de extremo a extremo con tu juego real en 2 navegadores Chromium (13/13, repetida 3 veces): emparejamiento, caminar y saltar sin correcciones falsas, combate, muerte y reaparición decididos por el servidor, y trampas (vida infinita, teletransporte, hack de velocidad, atravesar un árbol) detectadas.
- **No probado aquí:** empaquetado Android/Electron, carga con muchos jugadores, móviles reales con latencia alta, embestidas/gancho en partida real (se comprobaron sus distancias en el código: ≤170 px, dentro del margen).
- **Pendiente para producción:** Escalones 2–6, cuentas/ranking, política de privacidad, reconexión a partida en curso.
