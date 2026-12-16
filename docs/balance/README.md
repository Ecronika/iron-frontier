# Balance-Messungen 0.4 Teil 2

Neuere Messungen (Teil 2b, B06–B10): [teil2b/](teil2b/README.md).

Stand des Spiels: Commit 1d0b98a (Einheitenwerte aus 82e1375, Auswertung nach B01–B05).
Alle Partien KI gegen KI, beide Seiten Normal, je Seed gespiegelt, höchstens 3000 s.

| Datei | Inhalt | Aufruf |
|---|---|---|
| fraktionen.txt / .json | 400 Partien, Seeds 101–150 je Karte | `node tests/winrate.js fraktionen 50 3000 --ab 100 --json fraktionen.json` |
| spielweisen.txt / .json | 288 Partien, Seeds 201–206 je Karte, je Seed und Spielweise 4 Konstellationen (Fraktion × Seite) | `node tests/winrate.js spielweisen 6 3000 --ab 200 --json spielweisen.json` |
| ursache-pakt-siegrate.md | Ursachenanalyse und Korrekturvarianten zur Pakt-Siegrate | – |
| vorlauf/ | Rohdaten der Ursachenanalyse (e1–e6, c1–c5, c4-96), erste Fraktionsmessung, alter Spielweisenvergleich | – |

Die neuen Seeds (101–150, 201–206) wurden für keine Abstimmung verwendet.

JSON: eine Zeile je Partie mit `map, seed, facs, styles, res` (`win`/`loss` aus Sicht von Besitzer 0, `draw`, `timeout`), `winner, time` (exaktes Spielende), `econCollapse, econEnd, income`.

**Achtung, vorlauf/ nutzt das alte Format:** Dort zählte eine offene Partie als halber Sieg (B01), und der Spielweisenvergleich war nicht gekreuzt (B05). Die Zahlen dort sind nur für die Ursachenanalyse gedacht.
