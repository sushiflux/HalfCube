# Die Browser-Demo auf der Website

Die Demo wird nicht hier gebaut, sondern für sich (`npm run build:demo`, Ordner `_build/demo`, Kapitel 65 des Entwicklerhandbuchs). Die Website nimmt den fertigen
Ordner beim Bauen unverändert unter `/demo/` auf und verweist an wenigen Stellen darauf. Dieser Ordner enthält nichts, was gebaut wird.

## Schalter

`"demo"` in `config/site.json`:

- `true`: `build:website` kopiert `_build/demo` (oder den Ordner aus `--demo-dir`) nach `demo/`, setzt die Einträge und schreibt die Kopfzeilen für den Pfad.
  Fehlt der Ordner oder ist er unvollständig, bricht der Bau ab und sagt, was zu tun ist.
- `false`: kein Ordner `demo/`, keine Einträge, kein Satz in Lizenz- und Datenschutzseite, `_headers` ist die Datei aus `hosting/`.

## Veröffentlichen: nie der Dev-Bau

Den Kanal eines Baus gibt die Umgebungsvariable `HALFCUBE_CHANNEL` vor (`dev`, `nightly`, `beta`, `release`; `config/build-info.ts`, `parseChannel` in `app/src/version.ts`). Ohne Angabe gilt `dev`.
Ein Dev-Bau legt Test-Haken in die Seite (`window.__halfcube`, `window.__halfcubeSession`) und zeigt die Version mit „</>“. Die Seite im Netz muss deshalb so gebaut werden:

```powershell
$env:HALFCUBE_CHANNEL = "release"; npm run build:demo; npm run build:website; npm run check:website
```

(In einer POSIX-Shell: `HALFCUBE_CHANNEL=release npm run build:demo`.) `nightly` und `beta` haben die Haken ebenfalls nicht. `check:website` ohne `--preview` liest den eingebackenen
Kanal aus den Skripten des Ordners `demo/` (`demoChannels` in `lib/demo.mjs`) und endet mit einem Fehler, wenn er `dev` ist oder nicht zu finden ist. Mit `--preview` geht der Dev-Bau durch.
Soll der Ordner der Demo neben `_build/demo` liegen, setzt `HALFCUBE_DEMO_OUT` einen anderen Ausgabeordner, `--demo-dir` nimmt ihn beim Website-Bau.

## Sprache und Ansicht

Die Links der Website geben die Sprache der Seite und ihre Ansicht mit: `demo/index.html?lang=en&mode=dark`. Die Demo nimmt beides als erste Wahl für diesen Besuch, aber nur, solange der Tab noch
nichts Eigenes gewählt hat und wenn es eine angebotene Sprache und `light` oder `dark` ist; alles andere wird übergangen, dann entscheidet der Browser wie bisher (`handedOverChoices` in
`app/src/demo/settings.ts`). Es wird nichts gespeichert. „Zur Website“ führt in der Sprache der Demo zurück, also in der der Seite, von der du kamst.

## Wo auf der Website auf die Demo verwiesen wird

| Ort | Form |
|---|---|
| Startseite, unter den Knöpfen | Textlink „Im Browser ausprobieren“. Er steht unter den beiden Knöpfen, weil „Herunterladen“ der Hauptweg bleibt und „Teile ansehen“ der zweite ist; ein dritter Knopf in derselben Zeile bricht um und macht die Wahl schwerer. |
| Startseite, Abschnitt „Eine Regel, und das Regal baut sich um“ | Textlink hinter dem Verweis auf das Handbuch: Das Beispiel „Regal mit Fächern“ der Demo zeigt genau diese Regel. |
| Download-Seite, Abschnitt „Erst ansehen, dann laden“ | Ein Satz, was geht und was das Programm braucht, die Größe des ersten Besuchs, ein Knopf. |
| Seite „Lizenz“, Datenschutzseite | Ein Absatz; die Lizenzseite verlinkt die Seite „Lizenzen und Quellcode“ der Demo (LGPL-Hinweise von OCCT und planegcs). |

Die Demo öffnet als eigene Seite im selben Tab, nicht in einem Rahmen. Auf Telefonen, Tablets ohne Maus und in Fenstern unter 960 Pixel Breite (die Grenze
der Demo selbst, `MIN_WIDTH` in `app/src/demo/ScreenGate.tsx`; ein Test vergleicht die Zahlen) ersetzt ein Hinweis den Link („… brauchst du einen Computer“).
„Etwa N MB“ beim ersten Besuch wird beim Bauen aus den gepackten Dateien der Demo berechnet; `check:website-pages` misst es im Browser nach.

In der Demo selbst stehen „Zur Website“ und „Herunterladen“ in der Zeile oben, aber nur, wenn über dem Ordner der Demo die Website liegt
(`../de/index.html` antwortet). Eine Demo allein unter einer Adresse zeigt beide nicht.

## Kopfzeilen

Die Website sendet für alle Seiten die strenge Richtlinie aus `hosting/_headers`. Die Demo braucht zusätzlich `script-src 'self' 'wasm-unsafe-eval'` und die
übrigen Werte des Programms; sie stehen in `config/demo/headers.ts` und werden von dort geschrieben, nie abgetippt:

- `_headers` der gebauten Website: Mit Demo bekommen die Seiten (`/`, `/de/*`, `/en/*`, `/assets/*`, `/handbuch/*` und die Dateien oben) und `/demo/*` je eigene Regeln,
  und keine Adresse trifft zwei Regeln mit einer Richtlinie. Hosts gehen verschieden damit um, wenn zwei Regeln dieselbe Kopfzeile nennen (ersetzen, mit Komma
  verbinden, die erste gilt); eine verbundene Richtlinie würde WebAssembly sperren. Folge: Eine Adresse, die es nicht gibt, bekommt auf Hosts, die `_headers`
  lesen, die Fehlerseite ohne diese Kopfzeilen (sie enthält nur eigene Dateien). `check:website` prüft jede Datei der Website gegen die Regeln.
- Außerdem dort: `/demo/assets/*` und `/demo/engine/*` (Dateien mit Prüfsumme im Namen) ein Jahr, `immutable`; die Seiten der Demo werden nicht für immer behalten.
- `hosting/Caddyfile.example`: der Teil zwischen `# >>> demo` und `# <<< demo` wird mit `node website/tools/hosting.mjs` geschrieben (Richtlinie, Dateitypen
  `.wasm` und `.mjs`, `precompressed br gzip`). Ohne Demo löschst du ihn. `check:website` meldet, wenn er veraltet ist.
- Dateitypen: Caddy bekommt sie aus `CONTENT_TYPES` der Demo. Anbieter mit `_headers` bestimmen sie selbst nach der Endung (für `.wasm` und `.mjs` dort nicht geprüft).
  Die gepackten Kopien `.br` und `.gz` liegen neben den Dateien; Caddy sendet sie, Anbieter mit `_headers` packen selbst und brauchen sie nicht.

## Prüfungen

`check:website` (Demo vollständig, kein Dev-Bau, Kopfzeilen jeder Datei, Caddy-Beispiel aktuell, Links), `tests/unit/website/demo.test.ts` (die Datei-Server des Projekts sendet unter
`/demo/` genau die Kopfzeilen der Demo, sonst die strengen) und `check:website-pages` (öffnet die Demo über den Link der Startseite, lässt sie ein Beispiel
rechnen, prüft jede Antwort unter `/demo/`, den Hinweis auf Telefonen und den Weg zurück).
