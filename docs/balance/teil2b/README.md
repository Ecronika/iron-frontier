# Balance-Messungen 0.4 Teil 2b (B06–B10)

Validierung auf Commit b1d5429 mit neuen Seeds, die für keine Abstimmung verwendet wurden. Alle Partien KI gegen KI, beide Seiten Normal, je Seed gespiegelt, höchstens 3000 s. Bewertung nach B09 (Fraktion/Startseite gesamt: ±2 sehr gut, ±5 akzeptabel; Spielweise und einzelne Karte: ±5 sehr gut, ±10 akzeptabel), dazu „gesichert“/„unsicher“ aus dem 95-%-Intervall.

| Datei | Inhalt | Aufruf |
|---|---|---|
| fraktionen.txt / .json | 400 Partien, Seeds 301–350 je Karte | `node tests/winrate.js fraktionen 50 3000 --ab 300 --json fraktionen.json` |
| spielweisen.txt / .json | 576 Partien, Seeds 401–412 je Karte, gekreuzt | `node tests/winrate.js spielweisen 12 3000 --ab 400 --json spielweisen.json` |
| zeitlimit-vorher.txt / .json | B08: die 5 Zeitüberschreitungen aus 0.4.2 bis 9000 s weitergespielt (alter Code), Verlauf ab 2400 s alle 300 s | `node tests/zeitlimit.js ../spielweisen.json 9000 300 --json …` |
| zeitlimit-nachher.txt / .json | dieselben 5 Partien mit Teil 2b | wie oben |
| karten-vorher.txt / karten-nachher.txt | Karteneigenschaften (Fahrweg, Erz je Seite nach Wegstrecke, umkämpftes und unerreichbares Erz, Übergänge über die Mitte), vorher = a4740ea | `node tests/karten.js` |
| abstimmung/ | Abstimmungsläufe auf Seeds 1–6 bzw. 1–25 (nur Text) | – |

## Ergebnisse

| | 0.4.2 (1d0b98a) | Teil 2b (b1d5429) | Bewertung |
|---|---|---|---|
| Eisenpakt gesamt | 52,8 % | 46,8 % (41,9–51,6) | akzeptabel |
| Startseite links oben | – | 48,8 % | sehr gut |
| Grenzland / Flusstal / Schlucht / Steppe | 53 / 69 / 61 / 28 % | 34 / 51 / 59 / 43 % | untersuchen / sehr gut / akzeptabel / akzeptabel |
| angriff gegen ausgewogen | 61,5 % | 46,4 % | sehr gut |
| wirtschaft gegen ausgewogen | 88,5 % | 58,1 % | akzeptabel |
| defensiv gegen ausgewogen | 37,4 % | 35,1 % | untersuchen |
| defensiv als Pakt / als Schwarm | 6 / 70 % | 30 / 40 % | – |
| Zeitüberschreitungen | 5 von 288 | 0 von 400, 2 von 576 | – |

Spieldauer gesamt (Fraktionen): Median 17:02, P90 22:20, P95 33:29.

## Was geändert wurde

- **B08:** Ursache der Zeitüberschreitungen war eine Rückzugsschleife der defensiven KI. Der Rückzug maß die Welle an der nächsten Sollgröße (`ai.wave`, bis 20+) statt an der losgeschickten Welle und griff auch im Endspiel. Bei 3–9 Einheiten zog die Welle sich sofort zurück, sammelte sich und griff wieder an. Alle 5 Partien liefen bis 9000 s ohne Gebäude- oder Schadensänderung. Jetzt misst der Rückzug an `ai.lastWave` und ist im Endspiel aus. Die 5 Partien enden nach 14–21 min (Flusstal, Schlucht und Steppe haben neue Karten, sauber vergleichbar ist nur Grenzland).
- **B07:** Die ausgewogene KI baut früh die 2. Raffinerie (`ecoFirst`), hält 2 Sammler je Raffinerie und schickt größere Wellen. Die Persönlichkeiten setzen jetzt auf ausgewogen auf (`styledCfg`): erst Schwierigkeitsgrad, dann ausgewogen, dann Persönlichkeit, dann Fraktionsprofil.
- **B06:** Fraktionsprofile `FAC_AI` (Fahrzeugkauf und je Spielweise eine Anpassung). Defensiver Pakt: mehr Türme, mehr Spezialeinheiten und Panzer. Defensiver Schwarm: ohne Rückzug, weil Rückzug zur Wartung den schnellen Fahrzeugen zu viel brachte (73 % in der Abstimmung).
- **Karten:** Flusstal 5 statt 3 Furten. Steppe bekommt zwei Felsriegel mit 5 schmalen Durchgängen. Schlucht ist breiter (13/18/13 statt 9/16/9) und hat eine Querverbindung. Globale Einheitenwerte unverändert.

