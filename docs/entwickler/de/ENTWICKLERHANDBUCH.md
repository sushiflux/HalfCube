---
title: "HalfCube"
subtitle: "Entwicklerhandbuch"
tagline: "Aufbau, Bau und Konventionen für Entwickler"
status: "Entwurf"
copyright: "© 2026 SushiFlux"
lang: "de"
---

# 1 Über dieses Handbuch

HalfCube befindet sich in früher Entwicklung. Dieses Handbuch ist noch unvollständig und wächst mit dem Code. Bisher beschreibt es die Update-Funktion des Windows-Programms die Projektdatei (.hcube), die automatische Sicherung mit Wiederherstellung und die Dateibefehle im Befehlsregister und das Extrudieren einer Körperfläche.

# 2 Update-Funktion (Windows-Programm)

Die Update-Funktion gibt es nur im Windows-Programm.

## 2.1 Überblick

| Teil | Ort | Aufgabe |
|---|---|---|
| Update-Dienst | `desktop/src/updates/service.ts` | Hält den einen Update-Zustand des Programms im Hauptprozess und führt die Übergänge aus. Sucht nie von selbst. |
| Velopack-Adapter | `desktop/src/updates/velopack-adapter.ts` | Einzige Datei, die das npm-Paket `velopack` lädt. Hinter der Schnittstelle `VelopackAdapter`, damit der Dienst mit einer Attrappe getestet wird. |
| Update-Quelle | `desktop/src/updates/feed.ts` | Wählt GitHub-Releases oder, für Tests, einen lokalen Ordner oder Server. |
| Versionsabbildung | `desktop/src/updates/version-map.ts` | Bildet die dreiteilige Paketversion auf die fünfteilige Kennung ab. |
| IPC | `desktop/src/updates/updates-ipc.ts`, `desktop/src/preload.ts` | Fünf Kanäle zwischen Seite und Hauptprozess. |
| Vertrag | `app/src/updates/types.ts` | Gemeinsame Typen und Kanalnamen. |
| Oberfläche | `app/src/updates/` | Controller, Zeitplan, Info-Symbol, Update-Karte, Update-Fenster, „Was ist neu“, „Alle Änderungen“, Hinweis bei gescheitertem neuerem Update. |
| Start | `installer/app/entry.cjs` | Velopack-Hooks zuerst, dann das Hauptprogramm. |

Der Hauptprozess besitzt Velopacks `UpdateManager` und den Zustand. Die Seite entscheidet, wann gesucht wird (Einstellung und Zeitpunkt der letzten Suche liegen in ihren Einstellungen), zeigt den Zustand und fordert den nächsten Schritt an.

## 2.2 Zustandsautomat

`UpdateState` ist entweder `{ supported: false, reason }` (`dev-build`, `not-installed`, `portable`) oder `{ supported: true, channel, phase, checking }`. Die Phasen:

`none` → `up-to-date` | `available` → `downloading` → `ready` ⇄ `on-exit`; Fehler: `check-failed`, `download-failed`.

- Eine Suche, die ein Update findet, setzt `available` und startet den Download sofort. `available` sieht die Seite daher selten.
- Ein Download läuft nie parallel zu einer Suche. Eine Suche während des Downloads liefert nur den Zustand.
- Ein neueres Update, das bei `ready` oder `on-exit` gefunden wird, ersetzt das geladene und wird ebenfalls geladen. Der Wunsch „beim Beenden installieren“ geht auf das neuere über. Scheitert der Download des neueren, bleibt das ältere (und seine Vormerkung) erhalten. Die Phase `ready` oder `on-exit` trägt dann `newerDownloadFailed` (Angebot und Fehler). `download` liest zuerst die Quelle neu (gemeinsame Suche, `sharedCheck`), weil Velopacks Objekt aus der früheren Suche Prüfsumme und Dateiliste von damals trägt und ein inzwischen repariertes Release damit wieder scheitern würde. Danach gelten dieselben Regeln wie nach jeder Suche (`applyFound`): ein repariertes Update wird mit dem frischen Objekt geladen, ein noch neueres stattdessen; ist das neuere Update nicht mehr neuer als das bereite, entfällt der Vermerk, und das bereite bleibt. Velopack meldet dabei weiter die schon bereite Version; der Vermerk fällt trotzdem weg, und das prüft jede Suche, nicht nur die Wiederholung. Aus `download-failed` ohne bereites Update wird bei einem zurückgezogenen Update `up-to-date`. Ist die Quelle nicht lesbar, bleibt die Phase und trägt `HC-UPDATE-001` (`retryCheckFailed`); ein bereites Update bleibt bereit. Ein Aufruf während einer Suche oder eines Downloads schließt sich dieser an.
- Nur eine von Hand ausgelöste Suche (`check(true)`) führt zu `check-failed`. Eine automatische bleibt stumm (nur Log). Ein bekanntes Update ersetzt `check-failed` nie.
- Ein beim Start vorgefundenes, früher geladenes Paket erscheint sofort als `ready`.
- Prüfsummenfehler erkennt der Dienst am Wortlaut von Velopacks Fehlertext (`HC-UPDATE-002`), andere Downloadfehler sind `HC-UPDATE-003`. `001` ist die Suche, `004` das Anwenden. Jeder Fehler trägt `detail` (englisch, unübersetzt), Zeitpunkt und Kanal.
- Eine Suche bricht nach 10 s ab (`DEFAULT_CHECK_TIMEOUT_MS`).

`restartNow()` ruft `waitExitThenApplyUpdate(…, silent, restart=true)` und beendet das Programm. `onBeforeQuit()` (am `before-quit` des Hauptprozesses) übergibt ein vorgemerktes Update ohne Neustart.

## 2.3 IPC-Vertrag

Kanäle (`app/src/updates/types.ts`), alle mit Präfix `halfcube:updates-`:

| Kanal | Richtung | Inhalt |
|---|---|---|
| `get` | Seite → Haupt | aktueller `UpdateState` |
| `state` | Haupt → Seite | jeder neue Zustand, auch der Fortschritt (gedrosselt auf 200 ms) |
| `check` | Seite → Haupt | `check(manual: boolean)` → `UpdateCheckResult` |
| `download` | Seite → Haupt | „Erneut versuchen“ nach Fehlschlag (`download-failed`) oder nach gescheitertem neuerem Download (`newerDownloadFailed`); liest die Quelle zuerst neu |
| `restart` | Seite → Haupt | `restartNow()`; erfüllt sich nur mit Fehler |
| `on-exit` | Seite → Haupt | `setInstallOnExit(boolean)` |

`updates-ipc.ts` lässt nur den Hauptframe der eigenen Seite zu (`isTrustedFrame`) und prüft Argumente erneut. `preload.ts` stellt die Schnittstelle als `DesktopBridge.updates` bereit.

## 2.4 Velopack-Einstellungen

- `installer/app/entry.cjs` ruft `VelopackApp.build().setAutoApplyOnStartup(false).run()`. Standardmäßig würde Velopack ein geladenes Paket beim nächsten Start von allein anwenden.
- Die GitHub-Quelle wird mit `prerelease` ausdrücklich gesetzt (`new GithubSource(url, undefined, prerelease)`), für Nightly und Beta `true`.
- `velopack` ist in `vite.desktop.config.ts` als extern markiert und wird erst nach der Prüfung `app.isPackaged` zur Laufzeit geladen.
- Installation pro Nutzer in `%LOCALAPPDATA%\HalfCube`. Nur dort schreibt `Update.exe` ohne Administratorrechte.
- Versionsabbildung (Velopack nimmt nur dreiteiliges SemVer 2): Release `2026.11.12`, Beta `2026.11.12-beta.13.557`, Nightly `2026.11.12-alpha.13.557`. Die Anzeige bleibt fünfteilig. Bei einem Release liest `version-map.ts` die fehlenden zwei Teile aus der ersten gestempelten Überschrift der Release-Hinweise.
- Bekannte Grenze: Die GitHub-Quelle von Velopack liest nur die zehn neuesten Releases des Repositories und filtert danach nach Kanal. Mit mehreren Kanälen im Repository ist vor dem ersten Beta-Tag ein fester Feed je Kanal nötig.

## 2.5 Lokale Tests

Umgebungsvariable `HALFCUBE_UPDATE_FEED` (gelesen in `desktop/src/main.ts`, ausgewertet in `feed.ts`): ein absoluter Pfad eines vorhandenen Ordners mit Velopack-Dateien oder `http://127.0.0.1:<Port>/`. Alles andere wird ins Log geschrieben und ignoriert, dann gilt GitHub.

Test eines Updates über mehrere Versionen hinweg:

1. `scripts/build-installer.ps1 -FeedDir <Ordner> -VersionId v2026.11.20.1.1` bauen.
2. Das mit zwei weiteren, verschiedenen `-VersionId`-Werten wiederholen. Der Ordner wird nicht geleert, `vpk` schreibt Deltas zwischen den Paketen.
3. Das erste Setup installieren und das Programm mit `HALFCUBE_UPDATE_FEED=<Ordner>` starten.

`-VersionId` und `-FeedDir` sind nur für lokale Tests. Mit `-Ci` und bei einem CI-Tag-Bau werden sie abgelehnt. Ein Bau mit `-VersionId` überschreibt die Bündel in `_build`, die die lokale Entwicklungsumgebung nutzt (danach `scripts\dev.ps1 -Neubau`).

Entwicklungsstand: Der Parameter `?updates-demo=…` der Seite zeigt alle Zustände mit erfundenen Daten (`none`, `uptodate`, `found`, `dl`, `ready`, `exit`, `failed`, `faildl`, `newerfail`, `news`). `?updates-demo=newerfail` zeigt ein bereites Update, dessen neueres Update nicht geladen werden konnte (Fehlercode `HC-UPDATE-003`); der Knopf „Erneut versuchen“ gelingt dort. Das Demo-Modul gehört nur zum Kanal `dev` und fehlt in jedem ausgelieferten Bündel (`__HC_UPDATES_DEMO__`).

Tests: `tests/unit/updates/`, `tests/unit/ci/`, `tests/e2e/specs/updates.spec.ts`.

## 2.6 Release-Weg (CI)

