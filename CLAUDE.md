# Zugzwang (Repo: Schach-Analyse) – Hinweise für Claude

Persönliche Schach-Analyse-Web-App **„Zugzwang“** (Deutsch), läuft komplett im Browser und wird über
**GitHub Pages** vom Branch `main` (Ordner `/`) ausgeliefert: https://mo73-0.github.io/Schach-Analyse/
Hauptnutzer: iPhone, als Homescreen-App (PWA). Alle Texte in der App sind Deutsch.

## Aufbau
- `src/` – **Quellcode, nur hier ändern**
  - `template.html` – HTML + CSS, Platzhalter `<!--HEAD-->`, `/*FLAGS*/`, `/*CHESS*/`, `/*PIECES*/`, `/*ANALYSIS*/`, `/*EXPLAIN*/`, `/*INSIGHTS*/`, `/*VOICE*/`, `/*APP*/`
  - `chess.js` – eigene Schachlogik (Zuggenerator, SAN, FEN, PGN-Parser), Feld 0 = a8
  - `analysis.js` – Zugbewertung (Brillant…Patzer), Genauigkeit, Gewinnwahrscheinlichkeit; `CLASSES[x].desc` = Erklärung der Kategorie
  - `explain.js` – Erklärungen/Taktik-Motive aus Engine-Zeilen (`Explain.explain`, `lineMotif`: Matt, Gabel, ungedeckte Figur, Materialgewinn, Kombination)
  - `insights.js` – Tiefenanalyse „Dein Spiel“ (`Insights`): Fehlerursachen (`causeOf`, `gameFacts`, `causeStats`), Kernaussagen einer Partie (`keyPoints`), Spielstil (`styleStats`, Vergleich mit Gegnern + Weltmeister-Archetypen `PLAYERS`); arbeitet nur auf PGN + `pf`, in Node testbar
  - `pieces.js` – Figuren (cburnett) als SVG-Data-URIs
  - `openings.js` – **generiert** von `gen_openings.js` aus lichess-org/chess-openings (CC0): Hashes aller Theoriestellungen + Eröffnungsnamen
  - `app/` – App-Code (UI, Engine-Steuerung, Import, Töne, Einstellungen …), seit 09.12.2026 aufgeteilt in `NN-name.js`; alle Teile
    bilden **eine** Closure (`01-core.js` öffnet `(() => {`, `13-main.js` schließt sie) und werden von `build.py` in Namensreihenfolge
    zusammengefügt. Teile: 01-core (Hilfen, Einstellungen, Ton, Animation, Engine, Zustand), 02-archive (Eröffnungsbuch, Archiv/IndexedDB,
    Laden), 03-board (Analyse, Darstellung, Varianten-Feedback), 04-interaction (Brett-Bedienung, Fenster), 05-import, 06-clock (Uhr +
    abgeschaltete Spracheingabe), 07-settings (Sicherung, Update-Hinweis, Einstellungen), 08-review (Übersicht), 09-home (Startbildschirm,
    Wertungen + Verlaufsdiagramm, `enrichStored`), 10-insights („Dein Spiel“), 11-training (Aus Fehlern lernen, Kritische Momente),
    12-opponent (Gegner-Profil), 12a-bot (gegen Bot spielen), 12b-setup, 12c-recognize, 13-main (Ansichten, Start); 07b-sync (Konto + Abgleich über Firebase); 07c-friends (Freunde); 06b-otb (Profile + Wertung für die Schachuhr); 11b-drills (Weitere Übungen) läuft nach 11-training; 09b-bganalysis (automatische Hintergrundanalyse); 11c-achievements (Erfolge). Neue Teile: Nummer so wählen, dass Top-Level-Code nach seinen Abhängigkeiten läuft.
  - `build.py` – baut `index.html`, schreibt `version.json` (App-Version = Hash der Quellen, für den Update-Hinweis) und setzt die Cache-Version in `sw.js`
  - `test_chess.js` – Perft-/PGN-Tests für `chess.js`
  - `test_layout.py` – Layout-Test in 11 Bildschirmgrößen (iPhone SE … iPad hochkant + 3× Querformat, Referenz = Gerät des Nutzers 393×775):
    prüft feste Bildschirme (Aufgabe, Aufgabe mit Lösung, Kritische Momente, Quiz, Ausspielen) auf Abschneiden, Verschieben,
    zu breit, Knöpfe sichtbar. `python3 src/test_layout.py SEED.json [Bildordner]` bei laufendem Server; der Seed (Partien mit
    Gegnernamen) liegt **außerhalb** des Repos (hier `/tmp/ins/seed2.json`, aus Kalibrierungs-Export gebaut)
  - `test_flows.py` – Ablauf-Test (16.12.2026): klickt die Hauptwege durch (Startbildschirm, Analyse öffnen/blättern, Aufgabe + Lösung +
    nächste, Übung aus „Alle Übungen“ + Zurück öffnet Fenster, Kritische Momente, alle Reiter
    „Dein Spiel“, Erfolge, Einstellungen/Scroll-Sperre, Schachuhr mit Profilen, Drehen) und meldet JS-Fehler. `python3 src/test_flows.py SEED.json` bei laufendem
    Server (gleicher Seed wie `test_layout.py`). **Nach größeren Änderungen laufen lassen.**
- `index.html` – **generiert**, nie von Hand bearbeiten
- `sw.js` – Service Worker (Offline): `index.html` network-first, `version.json` nie gecacht, alles andere cache-first
- `version.json` – **generiert**; die App vergleicht sie beim Start/Zurückkehren mit ihrer eigenen Version und zeigt „Neue Version verfügbar“
- `stockfish/` – Stockfish 19 Lite single-threaded (stockfish.js von nmrugg, GPLv3)
- `pieces/<set>/` – weitere Figurensets (SVG + Lizenzdatei je Ordner, siehe `THIRD_PARTY.md`); werden bei Auswahl geladen und vom Service Worker zur Laufzeit gecacht
- `manifest.webmanifest`, Icons – PWA

## Lizenzen – höchste Priorität
Das Repository ist öffentlich. Der Nutzer will ausdrücklich keinerlei rechtliche Probleme.
- **Vor jedem Commit**, der fremde Dateien, Code-Schnipsel, Grafiken, Töne, Schriften oder Bibliotheken hinzufügt:
  Lizenz an der Originalquelle prüfen (nicht raten), nur GPLv3-kompatible freie Lizenzen verwenden,
  und den Eintrag in `THIRD_PARTY.md` ergänzen. Im Zweifel: **nicht** einbauen und den Nutzer fragen.
- Nichts von chess.com übernehmen (Grafiken, Töne, Figuren, Logos, Namen als Markenzeichen).
- Keine nicht freien Inhalte ins Repo, auch nicht vorübergehend (sie bleiben sonst in der Git-Historie).
- Lizenzpflichten (Namensnennung, `LICENSE`) bei Änderungen erhalten.

