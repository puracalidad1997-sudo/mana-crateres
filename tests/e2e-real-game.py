# Prueba de extremo a extremo con TU juego real en Chromium (2 navegadores contra el servidor).
# Solo para desarrollo (no forma parte de `npm test`). Requiere: pip install playwright && playwright install chromium
# Uso:  (con el servidor en marcha: PORT=8099 npm start)   python tests/e2e-real-game.py http://127.0.0.1:8099
import asyncio, json, sys, math
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8099'
RESULTS = []

INIT = """(() => { const W = window.WebSocket; window.__msgs = [];
  window.WebSocket = function (u, p) { const w = p ? new W(u, p) : new W(u);
    w.addEventListener('message', e => { try { const m = JSON.parse(e.data); window.__msgs.push(m.t === 'r' ? m.d : m); } catch (_) {} }); return w; };
  window.WebSocket.prototype = W.prototype; Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 }); })();"""

def check(name, ok, extra=''):
    RESULTS.append(ok); print(('  ✓ ' if ok else '  ✗ ') + name + (('  — ' + str(extra)) if extra != '' else ''))

async def st(pg): return await pg.evaluate('({x:P.x,y:P.y,hp:P.hp,dead:P.dead})')
async def nmsg(pg, k, **kw):
    return await pg.evaluate('([k,kw])=>window.__msgs.filter(m=>m.k===k&&Object.entries(kw).every(([a,b])=>m[a]===b)).length', [k, kw])
async def hold(pg, key, ms):
    await pg.keyboard.down(key); await asyncio.sleep(ms / 1000); await pg.keyboard.up(key)

async def approach(att, tgt, off=22):
    """Lleva al atacante a `off` px a la izquierda del objetivo, mirando a la derecha."""
    for _ in range(80):
        a, t = await st(att), await st(tgt)
        dy = t['y'] - a['y']
        if abs(dy) > 5: await hold(att, 'KeyS' if dy > 0 else 'KeyW', min(300, abs(dy) / 90 * 1000)); continue
        dx = (t['x'] - off) - a['x']
        if dx > 3: await hold(att, 'KeyD', min(300, dx / 90 * 1000)); continue
        if dx < -3:
            await hold(att, 'KeyA', min(300, -dx / 90 * 1000)); continue
        # última pulsación hacia la derecha para quedar mirando al rival
        await hold(att, 'KeyD', 60); return True
    return False