Der Release besteht aus zwei Jobs in `.github/workflows/ci.yml`. Beide laufen nur für ein Tag `v*`, nach allen anderen Jobs (`windows`, `web`, `linux`, `ci-ok`). Der Aufbau trennt, wer Fremdcode ausführt, von dem, der schreiben darf: Der Job, der `npm ci` und die Projektskripte ausführt, hat nur Leserechte. Der Job mit Schreibrecht führt nichts aus dem Repository aus.

**Job `release-build`** (Windows, `contents: read`, 60 Minuten):

1. Checkout ohne gespeicherte Zugangsdaten. Das annotierte Tag wird mit dem Lese-Token noch einmal ausdrücklich geholt, weil die Plattformzeile im Tag-Objekt steht.
2. `npm ci`, dann `scripts/ci/release.ts info`: prüft das Tag gegen `version.txt`, liest Kanal und Plattformzeile. Nur `windows-desktop` und `all` werden gebaut; bei anderen Zielen endet der Job ohne Veröffentlichung. Ausgaben: Kanal, Titel (die lesbare Version), Vorabversion, Windows ja/nein.
3. `release.ts body` schreibt den Release-Text (nur der Eintrag dieser Version, Englisch, dann Deutsch; ohne Eintrag ein neutraler Text mit Hinweiszeile im Log; ein Eintrag nur in einer Sprache lässt den Job scheitern). `release.ts excerpt` schreibt Velopacks Release-Hinweise (siehe unten).
4. Die Engine kommt als Artefakt aus dem Job `windows`. `scripts/build-installer.ps1 -Ci` baut das Paket. Zuvor holt `vpk download github` das vorige Paket des Kanals (nur dieses Programm bekommt das Token), damit `vpk pack` ein Delta schreibt. Das Skript legt in `<OutDir>\release` bereit, was veröffentlicht wird: das eigene Setup, die Pakete, eine schlanke `releases.<Kanal>.json` (ohne HTML, nur das Vollpaket trägt Markdown) und `build-result.json`.
5. Hochgeladen werden zwei Artefakte: `release-files` (der Ordner `release`) und `release-text` (nur `body.md`), Aufbewahrung drei Tage.

**Job `release-publish`** (Ubuntu, `contents: write`, 15 Minuten, kein Checkout, kein npm, kein Projektskript):

1. Lädt beide Artefakte herunter. Ohne Token prüft ein eingebettetes Skript alles, was der Updater später liest: Dateimenge, Dateinamen, Größen und SHA-256-Werte gegen den Feed, die Velopack-Version gegen das Tag (die Zuordnung von Tag zu Kanal und Version ist die von `Get-PackVersion` in `build-installer.ps1`; `tests/unit/ci/release-workflow.test.ts` führt dieses Skript gegen Beispieldateien aus). Bei einem Fehler wird nichts veröffentlicht.
2. Mit `gh`: Ein veröffentlichtes Release desselben Tags stoppt den Job, ein Entwurf eines früheren Laufs wird ersetzt. `gh release create --draft` mit den Dateien, dann `gh release edit --draft=false`. Der Updater sieht nie ein halb gefülltes Release.
3. Zum Schluss ruft der Job die Feed-Datei öffentlich ab (bis zu sechs Versuche). Geprüft wird nur, dass sie erreichbar ist. Der Inhalt wurde vorher geprüft.
4. Pro Kanal läuft nur ein Veröffentlichen gleichzeitig (`concurrency`, ohne Abbruch). Ein wartender Lauf je Gruppe: Von drei Tags eines Kanals kurz nacheinander fällt das mittlere weg, dann das Tag erneut schieben.

`vpk upload github` wird nicht benutzt: Es lädt Velopacks nacktes Setup mit hoch und macht die Hinweise des Pakets zum Release-Text. Der einzige Download im Release ist das eigene Setup.

### Release-Hinweise bis zur Größengrenze

Velopacks Release-Hinweise (`NotesMarkdown` des Vollpakets) bauen `buildReleaseNotes` und `releaseNotesExcerpt` in `scripts/ci/release-lib.ts`. Sie bestehen aus dem Rahmen der Kanal-Datei (Titel, Linkzeile, englischer und deutscher Abschnitt) mit den **neuesten Einträgen, so vielen wie in die Grenze passen**. Die Grenze ist `releaseNotesLimit` = 200 KB (Zeichen). Das Programm schneidet Hinweise erst bei 256 KB (`MAX_NOTES_LENGTH` in `desktop/src/updates/service.ts`); der Abstand lässt Platz für den Rahmen, ein Test hält beide Zahlen auseinander. Abgeschnitten wird nur zwischen Einträgen, in beiden Sprachen gleich viele (Halbierungssuche nach der größten passenden Anzahl). Der Eintrag dieser Version und alles Neuere sind immer enthalten, auch wenn das allein über der Grenze liegt (dann eine Warnung im Log). `release.ts excerpt --max-length <n>` ändert die Grenze für einen Lauf. Gibt es keine Kanal-Datei, bleibt der Rahmen mit leeren Abschnitten.

Grund: Der Dialog „Alle Änderungen“ im Update-Fenster liest genau diese Hinweise (Abschnitt 2.7). Die Feed-Datei hält die Hinweise klein, weil jeder Client sie bei jeder Suche für die neuesten Releases liest.

### Datumsstempel im Hook

`scripts/git-hooks/pre-commit` ersetzt in den vorgemerkten Kunden-Changelogs (`CHANGELOG.md`, `CHANGELOG.beta.md`, `CHANGELOG.nightly.md`) die Platzhalter `## vNEXT α`, `## vNEXT β` und `## vNEXT` durch die Version und den **Tag des Commits**, einmal abgerufen (`date '+%Y-%m-%d'`, lokale Zeit). Beispiel: `## vNEXT β · Unraid` wird `## v2026.11.12.13.557 (β) · 2026-11-27 · Unraid`. Der Parser (`app/src/updates/changelog.ts`, `headingDate`) liest das erste Segment nach der Version als ISO-Datum, wenn es ein echtes Datum ist; ein Eintrag ohne Datum zeigt keines. Die Release-CI vergleicht Überschriften mit `headingMatches` (gleich der Version oder beginnt mit der Version, gefolgt von ` · `), das Datum stört dort also nicht.

## 2.7 „Was ist neu“, Update-Fenster und „Alle Änderungen“

Alle Anzeigen lesen Kunden-Changelogs derselben Form (Parser `app/src/updates/changelog.ts`, Regeln in `app/src/updates/news-logic.ts`). Der Parser liest die Datei zweisprachig, nimmt nur den Abschnitt der Oberflächensprache und scheitert nie: Was er nicht versteht, wird übersprungen.

| Anzeige | Datei | Zeigt |
|---|---|---|
| Update-Fenster | `UpdateDialog.tsx` | Nur den Eintrag der angebotenen Version unter „Das ist neu in …“ (`entryOfVersion` auf den Release-Hinweisen des Angebots). Keine Zahl übersprungener Versionen. |
| „Was ist neu“ | `NewsDialog.tsx` | Nur den Eintrag der laufenden Version, mit Kanal-Marke und Tagesdatum (DE `27.11.2026`, EN `2026-11-27`, `formatIsoDate`). Ältere Einträge werden nicht gesammelt. |
| „Alle Änderungen“ | `ChangesDialog.tsx` | Jeden gestempelten Eintrag des Kanals, neuester oben (`allEntries`), mit Version, Datum und nach Bereichen gruppierten Zeilen mit Kategorie-Marken. Ungestempelte „vNEXT“-Einträge fehlen. |
| Link „Alle Änderungen anzeigen“ | `AllChangesLink.tsx` | Öffnet die Webseite oder den Dialog (siehe unten). In „Was ist neu“ mit Quelle `app`, im Update-Fenster mit Quelle `update`. |
| Hinweis bei neuerem Update | `NewerHint.tsx` | Eine Zeile mit Version, Fehlercode, „Details“ und „Erneut versuchen“. |

**Einträge:** `entryOfVersion` liefert den Eintrag einer Version nur, wenn er mindestens eine Zeile außerhalb von „Allgemein“ hat; sonst gilt er als fehlend (Fenster: „Zu dieser Version gibt es keine Beschreibung der Neuerungen“). `decideNewsOnStart` öffnet „Was ist neu“ beim ersten Start nach einem Update, wenn die laufende Version neuer ist als die zuletzt gezeigte und ihr Eintrag eine solche Zeile hat; eine Erstinstallation merkt sich nur die Version. Beim Schließen merkt sich die App die gezeigte Version.

**Quelle von „Alle Änderungen“:** Mit Quelle `app` der mitgelieferte Kanal-Changelog, offline. Mit Quelle `update` und einem vorhandenen Angebot die Release-Hinweise des Angebots (`offer.notesMarkdown`), die dank der Größengrenze (Abschnitt 2.6) die neuesten Kanal-Einträge tragen; ohne Angebot fällt der Dialog auf die mitgelieferte Datei zurück.

**Webseite statt Dialog:** `CHANGELOG_WEBSITE_URL` in `app/src/updates/website.ts` ist heute leer. Ist dort eine https-Adresse eingetragen, öffnet der Link sie im Systembrowser (über `ExternalLink`, das nur https zulässt), und der Dialog wird nicht mehr erreicht. Mehr ist für den Wechsel nicht zu ändern.

**URL-Parameter:** `?changes=app|update` hält den Dialog über ein Neuladen offen (`app/src/screens/main/url-state.ts`, `ChangesSource`); daneben `?news=1` für „Was ist neu“ und `?update=window|restart|error`.

**Hinweis bei neuerem Update:** Phase `ready` oder `on-exit` mit `newerDownloadFailed` (Typ `NewerDownloadFailure`: Angebot und Fehler). `newerFailure(phase)` in `view-model.ts` liefert ihn; `detailError` gibt dessen Fehler an die Detailansicht. In der Update-Karte wächst die Karte dann von 128 auf 168 px, in der Zeile am unteren Rand; im Update-Fenster steht die Zeile über den Knöpfen. „Details“ öffnet die Fehleransicht (`openUpdateError`), „Erneut versuchen“ ruft `startDownload`, im Hauptprozess `download()`: Die Quelle wird zuerst neu gelesen (siehe 2.2). Wird das neuere Update nicht mehr angeboten, verschwindet der Hinweis. Das prüft jede Suche; Velopack meldet dann weiter die schon bereite Version. Ohne Netz zeigt der Hinweis `HC-UPDATE-001`. Das bereite Update bleibt in jedem Fall erhalten.

