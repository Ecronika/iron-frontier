# Iron Frontier

Echtzeit-Strategiespiel als einzelne HTML-Datei (Canvas 2D, kein Build, keine Abhängigkeiten).

## Starten

`index.html` im Browser öffnen (Doppelklick genügt). Alles läuft lokal; Spielstände und Einstellungen liegen im `localStorage` des Browsers.

## Inhalt

- Zwei Fraktionen (Eisenpakt, Funkenschwarm), KI-Gegner mit Schwierigkeitsgraden, vier Karten, Speichern/Fortsetzen
- Grafiken umschaltbar im Pausenmenü: klassisch generiert oder Kenney-Sprites

## Tests

Browser-Tests mit Playwright (Chromium) und dem eingebauten Test-Runner von Node:

```bash
npm install playwright && npx playwright install chromium
node --test tests/*.test.js
```

Geprüft werden: Spielstart, Bauen über die Warteschlange, Sammler und Einnahmen, Kampf, Speichern/Laden (Zustand identisch), der Grafik-Schalter samt Neuladen und fehlerfreies Rendern aller Einheitentypen in beiden Grafikstilen, Energieverteilung (Mangel, Prioritäten, Turm und Radar, beschädigte Kraftwerke), die KI (Basisausbau, Angriff, eigene Sicht ohne Kartenwissen), die Schwierigkeitsgrade (Startwerte, Stärke nach 5 Minuten) und die taktischen Befehle (Bewegen, Stopp, Position halten, Angriffsbewegung). Die Tests steuern das Spiel über das Test-Objekt `window.__game`.

`tests/regression.test.js` sichert die Korrekturen aus Version 0.2: Eroberung während eines Angriffs, Raffinerie-Verkauf, Wartung aller Fahrzeuge, gleiche Ergebnisse bei 30/60/144 Bildern pro Sekunde, identische Fortsetzung nach Speichern mitten im Gefecht, Sichtregeln, verlorene Produktionsgebäude und Raffinerien sowie das KI-Sammlerziel.

Die Spiellogik läuft mit fester Frequenz (60 Hz) und eigenem Zufallsgenerator; `__game.setSeed(n)` vor dem Start macht eine Partie reproduzierbar.

## Balance-Simulation

```bash
node tests/balance.js [Sekunden=300] [Seeds=2]
```

KI gegen KI (Normal) auf allen vier Karten, beide Fraktionen auf beiden Startseiten; ausgegeben werden die Erz-Einnahmen je Fraktion.

Siegraten und Auswertung (Ergebnisse unter `docs/balance/`):

```bash
node tests/winrate.js fraktionen|spielweisen [Seeds] [max. Sekunden] [Karten] --ab N --json datei.json [--nur angriff,defensiv]
node tests/winrate.js --aus datei.json          # gespeicherte Rohdaten neu auswerten
node tests/zeitlimit.js datei.json [bis Sekunde=9000] [Takt=300]   # Zeitüberschreitungen weiterspielen
node tests/karten.js [Karten]                   # Fahrweg, Erz nach Wegstrecke, Übergänge je Karte
```

Die Rohdaten enthalten `meta` (Commit, Modus, Seeds, Zeitgrenze, Karten, Fehlerzahl) und `games`. Partien mit JS-Fehlern werden mit `error` und den Meldungen gespeichert und nicht bewertet.

## Lizenz der Grafiken

Sprites von [Kenney](https://kenney.nl), CC0: Top-down Tanks Redux, Topdown Shooter, Tower Defense (top-down), Sci-Fi RTS, Smoke Particles, Particle Pack. Als Base64 in `index.html` eingebettet.
