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

## Lizenz der Grafiken

Sprites von [Kenney](https://kenney.nl), CC0: Top-down Tanks Redux, Topdown Shooter, Tower Defense (top-down), Sci-Fi RTS, Smoke Particles, Particle Pack. Als Base64 in `index.html` eingebettet.