# 3 Projektdatei .hcube, Format 1

Eine HalfCube-Projektdatei (`.hcube`) ist ein ZIP-Container mit dem Dokument als Text. Dieses Kapitel beschreibt Format 1 so, wie es im Code steht: Aufbau, Manifest, Prüfsumme, Lese- und Schreibregeln, Grenzen, Fehlercodes, atomares Speichern, Sperrdatei, Pfad-Token, Schließschutz, automatische Sicherung mit Wiederherstellung und die Dateibefehle im Befehlsregister und das Extrudieren einer Körperfläche.

## 3.1 Überblick

| Teil | Ort | Aufgabe |
|---|---|---|
| Container packen und lesen | `engine/src/file/project_file.cpp`, `.hpp` | `packProject`, `unpackProject`, `historyDigest`, strenges JSON-Lesen, PNG-Größe. |
| ZIP lesen | `engine/src/file/zip_reader.cpp` | Prüft Aufbau, Namen und Grenzen, bevor etwas entpackt wird. |
| ZIP schreiben | `engine/src/file/zip_writer.cpp` | Schreibt einen einfachen, deterministischen ZIP-Container (nur „stored“ und „deflate“). |
| Fehlerhelfer | `engine/src/file/file_errors.hpp` | Wirft `EngineError` mit dem Protokollcode. |
| Nachrichten und Konstanten | `protocol/engine-protocol.json` | `document.pack`, `document.unpack`, ihre Ergebnisse, die Fehlercodes und alle Grenzen. Daraus erzeugt `protocol/generate.mjs` den C++- und den TypeScript-Code. |
| Dokumenttext | `app/src/document/validate.ts`, `protocol/document.schema.json` | `serializeDocument` erzeugt den Text von `history.json` in fester Schlüsselreihenfolge. |
| Dateidienst | `desktop/src/files/file-service.ts` | Dialoge, Lesen, atomares Schreiben, Sperrdatei, Token. |
| Schließschutz | `desktop/src/files/close-guard.ts` | Fragt die Seite, ob das Fenster schließen darf. |
| Antwort der Seite | `app/src/files/close-responder.ts` | Die Seite beantwortet die Schließfrage; ohne Handler oder nach einem Absturz behält sie die Sicherungen. |
| Dateiablauf der Seite | `app/src/files/flow.ts`, `problem.ts`, `host.ts` | Neu, Öffnen, Speichern, Schließfrage, Wiederherstellung; ordnet Fehler einem `HC-FILE`-Code zu. |
| Automatische Sicherung | `app/src/files/autosave.ts`, `autosave-host.ts`, `autosave-writer.ts` | Planer, Verdrahtung und Übergabe an den Hauptprozess. |
| Wiederherstellung | `desktop/src/recovery/recovery-service.ts`, `recovery-ipc.ts`, `recovery-main.ts` | Sicherungsordner, Instanzmarken, Anbieten und Wiederherstellen. |
| Befehlsregister | `app/src/commands/` | `document.new`, `document.open`, `document.save`, `document.saveAs` in `builtin-document.ts`. |
| IPC | `desktop/src/files/files-ipc.ts`, `files-main.ts`, `desktop/src/preload.ts` | Prüft jede Anfrage der Seite und verdrahtet Dienst, Schutz und Fenster. |
| Vertrag der Seite | `app/src/files/types.ts`, `app/src/platform.ts` | Kanalnamen, Ergebnis- und Fehlertypen, `FilesBridge`. |
| Tests | `engine/tests/unit/project_file_test.cpp`, `tests/unit/files/file-service.test.ts` | Container und Dateidienst. |

Die Arbeitsteilung ist fest: Der **Hauptprozess bewegt nur Bytes** (Dialog, Lesen, Schreiben, Sperrdatei). Die **Engine packt und entpackt**; sie kennt keinen Dateipfad. Die **Seite nennt nie einen Pfad**, nur undurchsichtige Token, die der Hauptprozess nach einem nativen Dialog ausgibt.

```mermaid
flowchart LR
  P["Seite<br/>Dokument, Token"] -->|"Dokumenttext"| E["Engine<br/>document.pack"]
  E -->|".hcube-Bytes"| P
  P -->|"save(token, bytes)"| M["Hauptprozess<br/>Dateidienst"]
  M -->|"atomar schreiben"| D[("Datei auf dem Laufwerk")]
  D -->|"lesen"| M
  M -->|"open: bytes"| P
  P -->|"document.unpack"| E
```

*Abbildung 3.1: Wer beim Speichern und beim Öffnen was tut.*

## 3.2 Aufbau des Containers

```mermaid
flowchart TB
  Z["Projekt.hcube (ZIP)"]
  Z --> A["manifest.json<br/>stored, immer der erste Eintrag"]
  Z --> B["history.json<br/>deflate, Stufe 6"]
  Z --> C["thumbnails/preview.png<br/>stored, nur mit Vorschaubild"]
  Z -.-> D["cache/<br/>in Format 1 nicht geschrieben"]
```

*Abbildung 3.2: Einträge des Containers.*

| Eintrag | Methode | Inhalt |
|---|---|---|
| `manifest.json` | stored | Erkennung der Datei und Metadaten (siehe 3.3). Immer der erste Eintrag. |
| `history.json` | deflate | Der Dokumenttext (Feature-Verlauf) genau so, wie die Seite ihn übergeben hat. |
| `thumbnails/preview.png` | stored (PNG ist schon komprimiert) | Vorschaubild; nur wenn die Seite eines mitgeschickt hat. |
| `cache/` | – | Reserviert für berechnete Geometrie. Format 1 schreibt **keinen** Eintrag dafür (auch keinen leeren Ordner). Sein Format ist nicht entschieden; der Verlauf allein genügt immer. Der Leser liest nur die oben genannten Einträge, zählt unbekannte aber für die Grenzen mit. |

Es gibt keine ZIP-Kommentare, keine Extra-Felder und keine Verschlüsselung.

## 3.3 manifest.json

Der Text hat feste Schlüsselreihenfolge, zwei Leerzeichen Einrückung und einen Zeilenumbruch am Ende. Für dasselbe Dokument ist er immer derselbe Text, und er liest sich gut in einem Diff.

```json
{
  "format": "<Wert der Konstante documentFormatId>",
  "formatVersion": 1,
  "generator": { "name": "HalfCube", "version": "<Programmversion, fünfteilig>" },
  "documentId": "<Id aus history.json>",
  "historyDigest": "<64 Kleinbuchstaben-Hexzeichen>",
  "thumbnail": "thumbnails/preview.png"
}
```

| Feld | Typ | Bedeutung |
|---|---|---|
| `format` | Text | **Formatkennung.** Daran erkennt HalfCube seine Dateien am Inhalt statt an der Endung. Der Wert ist die Protokollkonstante `documentFormatId` (`protocol/engine-protocol.json`). Fehlt das Feld oder weicht der Wert ab, ist die Datei keine HalfCube-Datei (`not_a_project_file`, `HC-FILE-003`). Die Konstante darf nach einer veröffentlichten Version nie geändert werden, sonst würden ältere Dateien nicht mehr erkannt. |
| `formatVersion` | ganze Zahl ≥ 1 | Formatversion der Datei. Muss gleich dem Feld `format` in `history.json` sein. Heute immer `1` (Konstante `documentFormat`). |
| `generator.name` | Text | Programmname des Schreibers (Markenname). |
| `generator.version` | Text | Version des schreibenden Programms. Der Leser meldet sie als `writtenBy`, damit Meldungen sie nennen können. Fehlt sie, bleibt `writtenBy` leer. |
| `documentId` | Text | Id des Dokuments; muss gleich dem Feld `documentId` in `history.json` sein. Der Schreiber verlangt einen nicht leeren Text. |
| `historyDigest` | Text | Prüfsumme über `history.json`, siehe 3.4. 64 Kleinbuchstaben-Hexzeichen, sonst `damaged_project_file`. |
| `thumbnail` | Text, optional | Eintragsname des Vorschaubilds. Fehlt das Feld, hat die Datei keines. Nennt es einen Eintrag, der nicht da ist, ist die Datei beschädigt. |
| `savedAt` | Text, optional | Der Leser kennt das Feld (UTC, ISO 8601) und meldet es als `savedAt`. **Der Schreiber schreibt es nicht**, damit zwei Speicherungen desselben Dokuments gleiche Bytes liefern (siehe 3.6). |

Unbekannte weitere Felder ignoriert der Leser. Das Manifest darf höchstens `maxManifestBytes` groß sein.

## 3.4 Prüfsumme des Verlaufs (historyDigest)

`historyDigest(history)` in `project_file.cpp`:

1. SHA-256 beginnt (Boost.Hash2).
2. Die Bytes der Konstante `historyDigestContext` (Protokoll) kommen hinein. Der Wert steht nur dort.
3. Ein Nullbyte (`0x00`) trennt Konstante und Text.
4. Die **gespeicherten Bytes** von `history.json` kommen hinein, ohne Umformung.
5. Das Ergebnis wird als 64 Kleinbuchstaben-Hexzeichen geschrieben.

Die Konstante trennt diese Prüfsumme von anderen SHA-256-Werten über dieselben Bytes. Auch sie darf nach einer veröffentlichten Version nie geändert werden, sonst ließen sich ältere Dateien nicht mehr prüfen. Der Leser rechnet über die entpackten Bytes nach und vergleicht; ein Unterschied ist `damaged_project_file`. Die Engine formt den Text nie um: Wer den Verlauf liefert (`serializeDocument` in der Seite), liefert auch den endgültigen Text.

## 3.5 history.json

`history.json` ist der Dokumenttext nach `protocol/document.schema.json`: ein JSON-Objekt mit mindestens dem ganzzahligen Feld `format` (Formatversion) und dem nicht leeren Textfeld `documentId`. `serializeDocument` bringt die Schlüssel in die Reihenfolge der Typbeschreibung und rückt mit zwei Leerzeichen ein.

Die Engine prüft nur, was sie für den Container braucht: gültiges UTF-8-JSON (strenges Lesen, 3.7), ein Objekt, `format` und `documentId`. **Das Dokumentschema prüft sie weder beim Packen noch beim Entpacken**; das tun `assertValidDocument` in der Seite und der Befehl `model.sync`.

