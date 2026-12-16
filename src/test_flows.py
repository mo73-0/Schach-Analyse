#!/usr/bin/env python3
"""Ablauf-Test (Funktionstest) der wichtigsten Wege durch die App.

Klickt sich wie ein Nutzer durch: Startbildschirm, gespeicherte Analyse öffnen und durchblättern, „Aus Fehlern lernen“
(Lösung zeigen, nächste Aufgabe), Übungen aus „Alle Übungen“ (Antwort + Zurück öffnet das
Fenster wieder), Kritische Momente, alle Reiter von „Dein Spiel“, Erfolge, Einstellungen (Scroll-Sperre), Schachuhr mit
Profilen, Drehen ins Querformat. Meldet JS-Fehler und fehlgeschlagene Prüfungen.

Braucht: playwright (python), einen laufenden Server im Repo-Root (python3 -m http.server 8765) und einen Archiv-Seed mit
analysierten Partien (JSON-Liste wie localStorage `sa_games`). Der Seed enthält fremde Spielernamen und liegt daher
AUSSERHALB des Repos.

    python3 src/test_flows.py /pfad/zu/seed.json
"""
import sys, json, re, time, collections, os
from playwright.sync_api import sync_playwright

URL = 'http://localhost:8765/'


def main():
    if len(sys.argv) < 2:
        print(__doc__); sys.exit(2)
    seed = open(sys.argv[1]).read()
    cnt = collections.Counter()
    for g in json.loads(seed):
        for m in re.finditer(r'\[(?:White|Black) "([^"]+)"\]', g.get('pgn', '')): cnt[m.group(1)] += 1
    me = cnt.most_common(1)[0][0] if cnt else 'x'
    results, errs = [], []

    def check(name, ok, info=''):
        results.append((name, bool(ok), info))
        print(f'{"OK    " if ok else "FEHLER"} {name}{" – " + str(info) if info and not ok else ""}')

    with sync_playwright() as p:
        br = p.chromium.launch()
        pg = br.new_page(viewport={'width': 393, 'height': 775})
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.route('https://api.chess.com/**', lambda r: r.fulfill(status=404, body=''))
        pg.route('https://lichess.org/**', lambda r: r.fulfill(status=404, body=''))
        pg.goto(URL); pg.wait_for_timeout(300)
        pg.evaluate("a => { localStorage.clear(); localStorage.setItem('sa_nologin', '1'); localStorage.setItem('sa_settings', JSON.stringify({ccUser:a.me,liUser:a.me,autoAna:false})); localStorage.setItem('sa_games', a.s); }", {'s': seed, 'me': me})

        def home():
            pg.goto(URL); pg.wait_for_selector('#bAllDrills', timeout=60000); pg.wait_for_timeout(500)
        home()
        check('Startbildschirm: Training, Erfolge, Dein Spiel da', pg.is_visible('#trainHome') and pg.is_visible('#achCard') and pg.is_visible('#insCard'))

        # saved analysis → review → board, step through
        pg.click('#bHomeSaved'); pg.wait_for_timeout(300)
        g = pg.query_selector('#glist .g')
        check('Gespeicherte Analysen: Liste', g is not None)
        if g:
            g.click(); pg.wait_for_timeout(1500)
            check('Übersicht öffnet', pg.evaluate("document.body.dataset.view") == 'review')
            pg.click('.rvstart'); pg.wait_for_timeout(800)
            for _ in range(8): pg.click('#bNext'); pg.wait_for_timeout(60)
            check('Analysebrett: Blättern', pg.evaluate("document.body.dataset.view") == 'board' and pg.query_selector('#fbCard') is not None)

        # training: show solution, then next task
        home()
        if pg.query_selector('#bTrain'):
            pg.click('#bTrain'); pg.wait_for_timeout(3500)
            check('Aufgabe startet', pg.evaluate("document.body.classList.contains('training')"))
            meta1 = pg.inner_text('#trainCard .meta') if pg.query_selector('#trainCard .meta') else ''
            pg.click('#bTrHint'); pg.wait_for_timeout(1500)
            check('Lösung zeigen → Pfeil mit Hinweis', 'Pfeil' in pg.inner_text('#trainCard') or 'Lösungshilfe' in pg.inner_text('#trainCard'), pg.inner_text('#trainCard')[:80])
            check('Seite im Training gesperrt', pg.evaluate("getComputedStyle(document.body).position") == 'fixed')
            pg.click('#bTrNext'); pg.wait_for_timeout(3000)
            meta2 = pg.inner_text('#trainCard .meta') if pg.query_selector('#trainCard .meta') else ''
            check('Nächste Aufgabe', meta1 != meta2 or pg.evaluate("document.body.dataset.view") == 'home')

        # drill from „Alle Übungen“ → answer → back reopens the window
        home()
        pg.click('#bAllDrills'); pg.wait_for_timeout(300)
        d = pg.query_selector('#drillAll [data-drill="eval"]')
        if d:
            d.click(); pg.wait_for_timeout(1500)
            check('Übung „Wer steht besser“ startet', pg.evaluate("document.body.dataset.view") == 'drill')
            pg.click('#viewDrill [data-ans]'); pg.wait_for_timeout(400)
            check('Übung: Antwort wird ausgewertet', pg.query_selector('#drNext') is not None)
            pg.click('#btnHome'); pg.wait_for_timeout(700)
            check('Zurück öffnet „Alle Übungen“ wieder', pg.evaluate("document.getElementById('mDrills').classList.contains('open')"))
            pg.click('#mDrills [data-close]'); pg.wait_for_timeout(300)
        # critical moments
        pg.click('#bAllDrills'); pg.wait_for_timeout(300)
        c = pg.query_selector('#drillAll [data-drill="crit"]')
        if c:
            c.click(); pg.wait_for_timeout(1500)
            a = pg.query_selector('#viewCrit [data-crit]')
            if a: a.click(); pg.wait_for_timeout(300)
            check('Kritische Momente: Antwort', pg.query_selector('#critNext') is not None)

        # „Dein Spiel“: all tabs
        home()
        pg.click('#insCard'); pg.wait_for_timeout(800)
        for k in pg.evaluate("[...document.querySelectorAll('.instabs [data-it]')].map(b => b.dataset.it)"):
            pg.click(f'.instabs [data-it="{k}"]'); pg.wait_for_timeout(300)
            check(f'Dein Spiel – Reiter {k}', len(pg.inner_text('.instab').strip()) > 30)

        # achievements + settings (scroll lock while a window is open)
        home()
        pg.click('#achCard'); pg.wait_for_timeout(300)
        check('Erfolge-Fenster', pg.evaluate("document.getElementById('mAch').classList.contains('open')") and pg.query_selector('#achAll .achrow') is not None)
        check('Scroll-Sperre bei offenem Fenster', pg.evaluate("getComputedStyle(document.body).position") == 'fixed')
        pg.click('#mAch [data-close]'); pg.wait_for_timeout(300)
        pg.click('#btnSettings'); pg.wait_for_timeout(300)
        check('Einstellungen öffnen', pg.evaluate("document.getElementById('mSettings').classList.contains('open')"))
        pg.click('#mSettings [data-close]'); pg.wait_for_timeout(300)
        check('Sperre nach Schließen aufgehoben', pg.evaluate("getComputedStyle(document.body).position") != 'fixed')

        # chess clock with profiles: create two, draw colours, enter a result
        home()
        pg.click('#bHomeClock'); pg.click('#clkStart'); pg.wait_for_timeout(200)
        for nm in ('Test A', 'Test B'):
            pg.click('#otbNew'); pg.fill('#otbName', nm); pg.fill('#otbCc', ''); pg.fill('#otbLi', ''); pg.click('#otbSave'); pg.wait_for_timeout(200)
        pg.click('#otbGo'); pg.click('#otbStart'); pg.wait_for_timeout(200)
        pg.click('#clkRes [data-otbr="d"]'); pg.click('[data-oc="ok"]'); pg.wait_for_timeout(200)
        check('Schachuhr: Profile, Auslosen, Ergebnis eintragen', 'Remis' in pg.inner_text('#otbDlgBox') and len(pg.evaluate("JSON.parse(localStorage.sa_otb).g")) == 1)
        pg.click('[data-oc="done"]'); pg.wait_for_timeout(200)

        # start-up login window: shown on a fresh device, „Ohne Konto weiter“ hides it for good
        pg.evaluate("localStorage.removeItem('sa_nologin')"); pg.goto(URL); pg.wait_for_timeout(1500)
        check('Anmeldefenster beim Start', pg.evaluate("document.getElementById('mLogin').classList.contains('open')") and pg.query_selector('#loginBox #syncIn') is not None)
        pg.click('#loginSkip'); pg.wait_for_timeout(300)
        pg.goto(URL); pg.wait_for_timeout(1500)
        check('Ohne Konto weiter → kommt nicht wieder', not pg.evaluate("document.getElementById('mLogin').classList.contains('open')"))

        # rotate to landscape and back
        pg.set_viewport_size({'width': 852, 'height': 372}); pg.wait_for_timeout(500)
        check('Querformat erkannt', pg.evaluate("document.body.classList.contains('land')"))
        pg.set_viewport_size({'width': 393, 'height': 775}); pg.wait_for_timeout(500)
        check('Hochformat zurück', not pg.evaluate("document.body.classList.contains('land')"))

        check('Keine JS-Fehler', not errs, '; '.join(e[:120] for e in errs[:3]))
        br.close()
    bad = [r for r in results if not r[1]]
    print('Alles in Ordnung.' if not bad else f'{len(bad)} Problem(e).')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
