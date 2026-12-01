# Prueba de extremo a extremo del MUNDO COMPARTIDO con TU juego real (2 navegadores Chromium).
# Solo para desarrollo. Requiere: pip install playwright && playwright install chromium
# Uso:  (servidor en marcha: PORT=8099 npm start)   python tests/e2e-shared-world.py http://127.0.0.1:8099
import asyncio, sys, math, json
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8099'
RESULTS = []
INIT = """(() => { const W = window.WebSocket; window.__msgs = []; window.__out = [];
  window.WebSocket = function (u, p) { const w = p ? new W(u, p) : new W(u);
    w.addEventListener('message', e => { try { const m = JSON.parse(e.data); window.__msgs.push(m.t === 'r' ? m.d : m); } catch (_) {} });
    const send = w.send.bind(w); w.send = d => { try { const m = JSON.parse(d); window.__out.push(m.t === 'r' ? m.d : m); } catch (_) {} return send(d); }; return w; };
  window.WebSocket.prototype = W.prototype; Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 }); })();"""

def check(name, ok, extra=''):
    RESULTS.append(bool(ok)); print(('  ✓ ' if ok else '  ✗ ') + name + (('  — ' + str(extra)) if extra != '' else ''))

async def st(pg): return await pg.evaluate('({x:P.x,y:P.y,hp:P.hp,dead:P.dead})')
async def dump(pg): return await pg.evaluate('__SW.dump()')
async def cnt(pg, k, store='__msgs'): return await pg.evaluate('([k,s])=>window[s].filter(m=>m.k===k).length', [k, store])