## 3.6 Schreiben (document.pack)

`document.pack` bekommt im Payload den Text von `history.json` und optional ein PNG. Es antwortet mit den Bytes der Datei, `formatVersion` und `historyDigest`. Prüfungen in dieser Reihenfolge (`packProject`):

1. `history.json` höchstens `maxHistoryBytes` (sonst `limit_exceeded`, `historyBytes`).
2. Vorschaubild höchstens `maxThumbnailBytes`, mit PNG-Signatur und Bildkopf (sonst `bad_message`), Breite und Höhe je höchstens `maxThumbnailPixels`.
3. Strenges JSON-Lesen von `history.json` (Fehler: `bad_document`), Objekt, ganzzahliges `format`.
4. `format` größer als `documentFormat`: `unsupported_document`. Kleiner: `bad_document` (Dateien werden nur mit der aktuellen Version geschrieben).
5. `documentId` ist ein nicht leerer Text.
6. Manifest höchstens `maxManifestBytes`; fertige Datei höchstens `maxProjectFileBytes`.

**Deterministisch:** Dieselbe Historie und dasselbe Vorschaubild ergeben dieselben Bytes (für denselben Engine-Build). Dafür gilt:

- feste Eintragsreihenfolge: Manifest, Verlauf, Vorschaubild;
- fester DOS-Zeitstempel 1980-01-01 00:00:00 in jedem Eintrag, kein echter Zeitpunkt;
- „made by“ MS-DOS, Version 2.0, externe Attribute 0, keine Extra-Felder, kein Kommentar;
- Deflate Stufe 6 über Boost.Beast (Portierung von zlib);
- kein `savedAt` im Manifest.

Der Schreiber erzeugt nie ZIP64; wäre es nötig, bräche er mit `std::length_error` ab. Die Grenzen halten das weit entfernt.

## 3.7 Lesen (document.unpack)

Die Engine prüft **erst Aufbau und Grenzen** anhand des Inhaltsverzeichnisses und entpackt danach. Reihenfolge in `ZipReader` und `unpackProject`:

```mermaid
flowchart TD
  S["Bytes der Datei"] --> L{"Größe höchstens<br/>maxProjectFileBytes?"}
  L -->|"nein"| X1["limit_exceeded"]
  L -->|"ja"| ER{"Endsatz in den letzten<br/>22 + 65535 Bytes?"}
  ER -->|"nein, kein ZIP"| X2["not_a_project_file"]
  ER -->|"nein, beginnt wie ZIP"| X3["damaged_project_file"]
  ER -->|"ja"| ST["Inhaltsverzeichnis: je Eintrag Name,<br/>Kennzeichen, Methode, Größen, Lokalkopf"]
  ST -->|"unzulässig"| X4["refused_structure"]
  ST -->|"Grenze"| X1
  ST -->|"unstimmig"| X3
  ST --> MA["manifest.json entpacken, strenges JSON"]
  MA --> FI{"Feld format gleich<br/>documentFormatId?"}
  FI -->|"nein"| X2
  FI -->|"ja"| FV{"formatVersion höchstens<br/>documentFormat?"}
  FV -->|"nein"| X5["newer_format"]
  FV -->|"ja"| HI["history.json entpacken,<br/>Prüfsumme und JSON prüfen"]
  HI -->|"Fehler"| X3
  HI --> TH["Vorschaubild prüfen, falls genannt"]
  TH --> OK["Ergebnis: Verlauf, Vorschaubild, Metadaten"]
```

*Abbildung 3.3: Reihenfolge der Prüfungen beim Öffnen.*

Einzelheiten:

- **Endsatz:** gesucht nur in den letzten 22 Bytes plus höchstens 65 535 Bytes Kommentar; die Kommentarlänge muss genau bis zum Dateiende reichen. Verzeichnis und Endsatz müssen aneinanderstoßen.
- **Lokalkopf:** muss Kennzeichen, Methode, Namen, CRC und Größen des Verzeichnisses wiederholen (bei Datenbeschreibung auch diese).
- **Überlappung:** Zwei Einträge, die Bytes teilen, sind ein bekannter Weg zu Dekompressionsbomben und werden abgelehnt.
- **Entpacken:** in einen Puffer von genau der angegebenen Größe. Ein Strom, der mehr schreiben will, bricht dort ab. Danach müssen Länge und CRC-32 stimmen.
- **Reihenfolge der Inhalte:** Manifest (Erkennung, dann Formatversion, dann Prüfsumme und Id), dann `history.json` (Prüfsumme, strenges JSON, `format` und `documentId` gleich dem Manifest), dann das Vorschaubild (PNG-Kopf, Größe). Die Formatversion wird **vor** der Prüfsumme geprüft, damit eine Datei aus einer neueren Version als neuere Version gemeldet wird.
- **Strenges JSON** (`parseStrictJson`, für Manifest und Verlauf): Verschachtelung höchstens `maxJsonDepth`; ein Schlüssel zweimal im selben Objekt wird abgelehnt (ein üblicher Parser behielte stillschweigend einen, zwei Leser könnten verschiedene Dokumente sehen); Syntaxfehler. Ungültiges JSON im Manifest oder Verlauf ist `damaged_project_file`, zu tiefe Verschachtelung `limit_exceeded` (`jsonDepth`).

## 3.8 Grenzen

Alle Werte sind Protokollkonstanten (`protocol/engine-protocol.json`) und stehen in `app/src/engine/generated/protocol.ts` und `engine/src/generated/protocol.hpp`. Bei Überschreitung antwortet die Engine mit `limit_exceeded` und dem Feld `limit` (`what`, `actual`, `allowed`); die Seite baut daraus den übersetzten Text.

| `what` | Konstante | Wert | Gilt für |
|---|---|---|---|
| `fileBytes` | `maxProjectFileBytes` | 268 435 456 (256 MiB) | Größe der Datei; zuerst geprüft. Der Dateidienst lehnt größere Dateien schon vor dem Lesen ab (`HC-FILE-002`). |
| `entries` | `maxProjectEntries` | 1000 | Anzahl der Einträge. |
| `entryNameBytes` | `maxEntryNameBytes` | 255 | Länge eines Eintragsnamens in UTF-8-Bytes. |
| `manifestBytes` | `maxManifestBytes` | 65 536 (64 KiB) | entpacktes `manifest.json`. |
| `historyBytes` | `maxHistoryBytes` | 12 582 912 (12 MiB) | entpacktes `history.json`; auch das größte Dokument für `document.pack`. |
| `thumbnailBytes` | `maxThumbnailBytes` | 2 097 152 (2 MiB) | Vorschaubild. |
| `thumbnailPixels` | `maxThumbnailPixels` | 1024 | Breite und Höhe des Vorschaubilds, je einzeln. |
| `unpackedBytes` | `maxUnpackedBytes` | 536 870 912 (512 MiB) | Summe der angegebenen Größen aller Einträge. |
| `compressionRatio` | `maxCompressionRatio` | 1000 | Verhältnis entpackt zu gepackt je Deflate-Eintrag; mehr gilt als Dekompressionsbombe. Gespeicherte Einträge müssen gleiche Größen angeben. |
| `jsonDepth` | `maxJsonDepth` | 64 | Verschachtelung von Arrays und Objekten in Manifest und Verlauf. |
| `modelExtent` | `maxModelExtentMm` | 500 000 (500 m) | Betrag jeder Länge und Koordinate des Modells in mm: Skizzenpunkte, Kreisradien, Längenmaße, Extrusionsdistanzen, Längenparameter, Zieh-Ziele. `actual` ist der gefundene Betrag in mm. |
| `sketchConstraints` | `maxSketchConstraints` | 10 000 | Abhängigkeiten und Maße (Referenzmaße eingeschlossen) je Skizze. |
| `sketchGeometry` | `maxSketchGeometry` | 10 000 | Punkte, Linien und Kreise zusammen je Skizze. |

Die letzten drei Grenzen (Beschluss vom 2026-11-29) gelten für das Modell, nicht für die Datei. Sie werden in `model.sync` und `sketch.solve` geprüft, **bevor** Löser oder Kernel laufen. Beim Öffnen einer Datei ergibt ihre Überschreitung `HC-FILE-006` mit dem Namen der Grenze. Ein Wert innerhalb der Grenze, dessen Folge sie sprengt (etwa eine Maßkette, die sich aufaddiert, oder eine Fläche, die über die Grenze hinaus extrudiert wird), liefert kein `limit_exceeded`, sondern das Problem `extent_exceeded` (4.3): Die Skizze gilt als nicht gelöst, die Extrusion baut nichts.

**Netzdichte.** Körper behalten die absolute Sehnenabweichung der Anzeigegenauigkeit; die Netzzeit wächst daher mit der Größe (Zylinder mit 500 m Radius und Höhe, gemessen am 2026-11-29: normal 3,1 s, fein 8,1 s, sehr fein 33,9 s). Skizzenflächen verwenden `max(0,05 mm, Größe der Fläche / 100 000)` als Abweichung (`kProfileRelativeDeflection`, `engine/src/model/geometry.cpp`): Bis 5 m ändert sich nichts, ein Kreis von 500 m braucht statt 1438 ms nur 13 ms.

Größen- und Verhältnisgrenzen werden aus den Angaben des Inhaltsverzeichnisses geprüft, **bevor** entpackt wird; beim Entpacken erzwingt der Puffer die angegebene Größe.

## 3.9 Abgelehnte Strukturen und Fehlercodes

Die Engine antwortet mit dem Protokollfehler (`code`, `message`, optional `detail`, `limit`, `fileFormat`). Die Meldung nennt den Eintrag; Namen aus der Datei erscheinen mit `\xNN` für Steuerzeichen, Nicht-ASCII-Bytes, Anführungszeichen und Rückwärtsschrägstriche, damit ein feindlicher Name die Meldung nicht verfälscht.

