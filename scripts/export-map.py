# Exporta el mapa REAL de tu juego (obstáculos y casas) a shared/map-v31.json para que el servidor los conozca.
# Requiere: pip install playwright && playwright install chromium
# Uso:  python scripts/export-map.py        (vuelve a ejecutarlo cada vez que cambies árboles, rocas o casas del mapa)
import asyncio, json, os
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HTML = os.path.join(ROOT, 'public', 'index.html')

JS = """() => {
  const sol = (window.WORLD_SOL || []).map(s => [s[0], s[1], s[2], s.tree ? 1 : 0, s.wall ? 1 : 0]);
  const houses = (window.HOUSES || []).map(h => [h.L, h.W, h.y, h.D]);
  const canon = JSON.stringify([sol, houses]);
  let h = 2166136261 >>> 0; for (let i = 0; i < canon.length; i++) { h ^= canon.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return { W: MAP.W, H: MAP.H, spawnSolo: MAP.spawn, sol, houses, hash: h, sameAsMap: MAP.solids === window.WORLD_SOL };
}"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 1000, 'height': 560})
        await pg.goto('file://' + HTML)
        await asyncio.sleep(3)
        data = await pg.evaluate(JS)
        await b.close()
    out = os.path.join(ROOT, 'shared', 'map-v31.json')
    with open(out, 'w') as f:
        json.dump({k: v for k, v in data.items() if k != 'sameAsMap'}, f, separators=(',', ':'))
    print('mapa exportado:', len(data['sol']), 'obstáculos,', len(data['houses']), 'casas, hash', data['hash'], '-> shared/map-v31.json')
    print('MAP.solids es la misma lista que WORLD_SOL:', data['sameAsMap'])

asyncio.run(main())
