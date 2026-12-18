# Website

Statische Seiten, Deutsch und Englisch, hell und dunkel. Ein Node-Skript baut sie nach `_build/website`; jeder Webserver, der Dateien ausliefert,
reicht dafür. Die Seiten laden nichts von anderen Servern, setzen keine Cookies und zählen niemanden. Die Browser-Demo unter `/demo/` rechnet ganz im Browser des Besuchers.

| Befehl | Was er tut |
|---|---|
| `npm run build:website` | Baut alles nach `_build/website`. Mit `-- --without-manual` ohne das Handbuch, das geht beim Arbeiten an den Seiten schneller. Mit `"demo": true` in `config/site.json` (Voreinstellung) nimmt er die fertige Browser-Demo auf: zuerst die Demo bauen, sonst bricht der Bau mit einem Hinweis ab; für die veröffentlichte Seite mit dem Kanal `release` (unten). `-- --demo-dir <Ordner>` nimmt einen anderen Ordner. |
| `npm run check:website` | Prüft die gebaute Website: Angaben zum Betreiber, Links, Sprungziele, Sicherheitsregeln, die Browser-Demo und die Kopfzeilen jeder Datei. Endet mit einem Fehler, solange etwas fehlt. Mit `-- --preview` ohne die Angaben zum Betreiber und ohne die Prüfung, dass die Demo kein Dev-Bau ist. |
| `npm run check:website-pages` | Öffnet jede Seite unsichtbar in Edge: beide Sprachen, hell und dunkel, 360 bis 2560 Pixel breit. Misst Fehler, fremde Zugriffe, Kontrast, Überbreite und Springen und bedient die Seiten danach wie ein Besucher, auch die Browser-Demo unter `/demo/`. Mit `-- --pictures <Ordner>` legt es Bilder ab. |

## Vor dem Veröffentlichen

1. `config/owner.json` ausfüllen: Name, Anschrift und E-Mail-Adresse fürs Impressum, Anbieter des Servers und Zugriffsprotokoll für die
   Datenschutzseite. Soll die Anschrift nicht im Repository stehen, zeigt `HALFCUBE_WEBSITE_OWNER` auf eine Datei mit demselben Aufbau.
2. `config/site.json`: `siteUrl` eintragen, zum Beispiel `https://example.org`. Solange sie leer ist, bleiben Suchmaschinen ausgesperrt.
3. `node website/tools/releases.mjs` holt die veröffentlichten Versionen von GitHub in `config/releases.json`.
4. Bauen, beide Prüfungen laufen lassen, den Inhalt von `_build/website` auf den Server legen.

`hosting/` enthält Beispiele für zwei Wege: `Caddyfile.example` für einen eigenen Server und `_headers` für Anbieter, die diese Datei lesen. Sie liegt
auch in der gebauten Website; mit der Demo schreibt der Bau sie neu, mit eigenen Regeln für `/demo/` (siehe `demo/README.md`). Der Teil der Demo im Caddy-Beispiel
entsteht mit `node website/tools/hosting.mjs`.

## Was wo steht

| Ordner | Inhalt |
|---|---|
| `config/` | Alles, was sich ohne Code ändert. `earlyAccess: false` in `site.json` nimmt die Frühphase von allen Seiten. `collection` ist der Name der Teilesammlung, ihre Adresse folgt daraus. `demo: false` nimmt die Browser-Demo und jeden Verweis darauf heraus. |
| `content/` | Texte in beiden Sprachen, Teile, Maße der Bilder, Zuordnung der Symbole zu den Funktionen |
| `pages/`, `lib/` | Aufbau der Seiten |
| `styles/`, `client/` | Aussehen und Skripte im Browser |
| `assets/` | Bilder, 3D-Daten und Dateien der Teile |
| `tools/` | Versionen holen, Bilder aus dem Handbuch ableiten, Seiten prüfen |
| `demo/` | Nur eine Beschreibung: wie die fertige Browser-Demo eingebunden wird |

Aus dem übrigen Projekt kommen die Funktionen (`docs/funktionen/funktionen.json`), die Änderungen (`CHANGELOG*.md`), das Handbuch
(`scripts/docs-html`), die Lizenzen, Schriften, Symbole und das Logo. Sie werden beim Bauen gelesen und stehen hier nicht noch einmal.

Werden Funktionen umbenannt, nennt `check:website` die Einträge in `content/function-symbols.mjs`, die nicht mehr passen. Ändern sich die Bilder des
Handbuchs, erneuert `node website/tools/pictures.mjs` die Bilder der Startseite.