| Code | Wann |
|---|---|
| `not_a_project_file` (`HC-FILE-003`) | Datei ist kein ZIP (kein Endsatz und kein ZIP-Anfang), kein `manifest.json`, das Manifest ist kein Objekt, oder `format` fehlt oder ist nicht `documentFormatId`. |
| `damaged_project_file` (`HC-FILE-004`) | Abgeschnittener oder beschädigter Container (Endsatz fehlt bei ZIP-Anfang, Verzeichnis oder Lokalkopf unstimmig, Daten abgeschnitten, ungültige Deflate-Daten, falsche Länge, CRC-32 falsch), Pflichtfelder im Manifest fehlen, `historyDigest` stimmt nicht, `history.json` fehlt oder ist kein gültiges JSON-Objekt, `format` oder `documentId` weichen zwischen Manifest und Verlauf ab, genanntes Vorschaubild fehlt oder ist kein PNG. |
| `refused_structure` (`HC-FILE-006`) | Aufbau, den die Engine nicht liest und nie lesen wird (Aufzählung unten). |
| `newer_format` (`HC-FILE-005`) | `formatVersion` größer als `documentFormat`; `fileFormat` trägt die Version der Datei (höchstens 2^53 − 1). Kein Nur-Lesen-Modus (E84). |
| `limit_exceeded` (`HC-FILE-006`) | Eine Grenze aus 3.8, auch eine Modellgrenze (`modelExtent`, `sketchConstraints`, `sketchGeometry`) in einer Datei; die Meldung nennt die Grenze. Beschädigung ohne Grenze bleibt `HC-FILE-004`. |

Zu `refused_structure` gehören:

- **ZIP64:** Lokator vor dem Endsatz, Marker `0xFFFF` oder `0xFFFFFFFF` in Endsatz, Verzeichnis oder Lokalkopf, Extra-Feld `0x0001`.
- **Verschlüsselung:** Kennzeichen für Verschlüsselung (auch starke und maskiertes Verzeichnis), Extra-Feld für AES (`0x9901`).
- **Mehrere Datenträger** und Patch-Daten.
- **Kompressionsmethoden** außer 0 (stored) und 8 (deflate).
- **Keine einfache Datei:** Eintrag mit Unix-Typ, der weder Datei noch Ordner ist (etwa ein symbolischer Link); Ordnereintrag mit Daten.
- **Doppelte Namen**, Groß- und Kleinschreibung (ASCII) ignoriert; **überlappende** Einträge.
- **Unsichere Namen:** leer; kein gültiges UTF-8 (nach RFC 3629: keine überlangen Formen, keine Ersatzzeichen, nichts über U+10FFFF); Steuerzeichen (unter U+0020, U+007F, U+0080 bis U+009F); Rückwärtsschrägstrich; Doppelpunkt (Laufwerksbuchstabe, alternativer Datenstrom); Anfang mit `/` (absoluter Pfad); leeres Pfadsegment; Segment `.` oder `..`.

Vom Schreiben kommen `bad_message` (Vorschaubild kein PNG), `bad_document`, `unsupported_document` und `limit_exceeded` hinzu (3.6). Die Codes `HC-FILE-004` und `-006` sowie `-015` und `-016` vergibt nicht die Engine, sondern die Seite in `app/src/files/problem.ts`: `damaged_project_file` und eine Prüfung des entpackten Dokuments (`validate.ts`) ergeben `HC-FILE-004`; `refused_structure` und `limit_exceeded` ergeben `HC-FILE-006` (bei einer Grenze mit dem Namen der Grenze); jeder andere Engine-Fehler beim Lesen und eine nicht antwortende Engine ergeben `HC-FILE-016`; ein Fehler beim Packen ergibt `HC-FILE-015`. Die Fehlercodes des Dateidienstes (`HC-FILE-001`, `-002`, `-010` bis `-014`) stehen in 3.10, alle Codes in 3.16.

## 3.10 Speichern: atomar

`FileService.save` schreibt nie direkt in die Zieldatei (`writeAtomically`):

```mermaid
flowchart TD
  A["Ziel ansehen"] -->|"Ordner oder Nur-Lesen-Attribut"| F["Fehler HC-FILE-012 oder 011,<br/>nichts angelegt"]
  A --> B["Temporäre Datei neben dem Ziel<br/>exklusiv anlegen"]
  B --> C["Bytes schreiben"]
  C --> D["Auf das Laufwerk schreiben (sync)"]
  D --> E["Schließen"]
  E --> R["Umbenennen über das Ziel"]
  R -->|"EBUSY oder EPERM"| W["100 ms warten"]
  W -->|"bis zu 5 Wiederholungen"| R
  R -->|"gelungen"| OK["Ziel ist die neue Datei"]
  C -->|"Fehler"| U["Temporäre Datei entfernen,<br/>Ziel unverändert"]
  D -->|"Fehler"| U
  R -->|"endgültig gescheitert"| U
```

*Abbildung 3.4: Atomares Speichern.*

1. Das Ziel wird mit `stat` angesehen. Ist es ein Ordner, scheitert das Speichern mit `EISDIR`; hat die Datei das Nur-Lesen-Attribut, mit `EACCES`. (Ein Umbenennen würde eine schreibgeschützte Datei auf manchen Systemen ersetzen, auf anderen nicht; so ist das Ergebnis überall gleich.)
2. Die temporäre Datei heißt `~<Name>.<8 Hexzeichen>.tmp` und liegt im Ordner des Ziels (gleiches Laufwerk, damit das Umbenennen atomar ist). Sie wird exklusiv angelegt (`O_EXCL`); existiert der Name, scheitert das Speichern.
3. Bytes schreiben, dann `sync` (Datei auf das Laufwerk schreiben), dann schließen.
4. Umbenennen über das Ziel. Bei `EBUSY` oder `EPERM` (ein Virenscanner oder Vorschauhandler hält das Ziel kurz) wird bis zu 5-mal nach je 100 ms wiederholt (`RENAME_RETRIES`, `RENAME_RETRY_DELAY_MS`), also höchstens 6 Versuche.
5. Bei jedem Fehler wird die temporäre Datei entfernt, aber nur, wenn der Dienst sie selbst angelegt hat. Das Ziel ist danach entweder die alte oder die vollständige neue Datei.

„Speichern unter“ öffnet den nativen Dialog und gibt ein **neues** Token zurück; das alte bleibt gültig, bis die Seite es freigibt. Der Dateidienst hängt `.hcube` an, wenn die Endung fehlt.

Fehlerabbildung des Schreibens (`classifyWriteError`); Systemcode und unübersetzter Systemtext reisen in `FileError` mit:

| Code | Systemcodes | Bedeutung |
|---|---|---|
| `HC-FILE-010` | `ENOSPC`, `EDQUOT`, `EFBIG` | Kein Platz auf dem Ziellaufwerk. |
| `HC-FILE-011` | `EACCES`, `EPERM`, `EROFS` | Keine Schreibberechtigung (auch Nur-Lesen-Datei, -Ordner, -Laufwerk). |
| `HC-FILE-012` | `ENAMETOOLONG`, `EINVAL`, `ENOENT`, `ENOTDIR`, `EISDIR` | Name oder Pfad ungültig oder zu lang, Ordner nicht mehr da. |
| `HC-FILE-013` | `EBUSY` | Datei von einem anderen Programm benutzt, auch nach den Wiederholungen. |
| `HC-FILE-014` | alles andere | Anderer Systemgrund; `systemCode` und `systemText` nennen ihn. |

Beim Lesen: `HC-FILE-001` (nicht lesbar, mit Systemcode) und `HC-FILE-002` (größer als `maxProjectFileBytes`, mit `size` und `maxSize`; geprüft nach `stat` und noch einmal nach dem Lesen; `FsPort.readFile(path, maxBytes)` liest höchstens Limit + 1 Bytes, so dass eine zu große Datei nie ganz im Speicher landet. Das gilt auch für Wiederherstellungscontainer).

Bekannte Grenzen: Eine temporäre Datei, die bei hartem Absturz übrig bleibt, räumt niemand auf. Ob zusätzlich der Ordnereintrag auf das Laufwerk geschrieben werden müsste, ist nicht geprüft; der Code schreibt nur die Datei.

## 3.11 Sperrdatei

Beim Öffnen und beim ersten Speichern legt der Dienst neben der Projektdatei eine Sperrdatei an (E85). Sie verhindert nichts, sie warnt.

- **Name:** `~$<Projektdatei>.lock` im selben Ordner, also `~$Teil.hcube.lock`. Unter Windows setzt der Dienst das Attribut „versteckt“ (`attrib +h`); scheitert das, ist es kein Fehler.
- **Inhalt:** ein JSON-Objekt in einer Zeile mit `user` (Benutzername), `host` (Rechnername), `pid` (Prozess-Id, ganze Zahl), `since` (ISO 8601, UTC, Beginn der Sperre) und `app` (Programmname). Höchstens 4096 Bytes, Texte höchstens 256 Zeichen, gültiges UTF-8; sonst gilt die Sperrdatei als nicht lesbar.
- **Anlegen:** exklusiv (`O_EXCL`). Das ist die Gewähr gegen zwei gleichzeitige Öffner.

```mermaid
flowchart TD
  A["Sperrdatei exklusiv anlegen"] -->|"gelungen"| H["held: Sperre gehört uns"]
  A -->|"anderer Fehler, z. B. Nur-Lesen-Freigabe"| UN["unavailable: kein Hindernis,<br/>die Seite darf warnen"]
  A -->|"existiert (EEXIST)"| R["Sperrdatei lesen"]
  R -->|"inzwischen weg"| A
  R --> ST{"Eigene verwaiste Sperre?<br/>gleiche App, Rechner, Benutzer,<br/>anderer Prozess, läuft nicht mehr"}
  ST -->|"ja"| TO["still übernehmen:<br/>alte löschen, neu anlegen"]
  ST -->|"nein"| FO{"force?"}
  FO -->|"nein"| LK["Antwort locked mit Inhaber<br/>(Felder null, wenn nicht lesbar)"]
  FO -->|"ja"| TO
  TO --> A
```

*Abbildung 3.5: Entscheidung beim Anlegen der Sperre (höchstens 3 Durchläufe).*