## Offene Befunde

- **Grenzland 34 % (gesichert unter 45 %):** Die Karte wurde nicht geändert. Mit der alten KI lag sie bei 53 %; die stärkere ausgewogene KI hilft dem Schwarm auf offenen Karten. Grenzland ist zu 96 % befahrbar, hat 5 breite Übergänge (bis 18 Felder), 54,4 k umkämpftes Erz (ganze Karte) und je Seite nur 8,8 k fernes Erz. Viel Erz liegt also in der Mitte, wo der schnellere Schwarm früher ankommt. Das passt zum Muster aus der Kartenanalyse: offene Karten bevorzugen den Schwarm, Engstellen den Pakt.
- **defensiv 35 %:** In der Abstimmung (Seeds 1–6) 41 %, mit neuen Seeds 35 %. Schwach vor allem auf Flusstal und Schlucht (25 und 21 %), also auf Karten mit Engstellen, auf denen ausgewogen jetzt mehr Druck macht.
- **Spielweisen je Karte** schwanken stark (angriff auf Steppe 23 %, wirtschaft auf Grenzland 77 %). Bei 48 Partien je Zelle ist das Intervall ±14 Punkte breit; gesichert außerhalb 40–60 % sind angriff/Steppe, wirtschaft/Grenzland, defensiv/Flusstal und defensiv/Schlucht.

JSON: `{meta:{commit, mode, seeds, maxTime, maps, diff, errors, date, runtime}, games:[…]}`. Je Partie zusätzlich zu 0.4.2 `waves` (Anzahl Angriffswellen) und `units` (gebaut, verloren, Abschüsse, verlorene Gebäude); Fehlerpartien mit `error:true, errs`.

## Nachtrag nach Re-Review (B09–B12)

- **B11 Kartenanalyse:** Der Bezugspunkt der Gegenseite lag 4 Felder zu weit südlich. Jetzt ist er der Punktspiegel des eigenen, beide Seiten werden getrennt gemessen (`tests/karten.js` warnt bei Ungleichheit), umkämpftes Erz ist als Wert der ganzen Karte beschriftet. Die Dateien karten-vorher/-nachher sind mit der korrigierten Messung neu erstellt. Neue Spalte „unerreichbar“: im Flusstal liegen 2,9 k Erz auf 8 Feldern, die von keiner Basis aus befahrbar sind (eingeschlossen von Wasser; schon vor Teil 2b so, nicht absichtlich). Eine Korrektur im Kartengenerator ändert die Karte und gehört in den nächsten Balancedurchlauf.
- **B10:** `winrate.js` fängt Ausnahmen je Partie ab (Partie mit `res:'error'`, `error:true`, Meldung), schließt die Seite immer, speichert die Rohdaten vor den Tabellen und alle 25 Partien als Zwischenstand. Leere Einnahmen erscheinen als „–“.
- **B12:** `--aus` behält die Messparameter des Laufs (Commit, Seeds, Laufzeit, Messzeitpunkt) und ergänzt `meta.auswertung` (Commit, Zeitpunkt, Quelle). Die Änderungsprüfung läuft im Repo-Hauptverzeichnis.
- **B09:** exakte Grenzwerte (45/48/52/55 %) zählen zur besseren Stufe.
- Neuauswertung von fraktionen.json und spielweisen.json mit den korrigierten Werkzeugen: alle Tabellen unverändert.
- Die beiden Zeitüberschreitungen der Spielweisenmessung (Grenzland Seed 409, Steppe Seed 408) sind laut Re-Review nach 50:47 bzw. 51:20 entschieden; inklusive dieser beiden: wirtschaft 57,8 %, defensiv 35,4 %.