async def hop_to(pg, tx, ty, stop=6):
    """Se acerca a (tx,ty) con saltos cortos (el servidor rechaza teletransportes grandes). Se rinde si se atasca (p. ej. un obstáculo)."""
    best, stuck = 1e9, 0
    for _ in range(40):
        c = await st(pg); d = math.hypot(tx - c['x'], ty - c['y'])
        if d <= stop: return True
        if d < best - 2: best, stuck = d, 0
        else:
            stuck += 1
            if stuck >= 4: return False
        k = min(1, 100 / d); await pg.evaluate(f'P.x={c["x"] + (tx - c["x"]) * k};P.y={c["y"] + (ty - c["y"]) * k}'); await asyncio.sleep(1.25)
    return False

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pages = []; errs = []
        for n in 'AB':
            pg = await b.new_page(viewport={'width': 1000, 'height': 560}); await pg.add_init_script(INIT)
            pg.on('pageerror', lambda e, n=n: errs.append((n, str(e)[:200])))
            await pg.goto(BASE + '/'); await asyncio.sleep(1.6); pages.append(pg)
        for pg in pages: await pg.click('#on')
        await pages[0].click('#nq'); await asyncio.sleep(0.4); await pages[1].click('#nq'); await asyncio.sleep(1.5)
        starts = [await pg.evaluate("window.__msgs.find(m=>m.t==='start')") for pg in pages]
        H, G = (pages[0], pages[1]) if starts[0]['host'] == 1 else (pages[1], pages[0])  # anfitrión = azul (0), invitado = rojo (1)
        await asyncio.sleep(0.6)

        print('Mundo compartido: los dos ven lo mismo')
        sw = [await pg.evaluate('({on:__SW.on,team:__SW.myTeam})') for pg in (H, G)]
        check('se activa el mundo compartido y cada jugador conoce su equipo (azul 0 / rojo 1)', sw[0] == {'on': 1, 'team': 0} and sw[1] == {'on': 1, 'team': 1}, sw)
        await asyncio.sleep(5)
        dh, dg = await dump(H), await dump(G)
        ids = lambda d: sorted(m[0] for m in d['m'])
        check('los dos tienen los mismos minions (mismos ids)', ids(dh) == ids(dg) and len(ids(dh)) >= 18, f'{len(ids(dh))} y {len(ids(dg))} minions')
        bg = {m[0]: m for m in dg['m']}
        far = [m for m in dh['m'] if m[0] in bg and (abs(m[2] - bg[m[0]][2]) > 40 or abs(m[3] - bg[m[0]][3]) > 40 or m[1] != bg[m[0]][1])]
        check('y en las mismas posiciones y equipos (margen 40 px por el desfase de red)', not far, far[:2])
        check('las 18 torres son las mismas en los dos', len(dh['t']) == 18 and [t[:2] for t in dh['t']] == [t[:2] for t in dg['t']])
        check('no queda ningún minion "local": todos vienen del servidor (id del servidor)', all(m[0] is not None for m in dh['m']))
        n0 = await cnt(H, 'ws'); await asyncio.sleep(2); n1 = await cnt(H, 'ws')
        check('llegan ~15 instantáneas por segundo', 22 <= (n1 - n0) <= 40, f'{n1 - n0} en 2 s')

        print('Daño de una torre al jugador')
        hp0 = (await st(H))['hp']; e0 = await cnt(H, 'eh')
        await hop_to(H, 657, 300, 5)  # a ~144 px de una torre roja (alcance 150)
        for _ in range(12):
            if await cnt(H, 'eh') > e0: break
            await asyncio.sleep(0.5)
        s = await st(H)
        check('la torre enemiga le dispara y el servidor le resta vida (mensaje eh)', await cnt(H, 'eh') > e0 and s['hp'] < hp0, f"vida {hp0} -> {s['hp']}")
        check('el invitado no recibe ese daño', await cnt(G, 'eh') == 0)
        await hop_to(H, 560, 430, 8)  # fuera del alcance de la torre

        print('Golpear a un minion: lo valida el servidor y los dos lo ven herido')
        ok = await hop_to(H, 700, 600); check('el anfitrión se coloca a media distancia del carril diagonal', ok, await st(H))
        found = None
        for _ in range(60):
            found = await H.evaluate("""(()=>{const me=P;let best=null,bd=1e9;for(const t of targets){if(t.e==='minion'&&!(t.dead>0)&&t.sid!=null){const d=Math.hypot(t.x-me.x,t.y-me.y);if(d<bd){bd=d;best=t}}}return best&&bd<380?{sid:best.sid,hp:best.hp,d:Math.round(bd)}:null})()""")
            if found: break
            await asyncio.sleep(1)
        check('llega un minion enemigo a tiro (<380 px)', found, found)
        if found:
            await H.evaluate(f"(()=>{{const t=targets.find(x=>x.sid=={found['sid']});dmg(t,1,1)}})()"); await asyncio.sleep(0.7)
            x_out = await H.evaluate(f"window.__out.filter(m=>m.k==='x'&&m.id=={found['sid']}).length")
            check('el cliente avisa al servidor del golpe', x_out >= 1, x_out)
            hh = next((m for m in (await dump(H))['m'] if m[0] == found['sid']), None); gg = next((m for m in (await dump(G))['m'] if m[0] == found['sid']), None)
            check('el minion pierde vida para el anfitrión (decidido por el servidor)', hh and hh[4] < found['hp'] - 0.4, f"{found['hp']} -> {hh and hh[4]}")
            check('y el invitado ve el MISMO minion con la MISMA vida', gg and hh and abs(gg[4] - hh[4]) < 0.3, f"invitado {gg and gg[4]}")

        print('Reclutar con T')
        rec = None
        for _ in range(26):
            me = await st(H)
            rec = await H.evaluate("""(()=>{let best=null,bd=1e9;for(const t of __SW.dump().m){if(t[1]===0&&!t[5]&&!(t[6]>0)){const d=Math.hypot(t[2]-P.x,t[3]-P.y);if(d<bd){bd=d;best=t}}}return best?{sid:best[0],x:best[2],y:best[3],d:bd}:null})()""")
            if rec and rec['d'] < 22: break
            if rec:
                k = min(1, 90 / max(1, rec['d'])); await H.evaluate(f'P.x={me["x"] + (rec["x"] - me["x"]) * k};P.y={me["y"] + (rec["y"] - me["y"]) * k}')
            await asyncio.sleep(1.2)
        await H.keyboard.press('KeyT'); await asyncio.sleep(0.8)
        r = await H.evaluate("window.__msgs.filter(m=>m.k==='rcr').at(-1)")
        check('el servidor acepta reclutar a un minion aliado cercano', r and r['c'] == 'ok', r)
        mine = [m for m in (await dump(H))['m'] if m[5]]; theirs = [m for m in (await dump(G))['m'] if m[5]]
        check('el anfitrión lo ve marcado como suyo y el invitado NO', len(mine) == 1 and len(theirs) == 0, f'{len(mine)} / {len(theirs)}')
        if mine:
            await hop_to(H, (await st(H))['x'] + 60, (await st(H))['y'] + 40, 3)
            dist = 1e9
            for _ in range(20):  # el recluta puede estar peleando con enemigos; vuelve al jugador (correa de 230 px)
                await asyncio.sleep(0.5); me = await st(H); mm = next((m for m in (await dump(H))['m'] if m[0] == mine[0][0]), None)
                if mm: dist = math.hypot(mm[2] - me['x'], mm[3] - me['y'])
                if dist < 80: break
            check('el recluta sigue al jugador', dist < 80, round(dist))
            await H.keyboard.press('KeyT'); await asyncio.sleep(0.8)
            r2 = (await H.evaluate("window.__msgs.filter(m=>m.k==='rcr').at(-1)"))['c']  # como en el juego original: si hay otro aliado cerca recluta ese primero; si no, suelta
            check('T otra vez: el servidor responde con una regla válida', r2 in ('ok', 'rel', 'max', 'none'), r2)

        print('Salir de la partida')
        await H.click('#on'); await asyncio.sleep(0.3)
        try: await H.click('#nb2')
        except Exception: pass
        await asyncio.sleep(0.8)
        off = await H.evaluate('({on:__SW.on,team:__SW.myTeam})')
        check('al desconectar vuelve la simulación local', off == {'on': 0, 'team': 0}, off)
        check('sin errores de JavaScript en toda la prueba', len(errs) == 0, errs[:3])
        await b.close()
    ok = all(RESULTS); print(f"\n{sum(RESULTS)}/{len(RESULTS)} comprobaciones OK" + ('' if ok else '  — HAY FALLOS')); sys.exit(0 if ok else 1)

asyncio.run(main())