- **Verwaiste eigene Sperre** (`isOwnStale`): gleiches Programm (`app`), gleicher Rechnername (Groß- und Kleinschreibung egal), gleicher Benutzer, andere Prozess-Id als die laufende, und der Prozess läuft nicht mehr (`process.kill(pid, 0)`; `EPERM` zählt als „läuft“). Sie wird still übernommen: Datei löschen, neu anlegen (das Löschen ist nötig, weil das Versteckt-Attribut unter Windows ein Überschreiben verhindert). Eine Sperre eines anderen Rechners kann nie verwaist sein, weil dessen Prozess hier nicht prüfbar ist. Eine wiederverwendete Prozess-Id lässt eine verwaiste Sperre als lebendig erscheinen; dann fragt der Dialog einmal zu viel.
- **Fremde Sperre:** ohne `force` antwortet `open` oder `save` mit `locked` (Inhaber `user`, `host`, `since`). Die Seite zeigt „Trotzdem öffnen“ / „Abbrechen“. „Trotzdem öffnen“ ruft `open({ token, force: true })`, „Abbrechen“ ruft `release(token)`. Der Eintrag bleibt bis dahin ungebunden im Token-Tisch.
- **Nicht anlegbar** (Nur-Lesen-Freigabe, keine Berechtigung, Löschen der alten Sperre scheitert): `lock: "unavailable"`. Öffnen und Speichern laufen weiter; andere Personen werden dann nicht gewarnt. Das Ergebnis trägt den Zustand (`LockState`), damit die Seite es sagen kann.
- **Mehrere Token auf dieselbe Datei im selben Programm** teilen eine Sperre (Zähler); sie wird mit dem letzten Token freigegeben.
- **Freigeben:** `release`, Schließen des Fensters (`releaseOwner`) und Programmende (`releaseAllSync`, am `will-quit`, synchron). Die Datei wird nur entfernt, wenn ihr Inhalt noch unserer ist (`pid`, `host`, `user`, `since` gleich); hat jemand sie per „Trotzdem öffnen“ übernommen, bleibt sie.
- **Absturz:** Die Sperrdatei bleibt liegen; der nächste Start desselben Benutzers auf demselben Rechner übernimmt sie still.
- Scheitert das Öffnen nach dem Anlegen der Sperre (Lesefehler, zu große Datei), wird die Sperre wieder freigegeben. Ebenso, wenn das Speichern scheitert und die Sperre in diesem Aufruf entstanden ist.

## 3.12 Pfad-Token und IPC

Die Seite kennt nie einen Pfad. Nach einem Dialog gibt der Dienst ein Token aus (16 Zufallsbytes, 32 Hexzeichen); die Seite nennt es beim Speichern oder Freigeben wieder.

- **Je Fenster getrennt:** Der Token-Tisch hängt an der ID der Web-Contents. Ein Token aus einem Fenster bedeutet in einem anderen nichts (ein unbekanntes Token wirft einen Fehler).
- **Überlebt ein Neuladen** der Seite; die Seite darf es zum Beispiel in der URL halten.
- **Obergrenze:** 256 Token je Fenster (`MAX_TOKENS_PER_WINDOW`).
- **`displayPath`** im Ergebnis ist nur zur Anzeige; die Seite schickt ihn nie zurück.

Kanäle (`app/src/files/types.ts`), Präfix `halfcube:files-`: `open`, `save`, `release` (Seite → Haupt, mit Antwort), `close-query` (Haupt → Seite), `close-ack` und `close-answer` (Seite → Haupt, einseitig; die Antwort trägt als dritte Angabe `keepBackups`). Für die Wiederherstellung gibt es die Kanäle `halfcube:recovery-list`, `-write`, `-restore` und `-discard`. `preload.ts` stellt `FilesBridge` bereit (`open`, `save`, `release`, `onCloseRequest`, `markCrashed`, `recovery`).

`files-ipc.ts` prüft jede Anfrage erneut (die Umwandlung im Preload ist keine Grenze):

- nur der Hauptframe der eigenen Seite (`isTrustedFrame`);
- Objekte ohne unbekannte Felder; Token müssen `^[0-9a-f]{32}$` entsprechen; Schalter sind Wahrheitswerte;
- `labels` (Titel, Filtername) sind kurze Texte (höchstens 200 Zeichen, keine Steuerzeichen);
- `suggestedName` ist nur ein Dateiname ohne `\`, `/`, `:`, `.`, `..`; die Seite kann so weder den Ordner des Dialogs lenken noch einen Pfad nennen;
- `bytes` ist ein `Uint8Array` von höchstens `maxProjectFileBytes`;
- `force` ohne Token wird abgelehnt.

Abgelehnte Anfragen werden mit Grund protokolliert und der aufrufenden Seite als Fehler zurückgegeben.

## 3.13 Schließschutz

Bevor ein Fenster schließt, fragt der Hauptprozess die Seite, ob es darf (ungespeicherte Änderungen). `CloseGuard` hält dafür je Fenster eine offene Frage.

```mermaid
sequenceDiagram
  participant U as Benutzer
  participant H as Hauptprozess
  participant S as Seite
  U->>H: Fenster schließen
  H->>H: Schließen anhalten, Frage mit Id
  H->>S: close-query
  S->>H: close-ack
  Note over H,S: ab hier keine kurze Zeitgrenze
  S->>U: Änderungen speichern?
  U->>S: Antwort
  S->>H: close-answer (erlauben oder nicht)
  H->>H: bei Erlaubnis schließt das Fenster
