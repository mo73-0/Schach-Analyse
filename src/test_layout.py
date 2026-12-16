#!/usr/bin/env python3
"""Layout test in several screen sizes (responsive check).

Opens the app in typical phone/tablet sizes and checks the screens that must fit exactly on the screen
(„Aus Fehlern lernen“, exercises, „Kritische Momente“) plus the scrolling screens for horizontal overflow:
nothing wider than the screen, nothing cut off at the top or bottom, buttons visible, page not shifted.

Needs: playwright (python), a running server in the repo root (python3 -m http.server 8765) and an archive
seed with analysed games (JSON list like localStorage `sa_games`, e.g. built from a backup). The seed contains
other players' names and therefore stays OUTSIDE the repository.

    python3 src/test_layout.py /path/to/seed.json [screenshot-dir]

Heights are the usable heights (screen minus status bar / home indicator) of the home-screen app.
"""
import sys, os
from playwright.sync_api import sync_playwright

SIZES = [  # name, width, usable height
    ('iPhone SE', 375, 647),
    ('iPhone mini', 375, 728),
    ('iPhone 15/16', 393, 775),   # reference device of the user – must look exactly as before
    ('iPhone Pro Max', 440, 860),
    ('Android klein', 360, 740),
    ('Android', 412, 840),
    ('Falt-Handy offen', 690, 820),
    ('iPad hochkant', 820, 1100),
    ('iPhone SE quer', 667, 375),
    ('iPhone quer', 852, 372),
    ('iPhone Pro Max quer', 956, 419),
]
URL = 'http://localhost:8765/'

CHECK_FIT = """sel => {
  const H = innerHeight, W = innerWidth, out = [];
  if (document.documentElement.scrollWidth > W + 1) out.push('breiter als der Bildschirm (' + document.documentElement.scrollWidth + ' > ' + W + ')');
  const card = document.querySelector(sel);
  if (!card) return ['Karte ' + sel + ' fehlt'];
  const r = card.getBoundingClientRect();
  if (r.bottom > H + 1) out.push('Karte unten abgeschnitten (' + Math.round(r.bottom) + ' > ' + H + ')');
  if (r.right > W + 1) out.push('Karte rechts abgeschnitten');
  const top = document.querySelector('.view:not([style*="none"]) .topbar, .topbar');
  const bw = document.querySelector(sel === '#trainCard' ? '#boardwrap' : sel + ' .mbwrap');
  if (bw) { const b = bw.getBoundingClientRect(); if (b.top < 0) out.push('Brett oben abgeschnitten'); if (b.width < 150) out.push('Brett zu klein (' + Math.round(b.width) + ' px)'); }
  if (document.body.style.top && document.body.style.top !== '0px') out.push('Seite verschoben (' + document.body.style.top + ')');
  card.querySelectorAll('button').forEach(x => { const q = x.getBoundingClientRect(); if (q.height && (q.bottom > Math.min(H, r.bottom) + 1 || q.right > W + 1)) out.push('Knopf „' + x.textContent.trim() + '“ nicht ganz sichtbar'); });
  return out;
}"""
CHECK_WIDTH = """() => document.documentElement.scrollWidth > innerWidth + 1 ? ['breiter als der Bildschirm'] : []"""


def main():
    if len(sys.argv) < 2:
        print(__doc__); sys.exit(2)
    seed = open(sys.argv[1]).read()
    # own user name = the player who appears in most games of the seed (tasks only come from own games)
    import json, re, collections
    cnt = collections.Counter()
    for g in json.loads(seed):
        for m in re.finditer(r'\[(?:White|Black) "([^"]+)"\]', g.get('pgn', '')): cnt[m.group(1)] += 1
    me = cnt.most_common(1)[0][0] if cnt else 'x'
    shots = sys.argv[2] if len(sys.argv) > 2 else None
    if shots: os.makedirs(shots, exist_ok=True)
    fails = 0
    with sync_playwright() as p:
        br = p.chromium.launch()
        for name, w, h in SIZES:
            pg = br.new_page(viewport={'width': w, 'height': h})
            errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.route('https://api.chess.com/**', lambda r: r.fulfill(status=404, body=''))
            pg.route('https://lichess.org/**', lambda r: r.fulfill(status=404, body=''))
            pg.goto(URL); pg.wait_for_timeout(300)
            pg.evaluate("a => { localStorage.clear(); localStorage.setItem('sa_nologin', '1'); localStorage.setItem('sa_settings', JSON.stringify({ccUser:a.me,liUser:a.me})); localStorage.setItem('sa_games', a.s); }", {'s': seed, 'me': me})

            def home():
                pg.goto(URL); pg.wait_for_selector('#bAllDrills', timeout=60000); pg.wait_for_timeout(400)

            res = []

            def shot(tag):
                if shots: pg.screenshot(path=f'{shots}/{name.replace(" ", "_").replace("/", "-")}_{tag}.png')

            home()
            res.append(('Start', pg.evaluate(CHECK_WIDTH))); shot('start')
            if pg.query_selector('#bTrain'):
                pg.click('#bTrain'); pg.wait_for_timeout(3500)
                res.append(('Aufgabe', pg.evaluate(CHECK_FIT, '#trainCard'))); shot('aufgabe')
                if pg.query_selector('#bTrHint'):
                    pg.click('#bTrHint'); pg.wait_for_timeout(5000)
                    res.append(('Aufgabe mit Lösung', pg.evaluate(CHECK_FIT, '#trainCard'))); shot('loesung')
            for k, title in [('crit', 'Kritische Momente'), ('eval', 'Wer steht besser'), ('cand', 'Kandidatenzüge'), ('convert|defend|endgame', 'Ausspielen')]:
                home()
                pg.click('#bAllDrills'); pg.wait_for_timeout(300)
                btn = None
                for kk in k.split('|'):
                    btn = pg.query_selector(f'#drillAll [data-drill="{kk}"]')
                    if btn: k = kk; break
                if not btn: res.append((title, ['nicht verfügbar (zu wenige Stellungen)'])); pg.keyboard.press('Escape'); continue
                btn.click(); pg.wait_for_timeout(2500)
                sel = {'crit': '#viewCrit .card', 'convert': '#trainCard', 'defend': '#trainCard', 'endgame': '#trainCard'}.get(k, '#viewDrill .card')
                res.append((title, pg.evaluate(CHECK_FIT, sel))); shot(k)
            bad = [(t, r) for t, r in res if r and r != ['nicht verfügbar (zu wenige Stellungen)']]
            fails += len(bad) + len(errs)
            print(f'{"OK  " if not bad and not errs else "FEHLER"} {name} ({w}×{h})')
            for t, r in res:
                for m in r: print(f'       {t}: {m}')
            for e in errs: print('       JS-Fehler:', e[:200])
            pg.close()
        br.close()
    print('Alles in Ordnung.' if not fails else f'{fails} Problem(e).')
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