async def strike(att, tgt, tries=16):
    for _ in range(tries):
        s = await st(tgt)
        if s['dead'] > 0: return True
        await att.keyboard.down('KeyJ'); await asyncio.sleep(0.09); await att.keyboard.up('KeyJ'); await asyncio.sleep(0.55)
    return (await st(tgt))['dead'] > 0

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        errs = []; pages = []
        for n in 'AB':
            pg = await b.new_page(viewport={'width': 1000, 'height': 560})
            await pg.add_init_script(INIT)
            pg.on('pageerror', lambda e, n=n: errs.append((n, str(e)[:160])))
            await pg.goto(BASE + '/'); await asyncio.sleep(1.6); pages.append(pg)
        for pg in pages: await pg.click('#on')
        await pages[0].click('#nq'); await asyncio.sleep(0.4); await pages[1].click('#nq'); await asyncio.sleep(1.5)
        starts = [await pg.evaluate("window.__msgs.find(m=>m.t==='start')") for pg in pages]
        check('las dos partidas se emparejan', all(starts), starts)
        H, G = (pages[0], pages[1]) if starts[0]['host'] == 1 else (pages[1], pages[0])  # anfitrión (520,440) e invitado (620,440)
        # Los minions/torres del mapa (hitP) hacen daño de entorno al azar; se neutralizan SOLO en la prueba para que sea determinista.
        for pg in pages: await pg.evaluate('MAP.safe=()=>true')
        sh, sg = await st(H), await st(G); print('  posiciones iniciales', sh, sg)

        print('Juego limpio (no debe haber correcciones)')
        for pg in (H, G):
            for k in ('KeyA', 'KeyW', 'KeyS', 'KeyD'): await hold(pg, k, 1300)
            await hold(pg, 'KeyD', 800); await pg.keyboard.down('Space'); await hold(pg, 'KeyA', 500); await pg.keyboard.up('Space')
        fixes = await nmsg(H, 'fix') + await nmsg(G, 'fix')
        check('caminar por todas partes, chocar con obstáculos y saltar: 0 correcciones del servidor', fixes == 0, f'correcciones={fixes}')
        check('el servidor no te da por muerto ni cambia tu vida', (await st(H))['hp'] == 3 and (await st(G))['hp'] == 3)

        print('Combate: la vida y la muerte las decide el servidor')
        ok = await approach(H, G); check('el atacante llega junto al rival', ok, await st(H))
        hp_seen = []
        for _ in range(16):
            s = await st(G)
            if s['dead'] > 0: break
            hp_seen.append(round(s['hp'], 2))
            await H.keyboard.down('KeyJ'); await asyncio.sleep(0.09); await H.keyboard.up('KeyJ'); await asyncio.sleep(0.55)
        await asyncio.sleep(0.4)
        sg2 = await st(G)
        check('los golpes bajan la vida del rival', len(set(hp_seen)) > 1, hp_seen)
        check('el rival muere (decidido por el servidor)', sg2['dead'] > 0, sg2)
        check('el servidor avisa de la baja al atacante', await nmsg(H, 'd', c=1) >= 1)
        t0 = await G.evaluate('performance.now()')
        for _ in range(60):
            if (await st(G))['dead'] == 0: break
            await asyncio.sleep(0.1)
        t1 = await G.evaluate('performance.now()'); sg3 = await st(G)
        check('reaparece (≥3 s) con 3 corazones en su punto de aparición', sg3['dead'] == 0 and sg3['hp'] == 3 and (t1 - t0) > 1500 and abs(sg3['x'] - sg['x']) < 8, f"{round(t1-t0)} ms {sg3}")

        print('Trampa: vida infinita (el rival se pone 3 corazones sin parar)')
        await G.evaluate('window.__c=setInterval(()=>{if(P.dead<=0&&P.hp<3)P.hp=3},20)')
        await approach(H, G); died = await strike(H, G, 24)
        await G.evaluate('clearInterval(window.__c)')
        check('aunque se cure a la fuerza, el servidor lo mata igualmente', died, await st(G))
        for _ in range(60):
            if (await st(G))['dead'] == 0: break
            await asyncio.sleep(0.1)

        print('Trampa: teletransporte, velocidad y atravesar obstáculos')
        before = await st(H); f0 = await nmsg(H, 'fix')
        await H.evaluate('P.x=1500;P.y=1200'); await asyncio.sleep(0.6)
        after = await st(H)
        check('teletransporte lejano: el servidor te devuelve', await nmsg(H, 'fix') > f0 and abs(after['x'] - before['x']) < 60, f'{round(before["x"])},{round(before["y"])} -> {round(after["x"])},{round(after["y"])}')
        await asyncio.sleep(1.0)
        f0 = await nmsg(H, 'fix'); start = await st(H)
        await H.evaluate('window.__sp=setInterval(()=>{P.x=Math.min(1700,P.x+15)},50)'); await asyncio.sleep(3.5)
        await H.evaluate('clearInterval(window.__sp)'); await asyncio.sleep(0.5); end = await st(H)
        check('hack de velocidad (300 px/s): corregido, avanza mucho menos de lo que intenta', await nmsg(H, 'fix') > f0 and end['x'] - start['x'] < 700, f'intentó 1050, avanzó {round(end["x"]-start["x"])}')
        await asyncio.sleep(1.0)
        me = await st(H)
        tree = await H.evaluate(f"""(()=>{{const S=WORLD_SOL.filter(s=>s.tree&&s[2]>10&&s[0]>200&&s[0]<1500&&s[1]>150&&s[1]<1250&&!WORLD_SOL.some(o=>o!==s&&Math.hypot(o[0]-(s[0]-70),o[1]-s[1])<o[2]+30));
          S.sort((a,b)=>Math.hypot(a[0]-{me['x']},a[1]-{me['y']})-Math.hypot(b[0]-{me['x']},b[1]-{me['y']}));return S.length?[S[0][0],S[0][1],S[0][2]]:null}})()""")
        if tree:
            await H.evaluate('MAP.collide=function(){}')  # el "hack": desactiva las colisiones en su navegador
            for _ in range(20):  # llega hasta el árbol por saltos cortos (el servidor rechaza teletransportes grandes)
                cur = await st(H); tx, ty = tree[0] - 60, tree[1]; d = math.hypot(tx - cur['x'], ty - cur['y'])
                if d < 4: break
                k = min(1, 110 / d); await H.evaluate(f'P.x={cur["x"] + (tx - cur["x"]) * k};P.y={cur["y"] + (ty - cur["y"]) * k}'); await asyncio.sleep(1.3)
            cur = await st(H); print('  junto al árbol:', round(cur['x']), round(cur['y']), 'árbol', [round(v) for v in tree])
            f0 = await nmsg(H, 'fix'); maxx = -1
            await H.keyboard.down('KeyD')
            for _ in range(40):
                await asyncio.sleep(0.05); maxx = max(maxx, (await st(H))['x'])
            await H.keyboard.up('KeyD')
            fin = (await st(H))['x']
            check('atravesar un árbol con un hack: no consigue cruzar al otro lado y el servidor lo devuelve', await nmsg(H, 'fix') > f0 and maxx <= tree[0] + 6 and fin <= tree[0] + 6, f'árbol en x={round(tree[0])} (radio {round(tree[2])}); máximo alcanzado x={round(maxx)}; final x={round(fin)}')
        else:
            check('árbol de prueba encontrado', False)

        check('la partida sigue conectada y sin errores de JavaScript', len(errs) == 0, errs[:3])
        await b.close()
    ok = all(RESULTS); print(f"\n{sum(RESULTS)}/{len(RESULTS)} comprobaciones OK" + ('' if ok else '  — HAY FALLOS')); sys.exit(0 if ok else 1)

asyncio.run(main())