```

*Abbildung 3.6: Ablauf der Schließfrage.*

Der Schutz **schlägt offen fehl**, damit ein einfaches Schließen nie hängt:

- Die Seite muss die Frage innerhalb von 3000 ms annehmen (`close-ack`, `CLOSE_ACK_TIMEOUT_MS`), sonst schließt das Fenster trotzdem. Eine Seite ohne Handler antwortet sofort „erlauben“ (mit behaltenen Sicherungen, siehe unten); eine noch ladende, hängende oder abgestürzte Seite nimmt die Frage nicht an.
- Nach dem `close-ack` gibt es keine kurze Zeitgrenze (der Handler wartet eventuell auf den Benutzer). Drei Dinge beenden das Warten trotzdem, damit ein späteres Schließen nie dauerhaft blockiert ist: ein Neuladen der Seite (ihr Handler ist weg), eine hängende Seite (`unresponsive`) und ein letzter Zeitgeber von 30 Minuten (`CLOSE_ANSWER_TIMEOUT_MS`). Alle drei **verwerfen die Frage, ohne das Fenster zu schließen**: Der Schließwunsch ist veraltet, nichts geht verloren, die nächste Schließen-Aktion fragt neu.
- Ein zweiter Klick auf Schließen, während die Seite entscheidet, wartet auf dieselbe Antwort.
- Stirbt der Seitenprozess (`render-process-gone`), wird sofort erlaubt (`abandon`), weil niemand mehr ungespeicherte Arbeit halten kann. Hier schließt das Fenster, auch wenn die Frage offen war.
- **Sicherungen behalten:** Schließt ein Fenster, ohne dass die Seite über ihre ungespeicherte Arbeit entschieden hat (Seite weg, keine Annahme in 3000 ms, Frage nicht zustellbar, `abandon` oder die Seite sagt es selbst mit `keepBackups`), meldet der Schutz das vor dem Schließen über `onKeepBackups`. `RecoveryService.keepOwner` markiert dann die Einträge des Fensters als gehalten (`hold: "abandoned"`); weder das Schließen des Fensters noch das Beenden des Programms löscht sie, der nächste Start bietet sie an. Ohne Handler und nach einem Absturz der Seite (`ErrorBoundary` ruft über den Hook `onCrash` die Bridge-Funktion `files.markCrashed()`) antwortet `close-responder.ts` deshalb „schließen, Sicherungen behalten“. Eine Zustimmung der Seite (Speichern oder Nicht speichern gewählt) und ein Schließen während `app.quit()` melden das nicht.
- Am `before-quit` (etwa beim Neustart durch das Update) verweigert der Schutz nie mehr: Die Engine ist dann schon beendet, ein verweigertes Fenster ließe ein halb beendetes Programm. Den Benutzer hat die Neustart-Warnung des Update-Fensters vorher gefragt.
- Antworten zu einer unbekannten Frage oder aus der Seite eines anderen Fensters werden ignoriert. Fehlerhafte Nachrichten werden verworfen, nie an den Sender zurückgeworfen.
- Wirft der Handler der Seite, schließt das Fenster.

Wenn das Fenster geschlossen ist, gibt `closed` alle Token und Sperren des Fensters frei.

## 3.14 Formatversionen und neuere Dateien

Es gibt zwei getrennte Zahlen. Die **Protokollversion** ändert sich mit jeder Änderung der Nachrichten. Die **Dokumentformatversion** (`documentFormat`, heute `1`) ändert sich nur, wenn sich das gespeicherte Format unvereinbar ändert. Sie steht im Manifest (`formatVersion`), in `history.json` (`format`) und in `helloResult.documentFormat`.

- Der Schreiber schreibt nur die aktuelle Version.
- Der Leser liest alle Versionen von 1 bis `documentFormat`; eine Null oder eine negative Zahl gilt als beschädigt. Umwandler für ältere Versionen gibt es nicht, weil es nur Version 1 gibt.
- **Neuere Datei (E84):** Nennt das Manifest eine höhere Version, wird die Datei mit `newer_format` (`HC-FILE-005`) abgelehnt. Es gibt keinen Nur-Lesen-Modus und kein Manifestfeld „kleinste lesende Version“. Die Engine-Meldung nennt die Version der Datei, die lesbare Version, die schreibende Programmversion (falls bekannt) und den Hinweis, das Programm zu aktualisieren. Die Prüfung läuft nach dem Erkennen der Datei und vor der Prüfsumme (3.7).
- `documentFormatId` und `historyDigestContext` bleiben nach einer veröffentlichten Version unverändert.

## 3.15 Automatische Sicherung und Wiederherstellung

Die Seite sichert das offene Dokument in kurzen Abständen in den Datenordner; der Hauptprozess verwaltet nur die Bytes. Nach einem Absturz bietet der nächste Start die Sicherungen an.

**Planer** (`app/src/files/autosave.ts`; rein, Dokument, Uhr, Zeitgeber und Schreiben werden hineingereicht und mit falschen Zeitgebern getestet):

| Regel | Wert |
|---|---|
| Gesichert wird nur ein Dokument mit ungespeicherten Änderungen (`isDirty`). | – |
| Nach einer Änderung wird auf Ruhe gewartet. | `AUTOSAVE_QUIET_MS` = 3000 |
| Spätestens so lange nach der ersten noch nicht geschriebenen Änderung wird geschrieben. | `AUTOSAVE_MAX_WAIT_MS` = 60 000 |
| Ein fehlgeschlagenes Schreiben wird frühestens so lange danach wiederholt; der Fehler `HC-FILE-020` bleibt im Zustand, bis ein Schreiben gelingt. | `AUTOSAVE_RETRY_MS` = 60 000 |
| Es läuft höchstens ein Schreiben je Dokument; Änderungen währenddessen planen das nächste. | – |
| Wird das Dokument sauber (gespeichert, zurückgenommen, durch Laden ersetzt), wird der Eintrag nach einem laufenden Schreiben gelöscht. | – |

Nach einer Wiederherstellung oder einem Neuladen (F5) übernimmt die neue Seite den Eintrag der alten (`entryExists` im Planer, `AutosaveControl.replace(id, { entryExists })`, `flow.inheritedEntry`), damit er nach dem Speichern gelöscht wird.

**Ordner** `<userData>/recovery`:

| Datei | Inhalt |
|---|---|
| `<id>.json` | Der Satz des Eintrags (Name, Original, Besitzer, Containername und -größe). Er wird zuletzt geschrieben und ist die Commit-Marke des Eintrags. |
| `<id>.<8 Hex>.hcube` | Der gepackte Container; je Schreibvorgang ein neuer Name. |
| `instances/<Instanz>.json` | Eine Marke je laufendem Programm: Prozess-Id und Startzeit. |

Ein Eintrag besteht aus zwei Dateien, und ein Absturz dazwischen darf kein ungleiches Paar hinterlassen. Deshalb kommt zuerst der Container unter neuem Namen, dann ersetzt ein atomares Umbenennen den Satz, erst danach wird der alte Container gelöscht: Der Satz auf dem Laufwerk zeigt immer auf einen vollständigen Container.

- **Wem gehört ein Eintrag:** `owner` im Satz ist die Instanz-Id. Hat der Besitzer keine lebende Marke (Prozess beendet, oder die Marke ist älter als der Systemstart, mit `BOOT_TOLERANCE_MS` = 60 000 Toleranz), gilt der Eintrag als zurückgelassen und wird beim Start angeboten. Einträge laufender Programme werden nie angeboten und nie angefasst.
- **Grenzen:** `MAX_RECOVERY_DOCUMENTS` = 64 Einträge je Instanz; ein Container höchstens `maxProjectFileBytes`; die Dokument-Id muss `^[A-Za-z0-9_-]{8,64}$` entsprechen, damit sie nie einen Pfad benennen kann. Dateien im Ordner, auf die kein Satz zeigt, werden beim Start entfernt, wenn sie älter sind als `STRAY_AGE_MS` (1 Stunde). Ein beschädigter Satz wird übersprungen und einmal im Protokoll vermerkt.
- **Wiederherstellen** (`restore`): Gehörte der Eintrag zu einer Datei, hängt `files.attach` sie wie beim Öffnen wieder an (mit Sperrdatei; bei fremder Sperre antwortet der Dienst `locked`, und die Seite fragt, danach folgt `force`). Fehlt die Datei, antwortet er `originalGone`, und das Dokument kommt unbenannt zurück. Hat sich die Datei nach der Sicherung um mehr als 2 s verändert, zeigt der Dialog den Hinweis „Datei verändert“. Der Eintrag wird mit `hold: "restored"` übernommen: Erst der erste Schreibvorgang der Seite, die den Container lesen konnte, hebt das auf. Scheitert das Entpacken, bleibt der Eintrag erhalten. Bekannter Rest: Schließt der Nutzer in weniger als 3 s nach dem Wiederherstellen mit „Nicht speichern“, bleibt der Eintrag und wird beim nächsten Start noch einmal angeboten.
- **Ende eines Fensters:** `releaseOwner` löscht die Einträge eines geschlossenen Fensters, deren Dokumente entschieden sind (kein `hold`). `shutdownSync` tut das beim sauberen Programmende synchron und entfernt die eigene Marke; gehaltene Einträge bleiben, und weil die Marke verschwindet, werden sie beim nächsten Start angeboten.
- **Fehler:** Schreiben und Löschen eigener Einträge ergeben `HC-FILE-020`; Auflisten, Wiederherstellen und Löschen eines fremden Eintrags ergeben `HC-FILE-021`.

## 3.16 Alle Fehlercodes HC-FILE

Die Seite zeigt jeden Fehler als Problemdialog oder ruhigen Hinweis mit Code, Dateiname und kopierbarem Text. Die Zuordnung steht in `app/src/files/problem.ts`, die Texte unter `files.problem.eNNN` in `app/src/i18n/de.ts` und `en.ts`.

| Code | Bedeutung | Quelle |
|---|---|---|
| `HC-FILE-001` | Datei nicht lesbar (mit Systemcode). | Dateidienst |
| `HC-FILE-002` | Datei größer als `maxProjectFileBytes`. | Dateidienst |
| `HC-FILE-003` | Keine Projektdatei (`not_a_project_file`). | Engine |
| `HC-FILE-004` | Beschädigt (`damaged_project_file`) oder Dokumentprüfung nach dem Entpacken gescheitert. | Engine, Seite |
| `HC-FILE-005` | Neuere Formatversion (`newer_format`). | Engine |
| `HC-FILE-006` | Abgelehnter Aufbau oder überschrittene Grenze (Datei- oder Modellgrenze, 3.8). | Engine |
| `HC-FILE-010` bis `-014` | Speichern gescheitert (kein Platz, keine Rechte, Name ungültig, Datei benutzt, anderer Systemgrund). | Dateidienst |
| `HC-FILE-015` | Die Engine konnte nicht packen. | Seite |
| `HC-FILE-016` | Die Engine hat die Datei nicht gelesen (Fehler oder keine Antwort). | Seite |
| `HC-FILE-020` | Automatische Sicherung fehlgeschlagen. | Wiederherstellungsdienst, Seite |
| `HC-FILE-021` | Wiederherstellung fehlgeschlagen. | Wiederherstellungsdienst, Seite |
| `HC-FILE-030` | Sperrdatei nicht angelegt (nur Hinweis). | Dateidienst, Seite |
| `HC-FILE-040` | Dateibefehl nicht ausgeführt (nur Hinweis; Konstante `FILE_COMMAND_CODE` in `app/src/files/host.ts`, nicht in `FileErrorCode`). | Seite |

`HC-FILE-007` bis `-009` und `-017` bis `-019` sind nicht vergeben.

## 3.17 Dateibefehle im Befehlsregister

Neu, Öffnen, Speichern und Speichern unter sind benannte Befehle des Befehlsregisters (`document.new`, `document.open`, `document.save`, `document.saveAs` in `app/src/commands/builtin-document.ts`). Menü, Tastenkürzel, Tests und später die KI-Schnittstelle führen dieselben Befehle aus. Sie rufen den `FileService` des `CommandWorkspace` (`workspace.files`); solange das Windows-Programm ihn nicht bereitstellt, sind sie nicht verfügbar (`needs_file_service`).

Regeln des Registers (`app/src/commands/registry.ts`):

- `run()` wirft nie. Jeder Fehler ist eine Antwort `{ ok: false, error: { code, message, details } }` mit stabilem Code; die Oberfläche übersetzt nach Code.
- Die Parameter werden vor jeder Ausführung gegen das Schema geprüft.
- Befehle laufen nacheinander. Die Verfügbarkeit wird geprüft, wenn der Befehl an der Reihe ist.
- Ein Befehl ist ein Rückgängig-Schritt: Alles, was er festschreibt, kommt in eine Gruppe des Dokumentspeichers. Gruppen schachteln nicht. Deshalb antwortet ein Befehl `busy` und ändert nichts, solange die Gruppe einer Bedienung offen ist (`duringGesture`, Vorgabe `busy`), oder solange ein Dialog die Modellvorschau hält (`duringDialog`, heute der Extrudieren-Dialog).
- Die Dateibefehle laufen trotz offenem Dialog (`duringDialog: "run"`): Ihr Ablauf beendet ihn, bevor ein anderes Dokument das offene ersetzt (`FileHost.prepareReplace`). `document.save` und `document.saveAs` laufen auch bei offener Bedienung (`duringGesture: "run"`, etwa Strg+S bei offenem Maßfeld): Es wird der festgeschriebene Stand gespeichert, die Bedienung geht weiter. `document.new` und `document.open` antworten dort `busy`.
- `runFileCommand` (`app/src/files/host.ts`) wiederholt ein `busy` kurz und zeigt danach den Hinweis `HC-FILE-040` mit dem Text des Registers.
- Das Register führt kein Protokoll der Befehle. Ein Journal, das Bedienung in bearbeitbaren Skriptcode verwandelt, gehört bewusst nicht zum Entwurf.

**Besitz des offenen Dokuments** (`CommandWorkspace`, `app/src/commands/workspace.ts`): Der Arbeitsbereich ist der alleinige Besitzer der offenen Skizze. Die Oberfläche öffnet und beendet Skizzen über die Skizzenbefehle und liest den offenen Editor von dort. Eine von einem Befehl, Kürzel oder Test geöffnete Skizze ist die, die die Oberfläche zeigt; es gibt nie zwei Editoren auf demselben Dokument. Rückgängig innerhalb einer offenen Skizze reicht nur so weit zurück wie die Schritte in der Skizze. Der Arbeitsbereich verwaltet auch, welcher Dialog die Modellvorschau hält (`claimDialog`).

# 4 Extrudieren einer Körperfläche

Ein Extrudier-Schritt (`ExtrudeFeature`) beginnt entweder an einem Skizzenbereich oder an einer ebenen Fläche eines Körpers. Dieses Kapitel beschreibt das Datenmodell, das Verhalten der Engine, die Protokollfelder und Fehlercodes (Protokollversion 5) und die Auswertung der Fehler in der Oberfläche.

## 4.1 ExtrudeFeature

Quellen: `protocol/engine-protocol.json` (Typ `ExtrudeFeature`), `app/src/document/extrude-input.ts`, `app/src/document/validate.ts`.

| Feld | Bedeutung |
|---|---|
| `profile` | Der Skizzenbereich (`ProfileRef`: Skizzenschritt und Bereich). Optional. |
| `face` | Die ebene Körperfläche (`BodyFaceRef`: `body` = Körper-Id, `face` = dauerhafter Flächenname, z. B. `f12:side:l7`). Optional. |
| `extent` | `oneSide` oder `symmetric`. Bei `symmetric` ist `distance` die Gesamtdicke. |
| `distance` | Länge in mm, nicht 0. Positiv läuft entlang der Normalen, bei einer Fläche also nach außen; negativ in das Material hinein. |
| `operation` | `newBody` oder `join`. |
| `body` | `newBody`: Id des neuen Körpers, den dieser Schritt erzeugt. `join`: Id des Zielkörpers, in den der Schritt hineinvereinigt; bei einer Fläche meist der eigene Körper der Fläche. |

Regeln:

- **Genau ein Eingang.** `profile` und `face` schließen sich aus; genau eines ist gesetzt. Das JSON-Schema kann „genau eines von“ nicht ausdrücken, deshalb prüft es `extrusionProblems` (aufgerufen aus `validate.ts`); die Engine prüft dasselbe und antwortet mit `bad_document`. `extrudeInputOf` unterscheidet die beiden Fälle.
- **Aus einem früheren Schritt.** Der Körper der Fläche und der Zielkörper von `join` müssen von einem früheren Schritt der Zeitleiste erzeugt worden sein; ebenso muss die Skizze von `profile` ein früherer Schritt sein. `extrusionProblems` meldet jeden Verstoß mit Pfad (`document.timeline[i]…`). `bodiesBefore` liefert die Körper, die ein Schritt an dieser Stelle verwenden darf; `laterUsesOfBody` die späteren Schritte, die ihre Grundlage verlieren, wenn ein Schritt aufhört, einen Körper zu erzeugen.
- **Fläche nach Name.** Die Fläche wird bei jedem Neuaufbau über ihren Namen an dem Körper gesucht, wie er unmittelbar vor diesem Schritt ist. Die Engine rät nie einen Ersatz.
- **Rückwärtsverträglich.** Beide Felder sind im gespeicherten Format optional: Jedes ältere Dokument hat `profile`. Ein älteres Programm lehnt ein Dokument mit `face` ab (sein Schema kennt das Feld nicht); das ist beabsichtigt.
- **Vorgabe der Oberfläche.** `defaultExtrudeOperation(input)`: Ein Skizzenbereich ergibt `newBody`; eine Körperfläche ergibt `join` mit dem Körper der Fläche als Ziel (das Extrudat wächst aus diesem Körper heraus).

## 4.2 Verhalten der Engine

Quellen: `engine/src/model/geometry.cpp` (`extrudeFace`, `joinInto`, `mergeSameDomain`, `carryNames`, `planeOfFace`), `engine/src/model/model.cpp`.

1. **Prisma aus der Fläche.** `extrudeFace` sucht die Fläche am Körper des vorherigen Standes (`findNamed`) und zieht sie entlang ihrer nach außen zeigenden Normalen zu einem Prisma. Ist sie nicht eben, scheitert der Schritt mit `face_not_planar`.
2. **Vereinigen.** Bei `join` verschmilzt `joinInto` das Prisma mit dem Zielkörper (`BRepAlgoAPI_Fuse`, nicht zerstörend, damit die zwischengespeicherten Körper früherer Schritte unverändert bleiben). Der Körper behält seine Id.
3. **Prüfungen nach dem Schritt** (`checkResult`, `kernel::inspectShape`): `BRepCheck` (gültiger Körper), genau ein Volumenkörper (sonst `join_disjoint`), plausible Flächenzahl und die **Volumenidentität**: erwartet wird `V(Ziel) + V(Prisma) − V(gemeinsamer Teil)`, der gemeinsame Teil wird unabhängig per Schnitt berechnet. Ist das Ergebnis nicht größer als der Zielkörper, fügt der Schritt kein Material hinzu (`join_adds_nothing`). Abweichungen ergeben `result_invalid` oder `result_implausible`; die Zahlen stehen in `StepStatus.check`.
4. **Zusammenfassen.** `mergeSameDomain` fasst nach dem Vereinigen Flächen auf derselben Fläche und Kanten auf derselben Kurve zusammen, **nur dort, wo der Schritt den Körper berührt**: über Kanten, an denen eine Fläche des Körpers auf eine Fläche des Prismas trifft (deren Namen beginnen mit `<Schritt>:`), und über Kanten zwischen zwei Teilen einer Fläche, die das Vereinigen zerteilt hat. Flächen, die vorher getrennt waren (zwei Skizzenlinien auf einer Geraden ergeben zwei Seitenflächen), bleiben getrennt. Es gibt zwei Durchgänge mit je eigenem Verlauf: erst Flächen, dann Kanten. Danach laufen alle Prüfungen aus Punkt 3 noch einmal; das Zusammenfassen darf nur Flächen und Kanten verbinden, nie den Körper ändern (mehr Flächen, Kanten oder Ecken als vorher ergeben `result_implausible`).
5. **Benennung** (`carryNames`, `carryBody`). Die Namen wandern über die Verläufe (History) von Vereinigen und Zusammenfassen auf das Ergebnis; es wird nichts nach der Lage geraten.
   - Wo Teile des Körpers und des Prismas eins werden, **gewinnt der Name des Körpers** (seine Namen werden zuerst vergeben, Namen des Schritts zuletzt).
   - Zerteilt das Vereinigen eine Fläche, bekommt jedes Teil den Namen mit angehängtem `#1`, `#2` … (nach Lage geordnet).
   - Kommen die Teile wieder zu einer Fläche zusammen, **trägt sie ihren ursprünglichen Namen** wieder (ohne `#`).
   - Eine Fläche, die der Schritt entfernt (die Startfläche, wo sie am Körper liegt), verliert ihren Namen.
   - Beispiel: Wird die Oberseite eines Quaders noch einmal extrudiert, ist die Seitenfläche weiter `f2:side:l2`, jetzt über die ganze Höhe.
   - Findet ein Teil keinen Namen, scheitert der Schritt mit `kernel_failed`, statt einen Namen zu erfinden.

