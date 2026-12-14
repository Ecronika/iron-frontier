# Ursache der Eisenpakt-Siegrate (KI gegen KI, Normal)

Messaufbau: `tests/winrate.js fraktionen 6 3000`, 48 gespiegelte Partien je Experiment (4 Karten × 6 Seeds × 2 Seiten), Stand PR 6.
Jedes Experiment lief auf einer Kopie mit genau einem abgeschalteten Fraktionsunterschied. Die Werte im Repo sind unverändert.

| Experiment | Änderung in der Kopie | Siegrate Eisenpakt |
|---|---|---|
| Ausgangslage | keine | 89,6 % |
| E1 | ohne Turmbonus (+25 % LP) | 87,5 % |
| E3 | ohne Tempo- und Produktionsbonus des Schwarms | 83,3 % |
| E4 | Schwarm-KI kauft Fahrzeuge wie der Pakt (1 Auftrag, ab 800 Credits) | 87,5 % |
| E5 | Schwarm baut Kampfpanzer statt Leichtem Panzer | 78,1 % |
| E6 | Schwarm baut Haubitze statt Raider | 72,9 % |
| E2 | Schwarm baut Kampfpanzer und Haubitze (gleiche Einheiten) | **50,0 %** |

Bei 48 Partien beträgt die Messungenauigkeit (95 %) etwa ±13 Prozentpunkte.

## Befund
- Die Boni (Turm, Tempo, Produktion) und das faktionsabhängige KI-Verhalten erklären die Schieflage nicht. Keines davon verschiebt die Siegrate über die Messungenauigkeit hinaus.
- Die Ursache sind die **Einheitenpaare**. Beide tragen dazu bei, etwa im Verhältnis 1 zu 1,5:
  - Leichter Panzer gegen Kampfpanzer: rund 12 Prozentpunkte
  - Raider gegen Haubitze: rund 17 Prozentpunkte
- Gibt man beiden Seiten dieselben Einheiten, liegt die Siegrate trotz Tempo- und Produktionsbonus des Schwarms bei 50 %. Die Boni des Schwarms gleichen die schwächeren Einheiten also nicht aus.

## Korrektur (Tobias' Wahl: Schwarm-Einheiten stärken)
| Variante | Leichter Panzer | Raider | Pakt-Siegrate (48 Partien) |
|---|---|---|---|
| bisher | 650 $, 400 LP, 34 Schaden | 240 LP, 12 Schaden, Reichweite 4 | 89,6 % |
| c1 | 460 LP | 300 LP | 74,0 % |
| c2 | 460 LP | 300 LP, 14 Schaden | 70,8 % |
| c3 | 600 $, 440 LP | 320 LP, 15 Schaden | 72,9 % |
| **c4 (übernommen)** | **480 LP, 38 Schaden** | **320 LP, 16 Schaden, Reichweite 5** | 45,8 % |
| c5 | 600 $, 480 LP, 38 Schaden | 340 LP, 18 Schaden, Reichweite 5 | 37,5 % |

Bestätigung von c4 mit 96 Partien: **50,0 %** (95 %: 40–60 %). Die Startseite ist neutral (51 %).
Je Karte: Grenzland 46 %, Flusstal 63 %, Schlucht 65 %, Steppe 27 %. Die offene Steppe liegt dem schnellen Schwarm, die Engstellen dem Pakt. Bei 24 Partien je Karte liegt die Messungenauigkeit bei ±18 Prozentpunkten.