## Arbeitsablauf bei Änderungen
1. Nur Dateien in `src/` (bzw. `sw.js`/Assets) ändern.
2. `node src/test_chess.js` (wenn `chess.js` geändert) und `python3 src/build.py` ausführen.
3. Im Browser testen: `python3 -m http.server` im Repo-Root, dann z. B. mit Playwright/Chrome
   (Stockfish braucht http, nicht file://). chess.com/Lichess-Antworten ggf. mocken.
4. Generierte `index.html`, `version.json` und `sw.js` mit committen, auf `main` pushen → GitHub Pages aktualisiert sich selbst.
   Wenn ein in `sw.js` gecachtes Asset neu hinzukommt, auch in `CORE` in `sw.js` eintragen.

## Offene Ideen des Nutzers (noch nicht umsetzen)
- **Zweite, frei von KI entwickelte App** (Idee vom 12.12.2026, zum Vergleich mit Zugzwang): eigenes Repo/eigene Seite; die KI bekommt einen
  ausführlichen Startprompt (Schach-Analyse à la chess.com, Fokus Verbesserung, völlige Freiheit) und entwickelt iterativ weiter, der Nutzer
  schickt nur „.“ (oder geplante Aufgabe, z. B. täglich). Besprochen: Notizdateien im Repo als Gedächtnis (Regeln, Ideenliste, Änderungsprotokoll),
  je Runde eine Verbesserung + regelmäßige Aufräumrunden, Selbsttest in iPhone-Größe, Lizenzregeln wörtlich übernehmen.
  Der Nutzer sammelt Inhalte für den Startprompt und meldet sich, dann **den Prompt gemeinsam ausarbeiten**.
- Live-Spielen auf Lichess (Board-API: nur Schnell/Klassisch, Blitz nur bei Herausforderungen; keine Engine-Hilfe) / chess.com (nicht möglich,
  API nur lesend) – vom Nutzer am 12.12.2026 verworfen, nur als Info.

- **Eigener Bereich „Gegen den Computer spielen“** (Idee 31.12.2026, „vielleicht später“): Partie gegen Bot ganz ohne Anzeigen, am Ende die normale Partieanalyse. Das Spielen auf dem Analysebrett bleibt daneben bestehen.
- **Wochenrückblick** (besprochen 21.12.2026, vom Nutzer zurückgestellt – „im Hinterkopf behalten“): wöchentliche Zusammenfassung (Partien, Entwicklung,
  häufigster Fehler, passende Übung). Sorge des Nutzers: App überladen. Vorschlag war: als Abschnitt in „Dein Spiel“ statt eigener Startkarte.
- **App-Symbol** (21.12.2026): Nutzer gefällt das alte nicht mehr ganz; Konzepte A (Bewertungsverlauf), B (Z mit Zugpfeil), C (Brettausschnitt) gezeigt,
  Entscheidung vertagt.

## Wichtige Entscheidungen / Wünsche des Nutzers
- **Grundregel Texte in der App (Wunsch des Nutzers 16.12.2026, gilt für alle künftigen Änderungen):** die App soll so intuitiv wie möglich sein
  (nicht „möglichst wenig Text“, sondern nichts Unnötiges). Nichts erklären, was offensichtlich ist, und keine Hintergründe aus unseren Gesprächen in die App schreiben
  (z. B. kein „auf Handy und PC abgleichen“ unter „Anmelden“). Im Zweifel weglassen. 17.12.2026: Daten-Bereich gekürzt (Archiv-Info nur „N Partien · N Aufgaben · Größe“).
  Für alle anderen Texte will der Nutzer erst eine Liste sehen und selbst entscheiden – **nichts ohne seine Freigabe kürzen/löschen**.
  Zweite Runde 17.12.2026 nach Freigabe des Nutzers (Liste mit 24 Punkten): Analyse-Stärke: geschlossen nur „Standard“ (Text-Überlagerung `.selshow`, Select-Text transparent), geöffnet
  „Standard · ca. 45 s pro Partie“ (≈ 70 Stellungen, `STRENGTH[].game`); Untertitel „Je länger die Analyse rechnet, desto genauer wird sie“; eigene Töne hinter Zeile „Eigene Töne ›“ (`sndOpen`); Startkarte Training ohne „N gelöst insgesamt“ (nur „Heute N gelöst“);
  Stilvergleich jetzt „mit bekannten Schachspielern“ – `PLAYERS` (19 Spieler) um Judit Polgár, Hikaru Nakamura, Fabiano Caruana, Levy Rozman (GothamChess), Anand, Kramnik, Ding Liren,
  Gukesh (Weltmeister 2024–2026; seit 10.12.2026 ist Javokhir Sindarov Weltmeister), Paul Morphy, Alireza Firouzja, Anna Cramling, Eric Rosen ergänzt.
  Vom Nutzer ausdrücklich behalten: Erklärsätze der Startkarte Training, Schalter „Zug- und Schlaggeräusche“ unter „Ton“ (ohne Untertitel; Text unter Animationen später doch entfernt), Text „Alle Übungen“, Schachuhr-Unterzeile.
- **Einstellungen** (Umbau 17.12.2026): **eine durchgehende Scroll-Seite** mit Abschnitten (`SET_SECTIONS`) – eine Version mit Unterseiten
  im iOS-Stil und „Über Zugzwang“ wurde am selben Abend vom Nutzer verworfen („nicht so geil“, alles direkt sehen) und zurückgebaut.
  Abschnitte: Konto (`#syncBox`) · Verknüpfte Konten (Eingaben `.setin`, beim Verlassen übernommen und bei chess.com/Lichess geprüft
  `checkAccName`/`saveAccName` → „✓ gefunden“ / „Konto nicht gefunden“, kein Speichern-Knopf) · Analyse (Stärke, Hintergrundanalyse,
  Unterüberschrift „Analysebrett“ `.setsub`: Pfeil, Leiste, Symbole, Engine-Linien + Tiefe als Auswahl) · Training (`trainIntro` „Partiezüge vor der
  Aufgabe zeigen“ – aus = Aufgabe startet direkt; Blinde Selbsteinschätzung) · Brett & Figuren (Live-Vorschau `previewBoardHtml`, Farben, Muster,
  Figuren; „Anzeige“: Koordinaten, `lastHl` (`body.nolast`, `.hl.lm`), `hints` (`body.nohints`), Animationen Aus/Langsam/Normal/Schnell
  (`S.anim` + `S.animSpeed`, `ANIM_MS`), `notation` Englisch/Deutsch/Figurensymbole; „Bedienung“: `moveInput` both/tap/drag, `autoQueen`) · Ton ·
  Zurücksetzen (`#bResetSet`, eigener Abschnitt über Daten, behält Konten/eigene Töne) · Daten (statischer Block `#setAdv`, wie vor dem Umbau: Sicherung, Archiv-Info,
  „Archiv endgültig löschen“, Versionszeile). Notation: App erzeugt überall englische SAN; `applyNotation` (01-core) schreibt angezeigte Texte per
  MutationObserver um (`notFromEn`/`notToEn`; Inputs/Textareas/Options ausgenommen; Figurensymbole ♔–♘ + U+FE0E).
  Vom Nutzer verworfen: Tipps-Schalter, Bildschirm-anlassen-Schalter, PGN-Export (vorerst), Unterseiten, „Über Zugzwang“.
  Test 17.12.2026 (Nutzer prüft noch, ggf. zurückbauen): Untertitel der Einstellungen ersetzt durch Info-Knopf „i“ (`.infob`, `data-info`, 13 px, leicht transparent (opacity .6), mit größerer Tippfläche; vom Nutzer behalten) – Info-Texte (vom Nutzer freigegeben 17.12.2026) bei Analyse-Stärke, Hintergrundanalyse, Pfeil, Leiste, Symbole, Engine-Linien, Tiefe, trainIntro, Blinde Selbsteinschätzung, lastHl, hints, Notation, Zugeingabe, autoQueen, Koordinaten, Animationen; bewusst ohne: Muster, Zug-/Schlaggeräusche, Klang, Konten. Sprechblase hat `.nonot` (Notation-Umschreibung überspringt sie, `notSkip`) → Sprechblase
  `.infopop` unter dem Text (Tipp woanders schließt sie; rückt nach rechts, wenn das „i“ weit rechts steht, Spitze immer genau unter dem „i“); Kontofelder `.setin` und alle Auswahlfelder der Einstellungen einheitlich (17.12.2026, `#setList .set select`): eigene Optik statt iOS-Standard, 34 px hoch, Schrift 14 px (!important gegen die globale 16-px-Regel), rechtsbündig, heller Winkelpfeil (SVG-Hintergrund; bei `.selshow` aus dem Overlay). **Breite nur vom Text abhängig, keine Mindestbreite** (Wunsch 17.12.2026): `fitSetIn` misst den gewählten Optionstext bzw. den Namen (leer: Platzhalter) per Canvas, bei Eingabe/Änderung neu; `.selshow` = Beschriftung im Fluss bestimmt die Breite, Select liegt transparent darüber.
- Optik an chess.com angelehnt (grünes Brett, dunkles UI), aber keine chess.com-Assets.
- **Tricky** (seit 23.12.2026, Wunsch des Nutzers; erst „Trickreich“, am selben Abend auf Wunsch wie bei chess.com benannt; eigenes „!?“-Zeichen `gEx(7.6)`+`gQ(14.9)` = Spiegelbild von „?!“ (gleicher Abstand 0,65, gleiche Ränder, Schwerpunkt mittig), Farbe `#9a72d6`):
  Typ `tricky` in `A.classify` (nach „Verpasst“): nur Züge, die sonst „Gut“ oder „Ungenauigkeit“ wären; kein Schach-Ausweichen, kein Zurückschlagen,
  kein Rückzug (Figur zieht nicht Richtung eigene Grundreihe), Partie nicht entschieden (vorher ≤ 0.90, danach ≥ 0.15 EP); der Zug stellt ein Problem
  (Opfer `isSacrifice`, Schach mit ≥ 4 Antworten oder neue angegriffene Figur des Gegners `unsafePieces`) und der Gegner hat nur **eine** haltbare
  Antwort (Abstand seines besten zum zweitbesten Zug ≥ `EP.trickGap` 0.15 EP), die nicht einfach die gezogene Figur schlägt. Kein Einfluss auf die
  Genauigkeit (die rechnet über `acc`). In `ORDER`/`REVIEW_ROWS` nach Großartig. Noch **nicht kalibriert**: in den 5 Partien vom 23.12. hatte
  chess.com 0 Tricky, wir auch 0; im Seed 1 Treffer in 12 Partien. Zum Kalibrieren Partien mit chess.com-Tricky-Zügen + Zugnummern vom Nutzer anfordern.
- **Namen der Bewertungen wie bei chess.com** (Wunsch 23.12.2026): „Am besten“ (statt „Bester Zug“), „Ungenau“ (statt „Ungenauigkeit“), „Tricky“; übrige waren schon gleich. Nur gewöhnliche Wörter – Symbole/Grafiken bleiben eigene. Sätze wie „Bester Zug war …“ bleiben.
- Bewertungssymbole (17.12.2026, Wunsch: professioneller): **eigene** SVG-Zeichen in `analysis.js` (`gEx`/`gQ`/`gStar`/`gCheck`, je Kategorie `sym`),
  einfarbiger Kreis ohne Glanz und ohne dunklen Rand unten (Wunsch 17.12.2026), nur feiner heller Ring und kleiner Schatten (CSS `.badge`); Farbe als `background-color` in `badge()`. Der Nutzer fragte, ob man
  die chess.com-Symbole kopieren kann – **nein** (Lizenz), nur eigene Zeichnungen.
- Keine Emojis in der Oberfläche (wirkt „nach KI“); Symbole höchstens schlicht (✓ ✗ ‹ ›) oder eigene einfarbige SVG-Icons.
- Analyse wird beim Import komplett vorab berechnet (Ladeanzeige), danach beim Durchklicken keine Berechnung.
  Live-Engine nur für eigene Varianten.
- Analyse-Stärke als Zeitbudget pro Stellung (Schnell/Standard/Gründlich), nicht als feste Tiefe.
- Kein Zoomen, nur vertikales Scrollen; Layout darf nie breiter als der Bildschirm werden.
- Figuren gleiten (Animation). Unter den Spielernamen: geschlagene Figuren (eigene cburnett-SVGs) + Materialvorsprung „+N“.
- Steuerleiste unter dem Brett: [Anfang] [◀ breit] [▶ breit] [Ende]; Brett drehen sitzt oben in der Kopfzeile (nur im Brett).
- Bewertungsleiste: bei erzwungenem Matt (und im Matt) komplett gefüllt.
- Brett-Bedienung (seit 12.12.2026, `app/04-interaction.js`): Pointer-Events statt `click` – Tippen-Tippen **und** Ziehen (Drag & Drop).
  Feld wird aus den Koordinaten berechnet (`sqAt`), nicht aus dem Element unter dem Finger: vorher gingen Tipps verloren, weil
  `classifyVariation` das Brett zwischen Finger-runter und -hoch neu aufbaute. Zweiter Tipp zieht schon beim Berühren.
  Ziehen: schwebende Figur `.dragpc` (bei Touch etwas über dem Finger, 1,15×), Zielfeld-Rahmen `.dragsq`, Original halb durchsichtig;
  Abwurf außerhalb/illegal → zurück, bleibt ausgewählt; nach Abwurf keine Gleit-Animation (`noAnimOnce`). Während des Ziehens baut
  `renderBoard` nicht neu (`drag.dirty`); Hintergrund-Updates nutzen `renderBoardSoon` (wartet auf laufende Animation `animEnd`).
  Figuren haben `touch-action:none` (Ziehen scrollt die Seite nicht); Wischen zum Blättern nur, wenn der Finger nicht auf einer
  ziehbaren Figur startet. `drag` ist in `01-core.js` deklariert.
- Theoriezüge: Züge gelten als „Theoriezug“, solange jede Stellung ab Partiebeginn in der Eröffnungsdatenbank liegt; Eröffnungsname wird angezeigt.
- Töne: Der Nutzer lädt seine Tondateien (Lichess-Standard Move.mp3/Capture.mp3) einmal in den Einstellungen,
  sie liegen nur in `localStorage` (`sa_snd_move`, `sa_snd_capture`). **Diese Töne sind nicht frei lizenziert
  und dürfen nie ins (öffentliche) Repository.** Generell: jede fremde Datei vor dem Commit auf ihre Lizenz prüfen.
- Daten: Einstellungen, Töne, Trainingsfortschritt (`sa_train`) usw. in `localStorage` (Schlüssel `sa_*`).
  **Partie-Archiv in IndexedDB** (DB `zugzwang`, Store `games`, `Store` in `app/02-archive.js`, seit 29.11.2026; Fallback ohne IndexedDB:
  `localStorage` `sa_games`). Beim Start wird eine alte `sa_games`-Liste einmalig ins Archiv übernommen; `navigator.storage.persist()`.
  Ein Datensatz je Partie: `id, pgn, h, date, depth` + zwei Ebenen: `ev` = rohe Engine-Daten (groß, verzichtbar, nur für die
  neuesten 100 Partien behalten; Archiv max. 2000 Partien, älteste fallen weg – `EV_KEEP`, `REC_KEEP`) und dauerhaft `st` (Genauigkeit, Trainingsaufgaben `tr`) + `pf` (kompaktes Profil pro Zug,
  `buildProfile`: Bewertung `e`, Matt `m`, Abstand bester/zweitbester Zug `g`, bester Zug `b`, Hauptvariante `p` ≤ 6 Halbzüge,
  Endstellung `term`, Bewertung `c`, Verlust ×1000 `x`, Restzeit `k` in s aus `%clk`, Eröffnung, Engine/Stärke/Modell).
  `pf` ist die Grundlage für die geplante tiefere Analyse (Fehlerursachen, Zeitmanagement, Elo-Einfluss …) – neue Kennzahlen
  dort ergänzen und `pf.v` erhöhen; `enrichStored` rechnet fehlende `pf`/`st` aus `ev` nach. Unfertige Analysen überschreiben nie `st`/`pf`.
  „Gespeicherte Analysen“ zeigt nur `!hid`; Löschen (✕ / „Alle Analysen löschen“) = `hideGame`: `ev` weg, `hid: true`,
  Statistik/Aufgaben/Profil bleiben. Endgültig nur über Einstellungen → Daten → „Archiv endgültig löschen“ (`wipeArchive`, auch `sa_train`),
  dort auch Übersicht (`renderArchiveInfo`). Sicherung (Format 2) enthält `archive` (alle Datensätze); alte Sicherungen (Format 1, `sa_games`) werden beim Neustart migriert.
  Sicherung/Wiederherstellung als JSON-Datei unter Einstellungen → ganz unten „Daten“ (nicht eingeklappt, nur bewusst weit unten).
- „Aus Fehlern lernen“ nimmt alle offenen Aufgaben aus den letzten 30 eigenen Partien (`TASK_GAMES`), **älteste zuerst** (Wunsch 31.12.2026: man erinnert sich dann nicht mehr an den Fehler); keine Obergrenze für die Anzahl (vorher 20 Partien/20 Aufgaben, kurz 50). Die Partiegrenze verhindert das Horten; sie wird im Menü bewusst nicht erwähnt. Ältere Aufgaben werden nur nicht angezeigt, die Daten bleiben. Anzeige, Chips und Runde nutzen dieselbe Liste.
  Schwerpunkt-Auswahl (Chips „Alle“ + je Fehlerursache mit Anzahl, `trainFocus` in `sa_trainfocus`, Zuordnung `taskCause` über `CAUSES[c].train`);
  die größte Baustelle aus „Dein Spiel“ ist als „Schwerpunkt“ markiert (`topCause`).
  **Startkarte „Training“ (Umbau 14.12.2026, Wunsch: aufgeräumter, Aufgaben stechen heraus, Übungen nur Zusatz):** Überschrift
  „Training“ → Abschnitt „Aus Fehlern lernen“ (Erklärsatz, Schwerpunkt-Chips, offene Aufgaben + grüner „Starten“) → „Übungen für dich“
  (Erklärsatz + 2–3 Übungen aus `drillRecHtml`: Empfehlung, sonst aufgefüllt mit lange nicht gemachten) → Zeile „Alle Übungen“ mit grauem Pfeil › wie bei der Schachuhr (ohne Anzahl, Wunsch 14.12.2026)
  öffnet das Fenster `#mDrills` (`openAllDrills`/`drillAllHtml`, alle Übungen nach Gruppen). Begriff im UI: „Übungen“.
  „Gelöste Aufgaben wiederholen“ (3/10/30 Tage, `sa_rev`) war am 16.12.2026 kurz drin, vom Nutzer wieder entfernt („überzeugt nicht“).
  Übung aus „Alle Übungen“ gestartet → beim Zurück auf den Startbildschirm öffnet sich das Fenster wieder (`drillOrigin` = 'all', in `showView`);
  aus der Empfehlung auf der Startkarte gestartet → normaler Startbildschirm (Wunsch 16.12.2026).
  **Weitere Übungen** (seit 13.12.2026, `app/11b-drills.js`, Wunsch des Nutzers): (frühere Startkarte „Aus Fehlern lernen“ = oben Hauptblock
  `.trmain` (Aufgaben; bewusst schlicht, keine Farbflächen – Wunsch des Nutzers 14.12.2026), darunter „Empfohlen für dich“ (`drillRecommend`, letzte 40 Partien `DRILL_GAMES`: Anteil verlorener
  Punkte je Ursache/Phase/Zeitnot → passende Übung, max. 2, Tipp startet sie), dann Gruppen mit Überschrift – seit 14.12.2026 nur noch im Fenster „Alle Übungen“) (Einschätzen und entscheiden zuerst, mit „Kritische Momente erkennen“ als erster Übung), alle Zeilen gleich (`.trdrill`):
  Gefahren sehen (`threat` Was droht? – Figur antippen, Stellungen aus `threatBefore`; `hang` Hängende Figuren – alle ungedeckten
  angegriffenen Figuren beider Seiten markieren, `hangingSquares`; `predict` Gegnerzug vorhersagen – nach eigenem Fehler/Patzer,
  Gegner fand den besten Zug), Einschätzen (`eval` Wer steht besser? ±1,5 / ±0,6; `ab` A oder B – seit 16.12.2026 zur Hälfte eigener schwacher Zug vs. bester Zug und zur Hälfte eigener guter Zug (= Top-Zug, Abstand ≥ 0,8 Bauern) vs. zweitbester Engine-Zug aus `ev` (`x.good`, `x.other`, `pick` je zur Hälfte – Wunsch: „nicht mein Zug“ darf kein Trick sein), beide als Pfeil (blau/orange + Legende `.drleg`), Antwort = Zug selbst auf dem Brett spielen (Wunsch 14.12.2026; anderer Zug → Hinweis);
  `cand` Kandidatenzüge – 3 Züge eingeben, Engine MultiPV 3 / 0,9 s), Ausspielen auf dem Hauptbrett gegen die Engine
  (`convert` ab +3 nicht gewonnen, `defend` −2 … −5, `endgame` Phase Endspiel; `game.play`, 5 Stellungen, 12/15 eigene Züge,
  Engine 0,65 s/Zug; Erfolg/Fehlschlag in `playCheck`; währenddessen keine Pfeile/Live-Engine, `body.playing`; Bewertungsleiste bleibt
  sichtbar (Wunsch 14.12.2026) und zeigt den Wert der letzten Engine-Suche `game.play.line`, am Anfang den Wert aus der Partieanalyse),
  Eröffnung und Tempo (`opening` Stellungen ≤ Halbzug 24, in denen die Theorie mit Fehler verlassen wurde – richtig = bester Zug
  oder Theoriezug; `timed` gelöste Aufgaben mit 15 s Zeit, `trainTimed`/`timedLoop`, Fortschritt wird dabei nicht überschrieben).
  Quiz-Übungen in `#viewDrill` (Layout wie „Kritische Momente“, eigenes antippbares Brett `drillBoard` mit Pfeilen – seit 14.12.2026 optisch wie das Hauptbrett: gelbe `.hl`-Markierung für letzten Zug/Auswahl, Punkte/Ringe für mögliche Züge, Schach-Glühen, Koordinaten nur bei `S.coords`, gleiche Pfeilform `arrowSvg(…, flip)`; ausgewählte Figur nochmal antippen = abwählen; Zug-Übungen (`MOVE_DRILLS`: predict, opening, cand, ab) auch per Drag & Drop wie das Hauptbrett (`drDrag`, `.dragpc`/`.dragsq`, Feldeingabe zentral in `drillSquare`); auch „Kritische Momente“ nutzt `drillBoard`), je 10 Stellungen,
  höchstens eine je Partie (`pickSpread`). Ergebnisse in `sa_drills` (je Übung letzte 50, Anzeige „Zuletzt X von N“), Kritische Momente
  zusätzlich weiter in `sa_crit`. Übung ausgegraut, wenn < 3 passende Stellungen. `Engine.search` braucht immer `depth` (sonst hängt sie).
  Startkarte zeigt „N offene Aufgaben“ (seit 31.12.2026 statt „20 von N“, war missverständlich; ohne „aus deinen Fehlern“) und „Heute X gelöst · Y gelöst insgesamt“ (`sa_train[id].at` = Zeitpunkt, seit 09.12.2026).
- **Tiefenanalyse „Dein Spiel“** (seit 01.12.2026, Stufe 1): Startkarte `#insCard` (größte Baustelle = Ursache mit dem größten Anteil
  verlorener erwarteter Punkte), Ansicht `#viewInsights` (`renderInsights`) – reines Statistik-/Erkenntnis-Werkzeug, **kein Üben dort**:
  Fehlerursachen (letzte 50 Partien, Tipp → Erklärung, Beispiele öffnen die Partie am Zug), Spielphasen, Zeit
  (Zeitnot = Restzeit < 10 % der Bedenkzeit, min. 15 s), Spielstil (letzte 100 Partien, ab 15; Dimensionen Angriffslust/Opfer/
  Vereinfachen/Sicherheit relativ zu den Gegnern derselben Partien → nächster Archetyp, Hinweis „keine Aussage über Spielstärke“).
  Mindestens 5 eigene Partien. Ursachen: Matt übersehen, Figur eingestellt, Drohung übersehen (Nullzug-Test: Widerlegung ging schon
  vor dem Zug), Rechenfehler (Materialgewinn erst ab Halbzug 4 der Widerlegung), Chance verpasst (eigene Taktik nicht gespielt
  oder Typ „Verpasst“), Stellungsfehler (Rest). Feedback-Karte zeigt „Ursache: …“. Übersicht zeigt „Das Wichtigste“ (1–3 Sätze aus
  `keyPoints`; „Nach dem Fehler in Zug N hast du den Vorteil sicher nach Hause gebracht“ steht direkt unter dem Wendepunkt; Reihenfolge (21.12.2026, Wunsch): die 3 wichtigsten Punkte, dann Züge chronologisch (`at`), allgemeine (Zeitnot/Phase/saubere Partie) danach; „saubere Partie“ nicht, wenn man zwischendurch ≤ −3 stand; „klar auf Gewinn – trotzdem verloren“ nicht, wenn der Wendepunkt schon „Bis dahin standest du klar besser“ sagt. Arten: Wendepunkt, Aufholjagd/verschenkter Vorteil, verpasste Chance, Zeitnot, Phase/saubere Partie; Tipp → Zug).
  Seit 09.12.2026 in Alltagssprache ohne Notation/Fachbegriffe („Zug 11: Du hast deinen Springer hängen lassen – dein Gegner hat ihn sofort
  geschlagen. Bis dahin war die Partie ausgeglichen.“): `ownErrorText`, `oppErrorText`, `missedText`, Figurennamen über `PW`.
  Seit 01.12.2026 abends: Ansicht mit Reitern (`insTab`): **Fehler** (Ursachen, „Welche Figuren du verlierst“ + Gefahrenfelder-Brett
  `lossMap`, bei Schwarz gespiegelt; Spielphasen + Zug des ersten groben Fehlers; Zeit), **Verlauf** (Ziele `GOALS`/`goalProgress`,
  aktiv in `sa_goals`, erstes Ziel auch auf der Startkarte; Fortschritt `progress` = neueste Hälfte (max. 50) gegen die davor, ab 20;
  Bestwerte `bests`; Selbsteinschätzung `selfStats`; Kritische-Momente-Runden `sa_crit`), **Verhalten** (`behaviour`, letzte 300:
  Verwerten/Verteidigen ±3, nach Niederlagen, Sitzungslänge (Pause > 1 h = neue Sitzung), Tageszeit, Gegnerstärke, Zeitkontrollen,
  Endspieltypen; Aussagen nur über `differs`: ≥ 8 Partien je Gruppe und ≥ 4 Genauigkeitspunkte bzw. 15 % Punkte Unterschied),
  **Eröffnungen** (`openingStats` nach Familie: Theorie bis Zug, Stellung nach Zug 10, Punkte; `recurring` = gleiche Stellung, gleicher
  eigener Fehler in ≥ 2 Partien, mit Mini-Brett `miniBoard`), **Stil**. Pro Partie `Insights.summary` (in `recFacts` als `s`).
  Weitere Funktionen: Training „Kritische Momente erkennen“ (`#viewCrit`, Knopf in „Aus Fehlern lernen“, `criticalCandidates`:
  kritisch = Abstand bester/zweitbester Zug ≥ 150 cp, Routine ≤ 25 cp, 10 Stellungen aus den letzten 30 Partien);
  blinde Selbsteinschätzung (Einstellung `S.blindReview`; **seit 21.12.2026 mit Brett**, Wunsch: vorher nur Zug-Chips ohne Brett, zu schwer): Übersicht zeigt
  erst ein Brett (`drillBoard`, **ohne** Symbole/Leiste/Pfeile/Engine) zum Durchklicken (gleiche SVG-Icons wie die Steuerleiste), bei eigenen Zügen „Als Fehler markieren“,
  bei markierten optional „Besseren Zug eingeben“ (auf dem Brett tippen; Zustand `selfSt`, `selfHtml`/`selfRender`); „Auswerten“ (`selfFinish`) bewertet die
  Vorschläge wie Variantenzüge (`evalFen` + `A.classify`) und speichert `sa_self[id]` = { marked, actual, alts: {i: {u, san, t}} }; Karte
  „Deine Selbsteinschätzung“ erscheint nur direkt nach dem Auswerten, bis eine andere Partie geöffnet wird (`selfShowId`, Wunsch 21.12.2026), und zeigt zusätzlich „Deine Vorschläge“ mit Symbol + Kategorie; Gegner-Profil (`openOpponent`, Modal `#mOpp`, Knopf in der Übersicht: letzte ≤ 60 öffentliche Partien
  über `loadChesscom`/`loadLichess`, Bilanz, Wertung, Eröffnungen je Farbe, Niederlagen auf Zeit/Matt, Bilanz gegen dich).
  **Umbau 09.12.2026 (Wunsch: übersichtlicher, klarer Fokus auf Weiterentwicklung; Weltmeister-Vergleich bleibt, weil er das eigene Spiel
  näherbringt und unterhält):** oben Karte „Das Wichtigste“ (`keyFindings`: 3–5 Sätze mit Punkt grün/rot/blau – größte Ursache + Figur,
  Fortschritt, Zeitnot, stärkste Muster; Tipp → passender Reiter) + „Dein nächster Schritt“ (`CAUSE_TIP` zur größten Ursache).
  Darunter 5 Reiter (`INS_TABS`): **Fehler** (seit 16.12.2026 mit Karte „Du gegen deine Gegner“ `insDuel`/`Insights.duel`: letzte 20 Partien,
  du vs. die Gegner genau dieser Partien – Genauigkeit, Patzer/Fehler pro Partie, erster grober Fehler, Verlust je Phase und Ursache; oben je eine
  Aussage Stärke/Schwäche, bevorzugt konkrete Ursache/Phase), **Zeit** (seit 16.12.2026 eigener Reiter, `insTime`/`Insights.timeStats`, letzte 50
  Partien mit Uhr: Bedenkzeit pro Zug du vs. Gegner – Schnitt, kritische (Abstand ≥ 150 cp) vs. einfache Stellungen (≤ 25 cp), je Phase;
  Tempo und Fehler (schnell < ½, lang > 2× der eigenen Durchschnittszeit der Partie); Restzeit nach Zug 10/20/30/40; Zeitnot; Aussagen nur
  bei klaren Belegen); Fehler-Reiter außerdem („Was dich Punkte kostet“ mit Tipp je Ursache, „Welche Figuren du verlierst“ –
  Gefahrenfelder aufklappbar `insShowMap`, „Wann es passiert“ = Phasen + Zeitnot + erster Fehler + Bedenkzeit), **Fortschritt** (Ziele,
  „Früher – heute“ (seit 16.12.2026 **Langzeit-Vergleich** statt neueste Hälfte vs. davor – Wunsch: 20 Bullet-Partien an einem Tag sind keine
  Entwicklung: `Insights.progress` = letzte 30 gegen 30 Partien, die ≥ 100 Partien UND ≥ 30 Tage zurückliegen (`oldBlockStart`); gilt auch für
  „Das Wichtigste“ (Text „im Oktober“ `prWhen`), Ziele („früher x von 10“) und die Erfolge „Weniger Patzer“/„Spürbar besser“ (Blöcke ≥ 30 Tage auseinander)), Bestwerte, Selbsteinschätzung/Kritische Momente nur mit Daten), **Muster** (`patternStatements`: nur belegte Aussagen
  als Sätze; Tabellen nur über „Alle Zahlen anzeigen“ `insShowAll`; Eröffnungen kompakt (je Farbe 4); wiederkehrende Fehler nur wenn
  vorhanden), **Stil** (großer Weltmeister-Kasten mit „Davon kannst du lernen“ `PLAYERS[].tip`, „Auch ähnlich“ = zweitnächster, darunter
  die 4 Stil-Dimensionen). Erklärtexte stark gekürzt.
  Reiterwechsel springt nicht: Scrollposition bleibt (höchstens bis zur Reiterleiste), Inhalt `.instab` hat Mindesthöhe
  (Bildschirmhöhe), damit kürzere Reiter die Seite nicht schrumpfen lassen; Tipp auf eine Aussage in „Das Wichtigste“ scrollt zur Reiterleiste.
  Noch offen: Zeitmanagement vs. Komplexität, Elo-Einfluss/Rangliste.
- **Erfolge** (seit 16.12.2026, Idee des Nutzers, `app/11c-achievements.js`; Nutzer schaut noch, was optimiert wird): 37 Trophäen in vier Stufen
  (`ACH`, `ACH_TIERS`): Bronze 15 (leicht), Silber 14 (mittel), Gold 7 (Grind) ≈ 40/40/20 % + Platin „Vollendet“ (alle anderen, `meta`,
  Wunsch 16.12.2026; auf der Startkarte erst sichtbar, wenn erreicht). Alles wird aus vorhandenen Daten berechnet
  (`achData`: Archiv-Datensätze mit `st`/`pf` je Partie über `achGame` – Patzer/Fehler/Brillant/Großartig/Theorie-Länge/Ergebnis/Matt/
  tiefster Stand/Genauigkeit/Wertung; `sa_train` gelöste Aufgaben, `sa_drills`/`sa_crit` Runden; Trainingsserie = längste Folge von Tagen mit
  gelöster Aufgabe oder Übungsrunde) → auch rückwirkend. Schwere Ziele messen den eigenen Fortschritt (Genauigkeit letzte 50 vs. erste 50,
  Patzer letzte 20 vs. erste 20, Wertung gegenüber der ersten analysierten Partie je Plattform + Bedenkzeit), nicht feste Zahlen.
  Freischaltzeit in `sa_ach` (in der Sicherung enthalten); neue Erfolge einmal als Einblendung oben (`achToast`); beim ersten Auswerten und
  2 Minuten danach still (`_init`), ausgewertet erst nach `Store.init` (`archiveReady`). Startkarte `#achCard` zwischen Training und
  Schachuhr (Stil wie Uhr-Karte: Pokal, „7 von 37 · 0 Gold · 2 Silber · 5 Bronze“; Zeile „Als Nächstes“ auf Wunsch 16.12.2026 entfernt),
  Tipp → Fenster `#mAch` (`openAch`): je Stufe Liste mit Pokal (grau wenn offen), Beschreibung, Fortschrittsbalken bzw. „Erreicht am …“.
  Pokal-Symbol eigenes SVG (`achIcon`).
- **Automatische Hintergrundanalyse** (seit 15.12.2026, Wunsch des Nutzers, `app/09b-bganalysis.js`): die neuesten nicht analysierten
  Partien der Konten (`accGames`, höchstens `BG_MAX` = 20 neueste; „analysiert“ = Datensatz mit `st` oder `ev`, auch gelöschte `hid`
  zählen als erledigt) werden nacheinander mit der normalen Analyse-Stärke auf einer **eigenen** Stockfish-Instanz (`Bg.eng`, 1 Kern)
  analysiert. Läuft nur, solange der Startbildschirm offen und die App im Vordergrund ist und keine normale Analyse läuft
  (`bgActive`); sonst pausiert sie nach der aktuellen Stellung (`bgWait`) – Nutzeraktionen haben immer Vorrang. Jede fertige Partie
  wird sofort gespeichert (`saveRecord` mit Datum = Spielzeit der Partie), unfertige nie; wurde die Partie inzwischen im Vordergrund
  analysiert → übersprungen. Anzeige: Zeile „Neue Partien werden analysiert · 2 von 5“ (`#bgAna`) über der Liste, in der Liste
  „wird analysiert … 40 %“. Start (`bgKick`) nach dem Laden der Kontopartien, beim Zurück zum Startbildschirm, beim Einschalten.
  Einstellung `S.autoAna` (Standard an) unter Einstellungen → Analyse. iOS hält die App im Hintergrund an → geht beim nächsten Öffnen weiter.
  `saveGame` ist jetzt eine Hülle um `saveRecord(g, pos, ev, cl, depth, date)`.
- Import: Liste der letzten Partien (chess.com-Monatsarchive rückwärts, Lichess mit `until`), „Ältere Partien laden“,
  bereits analysierte Partien markiert (Abgleich über PGN-Header).
- Startbildschirm (`#viewHome`): beim Öffnen der App kein Brett, sondern „Zuletzt gespielt“ mit Plattform (chess.com/Lichess),
  Ergebnis, Gegner und „vor X Std.“; Tipp → Analyse (`#viewBoard`), „‹ Start“ führt zurück. Darunter: PGN einfügen,
  gespeicherte Analysen, Analysebrett. Konten (Benutzernamen): beim ersten Start auf dem Startbildschirm, danach in den Einstellungen.
- Startbildschirm-Extras: Wertungs-Kacheln (chess.com `/stats`, Lichess `/api/user`; feste Reihenfolge seit 17.12.2026: erst chess.com, dann Lichess, je nur Bullet → Blitz → Schnell (Täglich/Klassisch/Fernschach bewusst nicht, Wunsch 17.12.2026), vorher je nach Antwortzeit; Veränderung unter der Wertung = letzte 10 Partien dieser Plattform + Bedenkzeit: aktuelle Wertung minus Wertung **vor** der 10.-letzten Partie (`tileChange`, seit 21.12.2026 – vorher hinkte sie eine Partie hinterher, weil PGNs die Wertung vor der Partie enthalten); ohne Partien Lichess-`prog`; Tipp → Verlaufsdiagramm mit Insights, Zeiträume 1 Tag/1 Woche/1 Monat/3 Monate/1 Jahr,
  Daten 12 Monate: chess.com-Monatsarchive, abgeschlossene Monate kompakt in `localStorage` `sa_cch_*` gecacht, nicht in Sicherung;
  Lichess `/api/games/user?perfType=…`), Bilanz (heute / letzte 10 / Serie), Filter nach Zeitkontrolle und Plattform,
  Liste zeigt 10 Partien + „Mehr anzeigen“, Karten „Dein Spiel“, „Aus Fehlern lernen“. Seit 09.12.2026 aufgeräumt: Karten „Deine Genauigkeit“
  und „Deine Eröffnungen“ entfernt (stecken in „Dein Spiel“ → Verlauf/Eröffnungen); Konten werden in den Einstellungen ganz oben
  bearbeitet („Deine Konten“, `#setCc`/`#setLi`/`#setAccSave`), die Konto-Karte auf dem Startbildschirm erscheint nur ohne Konto.
- Gespeicherte Analysen enthalten `st` (Genauigkeit, eigene Farbe, Trainingsaufgaben = eigene Fehler/Patzer/Verpasst mit bestem Zug);
  ältere Einträge werden im Hintergrund nachberechnet (`enrichStored`). Trainer: Brett im Modus `game.trainer` (`body.training`),
  Fortschritt in `sa_train`.
- **Bewertungsmodell an chess.com kalibriert** (`analysis.js`, Objekt `EP`): Erwartete Punkte = Logistik in Centipawns mit
  wertungsabhängiger Steilheit k(R) = 0.003·(R+1300)/2000 (R aus WhiteElo/BlackElo, sonst 1000); Grenzen Exzellent/Gut/
  Ungenauigkeit/Fehler = 0.02/0.05/0.08/0.30 verlorene erwartete Punkte; Bester Zug = Top-Zug der Engine mit Verlust ≤ 0.02;
  Verpasst = Gegner verlor zuvor ≥ 0.10 und dieser Zug gibt ≥ 0.05 zurück; Theorie läuft bis Halbzug 10 weiter, solange
  Verlust ≤ 0.03; Zug-Genauigkeit max(−100, 100 − 16·(100·Verlust)^0.7), Theoriezüge = 100 (seit 17.11.2026), Partie-Genauigkeit = Mittelwert; Spielstärke
  = −364 + 0.2·Genauigkeit² (gerundet auf 50). Gefittet am 14.11.2026 auf 10 Partien des Nutzers (~700 Elo) gegen
  chess.com-Screenshots: Genauigkeit RMSE 14,6 → 5,6; Zugbewertungen ca. 25 % weniger Abweichung (Kreuzvalidierung bestätigt).
  Kalibrierdaten (PGNs, Screenshots) liegen bewusst **nicht** im Repo (fremde Spielernamen). Für eine Nachkalibrierung:
  Export (s. u.) + neue Screenshots vom Nutzer anfordern. Großartig/Brillant (01.12.2026, nach chess.com-Hilfeartikel + Ideen aus dem
  quelloffenen WintrChess-Reporter, nur nachgebaut, kein Code übernommen): Großartig = Top-Zug, Abstand zum zweitbesten Zug ≥ 0.08 EP, nach dem
  Zug ≥ 0.30, **nicht** bei Schach (Ausweichen), Zurückschlagen, schon vorhandenem Matt oder sofortigem Matt. Brillant = altes Opfer-Kriterium
  (`isSacrifice`) ODER neue ungedeckte Figur (`unsafePieces` nach dem Zug > vorher; bester/fast bester Zug ≤ 0.02, nicht im Schach, keine
  Umwandlung, danach ≥ 0 cp, zweitbester Zug < +7). Kalibrierpartien: Abweichung Großartig je Seite 11 → 9, Brillant 3 → 2.
  Für genauere Anpassung: chess.com-Zugnummern der !/!!-Züge vom Nutzer erfragen (Anzahl allein ist zu wenig). Nachkalibrierung 01.12.2026 abends mit 10 Lichess-Partien
  (~1200 Lichess-Elo, PGN bei chess.com eingefügt; Daten `/home/claude/calib/dec`, Auswertung `dec/feat.js`, `dec/cmp.js`): Lichess-Wertung
  wird um `EP.liOffset` = 400 gesenkt (Lichess-Zahlen liegen höher als chess.com; Genauigkeit RMSE dieser Partien 6,98 → 5,82, Bias −4,9 → −2,4),
  `greatGap` 0.08 → 0.10 (Großartig neue Partien 19 → 14 bei chess.com 10), `missOpp` 0.10 → 0.12. Getestet, nicht übernommen: `bestRaw` 0.03,
  Matt-Regel (`mateBl`/`mateMi`, aus), andere Grenzen/Steilheit. Bekannt: wir zählen weniger Patzer (23 vs. 44) und mehr „Gut“ als chess.com.
  Gespeicherte Statistiken tragen `st.v = 10` (v10 = Text „warum schwach“ für Aufgaben 13.12.2026, v9 = längere Lösungen für Kombinationen 09.12.2026, v8 = Nachkalibrierung 01.12.2026, v7 = neue Großartig/Brillant-Regeln) (v3 gefilterte, v4 mehrzügige, v5 Aufgaben mit Vorzug `pre` und `bestCp`, v6 Theoriezüge = 100).
  Nachkalibrierung 17.11.2026 mit 3 Lichess-Partien (PGN bei chess.com eingefügt): Genauigkeit RMSE chess.com-Partien
  5,6 → 5,1, Lichess-Partien 11,1 → 8,4. Arbeitsdaten/Notizen außerhalb des Repos (`/home/claude/calib`, `li/NOTES.md`).
- „Gespeicherte Analysen“: einzelne löschen (✕) oder „Alle Analysen löschen“ (`#bDelAll`, rot, mit Rückfrage) – entfernt nur Engine-Daten, s. Archiv oben. Knöpfe unten mit gleichem Abstand wie die Liste (8–10 px), Fenster unten mit Safe Area (23.12.2026).
- **Kalibrierdaten dauerhaft im privaten Repo `mo73-0/zugzwang-kalibrierung`** (seit 26.12.2026, Wunsch des Nutzers – für einen späteren Engine-Wechsel ohne
  neue Screenshots): je Lieferung Ordner mit `export.json` (Export aus der App), `truth.json` (chess.com-Werte), `screenshots/` (ab dec26), dazu `tools/` (model.js, fitall.js,
  engine-vergleich). **Jede neue Lieferung dort ablegen und pushen** (Repo per `add_repo` anhängen, nach `/home/claude/zugzwang-kalibrierung` klonen; `/home/claude/calib`
  ist nur Arbeitskopie und ging früher verloren – die Daten aus November/Anfang Dezember sind weg). Nie ins öffentliche App-Repo (fremde Spielernamen).
- **Offizielle chess.com-Genauigkeit im Export** (30.12.2026, Wunsch): die öffentliche API liefert `accuracies` für Partien mit durchgeführter Analyse; `calibLoad` (07-settings, beim Öffnen von „Gespeicherte Analysen“ vorgeladen,
  max. 6 Seiten bis zur ältesten analysierten Partie, 5 min gültig, Export wartet höchstens 2,5 s) legt sie als `ccAcc` {white, black} in `analysed` und `recent`. Am 31.12.2026 geprüft: stimmt bei 43 von 43 Partien. Nutzer schickt weiter Screenshots + Videos
  (Anzahlen und Zugbewertungen stehen nicht in der API). Offene Spur: PGN mit „Computer Analysis“ (chess.com im Web → Teilen → PGN) – Inhalt unbekannt, Nutzer soll eine schicken. Datensatz mit 100 Brillant-Zügen: chessigma.com/benchmarks/brilliant/data (ohne Lizenz → nie ins Repo).
- Kalibrierungs-Export ist dauerhaft drin (Wunsch des Nutzers, 17.11.2026): „Gespeicherte Analysen“ → unten
  „Kalibrierungsdaten exportieren“ (`#bCalib`) → `zugzwang-kalibrierung-DATUM.json` mit analysierten Partien inkl.
  Engine-Daten (`ev`, `st`, Analyse-Stärke) und den PGNs der zuletzt gespielten Partien. Der Nutzer schickt immer mal
  2–3 Partien + chess.com-Review-Screenshots (Genauigkeit, Anzahl je Bewertung). Daten sammeln (außerhalb des Repos),
  bei genügend neuen Partien `EP` in `analysis.js` neu fitten (Kreuzvalidierung, nur übernehmen wenn besser), danach
  `st.v` erhöhen, damit gespeicherte Statistiken neu berechnet werden.
  **Nachkalibrierung 23.12.2026** (5 neue chess.com-Partien, Blitz 3+2, ~700; Daten `/home/claude/calib/dec23` – `export.json`, `truth.json` = Werte aus den
  Screenshots, `cmp.js`/`fit.js`/`cv.js`, Nachbau der App-Bewertung `calib/tools/model.js`; die alten Kalibrierdaten aus November waren nicht mehr vorhanden):
  `accMin` −100 → −40 (sehr schwere Fehler zogen die Genauigkeit zu stark nach unten), `bookExt` 10 → 6 (wir zählten mehr Theoriezüge als chess.com);
  Genauigkeit RMSE 5,3 → 3,1, Leave-one-game-out 5,3 → 4,2. Getestet, nicht übernommen: Grenzen tE/tG/tI/tM, greatGap, missOpp, bestRaw, k,
  „gleich gute Züge zählen als Bester Zug“ (wurde schlechter). `st.v = 11`.
  **Spielstärke** (`estRating` in `08-review.js`): −364 + 0,2·Genauigkeit² − 8 + 334·Ergebnis (1/0,5/0) − 65·Patzer, gerundet auf 50, min. 100
  (23.12.2026 eingeführt: chess.com bewertet bei gleicher Genauigkeit Sieger deutlich höher; 24.12.2026 auf 15 Partien/30 Werten neu gefittet, Leave-one-out 211
  gegen 270 nur mit Genauigkeit – chess.com-Spielbewertung streut stark).
  **Nachkalibrierung 24.12.2026** (10 weitere Partien, Daten `/home/claude/calib/dec24`, gemeinsame Auswertung `calib/tools/fitall.js` über dec23+dec24):
  Parameter vom 23.12. auf den neuen Partien bestätigt (Genauigkeit RMSE dort 4,6 alt → 3,6, alle 15: 3,35); `tM` 0,30 → 0,22 (Patzer 15 → 32 bei chess.com 39,
  Fehler 86 → 69 bei 68), `bestRaw` 0,02 → 0,03. Noch bekannt: wir zählen mehr „Gut“ (128 vs. 83) und weniger „Am besten“ (280 vs. 310). `st.v = 12`.
  Tricky: chess.com 1× (G3 Weiß, FadhelHabib-Partie, Zugnummer unbekannt – vermutlich 23.Nc7 oder 16.c4, bei uns „Fehler“); unsere Regel bekam einen falschen
  Treffer (11…Bxg2, einfacher Bauerngewinn) → `EP.trickNoCap` (Schlagen zählt nur als Trick, wenn es ein Opfer ist). Niedrigere `trickGap` fanden den Zug erst
  bei 0,05 mit 6 Fehltreffern → nicht übernommen.
  Nutzer bestätigte 24.12.2026: **23.Nc7** ist der Tricky-Zug (Springer greift Te8 + a6 an; einzige gute Antwort 23…Re2! mit Mattdrohung auf g2,
  zweitbeste 23…Na5 nur 85 cp schlechter → Abstand für uns 0,06 EP; bei uns „Fehler“ mit Verlust 0,082). Untersucht (Skript `calib/dec24/tk.js`/`tk2.js`):
  lockere Regeln (Abstand ≥ 0,05, Verlust ≤ 0,10/0,12, „naheliegende Antwort = angegriffene Figur weicht aus“, „Gegenangriff“) trennen Nc7 nicht von
  4–6 Fehltreffern. Grund: chess.com misst wohl, wie viele **naheliegende** Züge verlieren – dafür reichen unsere 2 gespeicherten Engine-Zeilen nicht.
  Regel deshalb unverändert gelassen. **Vereinbart 24.12.2026:** normal weiterkalibrieren; der Nutzer schickt bei chess.com-Tricky-Zügen die Zugnummer mit.
  Sobald 3–5 Beispiele da sind: **gezielte Nachrechnung** einbauen – nur für Tricky-Kandidaten (Drohung/Opfer, Gut/Ungenau/knapp Fehler; meist 0–3 je Partie)
  nach der normalen Analyse eine kurze Zusatzsuche in der Stellung des Gegners mit MultiPV 4–5 → prüfen, ob die naheliegenden Antworten verlieren und nur
  ein versteckter Zug hält. Normale Analyse bleibt unverändert (Kalibrierung unberührt), kostet nur wenige Sekunden je Partie.
  **Prüfung 26.12.2026** (8 neue Partien, Blitz 3+2, ~690; `/home/claude/calib/dec26`, `fitall.js` jetzt über dec23+dec24+dec26, `SETS` per Umgebungsvariable):
  Genauigkeit dieser Partien RMSE 6,9 (Abweichungen in beide Richtungen, bis ±10 – eher Engine-Streuung), alle 23 Partien 4,9. Neue Genauigkeitsformel
  (accA 12, accP 0,8, k 0,0035) im Gitter 4,6, aber Leave-one-out 5,3 → **nicht übernommen**; Grenzen tE/tG/tI/tM/greatGap bringen nur 489 → 475 Zählabweichungen
  → **nicht übernommen**. Spielstärke-Formel neu gefittet (46 Werte): Leave-one-out ≈ gleich (232 vs. 233) → unverändert. Kein Tricky in den Partien.
  Vergleich Stockfish voll vs. Lite (25.12.2026, 15 Partien, gleiche Zeit 0,6 s, `/tmp/sfcmp`): Genauigkeit RMSE 3,4 vs. 3,7, Zählabweichungen 292 vs. 346;
  Lite/Voll stimmen bei 75 % der Züge überein (Lite auf zwei Geräten: 78 %); Voll = 99 MB, Start ~2,6 s statt 0,6 s → beim Nutzer vorerst Lite behalten.
  **Nachkalibrierung 27.12.2026** (5 neue Partien, Blitz 3+2, `dec27`; jetzt 28 Partien/56 Seiten, `st.v = 13`): neue Partien Genauigkeit RMSE 2,5 – Formel bestätigt.
  Übernommen: (1) **erzwungene Züge** (nur ein legaler Zug, `c.forced`) zählen wie bei chess.com weder in den Anzahlen noch in der Genauigkeit (erklärt die Zugsummen bei 56 von 56 Seiten;
  Bias 0,3 → 0,0); (2) Brillant: Figur, die ohnehin verloren war, ist kein Opfer; `unsafePieces` spielt den Schlagzug wirklich (König darf zurückschlagen) – falsche Brillant 4 → 2;
  (3) Spielstärke neu: −1300 + 26·Genauigkeit + 345·Ergebnis − 20·Patzer (Leave-one-out 212, vorher 232). Nicht übernommen: andere Genauigkeitsformel (k 0,0035, accA 8, accP 1: 4,5 → 3,7,
  Gewinn aber fast nur aus dec26, mit k 0,003 verschwindet er bei zurückgehaltener Lieferung: 4,57), Klassengrenzen/`greatGap` (Gegenprobe nicht besser). Kein Tricky dabei.
  Bekannt: weiter zu viel „Gut“ (211 vs. 144), zu wenig „Am besten“ (505 vs. 574) und Großartig (62 vs. 83).
  **Bei jeder weiteren Kalibrierung prüfen (Wunsch 28.12.2026, bis dahin Brillant-Regel nicht ändern):** Vermutung des Nutzers, dass Brillant nur gilt, wenn das Opfer die Stellung selbst
  verbessert und nicht erst durch die falsche Annahme des Gegners (Beispiel dec27 Partie 2, 15.Bxd5). Details + Gegenerklärungen in der README des Kalibrier-Repos.
  Dafür seit 28.12.2026 gebaute Testpartien (`labor/` im Kalibrier-Repo, 5 PGNs + 2b mit anderer Elo); Anzahlen sind da (Auswertung in der README dort), seit 28.12. auch jede einzelne Zugbewertung (`labels.json`). Runde 2 (Partien 6–15, `labor/2026-12-28-runde2/`) ausgewertet: Regel „Nettoopfer ≥ 2“ im Blindtest **durchgefallen** (2 von 17), auch keine andere Regel verlässlich besser → Brillant-Regel bleibt unverändert.
  
  **Neue Genauigkeitskurve (28.12.2026 eingebaut, `st.v = 14`; am 30.12.2026 wieder zurückgenommen, siehe unten):** eigene Kurve nur für die Genauigkeit (`accPts`/`moveAcc` in `analysis.js`: `accK` 0,0025, `accCap` ±600 cp, `accA` 12, `accP` 1) – Züge in ohnehin entschiedenen
  Stellungen zählen kaum noch. Zugbewertungen unverändert (weiter `k` 0,003). Je Seite gemessen (Wunsch des Nutzers: **jede einzelne Partie** soll nah an chess.com liegen, also immer auch mittlere Abweichung, Anteil ≤ 5 und Ausreißer angeben, nicht nur RMSE):
  echte Partien mittlere Abweichung 3,36 → 3,12, größte 13,8 → 10,9 (26 näher, 27 weiter weg, Bias +1,6); Testpartien 5,0 → 2,8, ≤ 5 Punkte 19 → 26 von 30, über 10 Punkte 5 → 0; hält bei zurückgehaltener Lieferung.
  Ausdrücklich auch auf Testpartien gefittet. **Spielstärke** rechnet weiter mit der alten Kurve (`c.accR`, `A.accuracy(list, 'accR')`), weil sie mit der neuen schlechter wurde (Leave-one-out 212 → 249). Tricky-Spur: ruhiger Zug mit Drohung ≥ 6 Bauern (4 Beispiele). Offizielle Tricky-/Brillant-Kriterien von chess.com stehen in der README dort. Testpartien nicht für die Spielstärke nutzen.
  **Nachkalibrierung 29.12.2026** (3 neue Partien mit Zugliste-Videos, Ordner `2026-12-29/` im Kalibrier-Repo, `labels.json` = Bewertung je Zug; jetzt 31 echte Partien, `st.v = 15`):
  Genauigkeit der neuen Partien mittlere Abweichung 3,3, alle 6 Seiten ≤ 5 → Kurve bestätigt. **Großartig neu:** `greatGap` 0,10 → 0,07, `greatMinWin` 0,30 → 0,42 (auf `eb`), gilt jetzt auch beim Ausweichen aus dem Schach
  und bei Mattzügen (chess.com: 24.Rxd8#, 28.Qc8+, 32.Rxf2); Zurückschlagen bleibt ausgeschlossen. Partien mit Zuglisten (18): Treffer 39 → 55 von 97, falsch 38 → 48; echte Partien Zählabweichung 37 → 29 (Summe 86 statt 64, chess.com 91),
  14 Partien näher, 7 weiter weg; Leave-one-game-out bestätigt (51/42 statt 39/38, 37 → 26). Schlagzüge ausschließen half nur bei den Testpartien, bei echten schadete es → nicht übernommen.
  Untersucht, nicht übernommen: Grenze „Ungenau“ (0,05/0,08 bleibt, tiefer wird klar schlechter – der Verdacht „chess.com ab 0,035“ ist damit erledigt); Verpasst nur, wenn man danach nicht klar verloren steht (sonst Patzer) –
  Richtung stimmt (Zählabweichung 177 → 169 in der Gegenprobe), aber Zugtreffer kaum besser (216 → 215) → bei der nächsten Lieferung erneut prüfen. Kein Brillant/Tricky dabei.
  **Nachkalibrierung 30.12.2026** (7 neue Partien mit Zuglisten, Ordner `2026-12-30/`; jetzt 38 echte Partien/76 Seiten, `st.v = 16`):
  **Genauigkeitskurve vom 28.12. zurückgenommen:** auf den 10 seither gespielten Partien (20 Seiten, nie zum Anpassen benutzt) klar schlechter als die alte (mittlere Abweichung 5,2 gegen 3,3, größte 16 gegen 13);
  sie war zu sehr auf die Testpartien angepasst. Jetzt wieder `100 − 16·(100·Verlust)^0,7`, min −40, auf dem Verlust der Zugbewertung (`accK`/`accCap`/`accR` entfernt). Echte Partien RMSE 4,63, Mittel 3,3, 58/76 ≤ 5; Testpartien wieder 6,4 statt 3,7.
  Gitter mit zurückgehaltener Lieferung: keine andere Einstellung besser (5,0). Selbst aus chess.coms eigenen Zugbewertungen lässt sich deren Genauigkeit nur auf ± 4 nachrechnen → Ende der Fahnenstange. **Regel daraus: Genauigkeit nur noch an echten Partien anpassen.**
  Bekannte Ausreißer: Partien 5 und 6 (Schwarz +9/+12, Weiß +5/+13 zu hoch).
  **Großartig** (Regel vom 29.12.) im Blindtest bestätigt: 12 Treffer/9 falsch gegen 7/7 mit der alten, Summe 22 gegen 20; neu `greatMax2nd` 700 (zweitbester Zug gewinnt auch leicht → nicht großartig): 12/6.
  **Verpasst** neu: `missMinWin` 0,30 (danach klar verloren → Fehler/Patzer), `missOpp` 0,12 → 0,10, und **Matt übersehen** (`missMate`): Matt in ≤ 3 ganz aus der Hand gegeben oder Matt in 1 nicht gespielt und dadurch verlängert (chess.com 7 von 7, kein Gegenbeispiel).
  Zugtreffer (alles außer Am besten/Exzellent/Gut/Theorie) der 7 Partien 57 → 68 von rund 141, Zählabweichung 191 → 169, alle Partien 841 → 809. Nicht übernommen: weiter verkürzte/verlängerte Matts des Verteidigers (28...Kf7 Fehler, 59...Kd4 Ungenau, zu wenige Beispiele).
  **Erstes echtes Brillant** (Partie 4, Gegner alfie772): 9...Nxd5 lässt den Springer e4 stehen; einziger guter Zug (−2,5, zweitbester −0,8), Annehmen 10.Bxe4 ist ein Patzer (−5,9). Widerspricht der Vermutung des Nutzers; bei uns „Großartig“. Kein Tricky.
  **Neue Brillant-Regel (30.12.2026 abends, `st.v = 17`, vom Nutzer freigegeben):** gefittet auf 100 echte chess.com-Partien mit je einem Brillant-Zug (Chessigma-Benchmark, vom Nutzer geladen; ohne Lizenz → nur im privaten Kalibrier-Repo `brillant/`, nie hier)
  + 38 eigene + 15 Testpartien, alle mit Stockfish Lite 0,6 s durchgerechnet. `isBrilliant` in `analysis.js` (`exchange` = Abtauschrechnung mit legalen Zügen, `enPrise` = Figuren, die der Gegner gewinnen könnte): Zug bietet netto ≥ 1 Bauerneinheit einer Figur an, Verlust ≤ 0,055,
  danach nicht schlechter als −0,6, noch ≥ 18 Figuren auf dem Brett, keine Umwandlung. Vier Fälle: Figur zieht neu in Gefahr → reicht; Figur war schon angegriffen und zieht → bester anderer Zug ≤ +7 und Materialbilanz nach der Engine-Zeile ≥ −2; Zug deckt andere Figur ab → ≤ +7, ≥ −1;
  angegriffene Figur bleibt stehen → strenger (Verlust ≤ 0,02, ≤ +10, Bilanz ≥ +1, kein König/kein Schach). Ergebnis: 77 von 100 Treffer (alte Regel 43) bei 32 zusätzlichen (alt 20; nicht sicher falsch, der Datensatz markiert nur einen Zug je Partie); eigene Partien 1 von 1 (alt 0) bei 2 falschen (alt 2);
  Testpartien 11 von 25 bei 26 falschen (alt 8/24). Ehrliche Schätzung aus der 5-fachen Gegenprobe: 67 von 100, 35 zusätzlich, eigene 4 falsche. **Widerlegt:** Vermutung „nur wenn Annehmen kein Fehler ist“ (bei rund 30 von 100 kostet Annehmen deutlich) und „nicht wenn schon klar gewonnen“ als feste Bedingung.
  `isSacrifice`/`unsafePieces` bleiben für Tricky und Spielstil. Brillant-Regel erst wieder ändern, wenn neue echte Beispiele dazukommen.
  **Nachkalibrierung 31.12.2026** (5 neue Partien mit Zuglisten, Ordner `2026-12-31/`; jetzt 43 echte Partien/86 Seiten, `st.v = 18`): Genauigkeit blind bestätigt (mittlere Abweichung 2,9, 8/10 ≤ 5, größte 6,7; alle 3,3, 66/86),
  Großartig 17 Treffer/5 falsch von 28. Klassengrenzen, Verpasst, Großartig und Genauigkeitskurve erneut im Gitter + Gegenprobe: nichts klar besser → unverändert. **Brillant blind 0 von 2 gefunden, 0 falsch.** 33.Rd5 (Partie 1) scheiterte nur an der Grenze ≥ 18 Figuren
  → neu `brilLate` 12: mit 12–17 Figuren gilt nur „Figur zieht neu in Gefahr“, wenn der beste andere Zug ≤ +7 ist und das Material in der Engine-Zeile zurückkommt (Bilanz ≥ 0). Datensatz 77 → 79 von 100 (32 zusätzliche unverändert), eigene 1 → 2 von 3 (2 falsche unverändert), Labor 11 → 12 (falsch 26 → 29).
  16...Qf6 (Partie 5: angegriffener Springer c4 bleibt stehen, Bilanz 0) weiter verpasst: Bilanz ≥ 0 statt ≥ +1 fände ihn, gäbe aber Labor +2 richtig/+8 falsch → nicht übernommen, bei neuen Beispielen erneut prüfen.
  `ccAcc` im Export mit echten Daten geprüft: 43 von 43 Partien gleich den Screenshots → Genauigkeit muss nicht mehr abgelesen werden (Anzahlen, Spielbewertung und Zugbewertungen schon).
- Übersicht (`#viewReview`) nach jeder Analyse bzw. beim Öffnen einer analysierten Partie: Spieler, Genauigkeit,
  Bewertungsverlauf, Anzahl je Bewertung (alle Kategorien immer sichtbar, Reihenfolge wie chess.com: Brillant … Patzer), geschätzte Spielstärke (eigene Heuristik; alle Zahlen, Symbole und die Zugliste im selben Raster: Spalte Weiß | Symbol | Schwarz)
  aus Genauigkeit, Ergebnis und Patzern, `estRating`), Zugliste; Knopf „Partieanalyse starten“ ist unten am Bildschirm fixiert (`.rvfoot`, position:fixed – sticky funktioniert wegen overflow-x auf body nicht). Im Brett führt „Übersicht“ zurück.
- Ergebnis-/Abschlusstext (Übersicht-Kopf, Startkarte im Brett) immer Deutsch über `resultText(h, letzteFen)`: übersetzt
  chess.com-`Termination` („X won by checkmate/on time/…“, „Game drawn by …“) und Lichess („Normal“ → aus Endstellung
  Matt/Patt/sonst Aufgabe, „Time forfeit“ → auf Zeit).
- App-Name „Zugzwang“ (Titel, Manifest, Homescreen). Der Name steht oben nur auf dem Startbildschirm, in Übersicht/Brett nicht.
  Sicherungsdateien behalten intern `app: 'schach-analyse'` (Kompatibilität mit alten Sicherungen).
- App-Icon (`icon-512.png`, `icon-192.png`, `apple-touch-icon.png` 180 px): weißer cburnett-König (Kreuz weiß) auf schwarzem Hintergrund,
  unten rechts eigene türkise „!!“-Plakette (Brillant), die den König überlappt. Erzeugt aus einer SVG mit `rsvg-convert`; die SVG liegt nicht im Repo.
- **Menü „Analysebrett“** (27.12.2026, Wunsch nach chess.com-Vorbild; seit 28.12.2026 große Startkarte über „Erfolge“ statt Knopf unten, „PGN einfügen“ unten entfernt – steckt im Menü –, unten nur noch „Gespeicherte Analysen“ über die ganze Breite): Startkarte „Analysebrett“ (`#bHomeFree`) öffnet `#mAnaMenu` mit Neue Analyse (`freeBoard()`, leeres
  Analysebrett wie früher) · Stellung aufbauen · PGN oder FEN einfügen („Stellung aus Bild“ am 27.12.2026 entfernt – steckt jetzt in den Optionen des Stellungsaufbaus); Startbildschirm sonst unverändert (kein eigener Knopf für den Stellungsaufbau).
- **Stellung aufbauen** (27.12.2026, Wunsch des Nutzers nach chess.com-Vorbild, `app/12b-setup.js`, Ansicht `#viewSetup`, Startbildschirm-Knopf Menü „Analysebrett“ `#mAnaMenu`):
  Brett (`drillBoard`) + Figurenleiste 2×7 (weiße/schwarze Figuren, rechts je Reihe Knopf „Weiß/Schwarz am Zug“ `.stturn` (Hand greift Bauern: Bilder `turn-w.png`/`turn-b.png` 192 px, vom Nutzer mit Gemini **ohne Vorlage** erzeugt, Hintergrund entfernt, in `CORE` von `sw.js` und THIRD_PARTY.md – ein erster Gemini-Nachbau der chess.com-Grafik wurde bewusst nicht verwendet; Bilder immer in Originalfarben, nur der grüne Rahmen zeigt die Seite am Zug – Wunsch 27.12.2026) – 27.12.2026 statt „Verschieben“/„Löschen“, Wunsch des Nutzers) + Leiste Optionen · Drehen · Gegen Bot · Fertig (Knopf „Bild“ 27.12.2026 entfernt).
  Startet immer mit **leerem Brett** (Wunsch 31.12.2026; Grundstellung über Optionen → Brett zurücksetzen); „Neue Analyse“ startet immer mit der Grundstellung.
  Figuren aus der Leiste aufs Brett ziehen (kein Antipp-/Pinselmodus, Leistenfiguren ohne Rahmen – Wunsch 27.12.2026); Brettfiguren ziehen = verschieben, außerhalb
  ablegen = löschen (`setupDragStart`, `.dragpc`/`.dragsq`). Optionen (seit 27.12.2026 wie bei chess.com ein Auswahlfenster von unten, `openSetupOpt`, `.avmenu`/`.stsheet`): Brett zurücksetzen (Grundstellung) ·
  Brett aufräumen (leer) · PGN oder FEN importieren (`openSetupFen`, Fenster `#mSetupOpt`: FEN → aufs Aufbau-Brett, PGN → wie „PGN einfügen“ analysiert) · Bild importieren (`openRecognize`) · Abbrechen. Menüpunkt „PGN oder FEN einfügen“ im Analysebrett-Menü bleibt (Wunsch 27.12.2026).
  Rochade-/En-passant-Wahl entfernt: Rochaderechte automatisch, wenn König/Turm auf den Grundfeldern stehen (`setupCastleOk`), außer eine geladene FEN sagt anderes; En passant nur aus FEN. Prüfung erst bei „Fertig“
  (`setupError` → Fenster `#mSetupErr` „Ungültige Stellung“: genau ein König je Seite, keine Bauern auf Reihe 1/8, ≤ 8 Bauern/≤ 16 Figuren, Seite nicht am Zug
  nicht im Schach) → `freeBoard(fen)` im Analysebrett. Bildschirm gesperrt (`body.setupfit` in `syncScrollLock`), `fitSetup` passt das Brett an; Querformat: Leiste rechts.
  Hochformat-Proportionen wie chess.com (Wunsch 27.12.2026, gemessen an 393×852): Leiste unten fest am Bildschirmrand (Symbolmitte 785 px, Safe Area − 5 px), Brett tief (unten bei 618 px),
  freier Platz wird 67 % über dem Brett / 21,5 % Brett–Figuren / 11 % Figuren–Leiste verteilt; Figurenreihen 48 px hoch. Bei wenig Platz schrumpfen erst die Abstände, dann das Brett.
- **Bewertungen auf dem Analysebrett** (31.12.2026, Wunsch): auch freie Züge (`game.free`) bekommen Symbol, Feedback-Karte und Symbole in der Zugliste. `classifyFree` (03-board) bewertet Zug für Zug
  im Hintergrund (`evalFen`), Ergebnis am Zug selbst: `m.raw`, `m.cls` (mit Theoriezügen), `m.e0`/`m.ev`. Zugriff überall über `moveCls(i)`/`posEval(i)` statt `cls`/`evals`. Nicht bei Übungen (`game.play`/`trainer`).
- **Brett-Ansicht ohne Scrollen** (31.12.2026, Wunsch; gilt für analysierte Partien und das freie Analysebrett): `body.boardfit`, `boardFitOn`/`syncBoardFit`/`fitBoard` in `03-board.js`.
  Reihenfolge: Spieler, Brett, Feedback-Karte (feste Höhe 92 px, Text auf 2 Zeilen gekürzt, Tipp zeigt alles `#fbCard.open`), Engine-Linien (nur so viele wie passen, `boardLinesN`), Zugleiste `#mvStrip` (gemeinsam mit dem Bot-Bildschirm
  über `moveStripHtml`; bei Varianten steht dort `#varbar`), Steuerleiste (freies Brett: zusätzlich Bot-Symbol `#bBot`, ersetzt die Karte `#botCard`). Brettgröße hängt nur vom Bildschirm ab. Bewertungsverlauf und Partie-Review-Tabelle auf dem Handy nur noch in der
  Übersicht; am PC bleiben Verlauf und Zugliste rechts (Zugliste scrollt in sich). „Ursache“ steht jetzt vor dem Erklärtext. Nach gelöster Aufgabe/beim Ausspielen gilt weiter der Trainingsbildschirm.
- **Lizenzhinweise** (`.foot`, Namensnennung – Pflicht, nie entfernen) stehen seit 31.12.2026 nur noch ganz unten in den Einstellungen statt unter dem Brett.
- **Gegen Bot spielen** (31.12.2026, Wunsch, `app/12a-bot.js`): Start im Stellungsaufbau (Leiste „Gegen Bot“) oder auf dem Analysebrett (`#bBot` in der Steuerleiste, ab der angezeigten Stellung,
  vorherige Züge bleiben). Fenster `#mBot`: 8 Stufen (`BOTS`, `S.botLevel`) + eigene Farbe. Zustand `game.bot`, `botOn()` = läuft. 
  **Eigener fester Bildschirm** (Umbau 31.12.2026, Wunsch: aufgeräumt nach Aufbau der chess.com-App, nicht scrollbar, ohne großes Engine-Logo): `body.botfit` (in `syncScrollLock`), `#botPlay` unter dem Brett statt Steuerleiste/Karten:
  Infobereich (`renderBotInfo`: je eine Zeile „deine“/„Bot“-Bewertung, Engine-Linien) · Zugleiste ‹ Züge › (`.bpstrip`) · Leiste Optionen/Aufgeben/Hinweis/Rückgängig (`.bpbar`, eigene Symbole). `fitBot` verteilt den Platz: Brett möglichst groß,
  Engine-Linien nur so viele wie passen (`botLinesN`), Brett bleibt am Partieende stehen. „Hinweis“ = Pfeil für die aktuelle Stellung (`bot.hint`). Optionen (`#mBotOpt`, `BOT_SHOW`/`S.botShow`, nur für Bot-Partien, Startwert = Einstellungen):
  Bewertungsleiste, Deine Züge bewerten, Züge des Bots bewerten (getrennt, Wunsch), Pfeil, Engine-Linien. Der eigene letzte Zug behält sein Symbol nach der Bot-Antwort (`botOwnBadge`).
  `botOn()` = Partie läuft, `botView()` = Bildschirm aktiv (auch Ergebnis). Ende: Ergebnis + „Nochmal“ / „Analysieren“ (`bot.closed` → normales Analysebrett). Live-Engine nur, wenn der Nutzer am Zug ist
  (der Bot rechnet auf derselben Engine). Wird nicht gespeichert, zählt nicht für Statistiken; Verlassen beendet die Partie.
  Stärke: Stockfish `UCI_Elo` geht nur bis ~1320 herunter, daher eigene Wahl (`botPick`): flache Suche über (fast) alle Züge + Zufallsrauschen, in `slip` der Züge stark vergrößert. Stufe 3 an den Kalibrierpartien geeicht
  (Verlust je Zug Mensch ~690: 0,041; Patzer 5 %, Bot Eigenspiel 0,035–0,04, Patzer 2–3 %), die übrigen über Partien der Stufen gegeneinander. Elo-Zahlen sind grobe Schätzungen; Rückmeldung des Nutzers abwarten.
- **Stellung aus Bild erkennen** (27.12.2026, `app/12c-recognize.js`, Knopf „Bild“ im Stellungsaufbau): Bild wählen (Fotomediathek/Kamera) → automatische
  Brettsuche `recDetect` (Sattelpunkte des Schachbrettmusters → Gitter per Homographie → bestes 8×8-Fenster nach Musterwert; danach Neuanpassung nur mit den
  inneren Ecken des Bretts, damit karierte Hintergründe nicht stören) → Ansicht `#recView` (Ausschnitt um das Brett, 4 Ecken verschiebbar mit Lupe; ohne Fund
  Hinweis) → „Erkennen“: je Feld 32×32-Graustufenausschnitt (Feld + 12 % Rand, oben 18 % mehr; Bild so skaliert, dass das Brett ~640 px breit ist, 96er Abtastung
  → 3×3-Mittel) → zwei eigene kleine CNNs als Ensemble (`recClassify`, je 3×Conv 3×3 24/48/64 + Pool, FC 128, 13 Klassen; Log-Wahrscheinlichkeiten addiert) mit Gewichten
  `recog.bin` (beide Netze hintereinander, int8, 344 KB, lädt erst bei Bedarf, in `CORE` von `sw.js`; Netz 1 = 2D-Sets + Schriften, Netz 2 zusätzlich 3D-Staunton) → Korrekturen (keine Bauern auf Reihe 1/8, je ein König, Brett von Schwarz gesehen → drehen) → Stellungsaufbau zum Prüfen.
  Training außerhalb des Repos (`/tmp/rec`: `gen.py` synthetische Bilder mit starker Verzerrung – Farben, Ränder/Brettränder, Markierungen, Pfeile, Perspektive,
  Unschärfe, Moiré, JPEG; `train.py` JAX; `export.py`) **nur mit frei lizenzierten Figuren/Schriften** (siehe THIRD_PARTY.md); nicht freie Sets (merida, papercut …)
  nur lokal als Testbilder. Stand 27.12.2026: unbekannte 2D-Stile (merida/papercut, Screenshot und schräges Foto) 61–64 von 64 Feldern richtig, TV-Foto des Nutzers
  ≈ 57–60 von 64 (Läufer/Bauer verwechselt) – ein erstes Netz mit nicht freien Sets war dort besser (61–62), wurde aber wegen der Lizenzen verworfen. Test: `ZZT.rec()`/`ZZT.setup()` (Testhaken), TV-Foto des Nutzers (`/mnt/user-data/uploads/c0d522d1-image.jpg`).
- Eigene Varianten-Züge bekommen ebenfalls eine Bewertung (`classifyVariation`): Stellung vor/nach dem Zug wird mit dem
  Zeitbudget der Partieanalyse (MultiPV 2) auf einer Helfer-Engine bewertet (Cache `varEv`), dann `A.classify` wie bei
  Partiezügen. Anzeige: Symbol auf dem Brett, Feedback-Karte („Eigener Zug (Variante)“ / „Bester Zug war …“), Symbole in der Variantenleiste.
- Abstand oben in der Homescreen-App: iOS (26, Liquid Glass) legt unter die Statusleiste einen Unschärfe-Effekt der Web-Ansicht
  (Scroll-Edge-Effekt), der sich per CSS/Meta nicht abschalten lässt – Text darf nicht zu nah an den oberen Rand. Seit 14.11.2026
  Safe Area + 26 px (`--topgap`). Am 09.12.2026 getestet: 10, 18 und 20 px waren auf dem iPhone des Nutzers sichtbar unschärfer →
  zurück auf 26 px (Nutzerwunsch). Nicht weiter verringern. Die Aufgabenkarte im Training passt sich automatisch an (`fitTrainCard`).
- **Grundregel alle Bildschirmgrößen (Wunsch 14.12.2026):** Die App muss auf jedem Handy sauber aussehen (SE bis Pro Max,
  Android, Falt-Handy, iPad hochkant), auf dem Gerät des Nutzers (≈ 393×775 nutzbar) aber exakt wie bisher. Feste Bildschirme
  nach dem gemeinsamen Prinzip bauen: Karte so hoch wie ihr Inhalt braucht, **das Brett nimmt den Rest** (nie die Seite verschieben/
  abschneiden). Training: `fitTrainCard` verkleinert das Brett (`#boardwrap` `maxWidth`, zentriert) nur, wenn die Karte sonst nicht
  passt – einmal je Aufgabe und Bildschirmgröße gemessen (`trainFitKey`), Brett bleibt beim Lösen gleich; unter 386 px Breite kleinere
  Aufgabenknöpfe (eine Zeile). Quiz: `fitView`/`LOCK_RESERVE`. Gesperrte Seite immer über `scrollToLocked` positionieren (Fenster-Sperre
  kann noch aktiv sein – vorher öffneten Übungen aus „Alle Übungen“ nach oben verschoben). **Nach jeder Layout-Änderung
  `src/test_layout.py` laufen lassen.**
- **Querformat auf dem Handy** (seit 15.12.2026, Wunsch: nicht nötig, aber soll sauber aussehen; Sperren geht bei Web-Apps auf iOS
  nicht zuverlässig): `body.land` = `(orientation: landscape) and (max-height: 520px)` (`LAND_MQ`/`syncLand` in `13-main.js`). Brett-Ansicht:
  `.main` wird `display:contents`, Brett links über die volle Höhe (sticky, Breite min(100dvh − 62 px, 56vw, 100vw − 380 px)), rechts
  Spieler, Steuerleiste, Variantenleiste und alle Karten (Seite scrollt rechts, Brett bleibt stehen). Training: Karte rechts, `fitTrainCard`
  verkleinert im Querformat das Brett nicht; kompaktere Knöpfe. Quiz/Kritische Momente: Karte als Raster, Brett links (`fitView` mit
  `land`), Text/Knöpfe rechts. Startbildschirm/Übersicht/„Dein Spiel“: mittige Spalte 640 px (auch Kopfzeile). Schachuhr: Hälften
  nebeneinander, nicht gedreht, Knöpfe als schmale Spalte in der Mitte. Oben nur 6 px Abstand (im Querformat keine Statusleiste).
  Hochformat bleibt unverändert. Layout-Test enthält 3 Querformat-Größen.
  **Querformat-Extras** (16.12.2026, Idee des Nutzers „wie Taschenrechner“, nur im Querformat sichtbar; weitere Ideen bringt der Nutzer evtl. später):
  (1) ~~Analyse auf einen Blick~~ (dreispaltig) am 16.12.2026 vom Nutzer verworfen („zu überladen“) und komplett zurückgebaut – Analyse im
  Querformat bleibt einspaltig rechts neben dem Brett. (2) Live-Statistik in Quiz-Übungen und Kritischen Momenten
  (`liveStatsHtml`: ✓/✗ je Stellung der Runde `drill.res`/`crit.res`, Serie, letzte Runde aus `sa_drills`). (3) Training mit Partie-Kontext
  (`#trainCtx`/`renderTrainCtx`, ersetzt im Querformat die Spielerzeilen): letzte 8 Halbzüge bis zur Aufgabe + Bewertungsverlauf der ganzen
  Partie aus `pf.e` mit Marke an der Aufgabe. (4) Startbildschirm zweispaltig (`.homemain` = Wertungen/Zuletzt gespielt, `.homeside` =
  Dein Spiel/Training/Uhr/Knöpfe); beide Spalten schließen unten gleich ab (Wunsch 16.12.2026): `balanceHome` zeigt nur so viele Partien,
  wie neben die rechte Spalte passen (`landFit`, gemessen mit `.measuring`), linke Spalte gestreckt, „Mehr anzeigen“ unten bündig;
  nach „Mehr anzeigen“ normale Liste (`listExpanded`). Beim Drehen rendert `syncLand` Übung/Kritische Momente/Aufgabe neu.
- **PC-Layout** (seit 16.12.2026, Wunsch des Nutzers): `body.desk` = `(min-width: 1000px) and (min-height: 560px)` (`DESK_MQ` in `13-main.js`,
  Handys hoch/quer passen nie). Am PC bekommt `body` **zusätzlich `land`** – alle Querformat-Regeln gelten (Brett links, Rest rechts,
  Startbildschirm zweispaltig, Quiz als Raster, Training-Kontext, Uhrhälften nebeneinander), `body.desk`-Regeln passen Größen an:
  `.app` max. 1600 px, Brett min(100dvh − 70 px, min(100vw, 1600 px) − 470 px), rechte Spalte min. 380 px; Startbildschirm max. 1120 px,
  Übersicht/„Dein Spiel“ max. 820 px; Uhr-Einstellung/Profile mittig max. 640 px; Uhr-Knöpfe 140×44. Geprüft 1000×700 … 2560×1440.
  Hinweis: Daten liegen je Browser getrennt (Übertragen per Sicherung).
- **Konto & Abgleich zwischen Geräten** (seit 16.12.2026, Wunsch des Nutzers, `app/07b-sync.js`): Google Firebase (kostenloser Spark-Plan,
  ohne Zahlungsdaten → bei Überschreitung pausiert nur der Dienst, keine Kosten), Projekt `zugzwang-22abd` des Nutzers (Firestore-Standort EU).
  SDK 13.2.0 (Apache 2.0) wird **nur bei Anmeldung** per `import()` von `www.gstatic.com/firebasejs/` geladen, nicht im Repo (THIRD_PARTY.md).
  Konfiguration `FB_CFG` ist öffentlich; Schutz über Firestore-Regeln: `match /users/{uid}/{document=**} { allow read, write: if request.auth != null && request.auth.uid == uid; }`.
  **Einstellungen ganz oben „Konto“** (Umbau 16.12.2026, Wunsch: klassisch): nicht angemeldet = Zeile „Anmelden ›“ (`#syncOpen`) → öffnet
  das Anmeldefenster (`openLogin`, dort dann „Abbrechen“ statt „Ohne Konto weiter“; nach Anmelden/Abbrechen zurück in die Einstellungen,
  `Sync.fromSettings`); alle Zeilen im Stil der übrigen Einstellungen (`.set`/`.setbtn`, Trennlinien); angemeldet = Profilzeile wie in den iPhone-Einstellungen (17.12.2026, `.setprof` `#syncAcc`: Profilbild 46 px – eigenes Bild `sa_avatar` oder Anfangsbuchstabe im grünen Kreis (`avatarHtml`) –, Name fett (ohne Abgleich-Zeile, Wunsch 17.12.2026 – die steht nur unter „Jetzt abgleichen“), ›; öffnet Fenster „Kontoeinstellungen“ `#mAccount`/`#accBox`, liegt über den Einstellungen,
  Schließen schließt nur dieses Fenster – `closeAccount`, Capture-Listener) + Zeile „Abmelden“ (rote Schrift). Kontoeinstellungen (Wunsch 16.12.2026): oben großes Profilbild mit kleinem grünem Stift unten rechts wie bei WhatsApp (Wunsch 18.12.2026, `#avEdit` `.accpen`) + Name; Tipp → kleines Auswahlfenster von unten (`openAvMenu`, `.avmenu`/`.avsheet` im Stil der übrigen Fenster): „Profilbild wählen/ändern“ · „Profilbild entfernen“ (rot) · „Abbrechen“ (`loadAvatar` → Zuschneide-Fenster `openCrop`/`#cropView` wie bei iPhone-Kontakten: Bild groß, runder Rahmen, mit einem Finger verschieben, mit zwei Fingern bzw. Mausrad zoomen (max. 6×, Kreis bleibt immer gefüllt), „Abbrechen“ / „Fertig“ oben; der Kreisausschnitt wird als 256 px JPEG in `sa_avatar` gespeichert, in `SYNC_KEYS` und Sicherung; Entfernen = leerer String, damit es mit abgeglichen wird), (Knopf „Jetzt abgleichen“ am 18.12.2026 auf Wunsch entfernt – Abgleich läuft automatisch), „Passwort ändern“ (aktuelles + neues, `reauth` + `updatePassword`), „Konto löschen“. **Aufbau seit 18.12.2026** mit Abschnitten wie die Einstellungen: Profil („Benutzername ändern“ – Modus `name`, `Sync.rename`: Name frei in `logins`+`names`, `displayName` neu, alter `logins`-Eintrag weg, Karte neu veröffentlicht; Anmeldeadresse bleibt, deshalb speichert `logins/{name}` verschlüsselt **alle** Anmeldeadressen `a\np` (Konto-Adresse + ausstehende E-Mail), Anmeldung per Name probiert sie der Reihe nach; `syncUserName`; Benutzernamen jetzt 2–20 Zeichen, damit alte Namen wie „Mo“ gültig sind · „Land“ `S.country` aus `COUNTRIES`, auf der Freundes-Profilkarte als Text unter dem Namen – keine Flaggen, wären Emojis) · Sicherheit (E-Mail, Passwort) · Konto („Mitglied seit“, „Partien im Konto“, Konto löschen). Seit 18.12.2026 abends **optisch wie die Einstellungen** (Wunsch): Zeilen `.set`/`.setbtn` mit Trennlinien, Wert grau rechts (`.setval`) + ›, Auswahlfelder wie `#setList` (`#accBox .set select`, Breite per `fitSetIn`); Formulare der Unterseiten (Name, E-Mail, Passwort, Löschen, Blockierte) unverändert. Profilkarte beim Vergleich: Kopf `align-items:start`, Landzeile in beiden Spalten (leer = `&nbsp;`), damit die Bilder auf gleicher Höhe bleiben. Privatsphäre-Schalter (Statistiken ausblenden, nicht auffindbar) vom Nutzer **abgelehnt**: jeder ist auffindbar, Statistiken immer sichtbar (Passwort, löscht `users/{uid}/games` + `kv`
  und das Firebase-Konto; Gerätedaten bleiben). Angezeigter Name = `displayName` (so geschrieben wie bei Anmeldung/Erstellung eingegeben, z. B. „Mo“;
  Firebase speichert E-Mails klein; `updateProfile` beim Anmelden, `syncName`).
  **Konto erstellen mit optionaler E-Mail** (Wunsch 18.12.2026): Anmeldefenster hat zwei Ansichten (`Sync.form` 'in'/'new', Titel `#loginTitle`):
  Anmelden = „Benutzername oder E-Mail“ + Passwort, grüner Knopf, Links „Neues Konto erstellen“ / „Passwort vergessen?“; Konto erstellen = Benutzername
  (Pflicht, 3–20 Zeichen a–z 0–9 . _ -, `SYNC_USER_RE`), Passwort (Pflicht), „E-Mail (optional)“ + Hinweis (ohne E-Mail kein Zurücksetzen, später in den
  Kontoeinstellungen hinzufügen). Jedes Konto startet auf `name@nutzer.zugzwang`; eine E-Mail wird per `verifyBeforeUpdateEmail` verknüpft (Bestätigungslink,
  danach ist sie die Anmeldeadresse; ausstehend in `sa_mailpend`). Damit der Benutzername weiter funktioniert: Firestore `logins/{name}` = { uid, s, i, c } –
  E-Mail verschlüsselt mit einem aus dem Passwort abgeleiteten Schlüssel (PBKDF2 150k + AES-GCM, `mailEnc`/`mailDec`), ohne E-Mail nur { uid } (Name belegt);
  Anmeldung per Name: erst entschlüsselte E-Mail, dann Namensadresse. `saveLogin(pw)` nach Anmelden/Erstellen/Verknüpfen/Passwortänderung; Konto löschen entfernt
  den Eintrag. Kontoeinstellungen: Zeile „E-Mail hinzufügen“ / „E-Mail bestätigen · erneut senden“ / „E-Mail ändern“ (Modus `mail`: E-Mail + Passwort);
  beim Öffnen `refreshUser` (erkennt Bestätigung). **Firestore-Regel nötig:** `match /logins/{n} { allow get: if true; allow create: if request.auth != null &&
  request.resource.data.uid == request.auth.uid; allow update, delete: if request.auth != null && resource.data.uid == request.auth.uid; }` (ohne Regel
  klappt der Name nach bestätigter E-Mail nicht mehr). Google-Anmeldung aus dem Code entfernt. Test mit Konten-Nachbau `/tmp/sync2/`.
  Die chess.com/Lichess-Namen stehen darunter unter „chess.com & Lichess“ (vorher „Deine Konten“). Anmeldeformular (`Sync.formHtml`) nur im
  Anmeldefenster `#loginBox`: Felder „Benutzername oder E-Mail“ + Passwort untereinander (`.synfields`; im Anmeldefenster ohne Einleitungstext, Wunsch 16.12.2026), „Anmelden“/„Konto erstellen“. **Benutzername
  ohne E-Mail** (Wunsch 16.12.2026): Eingabe ohne @ wird intern zu `name@nutzer.zugzwang` (`syncLogin`, Anzeige ohne Zusatz `syncShown`) –
  kein Passwort-Zurücksetzen möglich (nur bei echter E-Mail). In Firebase ist nur „E-Mail-Adresse/Passwort“ aktiviert. Angemeldet: „Jetzt abgleichen“, „Abmelden“.
  **Anmeldefenster beim Start** (`#mLogin`, `syncLoginPrompt`, Wunsch 16.12.2026): solange nicht angemeldet, mit „Ohne Konto weiter“ (oder Schließen) →
  `sa_nologin`, danach nie wieder (Anmelden weiter in den Einstellungen). Formular steht dann in `#loginBox` statt `#syncBox` (`Sync.render`).
  Tests setzen `sa_nologin`, sonst verdeckt das Fenster den Startbildschirm.
  Daten: `users/{uid}/games/{id}` = Archiv-Datensatz **ohne `ev`** als JSON-String `r` + `mt` (Änderungszeit, `Sync.touchGame` in `saveRecord`/`hideGame`)
  + `su` (Serverzeit, für „nur Neues holen“); `users/{uid}/kv/{key}` für `SYNC_KEYS` (Einstellungen außer `soundSet`, sa_train, sa_drills, sa_crit,
  sa_ach, sa_otb, sa_otbsel, sa_goals, sa_self, sa_trainfocus, sa_board_img). Nie: Töne (Lizenz), eigene Figurenbilder (zu groß), Caches.
  Änderungen über `LS.set` → `syncTouch` → nach 4 s hochladen (beim Verlassen sofort). Zusammenführen: Partien und Einstellungen = neuester gewinnt;
  sa_train/sa_ach/sa_drills/sa_crit/sa_otb = Vereinigung (`SYNC_MERGE`; Uhr-Profile mit Löschmarken `x` und Änderungszeit `u`). Voller Abgleich
  beim Anmelden, täglich und per Knopf; sonst beim Start/Zurückkehren nur Neues. Buchhaltung `sa_sync`/`sa_syncmeta` (nicht in Sicherung, beim
  Wiederherstellen behalten). „Archiv endgültig löschen“ löscht angemeldet auch Partien + Trainingsfortschritt im Konto. Getestet mit nachgebautem
  Firebase (`/tmp/sync/*.js`, außerhalb des Repos): zwei Geräte, Zusammenführen, automatisches Hochladen.
- **Freunde** (seit 17.12.2026, Wunsch des Nutzers, `app/07c-friends.js`, nur mit Konto): Startkarte `#frCard` (nach Erfolge, nur angemeldet; „N Freunde · 1 Anfrage“)
  → Fenster `#mFriends` (`Friends.open`/`render`, Fenster fest 88 % hoch, damit die Liste oben steht – Wunsch 18.12.2026): **Suche** (Wunsch 18.12.2026, wie Instagram) – Feld „Benutzername eingeben“ + „Suchen“ → „Suchergebnisse“ (`Friends.search`): alle Profile, deren `n` mit der Eingabe beginnt (Bereichsabfrage auf `profiles`, max. `FR_SEARCH_MAX` = 15); Suche per E-Mail war kurz drin, auf Wunsch 18.12.2026 entfernt (nur Benutzername); je Treffer „Anfrage senden“ / „Angefragt“ / „Freund“ / „Annehmen“ / „Du“, „Schließen“ zurück zur Liste; Anfragen annehmen/ablehnen, Freundesliste, gesendete Anfragen (✕ zieht zurück). Tipp auf Freund → **Profilkarte** zum Vergleichen
  (Du | Freund: chess.com/Lichess Bullet/Blitz/Schnell live über die APIs mit den Namen aus dem Profil, Trophäen, Genauigkeit letzte 30, analysierte Partien,
  „Stil wie“, Bilanz am Brett; besserer Wert grün) + „Entfernen“. („Aufgabe schicken“ war am 17.12.2026 kurz drin, vom Nutzer wieder entfernt.) **Uhr-Profile verknüpfen:** Profil-Formular „Konto in Zugzwang“
  (`#otbFr`: Keins / Ich / Freunde → `p.fr` = uid); eingetragene Partie mit verknüpftem Freund geht an ihn (`sendOtb`), seine App übernimmt sie beim nächsten
  Laden automatisch (`importOtb`: Profile per `fr`, sonst per Name, sonst neu angelegt; gleiche Partie-id, Löschmarken beachtet) – beide sehen Partie und Bilanz
  (Wertungen rechnet jede App selbst aus ihren Startwerten). Vom Nutzer verworfen: Wochenwettbewerb/Rangliste; „Partien gegeneinander“ erklärt, noch offen.
  **Privatsphäre (18.12.2026):** Statistiken nur für Freunde – `profiles/{uid}` öffentlich nur {name, n, av, co, t} (Suche), Statistiken + chess.com/Lichess-Namen
  in `cards/{uid}` (lesbar nur für sich selbst und gegenseitige Freunde, Regel `friends(a,b)`); `links` nur für den Besitzer und Leute in seinem `to` lesbar.
  **Blockieren** (Profilkarte bzw. Anfrage antippen → „Blockieren“): Freundschaft endet, Person in `no`, Dokument `blocks/{ich_sie}` (sie wird in ihrer Suche
  ausgeblendet: Suche prüft `blocks/{treffer_ich}`), ihre Anfragen/Brett-Partien werden ignoriert; Liste `sa_blocked` (synchronisiert), Kontoeinstellungen →
  „Privatsphäre“ → „Blockierte Personen“ (Modus `blocked`, „Aufheben“). Anfragen stehen jetzt als Zeile „möchte mit dir befreundet sein“ – Tipp öffnet die
  öffentliche Karte mit Annehmen/Ablehnen/Blockieren. Vollständige Regeln (vom Nutzer einzusetzen) liegen außerhalb des Repos in `/tmp/rules/firestore.rules`
  (Inhalt: users, profiles, cards, names, links, blocks, inbox, logins wie beschrieben). Einstellung „Profilbild sichtbar für“ Alle/Nur Freunde (`S.avVis`, Kontoeinstellungen → Privatsphäre; bei „Nur Freunde“ steht das Bild nur in `cards`, `profiles.av` leer). Vom Nutzer abgelehnt (18.12.2026): Anfragen pausieren, Brett-Partien bestätigen, Daten herunterladen.
  Früher: `profiles/{uid}` (öffentliche Karte: name, n, av, cc, li, ach, acc, games, style, t – `Friends.publish` nach jedem Abgleich, nur bei Änderung, Merker
  `sa_syncpub`), `names/{name}` {uid}, `links/{uid}` {to, no} (Freund = beide haben sich in `to`), `inbox/{uid}/items/{id}` (nur otb). Konto löschen entfernt
  alles davon (`Friends.wipe`). **Firestore-Regeln** (vom Nutzer am 17.12.2026 in der Firebase-Konsole veröffentlicht):
  `profiles/{uid}`: read wenn angemeldet, write nur eigene · `names/{n}`: read wenn angemeldet, create wenn `request.resource.data.uid == auth.uid`, update/delete nur eigene ·
  `links/{uid}`: read wenn angemeldet, write nur eigene · `inbox/{uid}/items/{id}`: read/delete nur Besitzer, create nur wenn `data.from == auth.uid` und der Empfänger den
  Absender in `links/{uid}.to` hat. Getestet mit erweitertem Nachbau (`/tmp/sync/fs.js` getDoc/setDoc/deleteDoc/array-contains, Test `/tmp/sync/tfr.py`).
- **Grundregel Scrollen (Wunsch des Nutzers 14.12.2026, gilt für alle künftigen Änderungen):** Scrollen nur dort, wo es vorgesehen ist
  (Startbildschirm, Übersicht, „Dein Spiel“, Einstellungen; Brett-Ansicht seit 31.12.2026 nicht mehr). Übungs-/Aufgabenbildschirme passen genau auf den
  Bildschirm und sind gesperrt: Training (`body.trainfit`), Quiz-Übungen und Kritische Momente (`body.lockview`, `fitView` in
  `app/11b-drills.js`: Karte in natürlicher Höhe, nur `max-height` = Restplatz – **nicht strecken, Knöpfe direkt unter dem Inhalt**
  (Wunsch 14.12.2026); Brett feste Größe = min(Breite, Höhe − 250 px) – gleich vor/nach der Antwort, Texte gekürzt; zusätzlich CSS-Sicherung `body[data-view=drill|crit]{position:fixed}` auf dem Handy, `fitViewSoon` misst nach dem Layout erneut). Kein Gummiband-Effekt (`overscroll-behavior:none` auf html/body). Neue Bildschirme mit fester Ansicht genauso bauen.
- Scroll-Sperre: Solange ein Fenster (`.modal.open`, Analyse-Overlay `#anaov`) offen ist, wird `body` per `position:fixed`
  festgehalten (`syncScrollLock`, MutationObserver auf Klassenänderungen) und die Scrollposition beim Schließen wiederhergestellt.
- Ton nach App-Wechsel (iOS): beim Verlassen (`visibilitychange` hidden / `pagehide`) wird `Sound.stale` gesetzt; bei der
  nächsten Berührung (`pointerdown`/`touchend`, Capture-Phase) wird ein neuer AudioContext erzeugt und mit einem stillen
  Sample entsperrt (die dekodierten Buffer werden weiterverwendet). Nur `resume()` reichte auf iOS nicht.
- Erklärungen: Feedback-Karte (Partie- und Variantenzüge) zeigt unter „Bester Zug war …“ einen Satz aus `Explain.explain`
  (was der Gegner jetzt kann: Matt/Gabel/ungedeckte Figur/Materialverlust; was übersehen wurde). Materialsätze nur, wenn die
  Bewertung um ≥ 1,5 Bauern fällt. In der Übersicht erklärt ein Tipp auf eine Bewertungszeile die Kategorie (`desc`).
- „Aus Fehlern lernen“ ist gefiltert (`trainTask`), Ziel: Mittelweg mit Fokus auf Lerneffekt (10 Kalibrierpartien: 47 → 13):
  (1) verpasste Taktik: Matt in ≤ 5 oder ≥ 2 Punkte Materialgewinn in ≤ 6 Halbzügen, Verlust ≥ 0.08, Partie nicht schon
  klar gewonnen (eb < 0.97); simples Zurückschlagen nur bei Verlust ≥ 0.20 („Zurückschlagen“).
  (2) eigener Zug stellte eine Figur ein / erlaubte Matt (Gegnergewinn ≥ 3 und Bewertung fällt ≥ 1,5 Bauern, eb > 0.15):
  „Figur nicht einstellen“ / „Drohung abwehren“ / „Matt verhindern“, einzügig.
  Gleiche Taktik nur einmal pro Partie. Gelöste Aufgaben verschwinden aus der Liste (`buildTasks(true)` = alle, für „gelöst“).
- Trainer: Aufgabe startet eine Stellung früher und spielt den Gegnerzug animiert (`t.pre`). Tipp (Motiv `mo`) nur per
  Knopf „Tipp“ neben „Lösung zeigen“. Lösung (`line`, `solutionLine`): Matt in N → alle Züge (nur wenn die Zeile im Matt
  endet); Material → alle eigenen Züge, bis das Material wirklich gewonnen ist und bleibt (Schach, erzwungene Antwort, Schlagen;
  max. 4 eigene Züge, seit 09.12.2026 – vorher max. 2, Kombinationen endeten oft nach 1 Zug); Gegnerzüge spielt
  die App. Abweichender Zug (bei jedem Schritt) wird von der Engine geprüft (`checkTrainMove`): richtig, wenn er die Bewertung von `bestCp`
  hält (−60 cp; bei Matt-Aufgaben muss Matt bleiben). Jeder sofort mattsetzende Zug zählt. `why` nach der Lösung.
- Trainer-Navigation: Steuerleiste (Anfang/◀/▶/Ende) ist auch im Training sichtbar, z. B. um den Gegnerzug nochmal
  anzusehen. Züge nur in der aktuellen Aufgabenstellung (`ply === positions.length - 1`); ein Tipp aufs Brett beim
  Zurückblättern springt dorthin zurück. `trainerApply` setzt `ply` immer ans Ende.
- Gelöste Aufgabe deutlich markiert: Karte wird grün umrandet/hinterlegt mit großem ✓ „Aufgabe gelöst!“ (+ „Im ersten
  Versuch!“ bzw. „im N. Versuch“), Brett blinkt kurz grün (`flashSolved`), nur noch Knopf „Nächste Aufgabe“. Mit
  „Lösung zeigen“ geschafft → orange „Mit Lösungshilfe geschafft“ (Aufgabe bleibt offen).
- **Sofort-Rückmeldung am Zug** (25.12.2026, Wunsch des Nutzers nach Lichess-Vorbild, eigene Zeichnung): kleines Abzeichen oben rechts auf dem Zielfeld
  (`fbBadge` in `03-board.js`: grün ✓ = `CLASSES.good.sym`, rot ✗ = `CLASSES.miss.sym`, grau „…“ während die Engine einen abweichenden Zug prüft, ~0,35 s; kurze
  Einblend-Animation `.fbk`). Training: `trainSt.fb = {sq, kind, ply}` – sichtbar in dieser Stellung und nach der Gegnerantwort (außer sie schlägt auf dem Feld),
  auch nach dem Lösen (`game.sandbox`); beim Zurücknehmen eines falschen Zugs weg. Übungen (`drillBoard` `o.fb`): Was droht (angetippte Figur), Gegnerzug,
  Eröffnung, A oder B (eigener Zug), Kandidatenzüge (✓ je Zug unter den Engine-Top-3, sonst ✗).
  Einstellung „Gegnerantwort bei falschem Zug“ (`S.trainReply`, Standard an, Einstellungen → Training, 25.12.2026): aus = nach falschem Zug nur ✗ (0,8 s), dann
  zurückgenommen, keine Engine-Antwort. `openTask` lädt Stockfish vorab (`Engine.init`), damit das graue „…“ beim ersten abweichenden Zug nicht auf den Engine-Start wartet.
- Falscher Zug im Training (`wrongTrainMove`): Zug bleibt stehen, Engine-Antwort des Gegners (aus `checkTrainMove` bzw.
  kurze Suche 200 ms; Prüfung des 1. Zugs 350 ms) kommt ca. 0,5 s nach dem eigenen Zug, Text erklärt sie („Na7? Rxa7
  schlägt deinen Springer.“, Matt, Gabel), nach 1,0 s werden Antwort und eigener Zug animiert zurückgenommen → neuer Versuch. Währenddessen kein Blättern (`goto` gesperrt).
- Nach gelöster Aufgabe geht es automatisch frei weiter (`continueFromTask`, kein Extra-Knopf): Aufgabe wird zur normalen
  Partie (`game.sandbox`), weitere Züge (beide Seiten) laufen als Variante mit Bewertungssymbolen, Engine-Zeilen und
  Bewertungsleiste. Die Aufgabenkarte (gelöst + „Nächste Aufgabe“) bleibt sichtbar über `body.traindone`.
  Bewertungsleiste nach dem Lösen (13.12.2026): `requestLive` rechnet auch in `game.sandbox`-Partiestellungen live (vorher dort
  „nur vorberechnete Analyse“ → leer → Leiste stand auf 0.00); `continueFromTask` legt die bekannte Aufgabenbewertung (`t.bestCp`)
  für die Endstellung in `liveCache`, damit die Leiste sofort stimmt, bis die Engine nachrechnet.
- Training auf dem Handy (seit 09.12.2026): unter der Aufgabenkarte nichts mehr (alle anderen `.side`-Karten, Fußzeile, nach dem
  Lösen auch Variantenleiste ausgeblendet); `fitTrainCard` macht die Karte genau so hoch, dass sie mit dem Bildschirm abschließt
  (Safe Area unten, `min-height`), Knöpfe unten, und sperrt das Scrollen (`body.trainfit` → `syncScrollLock`). **Im ganzen Training
  nie scrollen und kein Scrollen innerhalb der Karte** (Wunsch des Nutzers): Sperre gilt immer (< 900 px Breite).
  **Brett bleibt immer gleich groß und an derselben Stelle** (13.12.2026): Karte bekommt fest genau den Restplatz (`height`), Texte
  werden per CSS gekürzt statt die Seite zu verschieben (`.tbad`/`.fbwhy` 2 Zeilen, gelöst 3, `.tstat` 3, Titel einzeilig,
  mehrzügig „Beste Fortsetzung für …“ + „Zug k von n“). Nur bei < 150 px Restplatz (sehr kleine Handys) wird die Seite verschoben.
  Damit die Höhe beim Lösen gleich bleibt, gibt es einen festen Infobereich `.tinfo` (min. 2 Zeilen): zeigt „Gespielt: …“ oder,
  sobald es eine Meldung gibt (falscher Zug, Prüfung, Lösung), stattdessen die Meldung (+ Tipp).
  Neu angepasst bei Größenänderung (`resize`, ResizeObserver auf `.main`). Kompakte Karte: Kopf „Aufgabe N von M · gegen X“,
  „Finde den besten Zug …“ (+ „Zug k von n“), Zeile „Gespielt: Qc2 [Symbol] Fehler · nochmal zeigen“ + darunter warum der Zug
  schwach war (`t.bad` aus `Explain.playedText`: nur was der Gegner danach kann – nie die Lösung; seit 13.12.2026, `st.v = 10`).
  Kein roter Pfeil mehr (Wunsch des Nutzers): beim Start einer Aufgabe gleitet nach dem Gegnerzug der in der Partie gespielte Zug
  auf das Brett (Farbe + Symbol der Bewertung, `trainSt.demo`), bleibt 1,1 s stehen und wird zurückgenommen (`showPlayedMove`);
  Tipp auf die Gespielt-Zeile zeigt ihn erneut; ebenso beim Vorblättern zurück in die Aufgabenstellung (`goto`, solange noch
  kein eigener Zug gemacht wurde).
  Gelöste Karte kompakt (kein Kopf, Symbol 32 px, Titel 16 px), damit sie ohne Scrollen passt. „Bester Zug: …“ bzw. „Beste
  Fortsetzung: …“ (`solutionHtml`, eigene Züge fett) steht nur in der Unterzeile, wenn der Nutzer ihn nicht selbst gespielt hat
  (Lösungshilfe oder anderer gleichwertiger Zug); in der Aufgabenstellung (zurückblättern) steht der beste Zug als grüner Pfeil.
  Abstand unten: Safe Area − 14 px (min. 10).
- Bewertungsleiste ist im Training immer sichtbar: zeigt die bekannte Bewertung der Aufgabenstellung (`t.bestCp`,
  bei Matt „M N“ aus `t.mo`) über `currentLines()` – keine Live-Engine während des Lösens, Brett springt nicht.
- Aussehen (Einstellungen → „Aussehen“): 12 eigene Brettfarben (`THEMES`) + „Eigene Farben“ (`S.boardLight/boardDark`)
  + „Eigenes Bild“ (`sa_board_img`, quadratisch 720 px JPEG, Felder dann transparent); Muster (`S.pattern`: Holzmaserung,
  Leinen, Glanz – reines CSS). Figuren (`S.pieces`, `pieceUrl()`): cburnett (eingebaut) + chessnut, fantasy, spatial, celtic,
  firi, kiwen-suwi, shapes (`pieces/`) + „Eigene“ (`sa_pieces_custom`, 12 Dateien, Name → Figur über `pieceKeyFromName`,
  PNG auf 160 px verkleinert, SVG ≤ 150 KB). Neue Sets nur nach Lizenzprüfung an der Originalquelle (siehe THIRD_PARTY.md:
  geprüft 17.11.2026, nicht-freie bzw. unklare Sets bewusst ausgelassen).
- Töne: `S.soundSet` = wood/click/soft/digital/glass (im Code synthetisiert, `Synth`) oder custom (eigene Dateien wie bisher).
  Bestehende Nutzer mit eigenen Tönen starten mit „custom“. Beim Umschalten kurze Hörprobe (Zug + Schlag).
- Schachuhr: große Karte auf dem Startbildschirm unter „Aus Fehlern lernen“ (`#bHomeClock`). Bei aktiver Spracheingabe erst Auswahl (`#clkMode`), sonst direkt Bedenkzeit (`#clkSetup`, Vorgaben 1+0 … 90+30 oder eigene, `S.clockTC`).
  `Clock` in `app/06-clock.js` (Zeit über `performance.now()`, Wake Lock iOS 16.4+, `Clock.moved(side)` = Zug + Inkrement + Wechsel).
  Klassisch (`#clkPlay`): zwei große Hälften (obere 180° gedreht), Tippen auf die eigene Hälfte (`pointerdown`), Schwarz
  tippt zuerst; Pause, Neu, Ton, Zugzähler, unter 20 s orange, unter 10 s Zehntel, Zeitablauf rot + Ton.
- **Schachuhr-Profile mit eigener Wertung** (seit 16.12.2026, Idee des Nutzers, `app/06b-otb.js`; Nutzer schaut noch, was angepasst wird):
  Ablauf Uhr → Bedenkzeit („Weiter“) → „Wer spielt?“ (`#clkWho`: Profile nach Wertung sortiert, zwei antippen = Nummer 1/2, › öffnet das
  Profil; darunter „+ Neues Profil erstellen“, „Farben auslosen“, „Ohne Profile weiter“ = alte Uhr) → `#clkDraw` Farben zufällig
  (Weiß = untere Hälfte, „Farben tauschen“, Erwartung laut Wertung) → Uhr mit Namen + drei Knöpfen „[Weiß] gewinnt / Remis / [Schwarz]
  gewinnt“ (`#clkRes` in `.clkmid`; im Querformat alle Knöpfe in **einer** Spalte übereinander, je 104×38 px – Wunsch 16.12.2026, damit die Uhrhälften breit bleiben; nach Zeitablauf ist der Knopf des Gegners hervorgehoben, muss aber getippt werden) → Rückfrage mit
  Wertungsänderung (`#otbDlg`) → Ergebnis + Bilanz der beiden, „Revanche – Farben getauscht“ / „Fertig“. Profilseite `#clkProf`: Wertung,
  Start, aktuelle Online-Wertung zum Vergleich, Partien/Siege/Remis/Niederlagen, Verlaufslinie, Bilanz je Gegner, Partien (einzeln löschbar),
  Bearbeiten/Löschen. Neues Profil `#clkNew`: Name, chess.com-/Lichess-Name (erstes Profil mit eigenem Konto vorausgefüllt) oder
  geschätzte Stärke (Anfänger 400/Gelegentlich 700/Regelmäßig 1000/Verein 1400/eigene Zahl). Speicher `sa_otb` {p: Profile, g: Partien},
  Auswahl `sa_otbsel` (beides in der Sicherung). **Wertungen werden nie gespeichert**, `otbCompute` rechnet sie aus allen Partien neu
  (Löschen/Ändern exakt). Modell (gegen Aufblähen, wenn Freunde selten spielen): Start = chess.com Schnellschach (sonst Blitz/Bullet/Täglich),
  Lichess − 400, sonst Schätzung (dann „vorläufig“ für 10 Partien); normale Elo-Erwartung ohne 400er-Deckel (800 schlägt 150 → ≈ +0,5);
  K 40 vorläufig, sonst 20; Bullet ×0,5, Blitz ×0,75 (geschätzte Dauer Basis + 40 × Inkrement); K eines verlässlichen Spielers ×
  Verlässlichkeit des Gegners (vorläufig: max(0,25; n/10)) – falsch geschätzte Freunde bewegen ihre eigene Wertung, nicht deine.
- **Spracheingabe ist seit 09.12.2026 ausgeschaltet** (Wunsch des Nutzers: Idee gut, Umsetzung noch nicht; vielleicht später wieder).
  Schalter `VOICE_CLOCK = False` in `src/build.py`: `voice.js` wird nicht eingebaut, `window.SA_VOICE_CLOCK=false`, die Uhr öffnet
  direkt die klassische Uhr (keine Modusauswahl, kein Testknopf). Der Code (`src/voice.js`, `Dict` in `app/06-clock.js`, HTML/CSS `#clkVoice`)
  bleibt im Repo; zum Reaktivieren `VOICE_CLOCK = True` setzen und bauen. Letzter Stand mit aktiver Spracheingabe: Branch
  `archiv/sprachuhr-v1` (Commit 88e14f9). Beschreibung des Modus (Stand vor dem Ausschalten):
- Spracheingabe-Modus (`#clkVoice`, Namen `S.clockNames`): oben/unten schmale Uhren, in der Mitte großes Brett (aktuelle
  Brettfarbe/Figuren). „Start“ startet die Uhr von Weiß (und entsperrt die Sprachausgabe). Züge werden angesagt, die Uhr
  wechselt nach erkanntem Zug selbst (kein Tippen). `src/voice.js` (`Voice.match`, `normalise`) wandelt gesprochenes Deutsch
  in legale Züge – Umgangssprache („Springer f drei“, „die vier“, „Läufer schlägt e5“, „kurze Rochade“, „a8 Dame“, „zurück“)
  und offizielle Notation (K D T L S, auch gesprochen „es f3“/„el e2“; „Sbd2“, „T1a3“, „cxd5“, „e schlägt d5“, „Sb1-d2“,
  „0-0“/„null null“, „0-0-0“, „a8D“/„a8=S“, „+“/„#“ werden ignoriert). Englisch wird ebenfalls verstanden (knight/bishop/rook/queen/king/pawn, takes, castles kingside/queenside,
  undo, „dee four“, SAN mit Q R N B wie „Nf3“, „a8=Q“; „B4“ ohne Figur = Bauer b4). Brett im Sprachmodus zeigt Koordinaten. Unvollständige Angaben werden über die legalen Züge
  ergänzt; nur bei echter Mehrdeutigkeit Rückfrage.
  `Dict` in `app/06-clock.js`: Web Speech API (de-DE, continuous, 5 Alternativen, Neustart bei `onend`), Rückfragen per
  Sprachausgabe (`speechSynthesis`, Mikrofon pausiert solange): unklar aber schachartig → „Nochmal bitte.“ / „Der Zug geht
  nicht.“, sonstiges Gerede wird ignoriert; mehrdeutig → „Springer von F 3 oder B 1?“ und Antwort („b eins“, „b“, „f3“)
  über `pickFrom`. Zurücknehmen gibt den Zug an den Spieler zurück. Brett antippen = manuelle Eingabe. Matt/Patt/Zeitablauf
  → Ansage + Ergebnisdialog; „Beenden & analysieren“ → PGN → `importOne` → normale Analyse. Uhr-Klickton im Sprachmodus
  aus (iOS: Audio kann das Mikrofon blockieren). Spracherkennung/-ausgabe über Apple. Testknopf in der Einstellung.