Scheitert ein Schritt, bleibt er in der Zeitleiste stehen und der Körper behält den Stand des letzten erfolgreichen Schritts; spätere Schritte, die ihn brauchen, scheitern mit `upstream_failed`.

## 4.3 Protokollfelder und Fehlercodes (Protokollversion 5)

Quelle: `protocol/engine-protocol.json` (`protocol.version` = 5); daraus erzeugt `protocol/generate.mjs` den C++- und den TypeScript-Code.

| Feld | Typ | Bedeutung |
|---|---|---|
| `BodyFace.plane` | `FacePlane`, optional | Bei einer ebenen Fläche (`surface` = `plane`) ihre Ebene, für Vorschau und Griffe; bei jeder anderen Fläche fehlt das Feld. |
| `FacePlane.point` | `Vec3` | Ein Punkt auf der Fläche selbst (der Flächenschwerpunkt, wenn er auf der Fläche liegt, sonst der nächste Punkt der Fläche auf einem 32 × 32-Raster; `planeOfFace`). |
| `FacePlane.normal` | `Vec3` | Einheitsnormale, aus dem Material heraus. Eine positive `distance` wächst in diese Richtung. |
| `StepStatus.inputPlane` | `FacePlane`, optional | Bei einer Flächen-Extrusion die Ebene der Eingangsfläche so, wie der Körper unmittelbar vor dem Schritt war (ein Vereinigen verbraucht die Fläche meist). Vorhanden, sobald die Fläche gefunden und eben war, auch wenn der Schritt später scheitert; fehlt bei Skizzeneingang, `face_not_found`, `face_not_planar` und `upstream_failed`. Unabhängig von Distanz, Ausdehnung und Operation des Schritts. |

| Fehlercode | Wann | `refs` / `values` |
|---|---|---|
| `face_not_found` | Der Körper hat die Fläche an dieser Stelle der Zeitleiste nicht (ein früherer Schritt hat sie entfernt oder zerteilt). Nie geraten; die Fläche muss neu gewählt werden. | `refs`: Körper-Id, Flächenname |
| `face_not_planar` | Die Fläche ist nicht eben. | `refs`: Körper-Id, Flächenname |
| `join_disjoint` | Das Extrudat berührt den Zielkörper nicht; das Ergebnis wären getrennte Volumenkörper. | `refs`: Zielkörper; `values`: `solids` |
| `extent_exceeded` | Eine gelöste Skizze oder ein gebauter Körper reicht weiter als `maxModelExtentMm` vom Ursprung, obwohl jeder Wert des Dokuments innerhalb der Grenze liegt. Die Skizze gilt als nicht gelöst (Status `failed`, Geometrie wie gesendet) und hat keine Flächen; die Extrusion baut nichts. | `refs`: Skizzenelement oder Körper; `values`: `extent` (größter erreichter Betrag, mm), `allowed` (mm) |
| `join_adds_nothing` | Das Extrudat liegt im Zielkörper; das Vereinigen fügt kein Material hinzu (z. B. eine Fläche mit negativer Distanz in den eigenen Körper). | `refs`: Zielkörper; `values`: `volume`, `targetVolume` |
| `upstream_failed` | Ein Schritt, auf dem dieser aufbaut, ist gescheitert (auch: die Fläche stammt von einem Schritt, der im selben Neuaufbau scheiterte, oder der Körper fehlt). | `refs`: der gescheiterte Schritt |

## 4.4 Fehler in Baum und Zeitleiste

Quelle: `app/src/model/step-failures.ts`. Baum und Zeitleiste lesen die Schrittzustände der Engine (`ModelView.steps`, Typ `StepStatus`) und fragen nur diese beiden Funktionen:

- `stepFailure(steps, featureId)` liefert den Fehler eines Schritts oder `null`, wenn er nicht scheiterte (Zustand `ok`, `warning`, `skipped` oder nicht in der Antwort).
- `stepFailures(steps)` liefert alle gescheiterten Schritte in der Reihenfolge der Zeitleiste.

Ein `StepFailure` hat vier Felder:

| Feld | Bedeutung |
|---|---|
| `featureId` | Der Schritt selbst. |
| `problem` | Die eigene Antwort der Engine für diesen Schritt. |
| `cause` | Der Schritt, dessen eigenes Problem es ist: Bei `upstream_failed` folgt die Funktion den `refs` bis zum ersten Schritt, der aus eigenem Grund scheiterte (Schleifen brechen ab). So zeigt eine lange Kette auf den einen Schritt, den man beheben muss. |
| `causeProblem` | Das Problem dieses Verursachers (gleich `problem`, wenn der Schritt aus eigenem Grund scheiterte). |
