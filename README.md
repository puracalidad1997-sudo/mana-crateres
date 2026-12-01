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
npm test         # 69 pruebas (simulación, duelo, mundo compartido, servidor, relay)
```

## Qué hay en cada carpeta

```
public/index.html        TU JUEGO (v31). Cambios respecto al original: sin PeerJS, cliente WebSocket propio
                         (busca "salas por servidor propio") y 4 ajustes pequeños para obedecer al servidor
                         (corrección de posición, vida, muerte y escudo). El modo manual (WebRTC) sigue como respaldo.
server/index.js          Servidor Node: sirve el juego, WebSockets, límites por IP, /health.
server/relay.js          Salas 1v1 (/play): emparejamiento, lista pública, validación de mensajes.
server/duel.js           Reglas autoritativas del duelo (vida, daño, muertes, movimiento, colisiones).
server/world.js          MUNDO COMPARTIDO: oleadas, minions, torres, flechas y reclutas (un solo mundo por partida).
shared/map-v31.json      Mapa REAL de tu juego (obstáculos, casas, 3 carriles y 18 torres) exportado para el servidor.
shared/ client/          Prototipo autoritativo completo (/arena/): base de los siguientes escalones.
scripts/export-map.py    Vuelve a exportar el mapa si cambias árboles, rocas o casas (ver abajo).
tests/run.js             69 pruebas automáticas (npm test).
tests/e2e-real-game.py   Prueba con TU juego real en 2 navegadores: duelo, juego limpio y trampas (arrancar con WORLD=0).
tests/e2e-shared-world.py  Prueba con TU juego real en 2 navegadores: mundo compartido, golpes, torres y reclutas.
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

## Etapa 1 (hecha): mundo compartido de minions y torres

Antes, cada navegador simulaba sus propios minions y torres, así que cada jugador veía un mundo distinto. Ahora **hay un único mundo por partida en el servidor** y los navegadores solo lo dibujan (15 instantáneas por segundo):

- **Oleadas:** cada 22 s, 3 espadas/arqueros por carril y equipo (hasta 54 minions), igual que tu juego. Mismo mundo, mismas vidas y posiciones para los dos.
- **IA de minions y torres portada del original:** alcance de ataque, aggro, retroceso al ser golpeados, arqueros que retroceden y disparan flechas (que chocan con árboles y paredes), torres que prefieren minions antes que jugadores, y torres que caen a los 2,2 s liberando su obstáculo.
- **Equipos:** el anfitrión es el **azul** y el invitado el **rojo**, con sus minions y torres. Los de tu color te acompañan; los del otro te atacan.
- **Daño a jugadores:** lo decide el servidor con las reglas de tu juego (invulnerable 1,3 s tras un golpe, 1,5 s al reaparecer, no te alcanzan si saltas alto o caes, el escudo bloquea de frente, a cubierto en una casa no te atacan).
- **Tus golpes a minions y torres:** tu cliente los detecta (como siempre) y avisa; el servidor los valida (alcance, ritmo, equipo, daño máx.) y baja la vida **para los dos**.
- **Reclutar (tecla T):** lo decide el servidor (máx. 4, formación, correa de 230 px, teletransporte si te alejas más de 520 px). El rival ve a tus reclutas como tuyos.
- **Al salir de la partida** el juego vuelve a su simulación local de siempre.

**Límites de esta etapa** (se cubren en las siguientes):
- Los minions no caen en cráteres/huecos todavía (los cráteres de bombas y minas siguen siendo locales).
- Aturdir, ralentizar y los efectos de las gemas sobre minions y torres son solo visuales en tu pantalla (el servidor aún no los aplica).
- Los monstruos del entorno (fuego, hielo, hoja...) siguen siendo locales.
- Las flechas, bombas y espadas lanzadas de los jugadores siguen siendo locales (solo su daño pasa por el servidor).
- Tráfico: unos 3 KB por instantánea ×15/s ≈ 45 KB/s por jugador (~160 MB/h). Más adelante se reducirá enviando solo lo que cambia y lo que está cerca.

## Siguientes etapas

1. ✅ Duelo: movimiento, colisiones y vida (servidor).
2. ✅ Mundo compartido de minions, torres y reclutas.
3. **Monstruos del entorno**, con el mismo método.
4. **Proyectiles y accesorios:** flechas, virotes, bombas, minas, espadas lanzadas y cráteres compartidos que el rival ve y que chocan con todos.
5. **Efectos de estado:** aturdir, ralentizar, fuego, hielo, veneno, confusión y tirones aplicados por el servidor.
6. **Espada, gemas y el resto de mecánicas**, y luego 3 contra 3.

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

- **Probado aquí:** 69 pruebas automáticas y dos pruebas de extremo a extremo con tu juego real en 2 navegadores Chromium: duelo (13/13) y mundo compartido (19/19: mismos minions en las mismas posiciones en los dos, golpes validados por el servidor y visibles para ambos, daño de torres, reclutar con T, volver al modo local al salir).
- **No probado aquí:** empaquetado Android/Electron, carga con muchos jugadores, móviles reales con latencia alta, embestidas/gancho en partida real.
- **Para depurar:** con `DEBUG_STATE=1` el servidor ofrece `/debug` (qué cree el servidor de cada jugador y del mundo). No lo actives en producción. Con `WORLD=0` se desactiva el mundo compartido (solo pruebas).
- **Pendiente para producción:** etapas 3–6, cuentas/ranking, política de privacidad, reconexión a partida en curso, reducir el tráfico.
