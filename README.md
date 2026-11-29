# Mana Cráteres — tu juego online

Tu juego completo (`public/index.html`, versión v31: sprites, mapa, armas, skins, controles, minions, tienda…) conectado a un **servidor propio** en lugar de PeerJS. 
Funciona en web, y se empaqueta para Android (Capacitor) y PC/Steam (Electron).

## Arrancar

```bash
npm install
npm start        # http://localhost:8080
```
Abre la dirección en dos pestañas → botón **🌐 Online** → **⚡ Partida rápida** en las dos. También puedes **Crear sala** (te da un código de 4 letras y un enlace) o elegir 
una de las **Salas públicas**.
Desde el móvil (mismo wifi): `http://IP-DE-TU-PC:8080`.

```bash
npm test         # 24 pruebas (simulación, servidor, relay de tu juego)
```

## Qué hay en cada carpeta

```
public/index.html   TU JUEGO. Lo único que cambié: se quitó PeerJS y el bloque de salas/lobby,
                    y se puso un cliente WebSocket (busca "salas por servidor propio").
                    El modo manual (WebRTC sin servidor) sigue ahí como respaldo.
server/index.js     Servidor Node: sirve el juego, WebSockets, límites por IP, /health.
server/relay.js     Salas 1v1 de tu juego (/play): emparejamiento, lista pública, validación.
shared/ client/     Prototipo AUTORITATIVO (/arena/): base de la fase 2 (ver abajo).
tests/run.js        Pruebas automáticas.
scripts/build-www.js, capacitor.config.json, desktop/   Empaquetado Android / PC.
Dockerfile          Despliegue del servidor.
```

## Cómo funciona ahora (Fase 1)

- Tu juego sigue calculando todo en el cliente (movimiento, armas, daño…). El servidor **empareja** a los jugadores y **reenvía** sus mensajes.
- El servidor **valida cada mensaje** antes de reenviarlo: solo campos permitidos, números recortados al rango válido, golpes limitados a 1 cada 120 ms y daño máx. 6, trozos 
de skin con tamaño máximo, límite de mensajes y de bytes por segundo, tamaño máx. por mensaje, límite de conexiones por IP, expulsión de conexiones muertas y de abusadores.
- Es **1 contra 1** (tu juego usa un único "Rival").

**Límite importante:** como el combate lo decide cada cliente, un jugador con conocimientos podría modificar su propio juego (por ejemplo, no recibir daño). La validación 
frena datos imposibles, pero no lo impide del todo. Para un juego competitivo de tienda hay que pasar el combate al servidor (Fase 2).

## Fase 2: servidor autoritativo (recomendado antes de publicar)

`shared/sim.js` + `server/index.js` + `client/` (en `/arena/`) ya son un MOBA mínimo donde **el servidor decide todo** (predicción del movimiento, interpolación, torres, nexo,
 habilidades). Orden sugerido para llevar tu juego ahí, de lo más importante a lo menos:
1. Movimiento, colisiones del mapa (árboles, rocas, casas) y vida/respawn.
2. Espada: ataque, gemas y elementos (fuego/hielo).
3. Proyectiles: arco, ballesta, espadas lanzadas, bombas.
4. Torres, minions y reclutas del mapa MOBA.
5. Escudo, salto, látigo, gancho, colina, tienda y objetos.
6. Más de 2 jugadores por partida (3v3).
Cada paso se prueba con tests antes de seguir. El arte (tus sprites) ya lo dibuja tu cliente; solo cambia quién decide las reglas.

## Android (Play Store) con Capacitor

1. En `public/index.html` pon `const SERVER_URL='wss://tu-servidor/play';`
2. ```bash
   npm run build:www
   npm i -D @capacitor/core @capacitor/cli @capacitor/android
   npx cap add android
   npx cap sync android
   npx cap open android      # Android Studio: probar y generar el AAB firmado
   ```
3. Play Store pide AAB firmado, política de privacidad y ficha. Para que la edición de skins (subir PNG) funcione en la app, se usa el selector de archivos del sistema, 
que Capacitor ya soporta.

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
Funciona en Fly.io, Railway, Render o cualquier VPS con Node 20+. Variables: `PORT`, `MAX_ROOMS`, `MAX_CONNS_PER_IP` (8), `TRUST_PROXY=1` (detrás de proxy/Cloudflare), 
`ALLOWED_ORIGINS` (orígenes permitidos separados por comas; vacío = cualquiera). Pon HTTPS delante: el juego usará `wss://` automáticamente. Salud: `GET /health`.

## Estado real

- **Probado aquí:** 24 pruebas automáticas (servidor y relay con WebSockets reales) y tu juego real en Chromium con 2 navegadores: partida rápida, sala con código por enlace, 
desconexión del rival, sin errores de consola.
- **No probado aquí:** empaquetado Android/Electron (plantillas), carga con muchos jugadores, y juego en móviles físicos con latencia real.
- **Pendiente para producción:** Fase 2 (autoridad del servidor), cuentas/ranking, política de privacidad, reconexión a partida en curso.
