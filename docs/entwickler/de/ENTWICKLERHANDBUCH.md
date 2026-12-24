---
title: "HalfCube"
subtitle: "Entwicklerhandbuch"
tagline: "Aufbau, Bau und Konventionen für Entwickler"
status: "Entwurf"
copyright: "© 2026 SushiFlux"
lang: "de"
---

# 1 Über dieses Handbuch

HalfCube befindet sich in früher Entwicklung. Dieses Handbuch wächst mit dem Code. Es richtet sich an Entwickler, die den Quelltext verstehen oder erweitern wollen. Bisher beschreibt es:

- die Update-Funktion des Windows-Programms (Kapitel 2),
- die Projektdatei `.hcube` mit Container, Manifest, Netz- und Formdateien, dem Inhalt von `history.json` (Komponenten, Formeln, Bedingungen, Anzahlen als Formeln), der automatischen Sicherung mit Wiederherstellung und den Dateibefehlen im Befehlsregister (Kapitel 3),
- das Extrudieren einer Körperfläche und die Skizze auf einer ebenen Körperfläche (Kapitel 4 und 5),
- das Fundament für neue Schrittarten: das Protokoll in Teilen (Kapitel 6), das Register der Schrittarten in der Engine (7), die Benennung (8) und den Abbruch in OCCT (9), das Register der Schrittarten in der App (10), die Register der Skizzenformen und Zeichenwerkzeuge (11), den Dialograhmen und die Werkzeugleiste (12), die Ausdrücke (13) und das Bearbeiten der Zeitleiste (14),
- die Ansicht: den Knopf „Gegenseite“ und die Durchsicht auf Tastendruck (Kapitel 15),
- die Leertaste „Letzte Aktion wiederholen“ (Kapitel 16),
- **wie du eine neue Schrittart von Anfang bis Ende anlegst** (Kapitel 17),
- die Kurvenarten der Skizze mit Protokoll 9: Bögen, Ellipsen, Splines, Kegelschnitte, Text, Spiegeln und Anordnen, die Abbildung auf den Löser, die Bereiche und die App (Kapitel 18 bis 20),
- die Skizzenwerkzeuge zum Ändern (Stutzen, Verlängern, Unterbrechen, Abrunden, Fase, Verschmelzkurve, Versatz, Kopieren, Verschieben, Skalieren, Anordnung bearbeiten): das Protokoll mit Ellipsenbogen, Maß `offset` und Befehl `sketch.curveOps` (Kapitel 21), die Engine mit Schnittstellen, Näherung, Löser und Wächtern (22), die Ändern-Naht der App (23), der Regelkern (24) sowie Befehle, Feldfehler und Hinweise (25),
- die Abhängigkeiten der Skizze : die Arten `curvature` und `polygon`, `explain` und `proposals` mit `explained`, `dropped` und `proposalsCut`, die Nachprüfung nach dem Lösen (Kapitel 26), die Engine mit Krümmungsklasse, Erklärung, Vorschlägen und der Regel für Verbindungsstellen (27) und die App mit dem Register der Abhängigkeits-Werkzeuge, den Symbolen, der Automatik und der Diagnose (28),
- die Körperschritte : das Protokoll mit zwanzig neuen Schrittarten, der Feldgruppe `BodyOperation`, `GeomRef` und den Projektionen der Skizze (Kapitel 29), die Wege im Geometriekern (30) und die App mit einem Ordner je Art, dem Dialograhmen, der Werkzeugleiste, der Konstruktionsanzeige und den Projektionswerkzeugen (31).
- die Konstruktion: zwölf neue Methoden für Ebenen, Achsen und Punkte, das Koordinatensystem, Schnittpunkte, die Richtung beim Namen und das Verdicken aus Stücken (Kapitel 33),
- Prüfen: das Werkzeug Messen, acht neue Analysearten, Netzkörper aus STL- und OBJ-Dateien, gehaltene Netze, die Korrektur des Zip-Lesers, der Schnitt an den Schattenrändern und die Namen mit `combine_many` und `absorbed` (Kapitel 34),
- Material, Darstellung, Stückliste, Export: die optionalen Dokumentfelder für Material und Darstellung, die Masse mit dem Steiner-Satz, die Stückliste mit CSV-Datei, der Export mit seinen Sicherheitsregeln, die Vorschaukugel und die Umgebung für Metall und die Vererbung (Kapitel 35),
- Kopieren und Einfügen mit Strg + C und Strg + V: die Befehle `clipboard.copy` und `clipboard.paste` und ihre Regeln (Kapitel 32).
- die Programm-Einstellungen: die SQLite-Datei im Datenordner, die schmale IPC-Schnittstelle, Schäden an der Datei und die einmalige Übernahme aus dem früheren localStorage (Kapitel 36),
- die verschiebbaren Bereiche: Zustand der Anordnung, Ziehen mit Vorschau, Andocken per Tastatur und das Speichern unter `panels.layout` (Kapitel 37),
- das Ringmenü der rechten Maustaste: die Regeln für kurzer Klick, Strich und gehaltene Taste, die Dateien, die Anbindung und die Tests (Kapitel 38).
- die Befehlssuche der Taste S und des Suchfelds der Titelleiste: der Katalog aus den Registern der Werkzeugleiste, die Suchregeln, die Zuletzt-benutzt-Liste und die Ein-Abfrage-Regel (Kapitel 39),
- die Linienstile der Einstellungsseite „Darstellung → Linien“: die eine Quelle aus Thema und Einstellung, der Speicher je Thema und Modus, die Strichart-Regeln und der Dialog mit fester Größe (Kapitel 40),
- die Tastaturbelegung der Einstellungsseite „Tastatur“: eine Quelle für alle Tastengriffe, was eine Taste ist, Geltungsbereiche und Konflikte, die Aufnahme in der Zeile, die Vorlagen und der Speicher (Kapitel 41),
- die Leistung der 3D-Ansicht: Messung, Regeln für flüssiges Drehen, Silhouetten-Kandidaten im Worker und Klicken auf großen Modellen (Kapitel 42),
- die Sandbox der Engine unter Windows: Starter, Stufen von LPAC bis Job, Job-Grenzen, Ordnerrecht, AppContainer-Profil, Schalter und Messwerte (Kapitel 43),
- Netze mit Float64-Ursprung je Körper (Protokoll 10): die Ursprungsregel, die Engine-Seite und die 64-Bit-Modellkoordinaten der App (Kapitel 44).
- die Regressionstests des Lösers: der Katalog gegen die Engine, die Zeitschwellen und die Messung großer zusammenhängender Gruppen (Kapitel 45).
- der geschlossene Regressionssatz der Benennung und der Leistungstest mit vielen Schritten (Kapitel 46),
- der größte Wert eines Schrittwerts: der Befehl `model.maxValue`, die Suche durch Halbieren aus dem Zwischenspeicher, das Weichen vor neueren Befehlen und Regler und Zeile in den Dialogen (Kapitel 47).
- der Export der Geometrie: 3MF, STL, OBJ, STEP, IGES und DXF aus der Engine, die Tabelle der Formate, die Prüfung des Inhalts und der Fehlercode `HC-EXPORT-007` (Kapitel 48),
- die 3D-Kurven: Schnitt, Projektion, Kantenzug und Spline durch Punkte als eigener Schritt, Namen der Stücke, Pfad und Leitkurve, Linienart und Tiefe (Kapitel 49),
- den Import: STEP, IGES, 3MF, STL und OBJ, die Härtung der Leser und die Formdateien im Container (Kapitel 50),
- 3D drucken: 3MF an den Slicer (Kapitel 51),
- die Komponenten: der Baum im Dokument, die Reihenfolge der Körper eines Schritts, was die Engine davon sieht, die aktive Komponente und die Befehle `component.*` (Kapitel 52),
- das Handbuch und die Hilfe im Programm: das HTML-Handbuch, seine Abschnittskennungen und Clips, wie das Programm es ausliefert, der Bereich neben der 3D-Ansicht, die Karten an den Werkzeugen, die Einführung mit den Hinweisen und was du tust, wenn du ein Werkzeug anlegst (Kapitel 53),
- die npm-Skripte im Überblick (Kapitel 54),
- die Übersicht über das Ganze: Hauptprozess, Seite und Engine und wie sie miteinander sprechen (Kapitel 55), der Aufbau der Verzeichnisse (56),
- das Bauen der Engine und der App und das Starten der Entwicklungsumgebung (Kapitel 57), die Teststufen im Ganzen (58),
- das Farb- und Themensystem mit der Kontrastprüfung (Kapitel 59) und das System der Texte und Übersetzungen (60),
- das Info-Fenster mit der erzeugten Liste der Drittbausteine und die Funktionsübersicht (Kapitel 61), das Willkommensbild mit der Einrichtung des Installers (62),
- die Wahl der Anzeige und des Renderers (WebGPU oder WebGL 2) und die Größe der Oberfläche (Kapitel 63),
- die Sicherheit im Überblick: Fensterhärtung, Kopfzeilen und Inhaltsrichtlinie, die Brücke, die Engine und das gepackte Programm (Kapitel 64),
- die Browser-Demo: die Engine als WebAssembly-Modul, die Liste der offenen Werkzeuge, das Ausliefern und der Austausch der Bibliotheken (Kapitel 65),
- „Fehler melden“: der Bericht, das Entfernen von Namen und Pfaden, das Senden aus dem Hauptprozess und der Vermittler zum Discord-Forum (Kapitel 66),
- Bilder rendern: Nachrichten, Szene, Licht, Kamera, Ablage der Bilder, Prozess, Fehlercodes und Befehle (Kapitel 67).

Die Protokollversion, von der dieses Handbuch ausgeht, ist 10, das Dokumentformat 7 (4, 5 oder 6, wenn das Dokument nicht mehr braucht, 3.14).

Dieses Handbuch beschreibt, was im Code steht. Wo eine Stelle nicht geprüft werden konnte, steht das an dieser Stelle.

# 2 Update-Funktion (Windows-Programm)

Die Update-Funktion gibt es nur im Windows-Programm.

## 2.1 Überblick

| Teil | Ort | Aufgabe |
|---|---|---|
| Update-Dienst | `desktop/src/updates/service.ts` | Hält den einen Update-Zustand des Programms im Hauptprozess und führt die Übergänge aus. Sucht nie von selbst. |
| Velopack-Adapter | `desktop/src/updates/velopack-adapter.ts` | Einzige Datei, die das npm-Paket `velopack` lädt. Hinter der Schnittstelle `VelopackAdapter`, damit der Dienst mit einer Attrappe getestet wird. |
| Update-Quelle | `desktop/src/updates/feed.ts` | Der feste Feed des Kanals auf GitHub oder, für Tests, ein lokaler Ordner oder Server. |
| Gewählter Kanal | `desktop/src/updates/channel-choice.ts` | Merkt sich den Kanal, dem die Installation folgt (`update-channel.json`). |
| Versionsabbildung | `desktop/src/updates/version-map.ts` | Bildet die dreiteilige Paketversion auf die fünfteilige Kennung ab. |
| IPC | `desktop/src/updates/updates-ipc.ts`, `desktop/src/preload.ts` | Die IPC-Kanäle zwischen Seite und Hauptprozess. |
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
- Prüfsummenfehler erkennt der Dienst am Wortlaut von Velopacks Fehlertext (`HC-UPDATE-002`), andere Downloadfehler sind `HC-UPDATE-003`. `001` ist die Suche, `004` das Anwenden, `005` der Wechsel des Kanals. Jeder Fehler trägt `detail` (englisch, unübersetzt), Zeitpunkt und Kanal.
- Eine Suche bricht nach 10 s ab (`DEFAULT_CHECK_TIMEOUT_MS`).
- `setChannel` wartet eine laufende Suche ab, lehnt während eines Downloads ab, lädt den Adapter für den neuen Kanal und speichert die Wahl. Erst wenn beides gelungen ist, gilt der neue Kanal. Ein bereites Update bleibt nur, wenn der neue Kanal es bekommt (`channelReceives`: der eigene Kanal und jedes Release); sonst wird die Phase `none`, und eine Vormerkung entfällt. Gesucht wird dabei nicht.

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
| `channel` | Seite → Haupt | `setChannel("release" \| "beta" \| "nightly")` → `ChannelChangeResult` |

`updates-ipc.ts` lässt nur den Hauptframe der eigenen Seite zu (`isTrustedFrame`) und prüft Argumente erneut. `preload.ts` stellt die Schnittstelle als `DesktopBridge.updates` bereit.

## 2.4 Velopack-Einstellungen

- `installer/app/entry.cjs` ruft `VelopackApp.build().setAutoApplyOnStartup(false).run()`. Standardmäßig würde Velopack ein geladenes Paket beim nächsten Start von allein anwenden.
- Quelle ist `HttpSource` mit der Adresse des festen Feeds (siehe „Feste Feeds je Kanal“), nie eine bloße Zeichenkette: Aus einer github.com-Adresse würde Velopack die GitHub-Quelle machen, und die liest nur die zehn neuesten Releases des ganzen Repositories.
- `UpdateOptions` werden immer übergeben: `ExplicitChannel` (der Kanal, dem die Installation folgt) und `AllowVersionDowngrade: false`. Jedes Update ist das Vollpaket; der Adapter reicht Velopack nie Deltas weiter.
- `velopack` ist in `vite.desktop.config.ts` als extern markiert und wird erst nach der Prüfung `app.isPackaged` zur Laufzeit geladen.
- Installation pro Nutzer in `%LOCALAPPDATA%\HalfCube`. Nur dort schreibt `Update.exe` ohne Administratorrechte.
- Versionsabbildung (Velopack nimmt nur dreiteiliges SemVer 2): Release `2026.11.12`, Beta `2026.11.12-beta.13.557`, Nightly `2026.11.12-alpha.13.557`. Die Anzeige bleibt fünfteilig. Bei einem Release liest `version-map.ts` die fehlenden zwei Teile aus der ersten gestempelten Überschrift der Release-Hinweise.
- **Der Kanal kommt mit dem Installer und lässt sich in den Einstellungen wechseln.** Ein einziger Wert `$Channel` in `scripts/build-installer.ps1` wird in die Bündel eingebacken (`HALFCUBE_CHANNEL`, daraus `currentVersion().channel`), an `vpk pack --channel` gegeben und in die `payload.json` des Setups geschrieben. Nach `vpk pack` liest das Bauskript den `<channel>` aus dem fertigen Paket zurück und bricht bei einer Abweichung ab. Beim ersten Start schreibt `followedChannel` den Kanal des Baus in `update-channel.json`; danach gilt nur noch diese Datei.
- **Warum eine eigene Datei:** Ein Release erreicht jeden Kanal. Wer Nightly folgt und ein Release installiert, hat danach ein Paket mit `<channel>release</channel>`. Ohne `ExplicitChannel` würde Velopack ab dann nur noch Releases anbieten. Die Datei liegt in der Installation neben `Update.exe`: Ein Update ersetzt nur `current`, die Wahl bleibt also. Ein Setup, das über eine Installation läuft, beginnt mit einem leeren Ordner, dann gilt der Kanal dieses Setups. Eine Deinstallation entfernt sie.
- **Reihenfolge über die Kanäle:** Von demselben Commit steht das Release über der Beta und die Beta über der Nightly, ein höherer Commit immer darüber. Velopack nimmt die höchste Version des Feeds und bietet sie nur an, wenn sie neuer als die installierte ist. Ein Wechsel zu einem ruhigeren Kanal heißt deshalb: warten, bis dort eine neuere Version erscheint.

### Feste Feeds je Kanal

Drei GitHub-Releases dienen nur dem Updater: `feed-nightly`, `feed-beta` und `feed-release`. Jedes enthält `releases.<Kanal>.json` und die Vollpakete, die diese Datei nennt. Das Programm liest `https://github.com/sushiflux/HalfCube/releases/download/feed-<Kanal>/releases.<Kanal>.json`, eine gewöhnliche Dateiadresse ohne API-Grenze.

| Feed | Inhalt |
|---|---|
| `feed-nightly` | Nightlys und Releases |
| `feed-beta` | Betas und Releases |
| `feed-release` | nur Releases |

`scripts/ci/update-feeds.ts` (Regeln in `update-feeds-lib.ts`, GitHub-Zugriff in `update-feeds-store.ts`) hält sie aktuell:

- Die Datei nennt die zehn neuesten Versionen, die neueste zuerst. Nur der neueste Eintrag trägt Release-Hinweise, weil jedes Programm die Datei bei jeder Suche lädt.
- Zusammengeführt wird der alte Feed mit den Feed-Dateien der veröffentlichten Versions-Releases. Ein Lauf holt deshalb nach, was ein früherer nicht geschafft hat, und eine beschädigte oder fehlende Feed-Datei entsteht neu.
- Zuerst die Pakete, zuletzt die Feed-Datei. Sie wird unter `next.releases.<Kanal>.json` hochgeladen und nimmt durch Umbenennen den Platz der alten ein. Scheitert ein Schritt, gilt die alte Datei weiter. Beim Umbenennen fehlt die Datei für einen Augenblick; eine Suche genau dann meldet `HC-UPDATE-001`.
- Ändert sich der Feed während des Laufs, beginnt die Zusammenführung von vorn (höchstens dreimal).
- Versions-Releases und Tags ändert oder löscht das Skript nie. Installierte Versionen, die noch die GitHub-Quelle nutzen, finden ihre Updates dort weiter.
- `prune` entfernt Pakete, die ein Feed nicht mehr nennt, nur aus den drei Feed-Releases. Der Schritt läuft im Workflow nur, wenn die Repository-Variable `PRUNE_UPDATE_FEEDS` auf `true` steht. Ohne ihn wachsen die Feed-Releases mit jeder Version um ein Vollpaket.
- Eine Version zurückziehen: ihr Versions-Release löschen und ihren Eintrag aus den Feed-Dateien nehmen. Bleibt das Versions-Release, trägt der nächste Lauf sie wieder ein.

Die Einstellung „Immutable releases“ des Repositories muss aus bleiben, sonst lassen sich die Feed-Releases nicht mehr ändern.

## 2.5 Lokale Tests

Umgebungsvariable `HALFCUBE_UPDATE_FEED` (gelesen in `desktop/src/main.ts`, ausgewertet in `feed.ts`): ein absoluter Pfad eines vorhandenen Ordners mit Velopack-Dateien oder `http://127.0.0.1:<Port>/`. Alles andere wird ins Log geschrieben und ignoriert, dann gilt GitHub.

Test eines Updates über mehrere Versionen hinweg:

1. `scripts/build-installer.ps1 -FeedDir <Ordner> -VersionId v2026.11.20.1.1` bauen.
2. Das mit zwei weiteren, verschiedenen `-VersionId`-Werten wiederholen. Der Ordner wird nicht geleert und dient als Feed.
3. Das erste Setup installieren und das Programm mit `HALFCUBE_UPDATE_FEED=<Ordner>` starten.

`-VersionId` und `-FeedDir` sind nur für lokale Tests. Mit `-Ci` und bei einem CI-Tag-Bau werden sie abgelehnt. Ein Bau mit `-VersionId` überschreibt die Bündel in `_build`, die die lokale Entwicklungsumgebung nutzt (danach `scripts\dev.ps1 -Neubau`).

Entwicklungsstand: Der Parameter `?updates-demo=…` der Seite zeigt alle Zustände mit erfundenen Daten (`none`, `uptodate`, `found`, `dl`, `ready`, `exit`, `failed`, `faildl`, `newerfail`, `news`). `?updates-demo=newerfail` zeigt ein bereites Update, dessen neueres Update nicht geladen werden konnte (Fehlercode `HC-UPDATE-003`); der Knopf „Erneut versuchen“ gelingt dort. Das Demo-Modul gehört nur zum Kanal `dev` und fehlt in jedem ausgelieferten Bündel (`__HC_UPDATES_DEMO__`).

`&updates-channel=fail` lässt den Wechsel des Kanals mit `HC-UPDATE-005` scheitern.

Tests: `tests/unit/updates/`, `tests/unit/ci/`, `tests/e2e/specs/updates.spec.ts`. `velopack-feed.test.ts` lädt die echte Velopack-Bibliothek und prüft an einer nachgebauten Installation, welche Version jeder Kanal angeboten bekommt, auch über einen Server, der wie GitHub weiterleitet. `update-feeds.test.ts` prüft die Feed-Pflege gegen ein GitHub im Speicher und bricht den längsten Lauf an jeder einzelnen Stelle ab.

### Dauertest der Absturzsicherheit der Engine

`tests/e2e/specs/engine-soak.spec.ts` stellt die Engine über viele Durchläufe auf die Probe. Der Test ist **opt-in**: ohne `HALFCUBE_SOAK=1` wird er übersprungen, ein normaler `npm run test:e2e` läuft ihn nicht mit. Er braucht eine Engine mit Testbefehlen (`diagnostics.crash`, `diagnostics.hang`); ohne sie überspringt er sich.

1. **Engine mit Testbefehlen bauen** (einmal, danach wiederverwenden): `engine/scripts/build-windows.ps1 -TestCommands` baut nach `engine/_build/windows-release-testing/bin/halfcube-engine.exe`. Wer an der Engine arbeitet und den gemeinsamen Ordner nicht überschreiben will, nimmt `-BuildName <name>`.
2. **Starten** (PowerShell):

```
$env:HALFCUBE_SOAK = "1"
$env:HALFCUBE_SOAK_CYCLES = "30"                # Durchläufe, Standard 30
$env:HALFCUBE_SOAK_SEED = "12345"               # Startwert; ohne ihn wird einer gezogen und ausgegeben
$env:HALFCUBE_E2E_ENGINE_EXE = "<Pfad der Testengine>"
node tests/e2e/run.mjs engine-soak
```

Jeder Durchlauf macht echte Arbeit (Quader, Verrundung, ab und zu eine gezeichnete Skizze mit Extrusion über die echten Dialoge, Rückgängig und Wiederholen, Speichern, Neu und Öffnen) und verletzt dann die Engine an einer zufälligen Stelle: von außen beendet (im Leerlauf, mitten in einem langen Befehl, mitten in einer Modelländerung, mitten im Speichern, mitten im Öffnen), von selbst abgestürzt (`abort`, Aufruf über einen Nullzeiger, Ganzzahldivision durch null), eingefroren bis die Lebendprüfung sie ersetzt, hängend und mit „Abbrechen“ gestoppt (mit und ohne Neustart), und dieselbe Arbeit zweimal hängend, bis der Client sie ablehnt (`HC-MAIN-026` / `HC-FILE-007` sind die Anzeigen dazu).

Nach jeder Verletzung prüft der Test: die Sitzung ist wieder bereit und genau ein Engine-Prozess des Programms läuft; das Dokument ist wie vorher (bei einer Änderung, die mit der Verletzung wettlief: vorher oder vorher plus genau dieser Schritt), die Körper der Engine sind genau die des Dokuments, kein Schritt ist als fehlgeschlagen markiert, die Markierung „ungespeichert“ hat sich nicht geändert; ein nicht erfolgtes Speichern lässt die Arbeit ungespeichert und gelingt beim zweiten Versuch; kein Engine-Prozess eines früheren Lebens ist übrig. Am Ende dürfen der Speicher des Hauptprozesses und der Seite nicht unbegrenzt gewachsen sein (Median des letzten Drittels gegen das erste Drittel nach dem Anlauf), und das Programm endet ohne zurückgebliebene Engine.

Der Bericht jedes Laufs (Startwert, je Durchlauf Art, Dauer und Speicherwerte) hängt als `soak-report.json` am Testergebnis (`_build/e2e/test-results/…`). **Grenzen:** Der Hänge-Wächter zählt Abstürze und Hänger je Befehlsinhalt und lehnt denselben Inhalt nach zweien ab; `diagnostics.crash` wird darum je Art höchstens zweimal pro Programmlauf gesendet, alle übrigen Verletzungen tragen je Durchlauf einen eigenen Inhalt. Die Startwerte wiederholen die Wahl von Arbeit und Verletzung, nicht ihr Zeitverhältnis zur Engine.

## 2.6 Release-Weg (CI)

Der Release besteht aus drei Jobs in `.github/workflows/ci.yml`. Sie laufen nur für ein Tag `v*`, nach allen anderen Jobs (`windows`, `web`, `ci-ok`). Die Jobs `linux` und `engine-wasm` laufen seit 2026-12-14 nur auf manuellen Start (`workflow_dispatch`); der Job `linux` (Kompilierprüfung der Engine unter Linux und `npm run check:notices`) gehört damit nicht mehr zu jedem Lauf, weil vorerst nur für Windows gebaut wird; die Drittanbieter-Hinweise prüft man vor einem Nightly, Beta oder Release deshalb lokal mit `npm run check:notices`. Der Aufbau trennt, wer Fremdcode ausführt, von dem, der schreiben darf: Der Job, der `npm ci` und die Projektskripte ausführt, hat nur Leserechte. Von den beiden Jobs mit Schreibrecht führt `release-publish` nichts aus dem Repository aus und `update-feeds` genau ein Skript ohne Abhängigkeiten.

**Job `release-build`** (Windows, `contents: read`, 60 Minuten):

1. Checkout ohne gespeicherte Zugangsdaten. Das annotierte Tag wird mit dem Lese-Token noch einmal ausdrücklich geholt, weil die Plattformzeile im Tag-Objekt steht.
2. `npm ci`, dann `scripts/ci/release.ts info`: prüft das Tag gegen `version.txt`, liest Kanal und Plattformzeile. Nur `windows-desktop` und `all` werden gebaut; bei anderen Zielen endet der Job ohne Veröffentlichung. Ausgaben: Kanal, Titel (die lesbare Version), Vorabversion, Windows ja/nein.
3. `release.ts body` schreibt den Release-Text (nur der Eintrag dieser Version, Englisch, dann Deutsch; ohne Eintrag ein neutraler Text mit Hinweiszeile im Log; ein Eintrag nur in einer Sprache lässt den Job scheitern). `release.ts excerpt` schreibt Velopacks Release-Hinweise (siehe unten).
4. Die Engine kommt als Artefakt aus dem Job `windows`. `scripts/build-installer.ps1 -Ci` baut das Paket, immer als Vollpaket ohne Delta. Der Schritt bekommt kein Token. Das Skript legt in `<OutDir>\release` bereit, was veröffentlicht wird: das eigene Setup, das Paket, eine schlanke `releases.<Kanal>.json` (ohne HTML) und `build-result.json`.
5. Hochgeladen werden zwei Artefakte: `release-files` (der Ordner `release`) und `release-text` (nur `body.md`), Aufbewahrung drei Tage.

**Job `release-publish`** (Ubuntu, `contents: write`, 15 Minuten, kein Checkout, kein npm, kein Projektskript):

1. Lädt beide Artefakte herunter. Ohne Token prüft ein eingebettetes Skript alles, was der Updater später liest: Dateimenge, Dateinamen, Größen und SHA-256-Werte gegen den Feed, die Velopack-Version gegen das Tag (die Zuordnung von Tag zu Kanal und Version ist die von `Get-PackVersion` in `build-installer.ps1`; `tests/unit/ci/release-workflow.test.ts` führt dieses Skript gegen Beispieldateien aus). Bei einem Fehler wird nichts veröffentlicht.
2. Mit `gh`: Ein veröffentlichtes Release desselben Tags stoppt den Job, ein Entwurf eines früheren Laufs wird ersetzt. `gh release create --draft` mit den Dateien, dann `gh release edit --draft=false`. Der Updater sieht nie ein halb gefülltes Release.
3. Zum Schluss ruft der Job die Feed-Datei öffentlich ab (bis zu sechs Versuche). Geprüft wird nur, dass sie erreichbar ist. Der Inhalt wurde vorher geprüft.

**Job `update-feeds`** (Ubuntu, `contents: write`, 45 Minuten, nach `release-publish`): checkt nur `scripts/ci` und `branding` aus, ohne gespeicherte Zugangsdaten und ohne npm, und ruft `update-feeds.ts update` auf (Regeln in Abschnitt 2.4, „Feste Feeds je Kanal“). Danach liest `verify` die Feeds ohne Token über die öffentliche Adresse. Das Token steht nur in den Schritten, die Releases ändern. Es läuft immer nur ein solcher Job, weil ein Release alle drei Feeds ändert. Ein Fehler hier lässt das Versions-Release unberührt; „Re-run failed jobs“ holt nach, was fehlt.
4. Pro Kanal läuft nur ein Veröffentlichen gleichzeitig (`concurrency`, ohne Abbruch). Ein wartender Lauf je Gruppe: Von drei Tags eines Kanals kurz nacheinander fällt das mittlere weg, dann das Tag erneut schieben.

`vpk upload github` wird nicht benutzt: Es lädt Velopacks nacktes Setup mit hoch und macht die Hinweise des Pakets zum Release-Text. Der einzige Download im Release ist das eigene Setup.

### Härtung des gepackten Programms (Electron-Fuses)

`scripts/build-installer.ps1` setzt direkt nach dem Packen mit `@electron/fuses` (MIT, nur Bauwerkzeug) in der `HalfCube.exe` des Programmordners: `RunAsNode`, `EnableNodeOptionsEnvironmentVariable` und `EnableNodeCliInspectArguments` aus, `OnlyLoadAppFromAsar` und `EnableEmbeddedAsarIntegrityValidation` an. Das Programm liegt dafür in `resources\app.asar`, und der Packager (`@electron/packager`) schreibt den Hash des Asar-Kopfes als Ressource in die Exe. `scripts/ci/electron-fuses.ts` (Logik in `electron-fuses-lib.ts`) setzt die Fuses und liest sie zurück, prüft `app.asar`, dass kein loser Ordner `resources\app` daneben liegt und dass der eingebettete Hash zum Asar passt. Nach `vpk pack` läuft dieselbe Prüfung noch einmal an der Exe, die im Vollpaket steckt. Eine Abweichung stoppt den Bau. Nur die gepackte Kopie ist betroffen: das Electron aus `node_modules`, das `scripts\dev.ps1` und die End-zu-Ende-Tests starten, behält seine Voreinstellungen (Playwright braucht die Debug-Argumente). Von Hand: `node scripts/ci/electron-fuses.ts check <Programmordner oder Exe>`. Die Fuses schützen vor Manipulation erst zusammen mit der Code-Signierung, weil der Installationsordner dem Nutzer heute beschreibbar bleibt. Tests: `tests/unit/ci/electron-fuses.test.ts`.

### WebAssembly-Probebau

Der Job `engine-wasm` in `.github/workflows/ci.yml` baut die Engine mit Emscripten (Container `emscripten/emsdk`, Tag und Digest in `EMSDK_IMAGE`, dasselbe in `engine/scripts/build-wasm.ps1`) nur zur Probe: ohne Tests, ohne Paket, ohne Veröffentlichung, damit der Code bis zur Browser-Demo nicht auseinanderläuft. Ablauf: `scripts/ci/build-wasm-linux.sh` startet den Container, `engine/docker/wasm-build.sh` baut OCCT statisch für WebAssembly (zwischengespeichert unter `engine/_build/occt-wasm-install`, Schlüssel aus `scripts/ci/occt-key.mjs wasm` und `EMSDK_KEY`) und dann `engine/src/platform/main_wasm.cpp` mit den Zweigen `EMSCRIPTEN` in `engine/CMakeLists.txt`. Sein erster grüner Lauf auf GitHub war am 2026-12-14; seit demselben Tag läuft er wie `linux` nur auf manuellen Start (`workflow_dispatch`) und gehört weder zu `ci-ok` noch zu den Release-Jobs, weil vorerst nur für Windows gebaut wird. Ist das statische OCCT gebaut, scheitert aber die Engine, gibt `scripts/ci/build-wasm-linux.sh` das OCCT trotzdem heraus, damit der Cache es behält und der nächste Lauf diesen Bau spart. Die Engine läuft in WebAssembly einfädig (kein Abbrechen während einer Rechnung, kein Ping dabei). Die Engine der Browser-Demo baut dasselbe Skript mit `-Demo` (Kapitel 65). Tests: `tests/unit/ci/wasm-probe.test.ts`.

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

# 3 Projektdatei .hcube

Eine HalfCube-Projektdatei (`.hcube`) ist ein ZIP-Container mit dem Dokument als Text. Dieses Kapitel beschreibt das Dateiformat so, wie es im Code steht, für das heutige Dokumentformat 7 (geschrieben wird die kleinste Version, die reicht, ab 4) und die älteren Versionen, die der Leser noch liest (3.14): Aufbau des Containers (3.2), Manifest, Prüfsumme, Lese- und Schreibregeln, Grenzen, Fehlercodes, atomares Speichern, Sperrdatei, Pfad-Token, Schließschutz, automatische Sicherung mit Wiederherstellung und die Dateibefehle im Befehlsregister. Der Inhalt von `history.json` (Komponenten, Formeln, Bedingungen und Formeln für Anzahlen eingeschlossen) steht in 3.18. Quelle der Wahrheit sind der Code der Engine (`engine/src/file/`), die Protokolldateien unter `protocol/` und die Regeln der App (`app/src/document/`), nicht andere Dokumente.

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
| Automatische Sicherung | `app/src/files/autosave.ts`, `autosave-host.ts`, `autosave-writer.ts`, `backup-pack.ts`, `plain-pack.ts` | Planer, Verdrahtung, Übergabe an den Hauptprozess und das Packen der Sicherung (3.15). |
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
  Z --> M["meshes/Prüfsumme.bin<br/>deflate Stufe 1, je Netzdatei"]
  Z --> S["shapes/Prüfsumme.brep<br/>deflate Stufe 1, je Formdatei"]
  Z -.-> D["cache/<br/>nicht geschrieben"]
```

*Abbildung 3.2: Einträge des Containers.*

| Eintrag | Methode | Inhalt |
|---|---|---|
| `manifest.json` | stored | Erkennung der Datei und Metadaten (siehe 3.3). Immer der erste Eintrag. |
| `history.json` | deflate | Der Dokumenttext (Feature-Verlauf) genau so, wie die Seite ihn übergeben hat. |
| `thumbnails/preview.png` | stored (PNG ist schon komprimiert) | Vorschaubild; nur wenn die Seite eines mitgeschickt hat. |
| `meshes/<Prüfsumme>.bin` | deflate, Stufe 1 | Die Netzdatei eines Schritts `meshImport`, unverändert wie eingefügt, je Prüfsumme einmal. Die Prüfsumme im Namen ist SHA-256 über die Bytes der Datei (64 Kleinbuchstaben-Hexzeichen). Seit Dokumentformat 3 (`engine/src/file/project_file.hpp`). |
| `shapes/<Prüfsumme>.brep` | deflate, Stufe 1 | Die Formdatei eines Schritts `cadImport` (Kapitel 50), genauso benannt. Seit Dokumentformat 3. |
| `cache/` | – | Reserviert für berechnete Geometrie. Die Engine schreibt **keinen** Eintrag dafür (auch keinen leeren Ordner). Sein Format ist nicht entschieden; der Verlauf mit den Netz- und Formdateien allein genügt immer. Der Leser liest nur die oben genannten Einträge, zählt unbekannte aber für die Grenzen mit. |

Es gibt keine ZIP-Kommentare, keine Extra-Felder und keine Verschlüsselung.

## 3.3 manifest.json

Der Text hat feste Schlüsselreihenfolge, zwei Leerzeichen Einrückung und einen Zeilenumbruch am Ende. Für dasselbe Dokument ist er immer derselbe Text, und er liest sich gut in einem Diff. Das Manifest bleibt eingerückt (`m.dump(2)` in `project_file.cpp`); `history.json` wird dagegen ohne Einrückung geschrieben (3.5).

```json
{
  "format": "<Wert der Konstante documentFormatId>",
  "formatVersion": 2,
  "generator": { "name": "HalfCube", "version": "<Programmversion, fünfteilig>" },
  "documentId": "<Id aus history.json>",
  "historyDigest": "<64 Kleinbuchstaben-Hexzeichen>",
  "thumbnail": "thumbnails/preview.png"
}
```

| Feld | Typ | Bedeutung |
|---|---|---|
| `format` | Text | **Formatkennung.** Daran erkennt HalfCube seine Dateien am Inhalt statt an der Endung. Der Wert ist die Protokollkonstante `documentFormatId` (`protocol/engine-protocol.json`). Fehlt das Feld oder weicht der Wert ab, ist die Datei keine HalfCube-Datei (`not_a_project_file`, `HC-FILE-003`). Die Konstante darf nach einer veröffentlichten Version nie geändert werden, sonst würden ältere Dateien nicht mehr erkannt. |
| `formatVersion` | ganze Zahl ≥ 1 | Formatversion der Datei. Gleich dem Feld `format` in `history.json`; nur mit gerenderten Bildern (`pictures`) ist sie `10` und darf größer sein als dort. Geschrieben wird die kleinste Version, die reicht: `10` mit Bildern oder ihren Einstellungen (`documentFormatRender`), sonst `9` mit Teilen aus Dateien (`documentFormatLinks`), sonst `8` mit Animationen (`documentFormatAnimations`), sonst `7` mit Handversatz der Explosionsansicht (`documentFormatExplode`), sonst `6` mit Verbindungen, sonst `5` mit Vorkommen, sonst `4` (`documentFormatPlain`), 3.14. |
| `generator.name` | Text | Programmname des Schreibers (Markenname). |
| `generator.version` | Text | Version des schreibenden Programms. Der Leser meldet sie als `writtenBy`, damit Meldungen sie nennen können. Fehlt sie, bleibt `writtenBy` leer. |
| `documentId` | Text | Id des Dokuments; muss gleich dem Feld `documentId` in `history.json` sein. Der Schreiber verlangt einen nicht leeren Text. |
| `historyDigest` | Text | Prüfsumme über `history.json`, siehe 3.4. 64 Kleinbuchstaben-Hexzeichen, sonst `damaged_project_file`. |
| `thumbnail` | Text, optional | Eintragsname des Vorschaubilds. Fehlt das Feld, hat die Datei keines. Nennt es einen Eintrag, der nicht da ist, ist die Datei beschädigt. |
| `pictures` | Liste, optional | Die gerenderten Bilder des Projekts, ältestes zuerst: Prüfsumme, Größe, Zeitpunkt, Stimmung, Qualität, Samples, ohne Hintergrund, abgebrochen (`ProjectPicture`). Jedes liegt ungepackt als `pictures/<Prüfsumme>.png` im Container. Die Bilder gehören nicht zum Verlauf: `historyDigest` hängt nicht von ihnen ab (67.5). |
| `savedAt` | Text, optional | Der Leser kennt das Feld (UTC, ISO 8601) und meldet es als `savedAt`. **Der Schreiber schreibt es nicht**, damit zwei Speicherungen desselben Dokuments gleiche Bytes liefern (siehe 3.6). |

Unbekannte weitere Felder ignoriert der Leser. Das Manifest darf höchstens `maxManifestBytes` groß sein.

`packProject` schreibt `format`, `formatVersion`, `generator`, `documentId`, `historyDigest` und, mit Vorschaubild, `thumbnail` (`manifestText` in `project_file.cpp`). Die Seite schreibt für eine kleine Sicherung ein Manifest mit denselben Feldern ohne `thumbnail` selbst (3.15).

## 3.4 Prüfsumme des Verlaufs (historyDigest)

`historyDigest(history)` in `project_file.cpp`:

1. SHA-256 beginnt (Boost.Hash2).
2. Die Bytes der Konstante `historyDigestContext` (Protokoll) kommen hinein. Der Wert steht nur dort.
3. Ein Nullbyte (`0x00`) trennt Konstante und Text.
4. Die **gespeicherten Bytes** von `history.json` kommen hinein, ohne Umformung.
5. Das Ergebnis wird als 64 Kleinbuchstaben-Hexzeichen geschrieben.

Die Konstante trennt diese Prüfsumme von anderen SHA-256-Werten über dieselben Bytes. Auch sie darf nach einer veröffentlichten Version nie geändert werden, sonst ließen sich ältere Dateien nicht mehr prüfen. Der Leser rechnet über die entpackten Bytes nach und vergleicht; ein Unterschied ist `damaged_project_file`. Die Engine formt den Text nie um: Wer den Verlauf liefert (`serializeDocument` in der Seite), liefert auch den endgültigen Text.

## 3.5 history.json

`history.json` ist der Dokumenttext nach `protocol/document.schema.json`: ein JSON-Objekt mit mindestens dem ganzzahligen Feld `format` (Formatversion) und dem nicht leeren Textfeld `documentId`. `serializeDocument` bringt die Schlüssel in die Reihenfolge der Typbeschreibung und schreibt den Text ohne Zeilenumbrüche und ohne Einrückung (`JSON.stringify` ohne Abstandsargument): Beides machte mehr als die Hälfte des Textes eines großen Dokuments aus und zählt zu `maxHistoryBytes` (3.8). Dateien, die noch mit Einrückung geschrieben wurden, liest die Engine genauso.

Die Engine prüft nur, was sie für den Container braucht: gültiges UTF-8-JSON (strenges Lesen, 3.7), ein Objekt, `format` und `documentId`, dazu die Felder `type` und `checksum` der Schritte `meshImport` und `cadImport` (`namedFiles` in `project_file.cpp`). **Das Dokumentschema prüft sie weder beim Packen noch beim Entpacken**; das tun `assertValidDocument` in der Seite und der Befehl `model.sync`. Was in `history.json` steht und welche Regeln dafür gelten, beschreibt 3.18.

## 3.6 Schreiben (document.pack)

`document.pack` bekommt im Payload den Text von `history.json`, optional ein PNG und optional die Netz- und Formdateien (Feld `meshes`, je Eintrag Prüfsumme und Bytes). Es antwortet mit den Bytes der Datei, `formatVersion` und `historyDigest`. Prüfungen in dieser Reihenfolge (`packProject`):

1. `history.json` höchstens `maxHistoryBytes` (sonst `limit_exceeded`, `historyBytes`).
2. Vorschaubild höchstens `maxThumbnailBytes`, mit PNG-Signatur und Bildkopf (sonst `bad_message`), Breite und Höhe je höchstens `maxThumbnailPixels`.
3. Strenges JSON-Lesen von `history.json` (Fehler: `bad_document`), Objekt, ganzzahliges `format`.
4. `format` größer als `documentFormat`: `unsupported_document`. Sonst eine andere als die kleinste, die reicht (3.14): `bad_document`.
5. `documentId` ist ein nicht leerer Text.
6. Netz- und Formdateien (`meshesToPack`): Jede gesendete Prüfsumme besteht aus 64 Kleinbuchstaben-Hexzeichen und kommt nur einmal vor (sonst `bad_message`). Jede Prüfsumme, die ein Schritt `meshImport` oder `cadImport` nennt, muss unter den gesendeten sein (sonst `bad_document`: Die Datei würde das Netz verlieren); jede Datei hat höchstens `maxMeshBytes` (`limit_exceeded`, `meshBytes`), und ihre Bytes müssen zur Prüfsumme passen (sonst `bad_message`). Gesendete Dateien, die kein Schritt nennt, bleiben aus dem Container weg; die Seite darf also alles schicken, was sie hat.
7. Anzahl der Einträge höchstens `maxProjectEntries`, Summe der Größen höchstens `maxUnpackedBytes`, Manifest höchstens `maxManifestBytes`; fertige Datei höchstens `maxProjectFileBytes`.

**Deterministisch:** Dieselbe Historie und dasselbe Vorschaubild ergeben dieselben Bytes (für denselben Engine-Build). Dafür gilt:

- feste Eintragsreihenfolge: Manifest, Verlauf, Vorschaubild, dann die Netz- und Formdateien in der Reihenfolge, in der die Zeitleiste sie zuerst nennt (Deflate Stufe 1: Eine höhere Stufe braucht etwa dreimal so lange und macht sie kaum kleiner);
- fester DOS-Zeitstempel 1980-01-01 00:00:00 in jedem Eintrag, kein echter Zeitpunkt;
- „made by“ MS-DOS, Version 2.0, externe Attribute 0, keine Extra-Felder, kein Kommentar;
- Deflate Stufe 6 über Boost.Beast (Portierung von zlib);
- kein `savedAt` im Manifest.

Der Schreiber erzeugt nie ZIP64; wäre es nötig, bräche er mit `std::length_error` ab. Die Grenzen halten das weit entfernt.

**Zurücklesen vor dem Speichern (Seite).** `packDocument` (`app/src/files/pack.ts`) prüft schon vor dem Befehl, dass der Verlauf höchstens `maxHistoryBytes` hat (`HistoryTooLong`, ohne die Engine zu fragen) und dass jede Netzdatei, die das Dokument nennt, da ist (`MeshFileMissing`). `FileEngine.pack` (`app/src/files/file-engine.ts`) liest das fertige Paket danach mit demselben Befehl `document.unpack` und denselben Grenzen wie beim Öffnen zurück (Aufbau, Grenzen, Prüfsummen, Verlauf) und vergleicht das `historyDigest` der Antwort mit dem des Packens. Weicht es ab oder lehnt die Engine die Bytes ab, wird nichts weitergegeben: Das Laufwerk ist bis dahin nicht berührt. Das Dokumentschema prüft dieses Zurücklesen nicht (3.5). Das Speichern (`flow.ts`) und die automatische Sicherung (`autosave-host.ts`) gehen beide hindurch.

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
  TH --> NF["Netz- und Formdateien lesen,<br/>Prüfsumme je Datei prüfen"]
  NF -->|"fehlt oder falsch"| X3
  NF --> OK["Ergebnis: Verlauf, Vorschaubild, Dateien, Metadaten"]
```

*Abbildung 3.3: Reihenfolge der Prüfungen beim Öffnen.*

Einzelheiten:

- **Endsatz:** gesucht nur in den letzten 22 Bytes plus höchstens 65 535 Bytes Kommentar; die Kommentarlänge muss genau bis zum Dateiende reichen. Verzeichnis und Endsatz müssen aneinanderstoßen.
- **Lokalkopf:** muss Kennzeichen, Methode, Namen, CRC und Größen des Verzeichnisses wiederholen (bei Datenbeschreibung auch diese).
- **Überlappung:** Zwei Einträge, die Bytes teilen, sind ein bekannter Weg zu Dekompressionsbomben und werden abgelehnt.
- **Entpacken:** in einen Puffer von genau der angegebenen Größe. Ein Strom, der mehr schreiben will, bricht dort ab. Danach müssen Länge und CRC-32 stimmen.
- **Reihenfolge der Inhalte:** Manifest (Erkennung, dann Formatversion, dann Prüfsumme und Id), dann `history.json` (Prüfsumme, strenges JSON, `format` und `documentId` gleich dem Manifest), dann das Vorschaubild (PNG-Kopf, Größe), dann die Netz- und Formdateien, die `history.json` nennt (`namedFiles`: Schritte `meshImport` und `cadImport`, je Prüfsumme einmal, in der Reihenfolge der Zeitleiste). Fehlt eine Datei oder passt ihr SHA-256 nicht zum Namen, ist die Datei beschädigt (`damaged_project_file`); ist sie größer als `maxMeshBytes`, ist es `limit_exceeded` (`meshBytes`). Weitere Einträge im Container werden nicht gelesen. Die Formatversion wird **vor** der Prüfsumme geprüft, damit eine Datei aus einer neueren Version als neuere Version gemeldet wird.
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
| `pictureCount` | `maxProjectPictures` | 100 | Gerenderte Bilder eines Projekts. |
| `pictureBytes` | `maxPictureBytes` | 100 663 296 (96 MiB) | Ein gerendertes Bild. |
| `picturesBytes` | `maxPicturesBytes` | 134 217 728 (128 MiB) | Alle gerenderten Bilder zusammen. |
| `picturePixels` | `maxPicturePixels` | 8192 | Breite und Höhe eines gerenderten Bilds, je einzeln. |
| `meshBytes` | `maxMeshBytes` | 268 435 456 (256 MiB) | Eine Netzdatei oder Formdatei im Container (beim Packen und beim Lesen; `maxShapeBytes` hat denselben Wert und gilt für `shape.load` und `cad.read`). |
| `unpackedBytes` | `maxUnpackedBytes` | 536 870 912 (512 MiB) | Summe der angegebenen Größen aller Einträge. |
| `compressionRatio` | `maxCompressionRatio` | 1000 | Verhältnis entpackt zu gepackt je Deflate-Eintrag; mehr gilt als Dekompressionsbombe. Gespeicherte Einträge müssen gleiche Größen angeben. |
| `jsonDepth` | `maxJsonDepth` | 64 | Verschachtelung von Arrays und Objekten in Manifest und Verlauf. |
| `modelExtent` | `maxModelExtentMm` | 500 000 (500 m) | Betrag jeder Länge und Koordinate des Modells in mm: Skizzenpunkte, Kreisradien, Längenmaße, Extrusionsdistanzen, Längenparameter, Zieh-Ziele. `actual` ist der gefundene Betrag in mm. |
| `sketchConstraints` | `maxSketchConstraints` | 10 000 | Abhängigkeiten und Maße (Referenzmaße eingeschlossen) je Skizze. |
| `sketchGeometry` | `maxSketchGeometry` | 10 000 | Punkte und Kurven (Linien, Kreise, Bögen, Ellipsen, Splines, Kegelschnitte) zusammen je Skizze, dazu je Text die Segmente seiner Umrisse. |
| `projectedGeometry` | `maxProjectedGeometry` | 10 000 | Projizierte Punkte, Linien, Kreise und Bögen einer Skizze auf einer Körperfläche, getrennt von den eigenen Elementen (5.6). |
| `patternInstances` | `maxPatternInstances` | 500 | Plätze einer Anordnung (19.6). |
| `patternValues` | `maxPatternCopiedValues` | 25 000 | Kopierte Werte aller Anordnungen einer Skizze zusammen (19.6). `LimitDetail` trägt dann zusätzlich `pattern`, `perPlace` und `maxPlaces`. |
| `solverGroup` | `maxSolverGroupSize` | 1500 | Größe der größten zusammenhängenden Gruppe, die der Löser bekäme: die Werte nach dem Zusammenlegen von Gleichheiten plus ein Viertel aller Unbekannten (45.5). |

Die Grenzen ab `modelExtent` gelten für das Modell, nicht für die Datei (`modelExtent`, `sketchConstraints` und `sketchGeometry` sind Beschluss vom 2026-11-29). Sie werden in `model.sync` und `sketch.solve` geprüft, **bevor** Löser oder Kernel laufen. Beim Öffnen einer Datei ergibt ihre Überschreitung `HC-FILE-006` mit dem Namen der Grenze. Ein Wert innerhalb der Grenze, dessen Folge sie sprengt (etwa eine Maßkette, die sich aufaddiert, oder eine Fläche, die über die Grenze hinaus extrudiert wird), liefert kein `limit_exceeded`, sondern das Problem `extent_exceeded` (4.3): Die Skizze gilt als nicht gelöst, die Extrusion baut nichts.

**Netzdichte.** Körper behalten die absolute Sehnenabweichung der Anzeigegenauigkeit; die Netzzeit wächst daher mit der Größe (Zylinder mit 500 m Radius und Höhe, gemessen am 2026-11-29: normal 3,1 s, fein 8,1 s, sehr fein 33,9 s). Skizzenflächen verwenden `max(0,05 mm, Größe der Fläche / 100 000)` als Abweichung (`kProfileRelativeDeflection`, `engine/src/model/profile_face.cpp`): Bis 5 m ändert sich nichts, ein Kreis von 500 m braucht statt 1438 ms nur 13 ms.

Größen- und Verhältnisgrenzen werden aus den Angaben des Inhaltsverzeichnisses geprüft, **bevor** entpackt wird; beim Entpacken erzwingt der Puffer die angegebene Größe.

## 3.9 Abgelehnte Strukturen und Fehlercodes

Die Engine antwortet mit dem Protokollfehler (`code`, `message`, optional `detail`, `limit`, `fileFormat`). Die Meldung nennt den Eintrag; Namen aus der Datei erscheinen mit `\xNN` für Steuerzeichen, Nicht-ASCII-Bytes, Anführungszeichen und Rückwärtsschrägstriche, damit ein feindlicher Name die Meldung nicht verfälscht.

| Code | Wann |
|---|---|
| `not_a_project_file` (`HC-FILE-003`) | Datei ist kein ZIP (kein Endsatz und kein ZIP-Anfang), kein `manifest.json`, das Manifest ist kein Objekt, oder `format` fehlt oder ist nicht `documentFormatId`. |
| `damaged_project_file` (`HC-FILE-004`) | Abgeschnittener oder beschädigter Container (Endsatz fehlt bei ZIP-Anfang, Verzeichnis oder Lokalkopf unstimmig, Daten abgeschnitten, ungültige Deflate-Daten, falsche Länge, CRC-32 falsch), Pflichtfelder im Manifest fehlen, `historyDigest` stimmt nicht, `history.json` fehlt oder ist kein gültiges JSON-Objekt, `format` oder `documentId` weichen zwischen Manifest und Verlauf ab, genanntes Vorschaubild fehlt oder ist kein PNG. |
| `refused_structure` (`HC-FILE-006`) | Aufbau, den die Engine nicht liest und nie lesen wird (Aufzählung unten). |
| `newer_format` (`HC-FILE-005`) | `formatVersion` größer als `documentFormat`; `fileFormat` trägt die Version der Datei (höchstens 2^53 − 1). Kein Nur-Lesen-Modus. |
| `limit_exceeded` (`HC-FILE-006`) | Eine Grenze aus 3.8, auch eine Modellgrenze (`modelExtent`, `sketchConstraints`, `sketchGeometry`) in einer Datei; die Meldung nennt die Grenze. Beschädigung ohne Grenze bleibt `HC-FILE-004`. |

Zu `refused_structure` gehören:

- **ZIP64:** Lokator vor dem Endsatz, Marker `0xFFFF` oder `0xFFFFFFFF` in Endsatz, Verzeichnis oder Lokalkopf, Extra-Feld `0x0001`.
- **Verschlüsselung:** Kennzeichen für Verschlüsselung (auch starke und maskiertes Verzeichnis), Extra-Feld für AES (`0x9901`).
- **Mehrere Datenträger** und Patch-Daten.
- **Kompressionsmethoden** außer 0 (stored) und 8 (deflate).
- **Keine einfache Datei:** Eintrag mit Unix-Typ, der weder Datei noch Ordner ist (etwa ein symbolischer Link); Ordnereintrag mit Daten.
- **Doppelte Namen**, Groß- und Kleinschreibung (ASCII) ignoriert; **überlappende** Einträge.
- **Unsichere Namen:** leer; kein gültiges UTF-8 (nach RFC 3629: keine überlangen Formen, keine Ersatzzeichen, nichts über U+10FFFF); Steuerzeichen (unter U+0020, U+007F, U+0080 bis U+009F); Rückwärtsschrägstrich; Doppelpunkt (Laufwerksbuchstabe, alternativer Datenstrom); Anfang mit `/` (absoluter Pfad); leeres Pfadsegment; Segment `.` oder `..`.

Vom Schreiben kommen `bad_message` (Vorschaubild kein PNG, falsche Prüfsumme einer Netzdatei), `bad_document` (auch: eine Netzdatei, die ein Schritt nennt, wurde nicht mitgeschickt), `unsupported_document` und `limit_exceeded` hinzu (3.6). Die Codes `HC-FILE-004` und `-006` sowie `-015` und `-016` vergibt nicht die Engine, sondern die Seite in `app/src/files/problem.ts`: `damaged_project_file` und eine Prüfung des entpackten Dokuments (`validate.ts`) ergeben `HC-FILE-004` (die Prüfung nennt höchstens `MAX_DOCUMENT_PROBLEMS` = 200 Verstöße und bricht dort ab; die Meldung zeigt davon die ersten 8, `problemFromDocumentCheck`); `refused_structure` und `limit_exceeded` ergeben `HC-FILE-006` (bei einer Grenze mit dem Namen der Grenze); jeder andere Engine-Fehler beim Lesen und eine nicht antwortende Engine ergeben `HC-FILE-016`; ein Fehler beim Packen ergibt `HC-FILE-015`. Die Fehlercodes des Dateidienstes (`HC-FILE-001`, `-002`, `-010` bis `-014`) stehen in 3.10, alle Codes in 3.16.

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
4. Umbenennen über das Ziel. Bei `EBUSY` oder `EPERM` (ein Virenscanner oder Vorschauhandler hält das Ziel kurz) wird bis zu 5-mal nach je 100 ms wiederholt (`RENAME_RETRIES`, `RENAME_RETRY_DELAY_MS`), also höchstens 6 Versuche. Bleibt es bei `EPERM`, unterscheidet `heldByOther` die beiden Gründe, für die Windows denselben Code nennt: Lässt sich das Ziel zum Schreiben öffnen oder meldet das System dabei `EBUSY`, hat ein anderes Programm die Datei offen, sonst fehlt das Recht.
5. Bei jedem Fehler wird die temporäre Datei entfernt, aber nur, wenn der Dienst sie selbst angelegt hat. Das Ziel ist danach entweder die alte oder die vollständige neue Datei.

**Was dem Schreiben vorausgeht.** `FileService.save` bekommt nur Bytes, die die Seite schon gepackt und zurückgelesen hat (3.6). Ist das Dokument zu groß für eine Projektdatei, scheitert schon das Packen: Weder eine temporäre Datei noch das Ziel werden angefasst, die bisherige Datei bleibt (`HC-FILE-015`, 3.16).

**Hinweis bei langem Speichern.** Das Speichern zählt ab dem Packen (`savingStarted` in `flow.ts`; es endet, sobald der Speichern-Dialog erscheint oder das Schreiben fertig ist). Dauert es länger als `SAVING_NOTICE_DELAY_MS` = 1000, zeigt `EngineBusyNotice` (`app/src/screens/main/EngineBusyNotice.tsx`) den Hinweis „<Name> wird gespeichert … <n> s“ (`savingNoticeText` in `app/src/files/saving-text.ts`, Schlüssel `files.saving.title`), ohne Abbrechen-Knopf. Wartet das Speichern auf eine laufende Berechnung der Engine, hängt der Hinweis der Berechnung die Zeile „Danach wird die Datei gespeichert.“ an (`files.saving.waits`). Solange ein Speichern läuft, fragt der Bereichskatalog (`ProfileCatalogue.setPaused`, `useProfileCatalogue`) keine weitere Skizze nach ihren geschlossenen Bereichen; eine Frage, die schon unterwegs ist, zählt noch. Sonst wäre die Engine mit den Fragen belegt, und das Speichern müsste warten. Der Katalog fragt die fertigen Skizzen immer nacheinander, höchstens eine Frage ist offen (`ProfileCatalogue.askNext`; die zuletzt geänderte Skizze zuerst).

„Speichern unter“ öffnet den nativen Dialog und gibt ein **neues** Token zurück; das alte bleibt gültig, bis die Seite es freigibt. Der Dateidienst hängt `.hcube` an, wenn die Endung fehlt.

Fehlerabbildung des Schreibens (`classifyWriteError`); Systemcode und unübersetzter Systemtext reisen in `FileError` mit:

| Code | Systemcodes | Bedeutung |
|---|---|---|
| `HC-FILE-010` | `ENOSPC`, `EDQUOT`, `EFBIG` | Kein Platz auf dem Ziellaufwerk. |
| `HC-FILE-011` | `EACCES`, `EPERM`, `EROFS` | Keine Schreibberechtigung (auch Nur-Lesen-Datei, -Ordner, -Laufwerk). |
| `HC-FILE-012` | `ENAMETOOLONG`, `EINVAL`, `ENOENT`, `ENOTDIR`, `EISDIR` | Name oder Pfad ungültig oder zu lang, Ordner nicht mehr da. |
| `HC-FILE-013` | `EBUSY`; `EPERM` beim Ersetzen, wenn ein anderes Programm die Datei offen hat (`heldByOther`) | Datei von einem anderen Programm benutzt, auch nach den Wiederholungen. |
| `HC-FILE-014` | alles andere | Anderer Systemgrund; `systemCode` und `systemText` nennen ihn. |

Beim Lesen: `HC-FILE-001` (nicht lesbar, mit Systemcode) und `HC-FILE-002` (größer als `maxProjectFileBytes`, mit `size` und `maxSize`; geprüft nach `stat` und noch einmal nach dem Lesen; `FsPort.readFile(path, maxBytes)` liest höchstens Limit + 1 Bytes, so dass eine zu große Datei nie ganz im Speicher landet. Das gilt auch für Wiederherstellungscontainer).

Bekannte Grenzen: Eine temporäre Datei, die bei hartem Absturz übrig bleibt, räumt niemand auf. Ob zusätzlich der Ordnereintrag auf das Laufwerk geschrieben werden müsste, ist nicht geprüft; der Code schreibt nur die Datei.

## 3.11 Sperrdatei

Beim Öffnen und beim ersten Speichern legt der Dienst neben der Projektdatei eine Sperrdatei an. Sie verhindert nichts, sie warnt.

- **Name:** `~$<Projektdatei>.lock` im selben Ordner, also `~$Teil.hcube.lock`. Unter Windows setzt der Dienst das Attribut „versteckt“ (`attrib +h`); scheitert das, ist es kein Fehler.
- **Inhalt (Format 2, seit 2026-12):** ein JSON-Objekt in einer Zeile mit `v` (2), `app` (Programmname), `pid` (Prozess-Id, ganze Zahl), `since` (ISO 8601, UTC, Beginn der Sperre) und `owner` (Inhabermarke, 43 Zeichen base64url). Kein Benutzer- und kein Rechnername: Projektordner liegen oft auf Freigaben, in Cloud-Ordnern oder auf USB-Sticks, und jeder, der den Ordner sieht, hätte lesen können, wer an was auf welchem Rechner arbeitet. Höchstens 4096 Bytes, Texte höchstens 256 Zeichen, gültiges UTF-8; sonst gilt die Sperrdatei als nicht lesbar. Ein unbekanntes späteres `v` gilt als Sperre unbekannter Herkunft.
- **Inhabermarke** (`desktop/src/files/lock-owner.ts`): HMAC-SHA256 über Benutzername, Rechnername (klein geschrieben), Prozess-Id und `since`, mit einem zufälligen 256-Bit-Schlüssel aus der Datei `lock-key` im Benutzerdatenordner (beim ersten Sperren exklusiv angelegt, unter Linux nur für den Besitzer lesbar). Nur wer den Schlüssel hat, kann die Marke berechnen: Das eigene Programm erkennt seine Sperren, niemand sonst kann einen Namen raten und prüfen, und zwei Sperren derselben Person lassen sich nicht verbinden (die Zeit steckt in jeder Marke). Fehlt die Schlüsseldatei oder ist sie nicht lesbar, gilt ein Schlüssel nur für diesen Lauf (Zeile im Protokoll); dann wird eine nach einem Absturz liegengebliebene eigene Sperre nach dem Neustart nicht mehr erkannt, und der Dialog fragt.
- **Format 1** (vor 2026-12): `user`, `host`, `pid`, `since`, `app` im Klartext. Es wird weiter gelesen: Eine solche Sperre warnt wie bisher und zeigt die Namen, die sie trägt; eine eigene verwaiste wird still übernommen. Geschrieben wird nur noch Format 2.
- **Anlegen:** exklusiv (`O_EXCL`). Das ist die Gewähr gegen zwei gleichzeitige Öffner.
- **Verknüpfung an ihrer Stelle:** Vor jedem Anlegen, Lesen und Entfernen fragt der Dienst mit `lstat` (`FsPort.isLink`), ob dort ein Link des Dateisystems steht. Dann legt er keine Sperre an und liest keine (`lock: "unavailable"`): Über einen Link entstünde oder verschwände eine Datei anderswo.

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

- **Verwaiste eigene Sperre** (`isOwnStale`): gleiches Programm (`app`), eigene Sperre (Format 2: die mit dem eigenen Schlüssel, Benutzer und Rechner neu berechnete Marke stimmt; Format 1: gleicher Rechnername, Groß- und Kleinschreibung egal, und gleicher Benutzer), andere Prozess-Id als die laufende, und der Prozess läuft nicht mehr (`process.kill(pid, 0)`; `EPERM` zählt als „läuft“). Sie wird still übernommen: Datei löschen, neu anlegen (das Löschen ist nötig, weil das Versteckt-Attribut unter Windows ein Überschreiben verhindert). Eine Sperre eines anderen Rechners kann nie verwaist sein, weil dessen Prozess hier nicht prüfbar ist. Eine wiederverwendete Prozess-Id lässt eine verwaiste Sperre als lebendig erscheinen; dann fragt der Dialog einmal zu viel.
- **Fremde Sperre:** ohne `force` antwortet `open` oder `save` mit `locked` (Inhaber `LockHolder`: `who` ist `self` = eigene Sperre eines anderen, noch laufenden HalfCube dieses Benutzers auf diesem Rechner, `other` = jemand anderes oder ein anderer Rechner, `named` = Format 1 mit `user` und `host`, `unknown` = nicht lesbar; dazu `since`). Der Dialog zeigt bei `self` und `other` keinen Rechner. Die Seite zeigt „Trotzdem öffnen“ / „Abbrechen“. „Trotzdem öffnen“ ruft `open({ token, force: true })`, „Abbrechen“ ruft `release(token)`. Der Eintrag bleibt bis dahin ungebunden im Token-Tisch.
- **Nicht anlegbar** (Nur-Lesen-Freigabe, keine Berechtigung, Löschen der alten Sperre scheitert): `lock: "unavailable"`. Öffnen und Speichern laufen weiter; andere Personen werden dann nicht gewarnt. Das Ergebnis trägt den Zustand (`LockState`), damit die Seite es sagen kann.
- **Mehrere Token auf dieselbe Datei im selben Programm** teilen eine Sperre (Zähler); sie wird mit dem letzten Token freigegeben.
- **Freigeben:** `release`, Schließen des Fensters (`releaseOwner`) und Programmende (`releaseAllSync`, am `will-quit`, synchron). Die Datei wird nur entfernt, wenn ihr Inhalt noch unserer ist (`pid`, `since` und Marke gleich); hat jemand sie per „Trotzdem öffnen“ übernommen, bleibt sie.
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

Es gibt zwei getrennte Zahlen. Die **Protokollversion** ändert sich mit jeder Änderung der Nachrichten. Die **Dokumentformatversion** (`documentFormat`, heute `10`) ändert sich nur, wenn sich das gespeicherte Format unvereinbar ändert. Sie steht im Manifest (`formatVersion`), in `history.json` (`format`) und in `helloResult.documentFormat`.

| Version | Inhalt |
|---|---|
| 1 | Bis zur ersten Nightly: Skizzen nur auf Ursprungsebenen; Bereiche ließen Kurven aus, die sich kreuzen. |
| 2 | Skizzen auch auf ebenen Körperflächen (`BodyFacePlaneRef`, Kapitel 5); Bereiche werden an Schnittpunkten geteilt (5.9). |
| 3 | Alles, was nach Version 2 gespeichert wird (seit 2026-12-11): Formeln (`Quantity.expression`, Typ `Scalar`), Kommentar und Favorit eines Parameters, unterdrückte Schritte (`suppressed`), die Rückschritt-Marke (`rollbackBefore`) und die Gruppen von Schritten (`stepGroups`); die Kurven, Abhängigkeits-, Maß- und Skizzenschrittarten der Blöcke 1 bis 3 samt Mittellinien und Projektionen; die erweiterte Extrusion; die Schrittarten der Blöcke 4 bis 6 (Körper erzeugen, ändern, konstruieren, Koordinatensystem) mit ihren Bezügen; die Analysearten und `meshImport` mit den Netzdateien im Container; Materialien und Darstellungen (`materials`, `appearances`, `Body.material`, `Body.appearance`, `Body.faceAppearances`) und `DocumentSettings.massUnit`. Die vollständige Liste steht in der Beschreibung der Konstante in `protocol/engine-protocol.json`. |
| 4 | Der Baum der Komponenten (`Component.parent`, `Component.color`, `Component.hidden`) und der Platz eines Körpers unter den Körpern seines Schritts (`Body.place`), Kapitel 52 (seit 2026-12-15). |
| 5 | Vorkommen: eine Komponente an mehreren Stellen (`HalfCubeDocument.occurrences`), 52.5 (seit 2026-12-19). Nur Dokumente mit diesem Feld haben die Version 5. |
| 6 | Verbindungen zwischen Teilen (`HalfCubeDocument.joints`), 52.10. Nur Dokumente mit diesem Feld haben die Version 6. |
| 7 | Handversatz der Explosionsansicht (`Occurrence.explode`, `Body.explode`), 52.13. Nur Dokumente mit einem dieser Felder haben die Version 7. |
| 8 | Animationen (`HalfCubeDocument.animations`), 52.14. Nur Dokumente mit diesem Feld haben die Version 8. |
| 9 | Teile aus Dateien (`HalfCubeDocument.links`), 52.17. Nur Dokumente mit diesem Feld haben die Version 9. |
| 10 | Einstellungen der gerenderten Bilder (`HalfCubeDocument.render`) und die Bilder selbst (`pictures` im Manifest), Kapitel 67. Nur Dokumente mit diesem Feld und Dateien mit Bildern haben die Version 10. |

- **Geschrieben wird die kleinste Version, die reicht:** `10` genau dann, wenn das Dokument `render` hat (`documentFormatRender`), sonst `9`, wenn das Dokument `links` hat (`documentFormatLinks`), sonst `8`, wenn es `animations` hat (`documentFormatAnimations`), sonst `7`, wenn ein Vorkommen oder Körper `explode` hat (`documentFormatExplode`), sonst `6`, wenn es `joints` hat (`documentFormatJoints`), sonst `5`, wenn es `occurrences` hat (`documentFormatOccurrences`), sonst `4` (`documentFormatPlain`), gleich in Manifest und `history.json`; mit Bildern steht im Manifest `10`, in `history.json` bleibt die Version, die das Dokument für sich braucht. So öffnet ein älteres Programm weiter jede Datei ohne Vorkommen. Die Regel steht zweimal: `sufficientFormat` in `app/src/document/create.ts` (für `pack.ts` und `plain-pack.ts`) und in `project_file.cpp`; `packProject` lehnt jede andere Zahl mit `bad_document` ab. Eine Datei, die `4` oder weniger nennt und Vorkommen hat, `5` oder weniger und Verbindungen, `6` oder weniger und `explode`, `7` oder weniger und Animationen oder `8` oder weniger und Links, ist beschädigt.
- Der Leser liest alle Versionen von 1 bis `documentFormat`; eine Null oder eine negative Zahl gilt als beschädigt. Die Versionen 1 bis 3 brauchen keinen Umwandler: Jedes ihrer Dokumente ist auch eines der Version 4, denn alles Spätere ist ein optionales Feld oder eine neue Art. Die App setzt beim Öffnen und vor dem Packen nur `format` auf die kleinste Version, die reicht, und nimmt eine leere Liste `occurrences`, `joints`, `animations` oder `links` weg (`withCurrentFormat` in `app/src/document/create.ts`, benutzt in `file-engine.ts`, `pack.ts` und `plain-pack.ts`); so wird ein Dokument nie unspeicherbar. `model.sync` nimmt jede Version bis `documentFormat`.
- **Warum Version 2.** Ein Programm, das nur Version 1 liest, lehnt eine Datei der Version 2 mit `newer_format` ab („stammt aus einer neueren Version“, `HC-FILE-005`), weil es die `formatVersion` des Manifests mit seinem `documentFormat` vergleicht. Bliebe die Version 1, läse es die Datei und meldete eine Flächenskizze als beschädigt (`HC-FILE-004`): Sein Dokumentschema kennt `BodyFacePlaneRef` nicht. Auch die Bereichsschlüssel geteilter Kurven kennt es nicht.
- **Warum Version 3.** Die Engine liest keine unbekannten Felder und Arten: Ein Programm, das nur Version 1 oder 2 liest, würde eine Formel, einen unterdrückten Schritt, eine neue Kurven-, Schritt- oder Analyseart oder ein Material als beschädigt melden. Mit Version 3 lehnt es die Datei vorher mit `newer_format` ab (die Prüfung der `formatVersion` kommt gleich nach dem Erkennen der Datei, vor Prüfsumme und Inhalt, 3.7), und `model.sync` lehnt ein Dokument mit höherer Version mit `unsupported_document` ab, bevor ein Feld gelesen wird. Die erste Nightly liest nur Version 1 und lehnte deshalb schon Dateien der Version 2 als zu neu ab; Version 3 trennt die nach Version 2 gespeicherten Arten von denen der Version 2. Die Protokollversion blieb bei diesem Sprung 9: Keine Nachricht änderte ihre Form, nur der Wert der Konstante und damit `helloResult.documentFormat`.
- **Warum Version 4.** Ein Programm, das nur Version 3 liest, kennt weder die Felder des Baums noch `Body.place` und würde die Datei als beschädigt melden. Läse es sie ohne diese Felder, wäre es schlimmer: Ohne `place` bekäme ein Körper die Form eines anderen (52.2). Die Protokollversion blieb 10, weil nur optionale Felder des Dokuments dazukamen.
- **Warum Version 5.** Ein Programm, das Vorkommen nicht kennt, meldete das Feld als beschädigt; ließe es das Feld weg, lägen alle Teile im Ursprung ineinander. Die Protokollversion blieb auch hier 10: Die App schickt der Engine keine Vorkommen (52.3), und keine Nachricht änderte ihre Form.
- **Warum Version 6.** Ein Programm bis Version 5 kennt `joints` nicht und meldete das Feld als beschädigt; ließe es das Feld weg, lägen geführte Teile an ihrer letzten Lage, ohne dass eine Verbindung sie hält. Die Engine bekommt auch Verbindungen nicht (`withoutComponents`), die Protokollversion bleibt.
- **Warum Version 7.** Ein Programm bis Version 6 kennt `explode` nicht und meldete die Datei als beschädigt. Sobald der letzte Handversatz weg ist, wird wieder die kleinere Version geschrieben.
- **Warum Version 8.** Ein Programm bis Version 7 kennt `animations` nicht und meldete die Datei als beschädigt. Mit der letzten Animation geht auch die Version 8 wieder; eine Datei ohne Animation bleibt Byte für Byte, wie sie war. Die App schickt der Engine zum Rechnen keine Animationen (`withoutComponents`); bekommt `model.sync` trotzdem welche, prüft die Engine sie wie die App. Die Protokollversion bleibt.
- **Warum Version 9.** Ein Programm bis Version 8 kennt `links` nicht und meldete die Datei als beschädigt; ließe es das Feld weg, könnte man ein Teil aus einer Datei ändern, und der nächste Stand der Datei würfe die Änderung weg. Mit dem letzten Link geht auch die Version 9 wieder; eine Datei ohne Links bleibt Byte für Byte, wie sie war. Zum Rechnen bekommt die Engine keine Links (`withoutComponents`). Die Protokollversion bleibt.
- **Warum Version 10.** Ein Programm bis Version 9 kennt `render` nicht und meldete die Datei als beschädigt; eine Datei mit Bildern öffnete es und würfe sie beim nächsten Speichern weg. Stehen die Einstellungen wieder auf den Vorgaben und ist kein Bild mehr da, wird wieder die kleinere Version geschrieben. Zum Rechnen bekommt die Engine das Feld nicht. Die Protokollversion bleibt.
- **Dateien mit Vorkommen öffnet die App wie jede andere.** `createFileEngine(…).unpack` lehnt nur ab, was neuer ist als das Format, das die Engine im Handschlag nennt (`supportedFormat()` = `hello.documentFormat`). Eine Engine aus einem anderen Build, die das Format der App nicht lesen kann, weist schon `protocolRefusal` (`engine/client.ts`) beim Handschlag ab, mit dem Hinweis, neu zu installieren. Der Import wiederholter Teile als Vorkommen hängt an keinem Schalter (52.6).
- **Belege:** die aufbewahrten Dateien `tests/fixtures/files/format-1-box.hcube`, `format-2-face-sketch.hcube` und `format-3-pattern.hcube` (gepackt von Engines der Version 2 und 3), `format-11-newer.hcube` (eine Version, die es noch nicht gibt), `format-5-newer.hcube` bis `format-10-newer.hcube` (nennen 5 bis 10 und haben ein Feld, das diese Version nicht kennt: beschädigt), gelesen von `engine/tests/unit/project_file_test.cpp` und `tests/unit/engine/format-files-engine.test.ts`. `tests/fixtures/files/make-files.ts` schreibt sie.
- **Neuere Datei:** Nennt das Manifest eine höhere Version, wird die Datei mit `newer_format` (`HC-FILE-005`) abgelehnt. Es gibt keinen Nur-Lesen-Modus und kein Manifestfeld „kleinste lesende Version“. Die Engine-Meldung nennt die Version der Datei, die lesbare Version, die schreibende Programmversion (falls bekannt) und den Hinweis, das Programm zu aktualisieren. Die Prüfung läuft nach dem Erkennen der Datei und vor der Prüfsumme (3.7).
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
- **Kein Weg zur Originaldatei ohne Klick:** Die Liste entsteht beim Start. Ihre Zeit fragt `describe` darum über `files.glance` ab, das nur auf eigene Laufwerke und durch keinen Link geht (52.18). Eine Datei auf einem Netzlaufwerk gilt als vorhanden, mit der Zeit der Sicherung; ob es sie noch gibt, zeigt das Wiederherstellen. Die Seite erfährt von einer so geöffneten Datei nur den Namen (`displayPath`), auch bei fremder Sperre und beim späteren Speichern.
- **Ende eines Fensters:** `releaseOwner` löscht die Einträge eines geschlossenen Fensters, deren Dokumente entschieden sind (kein `hold`). `shutdownSync` tut das beim sauberen Programmende synchron und entfernt die eigene Marke; gehaltene Einträge bleiben, und weil die Marke verschwindet, werden sie beim nächsten Start angeboten.
- **Packen der Sicherung** (`backup-pack.ts`, `plain-pack.ts`): Ein Dokument, dessen Verlauf und Netzdateien zusammen höchstens `MAX_PLAIN_BYTES` (8 MiB) haben, packt die Seite selbst (`packPlain`), damit die Sicherung auch entsteht, während die Engine rechnet oder neu startet. Der Container hat dann Manifest, `history.json` und die Netz- und Formdateien, alle unkomprimiert („stored“), ohne Vorschaubild, mit derselben Prüfsumme und dem festen Zeitstempel des Schreibers der Engine; die Engine liest ihn wie jeden anderen. Ein größeres Dokument packt die Engine (`packDocument`). Fehlt der Seite eine Netzdatei, sucht `createBackupPacker` sie zuerst in der letzten Sicherung und in der Projektdatei; bis das geklärt ist, wird keine Sicherung geschrieben (`MeshFilesPending`), damit sie nicht die eine Sicherung ersetzt, die die Datei noch hat. Nur eine Datei, die nirgends ist, wird durch einen Platzhalter ersetzt (`mesh-placeholder.ts`). Eine Datei, die der Benutzer speichert, packt und prüft immer die Engine.
- **Fehler:** Schreiben und Löschen eigener Einträge ergeben `HC-FILE-020`; Auflisten, Wiederherstellen und Löschen eines fremden Eintrags ergeben `HC-FILE-021`.
- **Zu großes Dokument:** Ist der Verlauf größer als `maxHistoryBytes`, wirft `packDocument` `HistoryTooLong`. `AutosaveHost.guardedWrite` macht daraus `HC-FILE-020` mit `size` und `maxSize`, ohne das „gleich noch einmal“, das für eine fehlende Engine gilt (`NOT_YET_CODE`). Der Hinweis heißt dann „Das Dokument ist zu groß zum Speichern“ und nennt beide Größen (`files.notice.autosaveTooLongTitle`, `autosaveTooLongText`); er sagt, dass die letzten Änderungen weder gesichert noch gespeichert werden können. Das Speichern meldet denselben Fall als `HC-FILE-015` (3.16). Beide schreiben nichts.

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
| `HC-FILE-007` | Die Berechnung dieses Standes wird nicht fertig: Dieselbe Arbeit hat die Engine in diesem Programmlauf zweimal beendet, sie wird nicht mehr gerechnet (Wächter, 6.6). | Seite |
| `HC-FILE-008` | Die gewählte Netzdatei ist nach ihrer Endung weder STL noch OBJ. | Seite |
| `HC-FILE-009` | Die Datei, die importiert werden soll, ist nach ihrem Inhalt keines der Importformate und kein Projekt. | Seite |
| `HC-FILE-010` bis `-014` | Speichern gescheitert (kein Platz, keine Rechte, Name ungültig, Datei benutzt, anderer Systemgrund). | Dateidienst |
| `HC-FILE-015` | Speichern gescheitert, bevor etwas geschrieben wurde; die Zieldatei bleibt unverändert. Gründe: Die Engine konnte nicht packen (nicht erreichbar, abgelehnt, eine Grenze überschritten, das Zurücklesen stimmt nicht, 3.6); eine Netzdatei fehlt (`MeshFileMissing`); oder der Verlauf ist größer als `maxHistoryBytes` (`HistoryTooLong`, `limit.what` = `historyBytes`; Überschrift „Das Dokument ist zu groß“, Text `files.problem.e015.textHistory` mit beiden Größen). Eine andere Grenze der Engine (`limit_exceeded`) trägt ihr `limit` in den Text (`textLimit`). | Seite |
| `HC-FILE-016` | Die Engine hat die Datei nicht gelesen (Fehler oder keine Antwort). | Seite |
| `HC-FILE-017` | Die Engine konnte die Datei, die importiert werden soll, nicht lesen (`cad_unreadable`, `mesh_unreadable` mit `reason`, `limit_exceeded` mit Grenze, Engine nicht erreichbar). Nichts wurde importiert. | Engine, Seite |
| `HC-FILE-018` | Das Importfenster lehnt die Datei ab, weil die Projektdatei mit allen Netzdateien zu groß würde (`ImportDialog.tsx`). Nichts wurde importiert. | Seite |
| `HC-FILE-019` | Ein Projekt wurde nicht eingefügt (50.11): eine Grenze des Dokuments (Tiefe, Materialien, Darstellungen, Größe der Datei), oder die Prüfung, die Formeln oder die Engine nehmen das Ergebnis nicht an. Das Dokument ist unverändert. | Seite, Engine |
| `HC-FILE-020` | Automatische Sicherung fehlgeschlagen. Ist das Dokument zu groß für eine Projektdatei, trägt der Fehler `size` und `maxSize`, und der Hinweis heißt „Das Dokument ist zu groß zum Speichern“ (3.15). | Wiederherstellungsdienst, Seite |
| `HC-FILE-021` | Wiederherstellung fehlgeschlagen. | Wiederherstellungsdienst, Seite |
| `HC-FILE-022` | Ein Teil aus Datei wurde nicht verbunden, hat den neuen Stand nicht bekommen oder wurde nicht getrennt (52.17): Die Datei taugt dafür nicht (dieses Projekt selbst, ein Kreis, ein unzulässiger Name, zu viele Teile aus Dateien), der Rücklaufmarker steht davor, ein Schritt des neuen Standes scheitert, eine Grenze des Dokuments ist erreicht oder die Engine hat keine Antwort. Das Dokument ist unverändert. | Seite, Engine |
| `HC-FILE-030` | Sperrdatei nicht angelegt (nur Hinweis). | Dateidienst, Seite |
| `HC-FILE-040` | Dateibefehl nicht ausgeführt (nur Hinweis; Konstante `FILE_COMMAND_CODE` in `app/src/files/host.ts`, nicht in `FileErrorCode`). | Seite |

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

## 3.18 Inhalt von history.json (Dokumentformat 7)

`history.json` ist das Dokument als ein JSON-Objekt. 3.2 bis 3.17 beschreiben den Container um diesen Text; dieser Abschnitt beschreibt den Text selbst. Er nennt nur, was im Code und im Schema steht.

### Quellen

| Quelle | Rolle |
|---|---|
| `protocol/engine-protocol.json` und `protocol/parts/` | Hier werden die Typen des gespeicherten Dokuments, ihre Felder und ihre Grenzen geschrieben (6.1). Nur hier ändern. |
| `protocol/document.schema.json` | Daraus erzeugt (`node protocol/generate.mjs`, geprüft von `npm run check:protocol`): JSON Schema 2020-12 des gespeicherten Dokuments, `$id` `urn:halfcube:document:4`. Alle Objekttypen haben `additionalProperties: false`. |
| `app/src/document/generated/document-schema.ts` | Dasselbe Schema als Wert für `validate.ts`. |
| `app/src/document/validate.ts` | `documentProblems`: erst das Schema (ein Feld, das das Schema nicht kennt, ist ein Verstoß: „is not a field of this object“), dann die Grenzen des Modells (`modelLimitProblems`), die Länge der Parameter-Kommentare und, nur wenn bis dahin nichts gefunden wurde, die Regeln, die ein Schema nicht ausdrücken kann: Ansichten, Auswahlsätze, Ursprung und Startansicht, Transparenz, Ids, Komponenten, Materialien, Schritte, Bündel, Rückschritt-Marke, Gruppen, Analysen und zuletzt die Formeln. Höchstens `MAX_DOCUMENT_PROBLEMS` (200) Verstöße. |
| `engine/src/model/document.cpp` | Die Prüfung der Engine bei `model.sync`; jeder Verstoß ist `bad_document` mit dem Pfad. |
| `app/src/document/types.ts` | Die TypeScript-Typen (von Hand, auf dem Schema aufgebaut). |

Die Engine liest nicht alle Felder: Was sie nicht liest, steht in der Beschreibung des Feldes im Schema („The engine does not read it“). Diese Felder prüft allein die App.

### Die obersten Felder

`serializeDocument` schreibt die Schlüssel in der Reihenfolge der Typbeschreibung (`canonicalDocument`) ohne Einrückung (3.5).

| Feld | Pflicht | Inhalt |
|---|---|---|
| `format` | ja | Dokumentformat, ganze Zahl ab 1 (3.14). Gleich `formatVersion` im Manifest. |
| `documentId` | ja | Nicht leerer Text. Gleich `documentId` im Manifest. |
| `settings` | ja | `DocumentSettings`: `lengthUnit` (`mm`, `cm`, `m`, `in`, `ft`; Pflicht), `lengthDecimals` und `angleDecimals` (0 bis 6, ohne Angabe 3), `massUnit` (`g`, `kg`, `lb`, ohne Angabe `g`). Nur Anzeige und Eingabe; gespeichert wird immer in mm und Grad. Die Engine liest sie nicht. |
| `nextId` | ja | Nächste freie Idnummer, ganze Zahl ab 1. Sinkt nie, auch nicht nach Rückgängig: Datei, Sicherung und die Kopie für das Neuladen der Seite schreiben `store.snapshotToWrite()`, also den Zähler des Speichers statt den des zurückgeholten Stands. `markSaved` bekommt weiter den Schnappschuss selbst. |
| `nextParameter` | nein | Zähler der Maßnamen `d0`, `d1` … (`Dimension.number`), ab 0. Fehlt er, rechnet ein Leser die Maße in der Reihenfolge ihrer Entstehung durch (`numberDimensions`). |
| `parameters` | ja | Liste der Parameter (siehe „Formeln“). |
| `components` | ja | Der Baum der Komponenten mit ihren Körpern (siehe „Komponenten“). |
| `occurrences` | nein | Vorkommen: Komponenten, die an mehreren Stellen liegen (52.5). Mit diesem Feld hat das Dokument Format 5. |
| `joints` | nein | Verbindungen zwischen Teilen eines Raums (52.10). Mit diesem Feld hat das Dokument Format 6. |
| `links` | nein | Teile aus Dateien: welche Komponente das Teil welcher Projektdatei ist (52.17). Mit diesem Feld hat das Dokument Format 9. |
| `timeline` | ja | Die Schritte in Reihenfolge, jeder eine Variante der Union `Feature` mit `type`. |
| `rollbackBefore` | nein | Id eines Schritts: Davor steht die Rückschritt-Marke, ab ihm wird nichts gebaut. Eine Id, die kein Schritt ist, ist `bad_document`. |
| `stepGroups` | nein | Gruppen von Schritten der Zeitleiste (`TimelineGroup`). Nur die App prüft sie. |
| `views`, `analyses`, `selectionSets`, `originHidden`, `startView` | nein | Gespeicherte Ansichten, Analyse-Einträge, Auswahlsätze (höchstens 100), versteckte Teile des Ursprungs, Startansicht. Die Engine liest sie nicht. |
| `materials`, `appearances` | nein | Physikalische Materialien und Darstellungen, je höchstens `maxMaterialEntries`. Die Körper nennen sie mit der Id. Die Engine prüft sie (Ids, Dichte, Farbe, Bereiche) und rechnet nichts daraus. |

Ids sind ein Kennbuchstabe plus eine Zahl aus `nextId`, im ganzen Dokument eindeutig und nie wiederverwendet: `p` Punkt, `l` Linie, `c` Kreis, `r` Bogen, `e` Ellipse, `u` Ellipsenbogen, `n` Spline, `o` Kegelschnitt, `t` Text, `m` Anordnung, `k` Abhängigkeit, `d` Maß, `f` Schritt der Zeitleiste, `b` Körper, `s` Skizzenschritt, `v` gespeicherte Ansicht, `a` Analyse, `x` Material, `y` Darstellung, `g` Gruppe, `w` Auswahlsatz, `h` Komponente, `i` Vorkommen, `j` Verbindung, `q` Parameter (`store.newId("q")` in `parameters.ts`); die oberste Komponente heißt immer `root`. Die Ids eines eingefügten Projekts tragen zwischen Buchstabe und Zahl eine Marke (`f3` wird `fbz3`, 50.11); wer die Zahl braucht, nimmt `idNumber` aus `document/id-number.ts`, nie `Number(id.slice(1))` (ein Test prüft das). In einer Skizze dürfen die Ids ihrer Elemente keines der Zeichen `. [ ] ~ * # + , |` enthalten und nicht mit `@` beginnen; die Engine baut aus ihnen die Namen von Bereichsstücken, Schnittpunkten und Textumrissen. Ids mit `@` sind feste Bezüge einer Skizze (`@origin`, `@axisU`, `@axisV`, bei einer Skizze auf einer Körperfläche die projizierte Geometrie) und nie Elemente ihrer Listen.

### Formeln

Eine Größe ist ein Objekt mit `value` (zählt) und, wenn sie aus einer Formel kommt, `expression` (der Text, aus dem `value` berechnet wurde). Es gibt drei Formen:

| Typ | Felder | Gebraucht für |
|---|---|---|
| `Quantity` | `value`, `unit` (`mm` oder `deg`), `expression` (wahlfrei) | Längen und Winkel: Maße, Felder der Schritte, Abstände und Richtungen einer Anordnung. Längen höchstens `maxModelExtentMm` (3.8). |
| `Scalar` | `value`, `expression` (wahlfrei) | Zahlen ohne Einheit: Anzahlen eines Schritts `pattern`, Faktoren. |
| `Parameter` | `id`, `name`, `value` (`ParameterValue`: `value`, `unit` `mm`, `deg` oder `number`), `expression`, `comment`, `favorite` | Benannte Werte des Dokuments. Der Text, den der Benutzer getippt hat, steht in `Parameter.expression`; `ParameterValue.expression` wird nicht geschrieben und nur gelesen, weil der Wert vor Format 4 eine `Quantity` war. `comment` hat höchstens `maxParameterCommentChars` Zeichen. `favorite` steht nur mit `true`. Die Einheit `number` ist eine einfache Zahl; die App schickt solche Parameter nie an die Engine (`withoutSingleCounts`, `model/engine-input.ts`). |

Regeln, die für jede Formel gelten:

- **`value` zählt, `expression` ist nur der Text.** Die Engine liest `expression` nie. Die App entfernt es vor `model.sync` und `sketch.solve` (`withoutFormulas`, `withoutCountFormulas`, `withoutSingleCounts`, 13.3). `document.pack` und `document.unpack` tragen die Formeln: Sie stehen in der Datei.
- **Beim Öffnen gilt die Formel.** `recalculateOpened` (`expression-bindings.ts`) rechnet jede Formel neu und ersetzt einen abweichenden gespeicherten `value`; die Statuszeile nennt die Zahl der geänderten Werte (13.2). Eine Formel, die sich nicht berechnen lässt, ein Kreisbezug, ein doppelter Name oder eine Formel an einem Referenzmaß (`driving: false`) besteht die Dateiprüfung nicht (`expressionProblems`, `HC-FILE-004`).
- **Wo eine Formel stehen darf** (`collectSlots`): an jedem Parameter, an jedem treibenden Maß (`Dimension.value.expression`), an jedem Objekt eines Schritts mit Zahl `value` und Text `expression` bis sechs Ebenen unter dem Schritt (`walkFields`) und an den Größen einer Skizzenanordnung: `spacing1`, `spacing2`, `direction1`, `direction2`, `angle`. Die Anzahlen haben eigene Felder (siehe „Anzahlen als Formeln“).
- **Eine Schreibweise.** Gespeichert wird der Text mit den Zeichen und Wörtern der Bedingungen in einer festen Form (`canonicalExpression`): `<=`, `>=`, `<>`, `=` und kleingeschriebene Wörter. Eine Zahl ohne Einheit, die auf eine Länge traf, bekommt die Einheit des Dokuments dahinter („d0 + 5“ wird „d0 + 5 mm“, `pinBareLengths`), damit die Formel nach einem Wechsel der Einheit dasselbe bedeutet. Die Formelsprache ist in jeder Sprache der Oberfläche dieselbe, damit eine Datei überall gleich liest; Argumente trennt `;`.
- **Grenzen:** höchstens `MAX_EXPRESSION_LENGTH` (1000) Zeichen, `MAX_EXPRESSION_DEPTH` (32) Verschachtelungen, 32 Argumente je Aufruf, Namen höchstens 64 Zeichen.

**Bedingungen und Vergleiche.** Es gibt dafür kein eigenes Feld und keinen eigenen Typ: Sie stehen als Text in denselben `expression`-Feldern. Die Grammatik steht im Kopf von `app/src/document/expressions.ts`:

```
value   := and ("or" and)*
and     := not ("and" not)*
not     := "not" not | compare
compare := sum [("=" | "<>" | "<" | "<=" | ">" | ">=") sum]      (auch == != ≤ ≥ ≠; keine Ketten)
primary := … | "if" "(" value ";" value ";" value ")" | …
```

- `if(Bedingung; dann; sonst)` darf verschachtelt werden. Die Bedingung ist ein Vergleich oder mehrere, verbunden mit `and`, `or` und `not`. `and`, `or` und `not` stehen zwischen den Vergleichen und sind keine Funktionen.
- Ein Vergleich liefert einen **Wahrheitswert**. Der ist keine Zahl, wird nie gespeichert, lässt sich nicht berechnen und ist kein Ergebnis (`truthNotNumber`, `truthResult`, `conditionNeeded`).
- Beide Zweige eines `if` und beide Seiten eines Vergleichs haben dieselbe Größenart; eine Zahl ohne Einheit passt sich wie in einer Summe an (`branchKinds`, `dimensionMismatch`).
- „Gleich“ gilt innerhalb von `COMPARE_ABSOLUTE` (1e-9) und `COMPARE_RELATIVE` (1e-11): 20 cm = 200 mm und 0,1 + 0,2 = 0,3 stimmen; `<` und `>` schließen Gleiches aus.
- Der nicht gewählte Zweig muss trotzdem Sinn ergeben: Sein Text muss lesbar sein, seine Namen müssen es geben, seine Größenart muss passen. Nur Rechenfehler (Division durch null, Wurzel aus einer negativen Zahl, Überlauf) zählen dort nicht, daher geht `if(n = 0; 0; 10 / n)`. Das gilt ebenso für die rechte Seite von `and` und `or`. Die Namen **beider** Zweige zählen als benutzt (Abhängigkeitsgraph, Kreisprüfung, Umbenennen), damit sich nie mit einem Wert ändert, wovon ein Wert abhängt.
- `if`, `and`, `or` und `not` sind für neue Namen reserviert, ein Dokument darf aber schon einen Parameter so nennen: Die Wörter werden nach ihrer Stelle gelesen (`if` nur vor `(`, `and` und `or` nur, wo ein Operator hingehört, `not` nur vor einem Operanden). Vorher waren alle diese Texte Syntaxfehler, deshalb behält jede ältere Formel ihre Bedeutung und nichts wird umgewandelt. Ein deutsches Wort an der Stelle („wenn“, „und“) beantwortet die App mit dem richtigen (`foreignWord`).

**Anzahlen als Formeln.** Eine Anzahl wächst nicht nur als Zahl: Es müssen Kopien oder Seiten entstehen oder wegfallen. Darum speichern diese Felder die Anzahl **und** den Text getrennt:

| Feld | Wo | Anzahl steht in | Bereich |
|---|---|---|---|
| `SketchPattern.count1Expression` | Anordnung einer Skizze (`rectangular`, `circular`) | `count1` (ganze Zahl ab 1) | 1 bis `MAX_PATTERN_INSTANCES` (`maxPatternInstances`, 500; `SKETCH_PATTERN_COUNT`) |
| `SketchPattern.count2Expression` | nur `rectangular` | `count2` (ohne Angabe 1) | wie oben. Mit dieser Formel stehen `count2`, `direction2` und `spacing2` auch dann in der Datei, wenn die Anzahl gerade 1 ist. |
| `GeometricConstraint.sidesExpression` | Abhängigkeit `polygon` | Die Zahl der Seiten ist `refs.length - 1` (die Bezüge: der Hilfskreis, dann die Linien) | 3 bis 100 (`POLYGON_SIDES`) |
| `PatternFeature.count1`, `count2` | Schritt `pattern` | `Scalar.value`, Formel in `Scalar.expression` | Das Dokument darf 1 enthalten, wenn eine Formel es ergibt; die Engine nimmt mindestens 2 Plätze (siehe unten). |

- Der Wert muss eine ganze Zahl sein (Rundungsrauschen wird abgefangen) im Bereich des Feldes; sonst ist die Formel unbrauchbar (`countNotWhole`, `countTooSmall`, `countTooLarge`).
- Ergibt die Formel eine andere Anzahl als gespeichert, baut die App die Skizze selbst um, ohne Engine (`model/sketch-count-rebuild.ts`, `document/sketch-counts.ts`): Eine Anordnung ändert sich nach denselben Regeln wie beim Bearbeiten von Hand, ein Platz, der bleibt, behält seine Kopien und ihre Ids; ein Vieleck behält Ecken und Seiten von der ersten an und hängt neue am Ende an oder nimmt die letzten weg. `value` und die Listen (`instances`, `refs`) stehen danach zusammen in der Datei. Geht die neue Anzahl nicht (Grenze der Skizze, ein Maß, das eine andere Formel braucht, würde wegfallen), ist es ein Fehler der Formel (`countLimit`, `countInUse`).
- Die Engine sieht keine dieser Formeln. `withoutCountFormulas` entfernt `count1Expression`, `count2Expression` und `sidesExpression` und lässt eine Anordnung weg, die nur den Platz ihrer Quellen hat; `enginePattern` macht aus einem Schritt `pattern` mit der Anzahl 1 eine Form, die die Engine kennt (eine Zeile ohne zweite Richtung, eine Spalte als zwei Spalten mit ausgelassenen Plätzen, nur der Platz der Quelle als abgeschalteter Schritt).
- Die Zählfelder der Zeichenwerkzeuge und Dialoge nehmen eine einfache Zahl oder einen Text, der keine einfache Zahl ist, als Formel (20.4).

### Komponenten

Die Komponenten stehen als flache Liste in `components`; `root` steht vorn, `parent` macht den Baum (Felder und Regeln: 52.1). Geometrie wird nie gespeichert, nur die Körper-Einträge:

| Feld von `Body` | Inhalt |
|---|---|
| `id`, `name`, `createdBy` | Id, Name und Id des Schritts, der den Körper erzeugt. Pflicht. |
| `visible` | Auge des Körpers. Pflicht. |
| `transparency` | Ganze Zahl von 5 bis 90 in Schritten von 5, nur wenn über 0. Anzeige. |
| `material`, `appearance` | Ids aus `materials` und `appearances`; eine Id, die es nicht gibt, ist `bad_document`. |
| `faceAppearances` | Flächen mit eigener Darstellung, nach Flächenname. Ein Name, den der Körper nicht mehr hat, bleibt stehen und wird ignoriert. |
| `place` | Platz unter den Körpern des Schritts, ab 0. Entweder haben alle Körper eines Schritts ihn (jede Zahl von 0 bis Anzahl − 1 einmal) oder keiner. Pflicht, sobald die Körper eines Schritts in mehreren Komponenten liegen; sonst gilt die Reihenfolge der Liste. |
| `explode` | Handversatz der Explosionsansicht (52.13): `{x, y, z}` in mm, im Raum der Komponente. Fehlt: keiner. |

`Component` hat `id`, `name` und `bodies` (Pflicht) sowie `parent` (fehlt: direkt unter `root`), `color` (Nummer 0 bis 63 in der Farbreihe des Themas, nie ein Farbwert) und `hidden` (nur mit `true`). Ein unbekannter Elternteil, ein Kreis, mehr als `maxComponentDepth` (32) Ebenen und eine Folge von `place`, die die Engine nicht lesen kann, sind `bad_document` (`checkComponentTree`, `checkBodyPlaces`). Jeder Schritt nennt seine Komponente in `Feature.component`; eine Komponente verschiebt, dreht oder ändert nichts am Rechnen. Die Engine bekommt die Komponenten nicht (52.3).

### Was ein Programm mit einer neueren oder älteren Datei tut

Version 4 brachte die Komponenten, die Bedingungen, die Anzahlen als Formeln und die Parameter mit Einheit `number` (3.14). Version 5 brachte die Vorkommen (52.5), Version 6 die Verbindungen (52.10). Das alles ist optional oder eine neue Art, daher ist ein Dokument der Versionen 1 bis 3 auch eines der Version 4. Ein Programm, das nur bis Version 3 liest, lehnt eine Datei der Version 4 mit `newer_format` ab, noch vor jedem Feld; eines bis Version 4 ebenso eine Datei mit Vorkommen, eines bis Version 5 eine mit Verbindungen; alle anderen öffnet es.

# 4 Extrudieren einer Körperfläche

Ein Extrudier-Schritt (`ExtrudeFeature`) beginnt entweder an einem Skizzenbereich oder an einer ebenen Fläche eines Körpers. Dieses Kapitel beschreibt das Datenmodell, das Verhalten der Engine, die Protokollfelder und Fehlercodes (eingeführt mit Protokoll 6, heute Protokoll 8) und die Auswertung der Fehler in der Oberfläche.

## 4.1 ExtrudeFeature

Quellen: `protocol/engine-protocol.json` (Typ `ExtrudeFeature`), `app/src/document/extrude-input.ts`, `app/src/document/validate.ts`.

| Feld | Bedeutung |
|---|---|
| `profile` | Der Skizzenbereich (`ProfileRef`: Skizzenschritt und Bereich). Optional. |
| `face` | Die ebene Körperfläche (`BodyFaceRef`: `body` = Körper-Id, `face` = dauerhafter Flächenname, z. B. `f12:side:l7`). Optional. |
| `extent` | `oneSide` oder `symmetric`. Bei `symmetric` ist `distance` die Gesamtdicke. |
| `distance` | Länge in mm, nicht 0. Positiv läuft entlang der Normalen, bei einer Fläche also nach außen; negativ in das Material hinein. |
| `operation` | `newBody` oder `join`. |
| `body` | `newBody`: Id des neuen Körpers, den dieser Schritt erzeugt. `join`: Id des Zielkörpers, mit dem sich der Schritt verbindet; bei einer Fläche meist der eigene Körper der Fläche. |

Regeln:

- **Genau ein Eingang.** `profile` und `face` schließen sich aus; genau eines ist gesetzt. Das JSON-Schema kann „genau eines von“ nicht ausdrücken, deshalb prüft es `extrusionProblems` (aufgerufen aus `validate.ts`); die Engine prüft dasselbe und antwortet mit `bad_document`. `extrudeInputOf` unterscheidet die beiden Fälle.
- **Aus einem früheren Schritt.** Der Körper der Fläche und der Zielkörper von `join` müssen von einem früheren Schritt der Zeitleiste erzeugt worden sein; ebenso muss die Skizze von `profile` ein früherer Schritt sein. `extrusionProblems` meldet jeden Verstoß mit Pfad (`document.timeline[i]…`). `bodiesBefore` liefert die Körper, die ein Schritt an dieser Stelle verwenden darf; `laterUsesOfBody` die späteren Schritte, die ihre Grundlage verlieren, wenn ein Schritt aufhört, einen Körper zu erzeugen.
- **Fläche nach Name.** Die Fläche wird bei jedem Neuaufbau über ihren Namen an dem Körper gesucht, wie er unmittelbar vor diesem Schritt ist. Die Engine rät nie einen Ersatz.
- **Rückwärtsverträglich.** Beide Felder sind im gespeicherten Format optional: Jedes ältere Dokument hat `profile`. Ein älteres Programm lehnt ein Dokument mit `face` ab (sein Schema kennt das Feld nicht); das ist beabsichtigt.
- **Vorgabe der Oberfläche.** `defaultExtrudeOperation(input)`: Ein Bereich einer Skizze auf einer Ursprungsebene ergibt `newBody`; eine Körperfläche ergibt `join` mit dem Körper der Fläche als Ziel (das Extrudat wächst aus diesem Körper heraus), ebenso ein Bereich einer Skizze auf einer Körperfläche (`sketchFaceBody`, Kapitel 5). „Neuer Körper“ bleibt im Dialog wählbar.

## 4.2 Verhalten der Engine

Quellen: `engine/src/features/extrude.cpp` (die Schrittart), `engine/src/model/extrude_ops.cpp` (`extrudeFace`), `engine/src/features/combine_ops.cpp` (`combine`), `engine/src/naming/carry.cpp` (`carryNames`, `carryBody`, `mergeSameDomain`) und `resolve.cpp`, `engine/src/model/shape_tools.cpp` (`planeOfFace`).

1. **Prisma aus der Fläche.** Die Art löst den gespeicherten Namen am Körper des vorherigen Standes auf (`NameIndex::resolve` mit `RefUse::Single`, Kapitel 8): Findet sie die Fläche nicht, scheitert der Schritt mit `reference_lost` oder `reference_ambiguous`. `extrudeFace` zieht die Fläche entlang ihrer nach außen zeigenden Normalen zu einem Prisma. Ist sie nicht eben, scheitert der Schritt mit `face_not_planar`.
2. **Verbinden.** Bei `join` verschmilzt `combine` (`CombineOp::Join`) das Prisma mit dem Zielkörper (`BRepAlgoAPI_Fuse`, nicht zerstörend, damit die zwischengespeicherten Körper früherer Schritte unverändert bleiben). Der Körper behält seine Id.
3. **Prüfungen nach dem Schritt** (`checkResult`, `kernel::inspectShape`): `BRepCheck` (gültiger Körper), beim Verbinden nicht mehr Volumenkörper, als der Zielkörper hatte (mindestens einer), und jeder Volumenkörper des Werkzeugs berührt den Körper (sonst `join_disjoint`), plausible Flächenzahl und die **Volumenidentität**: erwartet wird `V(Ziel) + V(Prisma) − V(gemeinsamer Teil)`, der gemeinsame Teil wird unabhängig per Schnitt berechnet. Ist das Ergebnis nicht größer als der Zielkörper, fügt der Schritt kein Material hinzu (`join_adds_nothing`). Abweichungen ergeben `result_invalid` oder `result_implausible`; die Zahlen stehen in `StepStatus.check`.
4. **Zusammenfassen.** `mergeSameDomain` fasst nach dem Verbinden Flächen auf derselben Fläche und Kanten auf derselben Kurve zusammen, **nur dort, wo der Schritt den Körper berührt**: über Kanten, an denen eine Fläche des Körpers auf eine Fläche des Prismas trifft (deren Namen beginnen mit `<Schritt>:`), und über Kanten zwischen zwei Teilen einer Fläche, die das Verbinden zerteilt hat. Flächen, die vorher getrennt waren (zwei Skizzenlinien auf einer Geraden ergeben zwei Seitenflächen), bleiben getrennt. Es gibt zwei Durchgänge mit je eigenem Verlauf: erst Flächen, dann Kanten. Danach laufen alle Prüfungen aus Punkt 3 noch einmal; das Zusammenfassen darf nur Flächen und Kanten verbinden, nie den Körper ändern (mehr Flächen, Kanten oder Ecken als vorher ergeben `result_implausible`).
5. **Benennung** (`carryNames`, `carryBody`). Die Namen wandern über die Verläufe (History) von Verbinden und Zusammenfassen auf das Ergebnis; es wird nichts nach der Lage geraten.
   - Wo Teile des Körpers und des Prismas eins werden, **gewinnt der Name des Körpers** (seine Namen werden zuerst vergeben, Namen des Schritts zuletzt).
   - Zerteilt das Verbinden eine Fläche, bekommt jedes Teil den Namen mit angehängtem `#1`, `#2` … (nach Lage geordnet).
   - Kommen die Teile wieder zu einer Fläche zusammen, **trägt sie ihren ursprünglichen Namen** wieder (ohne `#`).
   - Eine Fläche, die der Schritt entfernt (die Startfläche, wo sie am Körper liegt), verliert ihren Namen.
   - Beispiel: Wird die Oberseite eines Quaders noch einmal extrudiert, ist die Seitenfläche weiter `f2:side:l2`, jetzt über die ganze Höhe.
   - Findet ein Teil keinen Namen, scheitert der Schritt mit `kernel_failed`, statt einen Namen zu erfinden.

Scheitert ein Schritt, bleibt er in der Zeitleiste stehen und der Körper behält den Stand des letzten erfolgreichen Schritts; spätere Schritte, die ihn brauchen, scheitern mit `upstream_failed`.

## 4.3 Protokollfelder und Fehlercodes (eingeführt mit Protokoll 6, Stand Protokoll 8)

Quelle: `protocol/engine-protocol.json` und `protocol/parts/solid/extrude.json` (`protocol.version` = 8); daraus erzeugt `protocol/generate.mjs` den C++- und den TypeScript-Code (Kapitel 6).

| Feld | Typ | Bedeutung |
|---|---|---|
| `BodyFace.plane` | `FacePlane`, optional | Bei einer ebenen Fläche (`surface` = `plane`) ihre Ebene, für Vorschau und Griffe; bei jeder anderen Fläche fehlt das Feld. |
| `FacePlane.point` | `Vec3` | Ein Punkt auf der Fläche selbst (der Flächenschwerpunkt, wenn er auf der Fläche liegt, sonst der Mittelpunkt der dem Schwerpunkt nächsten Zelle eines 32 × 32-Rasters, die auf der Fläche liegt; bei einer Fläche, in die keine Zelle fällt, ein Punkt einen Schritt neben der Mitte einer Kante des Außenrands; `planeOfFace`). |
| `FacePlane.normal` | `Vec3` | Einheitsnormale, aus dem Material heraus. Eine positive `distance` wächst in diese Richtung. |
| `StepStatus.inputPlane` | `FacePlane`, optional | Bei einer Flächen-Extrusion die Ebene der Eingangsfläche so, wie der Körper unmittelbar vor dem Schritt war (ein Verbinden verbraucht die Fläche meist). Vorhanden, sobald die Fläche gefunden und eben war, auch wenn der Schritt später scheitert; fehlt bei Skizzeneingang, `reference_lost`, `reference_ambiguous`, `face_not_planar` und `upstream_failed`. Unabhängig von Distanz, Ausdehnung und Operation des Schritts. |

| Fehlercode | Wann | `refs` / `values` |
|---|---|---|
| `reference_lost` | Der Körper hat die Fläche an dieser Stelle der Zeitleiste nicht, und kein Stück von ihr ist übrig (ein früherer Schritt hat sie entfernt). Gilt auch für die Ebene einer Skizze (Kapitel 5). Nie geraten; die Fläche muss neu gewählt werden. | `refs`: Körper-Id, gespeicherter Name; `Problem.reference`: Schritt, Feld, Name |
| `reference_ambiguous` | Wie oben, aber ein früherer Schritt hat die Fläche in mehrere Stücke zerlegt (`N#1`, `N#2` …) und es ist mehr als eines übrig. Ein einziges Stück ist keine Mehrdeutigkeit, der Schritt nimmt es (Regeln in 8.3). | `refs`: wie oben; `Problem.reference.pieces`: die Namen der Stücke |
| `body_ended` | Ein früherer Schritt hat den Körper, auf dem dieser arbeitet, schon aus dem Ergebnis genommen: **Entfernen** hat ihn entfernt, oder **Kombinieren** hat ihn als Werkzeug verbraucht. Es gilt für jede Art, die mit einem Körper arbeitet. Nie geraten; der Körper muss neu gewählt werden. | `refs`: Körper-Id, dann Id des beendenden Schritts (die App liest die Art des Schritts und sagt „entfernt durch“ oder „verbraucht von“, `endedBodyOf`) |
| `face_not_found` | Der ältere Code für beide Fälle. Die Engine meldet ihn für `model.sync` nicht mehr; er bleibt für Antworten älterer Engines und für die eigene Prüfung der App gegen das gezeigte Modell. | `refs`: Körper-Id, Flächenname |
| `upstream_suppressed` | Ein Schritt, auf dem dieser aufbaut, ist unterdrückt (Kapitel 7). Der Schritt hat den Zustand `suppressed`, kein Fehler. | `refs`: der unterdrückte Schritt, bei dem die Kette beginnt |
| `face_not_planar` | Die Fläche ist nicht eben. | `refs`: Körper-Id, Flächenname |
| `join_disjoint` | Das neue Teil oder ein Teil davon berührt den Zielkörper nicht; das Ergebnis hätte einen getrennten Volumenkörper mehr, als der Körper hatte. | `refs`: Zielkörper; `values`: `solids` |
| `extent_exceeded` | Eine gelöste Skizze oder ein gebauter Körper reicht weiter als `maxModelExtentMm` vom Ursprung, obwohl jeder Wert des Dokuments innerhalb der Grenze liegt. Die Skizze gilt als nicht gelöst (Status `failed`, Geometrie wie gesendet) und hat keine Flächen; die Extrusion baut nichts. | `refs`: Skizzenelement oder Körper; `values`: `extent` (größter erreichter Betrag, mm), `allowed` (mm) |
| `join_adds_nothing` | Das Extrudat liegt im Zielkörper; das Verbinden fügt kein Material hinzu (z. B. eine Fläche mit negativer Distanz in den eigenen Körper). | `refs`: Zielkörper; `values`: `volume`, `targetVolume` |
| `sketch_unsupported` | Der Löser kann etwas, das die Skizze enthält, so nicht abbilden, obwohl das Dokument wohlgeformt ist (19.3). Nur dieser Skizzenschritt scheitert (Zustand `error`); der Rest des Dokuments wird gebaut, Schritte, die auf der Skizze aufbauen, scheitern mit `upstream_failed`. | `refs`: die Abhängigkeit oder Anordnung zuerst, dann die Elemente, die sie nennt |
| `upstream_failed` | Ein Schritt, auf dem dieser aufbaut, ist gescheitert (auch: die Fläche stammt von einem Schritt, der im selben Neuaufbau scheiterte, oder der Körper fehlt). | `refs`: der gescheiterte Schritt |

## 4.4 Fehler in Baum und Zeitleiste

Quelle: `app/src/model/step-failures.ts`. Baum und Zeitleiste lesen die Schrittzustände der Engine (`ModelView.steps`, Typ `StepStatus`) und fragen nur diese beiden Funktionen:

- `stepFailure(steps, featureId)` liefert den Fehler eines Schritts oder `null`, wenn er nicht scheiterte (Zustand `ok`, `warning`, `skipped`, `suppressed`, `rolledBack` oder nicht in der Antwort).
- `stepFailures(steps)` liefert alle gescheiterten Schritte in der Reihenfolge der Zeitleiste.

Ein `StepFailure` hat vier Felder:

| Feld | Bedeutung |
|---|---|
| `featureId` | Der Schritt selbst. |
| `problem` | Die eigene Antwort der Engine für diesen Schritt. |
| `cause` | Der Schritt, dessen eigenes Problem es ist: Bei `upstream_failed` folgt die Funktion den `refs` bis zum ersten Schritt, der aus eigenem Grund scheiterte (Schleifen brechen ab). So zeigt eine lange Kette auf den einen Schritt, den man beheben muss. |
| `causeProblem` | Das Problem dieses Verursachers (gleich `problem`, wenn der Schritt aus eigenem Grund scheiterte). |

# 5 Skizze auf einer ebenen Körperfläche

Eine Skizze (`SketchFeature`) liegt auf einer Ursprungsebene oder auf einer ebenen Fläche eines Körpers. Im zweiten Fall bestimmt die Engine bei jedem Neuaufbau den Rahmen der Skizze (Ursprung und Achsen) aus der Fläche und liefert deren Randkanten als feste Geometrie. Dieses Kapitel beschreibt Datenmodell, Rahmenregel, Cache-Schlüssel, Probleme, die projizierte Geometrie im Löser und das Protokoll.

## 5.1 Datenmodell

Quellen: `protocol/engine-protocol.json` (`PlaneRef`, `BodyFacePlaneRef`), `app/src/document/types.ts`, `app/src/document/sketch-plane.ts`, `engine/src/model/sketch_plane.hpp`.

`SketchFeature.plane` ist ein `PlaneRef`, eine Union nach dem Feld `kind`: `OriginPlaneRef` (`xy`, `xz`, `yz`) oder neu `BodyFacePlaneRef`.

| Feld von `BodyFacePlaneRef` | Bedeutung |
|---|---|
| `kind` | Immer `bodyFace`. |
| `face` | `BodyFaceRef`: Körper-Id und dauerhafter Flächenname (z. B. `f2:end`). Der Körper muss von einem früheren Schritt der Zeitleiste erzeugt werden. |
| `up` | `Vec3`: die Richtung, in die die v-Achse der Skizze zeigt. Wird beim Anlegen berechnet und gespeichert und bleibt, wenn die Fläche wandert oder sich dreht. Endlich und nicht der Nullvektor; Leser normieren sie. |

Die Fläche wird bei jedem Neuaufbau über ihren Namen an dem Körper gesucht, wie er unmittelbar vor dem Skizzenschritt ist. Die Engine rät nie einen Ersatz und sucht nie nach Ähnlichkeit.

`checkDocument` (`engine/src/model/document.cpp`) lehnt mit `bad_document` ab: einen Körper, den kein früherer Schritt erzeugt, einen leeren Flächennamen, ein `up`, das nicht endlich oder der Nullvektor ist. Der Pfad nennt `document.timeline[i].plane…`. Die App prüft dasselbe mit `sketchPlaneProblems` (`sketch-plane.ts`). `laterUsesOfBody` zählt Flächenskizzen mit: Hört ein Schritt auf, einen Körper zu erzeugen, verlieren sie ihre Grundlage.

## 5.2 Rahmenregel und Anlegeregel

Der **Rahmen** (`PlaneFrame`: `origin`, `u`, `v`, `normal`) einer Flächenskizze folgt aus der Außennormalen n der Fläche, einem Punkt p ihrer Ebene und dem gespeicherten `up`:

| Größe | Rechnung |
|---|---|
| Ursprung o | n · (n · p): der Weltnullpunkt, senkrecht auf die Ebene der Fläche geschoben. Er kann neben der Fläche liegen. |
| v | normalize(up − (up · n) n): `up`, in die Ebene projiziert. |
| u | v × n; damit ist n = u × v (rechtshändig). |

Ist |up − (up · n) n| < sin 1° (das gespeicherte `up` liegt auf der Normalen, weil sich die Fläche gedreht hat), gilt für die aktuelle Normale die Anlegeregel, und der Schritt bekommt die Warnung `sketch_plane_turned`.

Die **Anlegeregel** (`defaultSketchUp`) bestimmt das `up`, das eine neue Skizze speichert:

- Eine Fläche innerhalb 1° von waagerecht (|n · Z| ≥ cos 1°): u = normalize(X − (X · n) n), up = n × u. Die Oberseite hat u = +X, v = +Y wie die Ebene `xy`, die Unterseite u = +X, v = −Y.
- Jede andere Fläche: up = normalize(Z − (Z · n) n); v zeigt an der Fläche nach oben.

Die Regel steht zweimal im Code: in C++ (`engine/src/model/sketch_plane.cpp`, ohne OCCT, direkt testbar) und in TypeScript (`app/src/document/sketch-plane.ts`, damit die App `up` beim Anlegen speichern kann). Beide Seiten werden in den Tests gegen dieselbe Tabelle `tests/fixtures/engine/face-sketch-frames.json` gehalten (Toleranz 1e-12), damit sie nicht auseinanderlaufen.

## 5.3 Verhalten der Engine

Quellen: `engine/src/features/sketch.cpp` (`SketchKind`, `resolvePlane`), `engine/src/model/face_geometry.cpp` (`planeAndNormalOf`, `projectFaceEdges`), `engine/src/model/sketch_plane.cpp` (`faceSketchFrame`, `defaultSketchUp`).

1. **Ebene auflösen.** Ursprungsebene: fester Rahmen. Fläche: Körperzustand vor dem Schritt, `NameIndex::resolve` mit `RefUse::Single` (Regeln in 8.3), danach `planeAndNormalOf` (nur die Ebene und die Außennormale, nicht das teure `facePlaneOf`), dann `faceSketchFrame`.
2. **Randkanten projizieren.** `projectFaceEdges` liefert die Randkanten der Fläche in Skizzenkoordinaten (5.5).
3. **Lösen.** Die Skizze wird mit dem Rahmen und der projizierten Geometrie gelöst; `StepStatus.frame` und `StepStatus.projected` kommen mit der Antwort.
4. **Extrusion.** Ein Bereich der Skizze wird mit dem vorhandenen `extrudeRegion` auf dem Rahmen der Skizze gebaut; das Verbinden (`joinInto`) arbeitet mit einem Startdeckel, der koplanar mit der Körperfläche liegt (wie beim Extrudieren einer Fläche, `mergeSameDomain`).

`StepStatus.frame` gibt es für jeden Skizzenschritt mit aufgelöster Ebene, bei Ursprungsebenen immer.

## 5.4 Cache-Schlüssel

Der Schlüssel eines Skizzenschritts im Cache des Neuaufbaus (`SketchKind::key` in `engine/src/features/sketch.cpp`) beginnt wie bisher mit `sketch`, der Ebene und der Skizze als JSON.

- **Ursprungsebene:** unverändert, byte-gleich zum Schlüssel vor Protokoll 6. Die Netzschlüssel bestehender Dokumente bleiben deshalb gleich.
- **Fläche:** zusätzlich der aufgelöste Rahmen und die projizierte Geometrie als exakte Zahlen (mit der Marke `turned`, wenn die Achsen neu gewählt wurden) oder, wenn die Ebene nicht gefunden wurde, das Problem (`unresolved`). Ändert sich der Körper so, dass Rahmen und Randkanten gleich bleiben, kommt die Skizze aus dem Cache; wandert die Fläche oder ändern sich ihre Kanten, wird neu gelöst.

## 5.5 Projizierte Geometrie als feste Geometrie im Löser

Die Skizze speichert **keine** Liste projizierter Kanten. Die Engine bestimmt die Randkanten der Fläche bei jedem Neuaufbau neu; eine gespeicherte Liste könnte Kanten nicht abbilden, die eine spätere Änderung der Fläche hinzufügt.

Typen (`ProjectedGeometry`): `ProjectedPoint`, `ProjectedLine`, `ProjectedCircle`, `ProjectedArc`, je Liste nach Id sortiert.

| Id | Bedeutung |
|---|---|
| `@edge:<Kantenname>` | Linie, Kreis oder Bogen: eine Randkante der Fläche. |
| `@vertex:<Eckenname>` | Eine Ecke des Körpers (Endpunkt von Linien und Bögen; Kanten, die sich dort treffen, teilen ihn). |
| `@center:<Kantenname>` | Mittelpunkt eines Kreises oder Bogens. |

Die Namen sind die dauerhaften Namen von Kanten und Ecken. Darum folgt eine Bindung der Fläche, wenn sich der Körper ändert, solange die Kante ihren Namen behält.

Regeln im Löser (`engine/src/sketch/sketch.hpp`, `sketch_solver.cpp`, `engine/src/model/document.cpp` `readSketch`):

- **Feste Geometrie.** Punkte, Linien, Kreise, Bögen, Ellipsen, Ellipsenbögen und Splines mit `fixed`: alle Werte sind Konstanten des Lösers, keine Unbekannten (wie ein festgehaltener Punkt). Eine feste Kurve belegt dieselben Einträge im Parameterblock wie eine eigene ihrer Art (Bogen: Radius, Start- und Endwinkel; Ellipse: Brennpunkt und kleiner Radius; Ellipsenbogen dazu zwei Winkel; Spline: Gewichte und Knoten), nur als Konstanten, und bekommt keine inneren Gleichungen (keine Bogenregeln, keine Ausrichtung der Achsenenden), weil ihre Punkte selbst Konstanten sind. Die Parameter stehen in fester Reihenfolge: erst die eigenen Elemente in Listenreihenfolge, dann die projizierten Listen nach Id, ganz hinten bei den Punkten die Hilfspunkte fester Ellipsen und Splines (`@major:`, `@minor:`, `@pole:`, `isCurveHelperId` in `sketch.hpp`; sie zählen nicht als projizierte Geometrie). Eine Skizze ohne projizierte Bögen, Ellipsen und Splines behält damit genau ihre Parameter, in einer mit ihnen behalten die Unbekannten ihre Reihenfolge untereinander (Doctest „projected curves no constraint names leave the solution … exactly as without them“). Die Reihenfolge ist verbindlich, weil die Ergebnisse von ihr abhängen.
- **Gewöhnliche, symmetrische Abhängigkeiten.** Eigene Geometrie wird mit den normalen Abhängigkeiten und Maßen an projizierte Geometrie gebunden (`coincident`, `pointOnCurve`, Abstände …). Alle Abhängigkeiten werden gemeinsam in einem Löserlauf gelöst. Ein Widerspruch ist ein gewöhnlicher, benannter Löserfehler (`sketch_conflicting`).
- **Eigene Linien und Kreise** benutzen nur eigene Punkte (sonst `bad_document`); die Bindung läuft über eine Abhängigkeit.
- **Nur feste Bezüge.** Eine Abhängigkeit, die nur auf feste Bezüge und projizierte Geometrie zeigt, hat nichts zu lösen und wird abgelehnt (`bad_document`). Ebenso ein treibendes Maß (`driving: true`) darauf. Ein **Referenzmaß** (`driving: false`) nur auf feste Bezüge (projizierte Geometrie, `@origin`, `@axisU`, `@axisV`) ist erlaubt, etwa die Länge einer projizierten Kante: Die Engine gibt es nie dem Löser und misst es nach dem Lösen. Die App legt ein solches Maß darum direkt als Referenzmaß an und zeigt den Hinweis `fixedReference`; für eine Abhängigkeit nur aus Festem zeigt sie `fixedConstraint` (`dimension-tool.ts`, `constraint-tool.ts`).
- **Bögen, Ellipsen, Splines.** Ein projizierter Bogen ist ein fester Bogen des Lösers (`model::readSketch`, Klasse `FixedCurves` in `document.cpp`) und Bezug wie ein eigener: Tangential (überall an Linie, Kreis, Bogen; an einem Gelenk über `curveJoint`), Punkt auf Kurve, Konzentrisch, Gleich, Mittelpunkt, Abstände; Radius, Durchmesser und Bogenlänge nur als Referenzmaß. Wo eine Abhängigkeit einen Kreis braucht, zählt ein projizierter Bogen als sein Kreis (Artprüfung in `readSketch`). Projizierte Ellipsen, Ellipsenbögen und Splines (nur aus Projektionen) werden ebenso feste Kurven, mit Hilfspunkten für die Achsenenden und die inneren Pole; geprüft sind Punkt auf Kurve, Linie tangential an Ellipse und Tangential am Endpunkt eines Splines (`sketch_projected_curves_test.cpp`). `FixedCurves` lässt weg, was die Regeln des Lösers für eigene Kurven ablehnen würden (Radius über `maxProjectedReachMm`, Ellipse mit Radiendifferenz unter 2e-6 mm, rationaler Spline, Grad außer 2 bis 5, Knoten oder Vielfachheiten, die eigene Splines nicht haben können); ein Bezug darauf fällt mit `projected_lost` weg, die Kurve begrenzt weiter Bereiche (`withProjectedCurves`). So scheitert eine Skizze nie an einer Projektion. Die App spiegelt diese Regel in `app/src/model/projected-references.ts` (`projectedReferenceKind`), die Abhängigkeits- und Maßwerkzeuge bieten nur solche Kurven an (`refOfHit`, `refOfId` in `constraint-tool.ts`) und heben nur sie unter dem Zeiger hervor (`hoverHit` in `screens/sketch/tools.ts` mit der Ansicht); auswählen lässt sich eine projizierte Kurve weiter nicht (`selectableId`). Krümmung an projizierten Kurven bietet die App nicht an (ungeprüft). Grundregel: feste Kurven sind nur Konstanten im einen symmetrischen planegcs-System; es gibt keinen einseitigen Abhängigkeitstyp und keine nach Richtung geordneten Lösergruppen. Projizierte Linien, Kreise und Bögen begrenzen Bereiche wie eigene Kurven (5.9).
- **Automatische Fangpunkte.** Die Zeichenwerkzeuge rasten auf Fangpunkten von Kurven ein, auch von projizierten: 25, 50 und 75 % der Länge einer Linie oder der Bogenlänge eines Bogens, die vier Viertelpunkte eines Kreises (+u, +v, −u, −v im Skizzenrahmen; `viewport/sketch/fractions.ts`). Die Toleranz ist fest in Bildpunkten (die eines vorhandenen Punkts, 9 px) und wird nie aus Zoom oder Kameraabstand berechnet; vorhandene Punkte und der Ursprung gehen vor, ein Fangpunkt geht vor dem bloßen „auf der Kurve“ (`screens/sketch/snap.ts`). Ein Punkt auf einem Fangpunkt einer Linie oder eines Kreises bekommt die Abhängigkeit `pointOnCurve` an die Kurve, auf einem projizierten Bogen nimmt er nur die Position (`isProjectedNonReference` in `screens/sketch/project/reference.ts`; die Bindung setzt der Nutzer danach mit „Punkt auf Kurve“). Nur solange ein Zeichenwerkzeug aktiv ist und der Zeiger nahe an einer Kurve steht, zeigt genau diese Kurve ihre Fangpunkte als kleine Punkte; das Auswahlwerkzeug fängt nicht.
- **Gedachte scharfe Ecke einer Rundung.** Ein Bogen, dessen beide Enden tangential an einer Linie oder einem Bogen der Skizze enden, ist eine Rundung; der Schnittpunkt seiner beiden Nachbarn, als unendliche Gerade und als ganzer Kreis gedacht, ist ein weiterer Fangpunkt (`viewport/sketch/corners.ts`: `cornerMarks`, `snapCorner`). Er wird aus der Geometrie der Szene gefunden, nicht aus Abhängigkeiten (eine tangential gezeichnete Linie-Bogen-Linie-Folge gehört dazu, auch ohne Tangential-Abhängigkeit); parallele Nachbarn haben keinen Schnittpunkt, ein projizierter Bogen ist als Nachbar ausgeschlossen, als Rundung zwischen projizierten Linien aber erlaubt. Der Zeiger sieht ihn wie die Marken einer Kurve, mit dem festen Abstand in Bildpunkten (Anzeige ab 24 px, Fang ab 9 px, nie aus dem Zoom berechnet); ein vorhandener Punkt oder der Ursprung in der Nähe gewinnt (`pointTakenTest` in `fractions.ts`), ein Eckpunkt, der schon da ist (die Fase behält ihn immer, `cornerPointRule`), ist so ein Punkt. Ausgeblendete Hilfsgeometrie liegt nicht in der Szene, die der Fang sieht (`display.ts`). `SketchSession.pointer` fragt `SketchLayer.snapCorner` und lässt höchstens einen der beiden Fangpunkte (Marke einer Kurve, gedachte Ecke) aktiv sein, den näheren. `anchorOf` macht daraus `PointInput { x, y, onCurve, alsoOnCurve }`; `Draft.point` (`model/sketch-editor.ts`) legt den einen neuen Punkt mit zwei `pointOnCurve` an, im selben Schritt wie die Linie, der Kreis oder der Punkt, der ihn braucht. Liegt an der Ecke schon ein Punkt der Skizze (auch ein ausgeblendeter), nimmt `anchorOf` `{ snap }`. Es gibt kein Rundungsobjekt, das die Lage speichert: der Punkt ist ein gewöhnlicher Skizzenpunkt, der Löser rechnet den Schnitt. Die Vorschau zeigt die Ecke als Marke und, solange ein Klick sie nähme, zwei dünne gestrichelte Hilfslinien (`SketchPreview.extensions`, Linienstil `sketch.extension`) von den Enden der Rundung zur Ecke.
- **Nicht projiziert:** Ellipsen und Splines.
- **Nicht ziehbar.** Ein Zug an einem projizierten Punkt ist `bad_message`; die App zieht und löscht projizierte Geometrie nie. Projizierte Punkte und Elemente stehen nicht in `sketchSolveResult.points`, `circles` und `entities`.
- **Verlorene Bindung.** Eine Abhängigkeit mit einer `@`-Id, die die projizierte Geometrie nicht (mehr) hat, wird weggelassen und mit dem Problem `projected_lost` genannt; der Rest der Skizze wird gelöst. Im Ergebnis hat sie den Zustand `lost`. Das gilt ebenso für projizierte Geometrie, die es gibt, aber von anderer Art als die Abhängigkeit braucht (die Kante dieses Namens ist nach einer Änderung ein Bogen statt einer Linie, oder der Bezug nennt den Bogen selbst): Die Abhängigkeit fällt weg, nie wird das ganze `model.sync` mit `bad_document` abgelehnt. Es wird nie umgehängt oder geraten.

## 5.6 Probleme

| Code | Wann | `refs` |
|---|---|---|
| `reference_lost`, `reference_ambiguous` | Der Körper hat die Fläche an dieser Stelle der Zeitleiste nicht (verloren) oder es sind mehrere Stücke von ihr übrig (mehrdeutig, 8.3); bei genau einem Stück nimmt die Skizze es. Der Skizzenschritt ist `error`, hat keinen Rahmen und keine projizierte Geometrie. Löst `face_not_found` für `model.sync` ab. | Körper-Id, Flächenname |
| `face_not_planar` | Die Fläche ist nicht eben; Skizzen liegen nur auf ebenen Flächen. | Körper-Id, Flächenname |
| `upstream_failed` | Der Körper oder die Fläche stammt von einem Schritt, der gescheitert ist. Extrusionen aus einer gescheiterten Skizze scheitern damit ebenfalls. | der gescheiterte Schritt |
| `sketch_plane_turned` | Warnung: Das gespeicherte `up` liegt innerhalb 1° der Normalen; die Achsen wurden wie beim Anlegen neu gewählt. „Skizzenebene neu wählen“ speichert ein neues `up`. | Körper-Id, Flächenname |
| `projected_lost` | Warnung: Abhängigkeiten oder Maße zeigen auf projizierte Geometrie, die die Skizze an dieser Stelle nicht hat (die Kante ist weg oder umbenannt, oder die Skizze liegt auf einer Ursprungsebene) oder die von anderer Art ist als gebraucht (eine projizierte Kurve, die der Löser nicht nimmt, etwa ein rationaler Spline; eine Kante gleichen Namens, die nach einer Änderung ein Bogen statt einer Linie ist). Diese Abhängigkeiten fallen weg. | die weggelassenen Abhängigkeiten, dann die fehlenden oder falschen Ids |
| `projected_too_many` | Die Fläche hat mehr projizierte Punkte, Linien, Kreise und Bögen als `maxProjectedGeometry` (10.000). Nur dieser Skizzenschritt scheitert, ohne Rahmen; `values`: `count`, `allowed`. | Körper-Id, Flächenname |
| `extent_exceeded` | Eigene Geometrie reicht nach dem Lösen über `maxModelExtentMm` hinaus, etwa ein Punkt an einer projizierten Ecke weit vom Rahmenursprung. Nur dieser Skizzenschritt scheitert. (Projizierte Geometrie jenseits von `maxProjectedReachMm` gäbe dasselbe Problem ohne Rahmen; ein Körper innerhalb der Modellgrenze erreicht das nie.) | das Element |

**Grenzen.** Eigene Elemente und Abhängigkeiten einer Skizze zählen gegen `maxSketchGeometry` und `maxSketchConstraints`, projizierte Elemente getrennt davon gegen `maxProjectedGeometry` (gleich hoch). Die Grenze von 500 m (`maxModelExtentMm`) gilt für eigene Geometrie in Skizzenkoordinaten und für Welt-Koordinaten. Projizierte Geometrie ist davon in Skizzenkoordinaten ausgenommen: Der Rahmenursprung ist der Weltnullpunkt, senkrecht auf die Ebene gefällt, darum liegt ein Punkt einer Fläche innerhalb der Modellgrenze bis zu √3 × 500 m von ihm entfernt. Sie muss nur endlich sein und höchstens `maxProjectedReachMm` (1000 m) erreichen. Das Dokument selbst nennt keine projizierte Geometrie; seine Prüfung beim Öffnen und in `checkDocument` zählt nur eigene Elemente. Was an der Fläche hängt, lässt darum nie den ganzen `model.sync` scheitern, nur den Skizzenschritt mit benanntem Problem: Ein gespeichertes Dokument, das gebaut hat, wird nicht unbaubar.

Die App erkennt den Zustand einer Flächenskizze in `app/src/model/sketch-frames.ts` (`sketchPlaneState`). Eine Skizze ohne aufgelöste Ebene wird nicht geöffnet; ihre Ebene wird mit dem Befehl `sketch.setPlane` neu gewählt (in der Oberfläche „Skizzenebene neu wählen“, ein Rückgängig-Schritt, die 2D-Geometrie bleibt).

## 5.7 Protokoll 6

`protocol.version` steigt von 5 auf 6, `documentFormat` von 1 auf 2 (3.14). Neu:

| Stelle | Inhalt |
|---|---|
| `BodyFacePlaneRef`, `PlaneRef` | Union aus `OriginPlaneRef` und `BodyFacePlaneRef`. |
| `StepStatus.frame` (`PlaneFrame`, optional) | Wo die Ebene eines Skizzenschritts liegt. |
| `StepStatus.projected` (`ProjectedGeometry`, optional) | Die Randkanten der Fläche als feste Geometrie; nur bei einer Flächenskizze mit Rahmen. |
| `sketch.solve`: `frame`, `projected` (optional) | Bei `plane.kind = bodyFace` ist `frame` Pflicht, bei einer Ursprungsebene verboten (`bad_message`); `projected` nur bei einer Fläche. Beides sind die Werte des letzten `model.sync`: Die Engine hält zwischen Befehlen nichts und sucht die Fläche hier nicht. |
| `sketchSolveResult.constraints` | Neuer Zustand `lost`. |

Prüfungen von `frame` (`checkedFrame`): alle Zahlen endlich, `u`, `v` und `normal` Einheitsvektoren innerhalb 1e-9, paarweise senkrecht, `normal` = `u` × `v`, sonst `bad_message`; ein Ursprung jenseits von `maxModelExtentMm` ist `limit_exceeded` (`modelExtent`). Prüfungen von `projected` (`checkProjected`): Ids in der richtigen Form und eindeutig, Linien, Kreise und Bögen auf eigenen Punkten, Zahlen endlich und höchstens `maxProjectedReachMm`, Radien größer als 0 (`bad_message`); mehr als `maxProjectedGeometry` Elemente sind `limit_exceeded` (`projectedGeometry`).

**Warum ein älteres Programm eine Datei mit Flächenskizze ablehnt.** Die Datei hat die Formatversion 2 (3.14). Ein Programm mit Protokoll 5 liest nur Version 1 und lehnt sie darum mit `newer_format` ab („stammt aus einer neueren Version“), bevor es den Inhalt liest. Ein Dokument mit Flächenskizze darf nicht still falsch gelesen werden, wie bei `ExtrudeFeature.face` (4.1).

## 5.8 Tests

Engine: `engine/tests/unit/face_sketch_test.cpp` (Bereichserkennung mit Schnitten und Berührungen, Leistungstest mit 10.000 Linien, Rahmenregel gegen die gemeinsame Tabelle, Skizze auf `f2:end` des Quaders mit Kreis, verbunden und als neuer Körper, Folgen einer Höhenänderung, Cache mit gleichem Netzschlüssel, verlorene, verbrauchte und nicht ebene Fläche, `checkDocument`-Ablehnungen, projizierte Kanten und Bereiche, Bindung an eine projizierte Ecke, `projected_lost`, Widerspruch, `sketch.solve` mit und ohne Rahmen, Grenzen (`face sketch limits: …`: projizierte Geometrie jenseits von 500 m in Skizzenkoordinaten, eigene und projizierte Elemente getrennt gezählt, `projected_too_many`), keine frühere Bereichsregel auf Flächen), `engine/tests/unit/model_test.cpp`, `engine/tests/unit/limits_test.cpp`, `engine/tests/unit/project_file_test.cpp` (Formatversion 2, Version 1 lesbar). App: `tests/unit/document/sketch-plane.test.ts`, `tests/unit/model/face-sketch.test.ts` (auch: bei offener Skizze kein `model.sync`), `tests/unit/model/model.test.ts` (`waitPlaneSteps` nach einem gescheiterten Neuaufbau), `tests/unit/files/file-engine.test.ts`, `tests/unit/commands/face-sketch.test.ts`, `tests/unit/viewport/sketch-projected.test.ts` und die aufgezeichneten Engine-Antworten in `tests/fixtures/engine/`.

## 5.9 Bereichserkennung

Die Bereiche einer Skizze (`sketchSolveResult.profiles`, `Region`) bestimmt `findRegions` in `engine/src/model/profiles.cpp`. Seit Protokoll 6 teilt die Engine Kurven an jedem Schnitt- und Berührpunkt; die Meldung `profile_intersecting` gibt es nicht mehr.

**Eingang.** Linien, Kreise und Bögen der Skizze, eigene und projizierte; Konstruktionslinien nehmen nicht teil.

**Aufteilung.** Jede Kurve wird an jedem Schnittpunkt mit einer anderen Kurve geteilt, ebenso dort, wo ein Endpunkt auf einer anderen Kurve liegt oder zwei Kurven sich berühren (tangential). Stücke, die aufeinander liegen, zählen einmal: eigene Kurven vor projizierten, sonst gilt die kleinere Id. Die Bereiche sind die Flächen dieser Aufteilung; Löcher wie bisher.

**Namen aus Ids, nie aus Lagen.** Dadurch bleiben sie, solange sich nur Maße ändern.

| Was | Name |
|---|---|
| Ecke mit eigenem Punkt | die Punktgruppe: der erste Punkt in Listenreihenfolge unter den Punkten, die durch treibende `coincident`-Abhängigkeiten verbunden sind |
| Schnittpunkt ohne eigenen Punkt | `<a>*<b>` der beiden Kurven, kleinere Id zuerst (erst Buchstabe, dann Zahl); bei zwei Treffern `#1` und `#2` (Linie: entlang von `p1`; zwei Kreise: `#1` links der Linie vom Mittelpunkt von `a` zu dem von `b`) |
| Treffen mehrere Ecken an einer Stelle | die kleinste Punktgruppe, sonst der kleinste Schnittname |
| Ungeteilte Kurve | ihre eigene Id |
| Stück einer geteilten Kurve | `<Kurve>[<von>~<bis>]`; Linien von `p1` nach `p2`, Kreise und Bögen gegen den Uhrzeigersinn |

`Region.key` besteht aus den Ids der Kurven und Stücke der Außenschleife, sortiert und mit Komma verbunden, dann je Loch `|` und dessen sortierte Ids, die Löcher sortiert. `Region.outer` und `Region.holes` nennen nur Kurven-Ids (eine geteilte Kurve einmal je Stück, projizierte Ids eingeschlossen); die Stück-Ids stehen nur im `key`. Eine Skizze, deren Kurven sich weder kreuzen noch berühren, ergibt byte-gleiche Bereiche und Schlüssel wie vor der Änderung.

**`Region.determined`.** Wahr, wenn jede Kurve der Außenschleife und der Löcher voll bestimmt ist; projizierte Kurven sind fest und zählen als bestimmt. Es braucht die Elementzustände und ist darum falsch, wenn die Anfrage `diagnose: false` hatte.

**Abgeschnürte Bereiche.** Berührt ein Kreis eine Kante von innen, entsteht eine Schleife, die sich in einem Punkt berührt. `model/profile_face.cpp` zerlegt sie in einfache Drähte mit gemeinsamem Punkt.

**Alte Dokumente.** Ein `ProfileRef` nennt den Schlüssel eines Bereichs. Findet die Engine ihn nicht unter den heutigen Bereichen, sucht sie ihn exakt unter den Bereichen der früheren Regel (`findRegionsWithoutCrossings`: Kurven, die sich kreuzen oder berühren, ohne einen Punkt zu teilen, bleiben ganz außen vor; aufgerufen in `features/extrude.cpp`). So behält ein Rahmen um zwei sich kreuzende Kurven seine Extrusion als Rahmen ohne Löcher. Diese Suche greift nur, wenn der Schlüssel fehlt, und rät nie; sonst bleibt es bei `profile_not_found`. Sie gilt nur für Skizzen auf Ursprungsebenen: Dokumente der früheren Regel (Formatversion 1) hatten keine Flächenskizzen. Enger geht es nicht: Ein Dokument der Version 1 wird beim Öffnen zu Version 2, und nichts im Dokument sagt, nach welcher Regel ein Schlüssel entstand.

**Leistung** (Messwerte des Engine-Tests `regions: 10000 lines, apart, in crossing chains and as a crossing grid`, im Test aufgenommen, kein Versprechen): `findRegions` brauchte für 10.000 getrennte Linien 102 bis 144 ms, für 10.000 Linien in kreuzenden Ketten 116 bis 194 ms und für ein Gitter mit 10.000 Schnitten 169 bis 222 ms. Die Brücken- und die Komponentensuche arbeiten ohne Rekursion, damit große Skizzen den Stapel nicht füllen.

**App.** Beim Rahmen einer Flächenskizze wartet die App nur auf die Schritte vor der Skizze (`planeSteps` und `waitPlaneSteps` in `app/src/model/model-sync.ts`), nicht auf den ganzen Neuaufbau. Solange eine Skizze offen ist (`ModelSync.hold`), schickt nichts einen `model.sync`: Eine spätere Flächenskizze behält den Rahmen und die Bereiche der gezeigten Antwort, bis die Skizze beendet ist und der Neuaufbau sie neu auflöst. Eine Flächenskizze holt ihren Rahmen darum vor dem Halten (`openEditor` in `halfcube-model.ts`). Eine gescheiterte Antwort bekommt nur, wer auf sie gewartet hat; der nächste Aufruf fragt neu.

## 5.10 Sichtbarkeit von Skizzen, gleiche Ebene, Wahl der Bereiche

**`sketch.setVisible`** (`app/src/commands/builtin-sketch.ts`) blendet eine Skizze im 3D-Bild ein oder aus (das Auge im Baum). Parameter: `sketch` (Id eines Skizzenschritts) und `visible`. Die Funktion `withSketchVisible` (`app/src/model/doc-edit.ts`) setzt `visible` am Skizzenschritt und gibt dasselbe Dokument zurück, wenn die Skizze schon so steht oder nicht existiert. Der Befehl macht genau einen Rückgängig-Schritt; ändert der Aufruf nichts, gibt es keinen Schritt (`changed: false` in der Antwort). Eine unbekannte Skizze ist `not_found`. Eine ausgeblendete Skizze bietet ihre Bereiche dem Extrudieren weiterhin an. Scheitert der Befehl in der Oberfläche (`toggleSketchEye` in `MainWindow.tsx`), zeigt sie den Fehler `HC-MAIN-025`.

**`body.setVisible`** (`app/src/commands/builtin-body.ts`) blendet Körper im 3D-Bild ein oder aus (das Auge der Körperzeile im Baum). Parameter: `visible` und `bodies` (Ids) und/oder `components` (Ids; eine Komponente steht für alle Körper in ihr und unter ihr), mindestens eins von beiden. Das eigene Auge einer Komponente ist etwas anderes: `component.setVisible` (52.4). Das Dokumentfeld ist `Body.visible`, das es seit dem ersten Dateiformat gibt (ein neuer Körper beginnt mit `true`), es braucht also keine Formatänderung und keine Migration; ältere Dateien sind gültig, wie sie sind. `withBodyVisible` und `setBodyVisible` (`app/src/document/body-visible.ts`) setzen es mit denselben Zielen wie `body.setTransparency`, geben dasselbe Dokument zurück, wenn nichts zu ändern ist (kein Rückgängig-Schritt, `changed: false`), und machen sonst genau einen Rückgängig-Schritt. Eine unbekannte Id ist `not_found`. Das Feld ist reine Anzeige: Die Engine liest es nicht, darum zählt es nicht zur Eingabe von `model.sync` (`sameModelComponents`, `modelKey` in `model-sync.ts`), und ein Klick auf das Auge löst keinen Neuaufbau aus. Die Ansicht bekommt die ausgeblendeten Körper gar nicht (`committedBodies(view, componentOf, opacityOf, hidden)` in `screens/main/view-bridge.ts`, die Menge kommt aus `hiddenBodyIds(doc)`): Sie werden nicht gezeichnet, sind nicht wählbar, werden von keiner Schnittansicht angeschnitten und zählen nicht für die Einpassung der Ansicht auf alles (`fitAll`); eine Auswahl, die sie enthielt, verliert sie (`afterContentChange`), und die Ansicht behält die Netze der Körper, die bleiben (`keptBodies`). Die Analysen kennen das Feld schon (`analysis-resolve.ts`, `analyses/common/targets.ts`: „alle sichtbaren Körper“). Stückliste und Exportdialog zeigen einen ausgeblendeten Körper wie jeden anderen mit einer Marke `hidden` (`bom-model.ts`, `export-model.ts`): Was gebaut ist, steht in der Liste, nicht was sichtbar ist. Der Baum gibt jeder Körperzeile ein `eye` (`tree-model.ts`), ausgenommen ein Körper, den ein Schritt verbraucht hat; `MainWindow.tsx` führt den Klick und die Taste V über `toggleBodyEye` aus und zeigt einen Fehler als `HC-MAIN-025`.

**Auswahlsätze** (`protocol/parts/document/selection-sets.json`, `app/src/document/selection-sets.ts`, `app/src/commands/builtin-selection-set.ts`). Das Dokumentfeld `selectionSets` ist eine optionale Liste von `SelectionSet` (`id` mit dem Buchstaben `w`, `name` mit 1 bis 80 Zeichen, `members`). Ein Mitglied ist ein Objekt mit dem Etikett `kind`: `body` (`body`), `component` (`component`), `sketch` (`sketch`, die Id des Skizzenschritts) oder `face`, `edge`, `vertex` (`body` plus der dauerhafte Name des Teils im Feld `face`, `edge` oder `vertex`; verwendet wird `refName`, sonst `name` aus den Listen des Körpers). Ein Satz hält jedes Ding höchstens einmal, höchstens 10000 Dinge, ein Dokument höchstens 100 Sätze. Ein Dokument ohne Sätze trägt das Feld nicht. **Format:** Das Feld ist rein additiv und optional, `documentFormat` bleibt 3 und es gibt keine Migration (wie bei `views` und `startView`); eine ältere Datei ist gültig, wie sie ist. Weil der Motor Dokumentfelder streng prüft (`rejectUnknownMembers`), kennt auch `engine/src/generated/protocol.hpp` das Feld, es ist aus `engine-protocol.json` erzeugt (`node protocol/generate.mjs`). Der Motor liest die Sätze nie: `selectionSets` steht in `MODEL_FREE_FIELDS` (`app/src/model/model-sync.ts`), eine Änderung daran löst kein `model.sync` aus. Die Regeln, die das Schema nicht sagt (eindeutige Ids, Namenslänge, keine doppelten Mitglieder, Grenzen), prüft `selectionSetProblems` über `documentProblems`. **Befehle:** `selectionSet.create` (`name` optional, `members`: flache Objekte `{kind, body?, component?, sketch?, name?}`), `selectionSet.rename`, `selectionSet.replace` (Ids bleiben, Name bleibt) und `selectionSet.delete` machen je genau einen Rückgängig-Schritt; ein Befehl, der nichts ändert (`changed: false`), macht keinen. Fehler: `invalid_params` für einen schlechten Namen oder ein Mitglied, dem ein Feld seiner Art fehlt, `refused` mit `details.reason` `empty_set`, `too_many` oder `too_many_members`, `not_found` für eine unbekannte Satz-Id. `selectionSet.select` wählt die Dinge eines Satzes in der Ansicht (Antwort `selected` und `missing`). Fehlende Dinge bleiben im Satz und werden nie stillschweigend entfernt (`resolveSet` in `app/src/screens/main/selection-set-model.ts`). Die Fenster-Schicht ist `use-selection-sets.tsx` (Aktionen, Rückfragen mit `useConfirm`, Fehlerdialoge `HC-MAIN-041` bis `-048`) und `SelectionSetsNode.tsx` (Zeilen, Namensfeld, Menü).

**Isolieren** (`app/src/screens/main/isolation-model.ts`, `use-isolation.ts`, `IsolationBar.tsx`). Der Zustand lebt nur im Fenster, nicht im Dokument: nicht gespeichert, kein Rückgängig-Schritt, kein `changeCount`. Die Befehle `view.isolate` (`kind` `body`, `sketch`, `component` oder `set`, dazu `id`) und `view.endIsolation` haben `undo: "none"`, laufen auch während einer Geste oder eines Dialogs und brauchen die Ansicht: Das Fenster stellt sie über `workspace.provideViewState` (`ViewStateService` in `app/src/commands/workspace.ts`) bereit, ohne Ansicht antworten sie `unavailable` (`details.reason: "needs_view"`). `isolationOf(doc, target)` hält beim Start fest, was ausgeblendet wird (`hiddenBodies`, `hiddenSketches`, `hiddenConstruction`) und was trotz ausgeschaltetem Auge sichtbar bleibt (`forcedBodies`, `forcedSketches`); danach angelegte Körper sind sichtbar. Das Isolieren ändert kein Auge: `MainWindow.tsx` gibt der Ansicht `hiddenBodiesUnder(isolation, hiddenBodyIds(doc))` und filtert Skizzen mit `sketchShownUnder`; Konstruktionsgeometrie fällt weg, Ursprung und Raster bleiben. Ziel weg oder neues Dokument (`lastChange === "load"`) beenden es. **Esc-Reihenfolge:** `useSelection` fragt nach offenen Dingen (Zug, Feld, Dialog, Menü) die Option `onEscape` ab, erst danach löscht es die Auswahl. Das Isolieren richtet sich nie nach einem Abstand oder Schwellwert.

**`sketch.create` mit `sketchPlane`.** Neben `plane` und `face` nimmt `sketch.create` den Parameter `sketchPlane`, die Id eines Skizzenschritts. Genau einer der drei muss gesetzt sein, sonst `invalid_params` (Code `onePlane`). Die neue Skizze liegt auf derselben Ebene und hat denselben 2D-Rahmen wie die Quellskizze: Eine Ursprungsebene wird übernommen; bei einer Fläche wird sie wie eine gewählte Fläche geprüft (`facePlaneRef` in `halfcube-model.ts`), bekommt aber das gespeicherte `up` der Quellskizze (`copiedSketchPlane` in `app/src/document/sketch-plane.ts`). Gleiche Skizzenkoordinaten sind damit gleiche Raumpunkte. Fehlerfälle: unbekannte Quellskizze `not_found`; eine Fläche, die nicht mehr im gezeigten Modell steht, nicht eben ist oder zu spät erzeugt wurde, `refused` mit `details.reason` (`face_not_found`, `face_not_planar`, `face_not_usable`); in diesem Fall entsteht keine Skizze.

**Extrusion aus Bereichen.** Legt die Extrusion beim Bestätigen einen neuen Schritt aus Bereichen einer Skizze an, blendet sie diese Skizze aus, im selben Rückgängig-Schritt (`extrude-editor.ts`, `withSketchVisible`): Die Linien lägen sonst auf dem neuen Körper. Rückgängig zeigt die Skizze wieder. Eine Flächeneingabe blendet nichts aus, und das Bearbeiten eines vorhandenen Schritts ändert die Sichtbarkeit nie.

**Wahl der Bereiche beim normalen Auswählen.** Solange nichts anderes die Maus benutzt, bietet die Ansicht die geschlossenen Bereiche der sichtbaren, fertigen Skizzen an (`restingProfiles` in `app/src/screens/main/profile-bridge.ts`; die offene Skizze gehört nicht dazu, eine ausgeblendete bietet nichts an). Die Ansicht bekommt sie mit `setProfiles(profiles, { quiet: true })` (`ProfileOptions` in `app/src/viewport/types.ts`). Im Modus `quiet` (`three-profiles.ts`) hat ein Bereich in Ruhe keine Füllung; gezeichnet werden nur der überfahrene und der gewählte Bereich, ohne Zeiger also keine Füllung. Bei der Wahl (`choosePick` in `app/src/viewport/picking.ts`) kommen Skizzenlinien und Kanten zuerst; ein Bereich, der nicht hinter dem Körper liegt, schlägt die koplanare Körperfläche. Ein Klick in einen Kreis auf einer Fläche wählt so den Kreis, nicht die ganze Fläche.

**Linien genau hintereinander.** In einer Standardansicht ohne Perspektive deckt jede Kante eines Quaders die Kante dahinter genau ab. Liegen zwei Linien oder Ecken auf dem Bildschirm weniger als 0,01 px auseinander, zählt deshalb die vordere (`byPointer` in `app/src/viewport/picking.ts`), sonst die nähere am Zeiger. Geprüft in `tests/unit/viewport/picking.test.ts` und mit der echten Maus in `tests/e2e/specs/pick-in-start-view.spec.ts`.

# 6 Protokoll in Teilen

Das Protokoll (die Nachrichten der Engine und das gespeicherte Dokument) hat eine Quelle. Aus ihr erzeugt `protocol/generate.mjs` den TypeScript- und den C++-Code und die JSON-Schemas. Jede Schrittart steht in einer eigenen Datei, damit eine neue Art keine gemeinsame Datei ändert. Die Protokollversion ist **10**. Protokoll 7 brachte den Wächter für hängende Engine-Befehle, Protokoll 8 Formeln, Unterdrücken und die Zurückroll-Marke (6.3), Protokoll 9 die Kurvenarten der Skizze (6.4 und Kapitel 18), Protokoll 10 die Netze mit Float64-Ursprung je Körper (6.5 und Kapitel 44).

## 6.1 Quellen und erzeugte Dateien

| Quelle | Inhalt |
|---|---|
| `protocol/engine-protocol.json` | Kopf (`protocol.version`), Konstanten (`documentFormat`, Fristen, Grenzen), Fehler- und Problemcodes, Feldgruppen, gemeinsame Dokumenttypen (`Quantity`, `Scalar`, `SketchData`, `Body` …), Befehle und Nachrichten |
| `protocol/parts/<Gruppe>/<Name>.json` | Je Schrittart eine Datei: `parts/sketch/sketch.json` (`SketchFeature`), `parts/sketch/sketch-curves.json` (die Kurvenarten der Skizze, Kapitel 18) und `parts/solid/extrude.json` (`ProfileRef`, `ExtrudeFeature`) |

`node protocol/generate.mjs` schreibt daraus:

| Erzeugte Datei | Inhalt |
|---|---|
| `app/src/engine/generated/protocol.ts` | TypeScript-Typen, Konstanten und die Tabelle Befehl → Antwort |
| `app/src/document/generated/document-schema.ts` | JSON-Schema des gespeicherten Dokuments als TypeScript-Wert |
| `engine/src/generated/protocol.hpp` | C++-Konstanten, Strukturen, JSON-Schreiber und -Leser |
| `protocol/engine-protocol.schema.json`, `protocol/document.schema.json` | JSON-Schemas (Entwurf 2020-12) |
| `engine/src/generated/branding.hpp`, `installer/setup/Generated/*` | Produktname aus `branding/branding.json` |

```
node protocol/generate.mjs           schreibt die erzeugten Dateien
node protocol/generate.mjs --check   Exit 1, wenn eine erzeugte Datei fehlt oder abweicht
```

`--check` läuft als `npm run check:protocol` und gehört zu `npm run ci:checks`. Erzeugte Dateien werden nie von Hand geändert oder bei einem Merge-Konflikt von Hand zusammengeführt: Quellen zusammenführen, neu erzeugen, beide mit committen. Mit `--source-dir <Ordner>` und `--out-root <Ordner>` liest und schreibt der Generator an anderer Stelle; das brauchen nur seine Tests (`tests/unit/engine/protocol-parts.test.ts`).

## 6.2 Aufbau eines Teils

Ein Teil darf diese Abschnitte haben, sonst nichts (außer `$comment`):

| Abschnitt | Wirkung |
|---|---|
| `documentTypes` | Neue Typen des gespeicherten Dokuments. Sie stehen im Ergebnis dort, wo `engine-protocol.json` in `documentTypes` den Platzhalter `$parts` hat, in der Reihenfolge der Teile. |
| `fieldGroups` | Benannte Gruppen von Feldern, die ein Typ mit `"include"` übernimmt. `TimelineStep` (in `engine-protocol.json`) gibt jedem Schritt das Feld `suppressed`. |
| `unionVariants` | `{ "Feature": ["ExtrudeFeature"] }` hängt Varianten an eine Union an, auch an eine, die woanders steht. |
| `problems` | Neue Problemcodes (`{ "code", "doc" }`), hinter denen der Hauptquelle. |
| `commands` | Neue Befehle, hinter denen der Hauptquelle. |

Die Teile werden in der Reihenfolge ihrer Pfade (reine Zeichenfolge-Ordnung, nicht die des Dateisystems) zusammengeführt. Die Reihenfolge der Varianten von `Feature` ist die der Teile; darum steht `parts/sketch/` vor `parts/solid/`. Ein Name, eine Variante oder ein Code, den zwei Quellen definieren, bricht ab und nennt beide Quellen; nichts wird still überschrieben. Der Generator braucht nur Node.

Das Gerüst eines Teils für eine neue Art (Beispiel `revolve`, ohne die Felder der Art):

```json
{
  "documentTypes": {
    "RevolveFeature": {
      "include": ["TimelineStep"],
      "doc": "…",
      "fields": {
        "id": { "type": "string" },
        "type": { "type": "string", "const": "revolve" },
        "name": { "type": "string" },
        "component": { "type": "string" }
      }
    }
  },
  "unionVariants": { "Feature": ["RevolveFeature"] },
  "problems": [{ "code": "revolve_axis_on_profile", "doc": "…" }]
}
```

Eine neue Art ist im Dokument eine neue Union-Variante und ihre Felder sind optional oder neu; ältere Dokumente lesen sich unverändert, die Netzschlüssel ihrer Körper bleiben byte-gleich.

## 6.3 Neu in Protokoll 8

| Stelle | Inhalt |
|---|---|
| `Quantity.expression`, neuer Typ `Scalar` | Der Text der Formel, aus der ein Wert berechnet wurde (Kapitel 13). `value` zählt; die Engine liest `expression` nie. `Scalar` ist eine Zahl ohne Einheit mit demselben Feld. |
| `TimelineStep.suppressed` (Feldgruppe) | `true` schaltet einen Schritt ab (nur gespeichert, solange er wahr ist). |
| `HalfCubeDocument.rollbackBefore` | Id eines Schrittes; ab ihm wird nichts gebaut. Ein Id, den die Zeitleiste nicht hat, ist `bad_document`. |
| `HalfCubeDocument.stepGroups`, Typ `TimelineGroup` (`id` mit Art `g`, `name`, `steps`) | Gruppen von Schritten, die in der Zeitleiste nebeneinander stehen (Kapitel 14). Nur gespeichert, solange es eine gibt; ein Dokument ohne Gruppen bleibt Byte für Byte, wie es war, und ein älteres Programm liest es wie bisher. Die Engine liest `stepGroups` nie: Eine Gruppe ändert nichts daran, wie gebaut wird; sie steht im Protokoll, weil die Engine unbekannte Felder ablehnt. Das Format bleibt 3 (nur im Dokument, das noch kein Nightly gelesen hat, wie alles nach Version 2). |
| `StepStatus.state` | Zusätzlich `suppressed` und `rolledBack`. |
| `model.sync.noCache` | Baut jeden Schritt neu und ignoriert den Zwischenspeicher (für Tests). |
| `ModelResult.endedBodies` | Körper, die ein Schritt verbraucht oder entfernt hat (`EndedBody`: Körper und Schritt). |
| Probleme `reference_lost`, `reference_ambiguous`, `upstream_suppressed` | Siehe 8.3 und 7.4. `Problem.reference` (`ReferenceIssue`) nennt Schritt, Feld, gespeicherten Namen, Körper und die Stücke. |
| `BodyFace.refName`, `BodyEdge.refName` | Der Name, den ein neuer Bezug speichert, wenn er kürzer ist als der Name des Teils (8.3). |

Formeln, unterdrückte Schritte und die Marke gehören zu `documentFormat` 3 (3.14): Ein Programm, das nur Version 1 oder 2 liest, meldet ein solches Dokument als zu neu (`newer_format`), nicht als beschädigt.

## 6.4 Neu in Protokoll 9

Die Kurvenarten der Skizze: Bögen, Ellipsen, Splines, Kegelschnitte, Text und Anordnungen, die Mittellinie, die Abhängigkeiten `tangent`, `midpoint`, `concentric`, `collinear` und `symmetric` und die Maße `arcLength`, `majorRadius` und `minorRadius`. Typen, Regeln und die Änderungen an der Hauptquelle stehen in Kapitel 18, die Engine in Kapitel 19, die App in Kapitel 20. `documentFormat` bleibt 2.

Für die Skizzenwerkzeuge zum Ändern wurde Protokoll 9 ergänzt, ohne die Versionsnummer zu ändern: die Kurvenart Ellipsenbogen (`SketchEllipseArc`, Id-Buchstabe `u`, Liste `ellipseArcs`), die Maßart `offset`, die Schrittarten `trim`, `extend`, `break`, `fillet`, `chamfer`, `blend`, `offset`, `copy` und `ellipseArc`, der Spline-Endwert `"cut"`, der Befehl `sketch.curveOps` mit der Antwort `sketchCurveOpsResult`, die Probleme `offset_too_large` und `curve_not_found`, die Grenze `maxCurveCuts` und die Felder `comment` und `favorite` am Parameter. Alles steht in Kapitel 21; die Engine in Kapitel 22, die App in den Kapiteln 23 bis 25.

Für die Abhängigkeiten der Skizze wurde Protokoll 9 noch einmal ergänzt, ohne die Versionsnummer zu ändern: die Abhängigkeitsarten `curvature` und `polygon`, die Anfragefelder `explain` und `proposals` von `sketch.solve` und die Antwortfelder `explained`, `dropped` und `proposalsCut`, dazu die Nachprüfung jeder Lösung. Alles steht in Kapitel 26; die Engine in Kapitel 27, die App in Kapitel 28.

Für die Körperschritte wurde Protokoll 9 ein drittes Mal ergänzt, ohne die Versionsnummer zu ändern: zwanzig Schrittarten (`revolve`, `sweep`, `loft`, `rib`, `web`, `emboss`, `hole`, `thread`, `box`, `cylinder`, `sphere`, `torus`, `coil`, `pipe`, `pattern`, `mirror`, `thicken`, `constructionPlane`, `constructionAxis`, `constructionPoint`), die Feldgruppe `BodyOperation`, die Bezüge `GeomRef`, die neuen Felder von `extrude` und `SketchFeature.projections`. Alles steht in Kapitel 29; die Engine in Kapitel 30, die App in Kapitel 31. Die Arten gehören zu `documentFormat` 3 (3.14).

## 6.5 Neu in Protokoll 10

Jedes Netz und jede Punktmenge in Modellkoordinaten kommt als Float32 relativ zu einem Pflichtfeld `origin` (`labelOrigin` bei den Flächengruppen), die Konstante `localOriginFreeMm` legt fest, wann er null ist. Die Versionsnummer steigt, weil sich die Bedeutung von `positions` ändert. Das Dokumentformat bleibt. Dazu ist die Beschreibung von `FacePlane.point` berichtigt. Alles steht in Kapitel 44.

## 6.6 Fortschritt und Zeitgrenzen

Ein Hänger wird am fehlenden Fortschritt erkannt, nicht an der Gesamtdauer: Ein Dokument mit vielen Schritten darf beliebig lange rechnen.

**Nachricht `progress`** (`phase`, `done`, `total`). `model.sync`, `inspect.interference` und `export.bodies` (nur Netzformate) schicken sie, bevor sie das nächste Stück beginnen; die Antwort folgt erst danach. Alle anderen Nachrichten mit `replyTo` sind endgültig.

| `phase` | Gezählt wird | Wer meldet |
|---|---|---|
| `steps` | Schritte der Zeitleiste bis zur Zurückroll-Marke | `model.sync` vor jedem Schritt, der gebaut wird; dieselbe Zahl noch einmal, wenn ein Schritt mit mehreren Werkzeugkörpern, Kopien oder Bohrungen das nächste davon beginnt (`StepContext::nextPiece`) |
| `bodies` | Körper, die vernetzt werden | `model.sync` nach den Schritten, `export.bodies` |
| `pairs` | Paare von Körpern | `inspect.interference` |

- Was aus dem Zwischenspeicher kommt, meldet nichts. In den ersten 500 ms (`progressAfterMs`) bleibt die Engine still, kurze Befehle antworten also wie immer mit einer Nachricht. Die Quelle in der Engine ist `ProgressSink` (`engine/src/core/progress.hpp`), den `Engine::execute` anlegt.
- `done` kann zurückgehen: Entscheidet die Reihenfolge über Namen, geht `Model::sync` die Zeitleiste ein weiteres Mal durch.
- Eine neue Art, die mehrere Kernoperationen nacheinander ausführt, ruft `ctx.nextPiece()` vor jeder auf. Innerhalb einer einzelnen Kernoperation wird nie gemeldet, es würde dort nichts beweisen.

**Zeitgrenzen im Client.** Das `timeoutMs` einer Anfrage begrenzt die Zeit ohne Lebenszeichen. Jede Nachricht zu der Anfrage stellt die Uhr zurück (`CommandWatchdog.touch`).

| Konstante (`app/src/model/engine-link.ts`) | Wert | Gilt für |
|---|---|---|
| `MODEL_STALL_TIMEOUT_MS` | 300 s | ein einzelnes Stück von `model.sync`, der Analysen und der Exporte |
| `SKETCH_SOLVE_TIMEOUT_MS` | 60 s | ein ganzes Lösen einer Skizze, das keine Stücke melden kann |

Warum 300 s: In einem großen Modell brauchte auf einem schnellen Rechner der schwerste Schritt 9 s und das schwerste Einzelstück überhaupt (die Krümmung eines Körpers in der feinsten Genauigkeit) 29 s. Ein alter, ausgelasteter Rechner darf dafür das Zehnfache brauchen. Der Benutzer muss nicht so lange warten, er kann ab 2 s abbrechen. Befehle ohne Fortschritt (etwa der Export nach STEP) haben die 300 s für das Ganze.

Läuft die Grenze ab, beendet der Client die Engine, und der Text nennt das Stück („made no progress on model.sync … (last report: steps, 211 of 545 finished …)“). Nach zwei solchen Fällen am selben Inhalt lehnt der `HangGuard` ihn ab (`HC-MAIN-026`, `HC-FILE-007`). Eine eingefrorene Engine findet davon unabhängig die Lebendprüfung des Hauptprozesses (`pingTimeoutMs`, 5 s). Nach einem Abbruch durch den Benutzer gelten die 3 s von `cancelGraceMs`; eine Nachricht `progress` beendet diese Frist nicht.

**Anzeige.** `EngineClient.getBusy()` liefert den letzten Stand als `progress`; `busyNoticeText` (`app/src/screens/main/engine-busy.ts`) hängt ihn an den Hinweis („Schritt 212 von 545“).

**Tests.** Die Engine mit Testbefehlen wartet vor Schritten, wenn `HALFCUBE_TEST_SLOW_STEPS` gesetzt ist: `300` heißt 300 ms vor jedem gebauten Schritt, `f7=300` nur vor diesem. Ein Abbruch wird dabei nicht beachtet, wie in einer langen Kernoperation. Damit prüft `tests/unit/engine/progress-native.test.ts`, dass ein langer Neuaufbau durchläuft und ein hängender Schritt gefunden wird; `engine/tests/unit/features/progress_test.cpp` prüft die Folge der Meldungen.

## 6.7 Größe einer Nachricht und `answer_too_large`

Eine Nachricht zwischen Seite und Engine besteht aus einem JSON-Kopf und, wenn nötig, Binärdaten (Payload). Die Grenzen sind Protokollkonstanten: `maxHeaderBytes` = 268 435 456 (256 MiB, in beiden Richtungen) und `maxPayloadBytes` = 1 073 741 824 (1 GiB). Der Kopf darf so groß sein, weil die Antwort von `model.sync` jede Fläche, Kante und Ecke jedes Körpers nennt, bei einem Quader etwa 450 Bytes je Fläche; 256 MiB reichen für die Flächen, die `maxImportFaces` erlaubt (so die Beschreibung der Konstante in `protocol/engine-protocol.json`). Der Hauptprozess zerlegt einen Kopf über 1 MiB nicht (`MAX_READ_CHARS` in `desktop/src/engine-host.ts`): Er liest Typ und Auftrag aus den ersten Zeichen und reicht ihn weiter. So lang darf nur die Antwort auf eine Anfrage der Seite sein; jede andere so lange Nachricht beendet die Engine mit einem Bericht.

- **Antwort zu groß (Engine).** `Engine::sendJson` (`engine/src/core/engine.cpp`) prüft Kopf und Payload, bevor etwas gesendet wird. Ist ein Teil größer, geht nichts hinaus: Der Befehl ist ausgeführt, die Engine läuft weiter, und die Antwort ist der Fehler `answer_too_large`. Er trägt das Feld `answer` (Typ `AnswerSize`): `part` (`header` oder `payload`), `bytes` (die Größe) und `allowed` (die Grenze). Die App liest es in `EngineCommandError.answer` (`app/src/engine/errors.ts`).
- **Anfrage zu groß (App).** `checkFrameSize` (`app/src/engine/frame.ts`) lehnt ab, bevor etwas gesendet wird (`EngineRequestTooLargeError`); die Engine sieht nichts davon.
- **Anzeige.** `tooLargeForMessage` macht aus beidem `{ direction, bytes, allowed }`. `ModelSync.onTooLarge` meldet es höchstens einmal je Dokumentstand. Das Hauptfenster zeigt es als `HC-MAIN-051` mit der Überschrift „Modell nicht angezeigt: Es ist zu groß“ (Texte `engineWatch.tooLarge.answerText` und `requestText`). Die 3D-Ansicht behält den Stand davor, das Dokument bleibt unverändert, gespeichert wird nichts.

## 6.8 Gemerkte Schritte: `model.saveSteps` und `model.loadSteps`

Quelle: `protocol/parts/model/saved-steps.json`, die Antworten `saveStepsResult` und `loadStepsResult` und die Konstante `maxSavedStepsBytes` (512 MiB) in `protocol/engine-protocol.json`.

| Befehl | Was er tut |
|---|---|
| `model.saveSteps` | Gibt die Ergebnisse der Schritte zurück, die das letzte `model.sync` benutzt hat, als Bytes im Payload (`saveStepsResult`: `file`, `revision`, `steps`, `timeMs`). Nichts in der Engine ändert sich. Er weicht jedem neueren Befehl: Sobald einer wartet, bricht er ab und antwortet `cancelled`. Mehr als `maxSavedStepsBytes` ist `limit_exceeded` (`savedStepsBytes`). |
| `model.loadSteps` | Gibt der Engine diese Bytes vor dem ersten `model.sync` eines Dokuments (`loadStepsResult`: `steps`, `timeMs`). Das nächste `model.sync`, das zu Ende kommt, nimmt das Ergebnis eines Schritts von dort, wenn der Schlüssel gleich ist und auch die Schritte, aus denen es gebaut war, von dort kamen; alles andere wird gebaut wie sonst, und was nicht genommen wurde, wird vergessen. Laden ändert also nie ein Ergebnis, nur die Zeit. Fremde, beschädigte oder geänderte Bytes lehnt er mit `bad_message` ab, und nichts bleibt zurück. |

Die Engine selbst liest und schreibt keine Datei; die Bytes laufen über den Hauptprozess (7.3.1, 43.4, 51.6).

# 7 Engine: Register der Schrittarten

Jede Schrittart der Zeitleiste (`sketch`, `extrude`, jede spätere) ist ein Modul unter `engine/src/features/`. `Model::sync` (`engine/src/model/model.cpp`) kennt keine Art mehr: Es baut die Zeitleiste der Reihe nach und fragt bei jedem Schritt die Art, die zu seinem `type` gehört.

## 7.1 Die Schnittstelle `FeatureKind`

Quelle: `engine/src/features/feature.hpp`. Eine Art ist eine Klasse mit einem Standardkonstruktor, die von `FeatureKind` erbt:

| Methode | Aufgabe |
|---|---|
| `type()` | Das Protokoll-Wort der Art (`"sketch"`, `"extrude"` …). Danach wird gewählt. |
| `buildsBodies()` | Ob das Ergebnis Körper mit Anzeigenetz sind. Dann nimmt der Neuaufbau die Darstellungsgenauigkeit in den Schlüssel. Standard: ja. |
| `check(f, scan, path)` | Einmal je Dokument, vor dem Bauen: Aufbau des Schritts, Verweise auf frühere Schritte und Körper, Grenzen. Wirft `bad_document` (über `scan.bad`) oder `limit_exceeded`; dann scheitert das ganze `model.sync`. Körper, die der Schritt erzeugt, meldet er mit `scan.create`. |
| `needs(f, ctx)` | Die früheren Schritte, ohne die der Schritt nicht bestehen kann: die Skizze eines Bereichs, der Schritt, der einen gelesenen oder geänderten Körper erzeugt (`ctx.creatorOf`), der Schritt, mit dessen Id ein Flächenname beginnt (`stepOfName`). Schritte, die einen Körper früher nur verändert haben, zählen nicht. Ist einer davon unterdrückt, gilt der Schritt als unterdrückt. |
| `key(f, ctx)` | Der Schlüssel des Zwischenspeichers aus allem, was der Schritt an dieser Stelle auflöst. Gleicher Schlüssel, gleiches Ergebnis. Was `key` auflöst (eine Ebene, eine Fläche), reicht es als `Resolved` an `build` weiter. |
| `build(f, ctx, resolved)` | Berechnet den Schritt und liefert ein `StepOutcome`: `status`, die Körper, die er erzeugt oder ändert (Körper-Id und `BodyShape` mit Namen), die Körper, die er beendet (`ended`), und Daten für spätere Schritte (`StepData`, zum Beispiel die Bereiche einer Skizze). |

`StepContext` ist die Sicht auf den laufenden Neuaufbau: das Dokument, der Pfad des Schritts, die Darstellungsgenauigkeit, die Abbruchprüfung (`cancelled()`), frühere Schritte (`step(id)`, `data<T>(id)`, `failed(id)`), Körper, wie die Schritte davor sie hinterlassen haben (`body(id)`), und `stateKey(body)` für Schlüssel.

Regeln, die der Neuaufbau durchsetzt:

- Ein Schritt mit Zustand `error` hat keine Körper und beendet keinen; sonst endet der Aufbau mit `internal`. Ein gescheiterter Schritt lässt alle Körper, wie sie waren.
- Die Schlüssel bestehender Arten ändern sich für bestehende Dokumente nie: Der Netzschlüssel eines Körpers ist der Hash des Schlüssels (`hashOfKey`, SHA-256), und die App behält ein unverändertes Netz an seinem Schlüssel. Ändert sich doch einmal, wie Schlüssel oder ihr Hash entstehen, wird `kLayout` in `cache/step_memory.cpp` erhöht; gespeicherte Ergebnisse von davor werden dann still verworfen und neu gebaut. Dasselbe gilt für das Netz: Wird derselbe Körper bei gleicher Toleranz anders vernetzt, wird `kMeshRevision` in `kernel/surface_mesher.hpp` erhöht; die Nummer steht in der Kennung der gespeicherten Schritte, nicht im Netzschlüssel. In Schlüsseln anderer Schritte, im Netzschlüssel und in gespeicherten Ergebnissen steht immer dieser Hash, nie ein kürzerer: Zwei Schlüssel mit gleichem Hash gäben einem Schritt still das Ergebnis eines anderen.
- Eine Art, die frühere Schritte liest, nimmt den Hash ihrer Schlüssel (`StepRecord::keyHash`, `BodyState::stepKeyHash`) in den eigenen auf, damit sich eine Änderung weiter vorn bis zu ihr fortsetzt.

## 7.2 Anmelden: `HC_REGISTER_FEATURE`

Eine Art meldet sich in ihrer eigenen Datei an, ganz am Ende, außerhalb jedes Namensraums und am Zeilenanfang:

```cpp
HC_REGISTER_FEATURE(extrude, hc::features::ExtrudeKind)
```

Das Makro definiert die Funktion `hcRegisteredFeature_<name>()`. Die Registerliste entsteht beim Bauen: `engine/CMakeLists.txt` sammelt `engine/src/features/*.cpp` (`file(GLOB … CONFIGURE_DEPENDS)`), `engine/cmake/FeatureList.cmake` liest daraus die Zeilen `HC_REGISTER_FEATURE(…)` und schreibt `feature_list.inc` (je Art eine Zeile, nach Namen sortiert, nur bei geändertem Text neu). `engine/src/features/registry.cpp` bindet die Liste ein. Eine Art, die sich zweimal anmeldet, bricht den Bau ab. Warum eine erzeugte Liste und keine statische Selbstanmeldung: Der Linker wirft Objektdateien einer statischen Bibliothek weg, auf die nichts verweist, und mit ihnen die Art.

Eine neue Art ändert damit **keine** gemeinsame Datei der Engine. Die Testdateien sind die Ausnahme: `engine/CMakeLists.txt` führt sie einzeln auf (Abschnitt `halfcube-engine-tests`).

## 7.3 Was der Neuaufbau für jede Art tut

`Model::sync` fragt je Schritt `check` (einmal, vorab), dann `needs`, `key`, `build` und kümmert sich um das, was für alle Arten gleich ist:

- **Zurückrollen:** Ab `HalfCubeDocument.rollbackBefore` wird nichts gebaut; der Zustand ist `rolledBack`.
- **Unterdrücken:** Ein Schritt mit `suppressed` oder mit einem unterdrückten Schritt in `needs` ist `suppressed` und wird nicht gebaut; abhängige Schritte bekommen das Problem `upstream_suppressed` mit dem Schritt, bei dem die Kette beginnt.
- **Zwischenspeicher:** einige Ergebnisse je Schritt, nicht nur das des vorigen Neuaufbaus; `noCache` ignoriert ihn. Vor dem Schreiben in den Zwischenspeicher prüft `Model::sync` noch einmal die Abbruchprüfung (Kapitel 9). Einzelheiten in 7.3.1.

### 7.3.1 Der Schritt-Zwischenspeicher

`Model` (`engine/src/model/model.hpp`, `model.cpp`) hält je Schritt eine Liste von `CachedStep`, das zuletzt benutzte Ergebnis vorn. So kommt ein Schritt auch dann aus dem Zwischenspeicher, wenn ein Wert auf einen früheren Stand zurückgeht (Rückgängig, ein Regler hin und zurück); vorher wurde dann neu gerechnet.

- **Treffer:** Ein Ergebnis wird genommen, wenn sein Schlüssel (`StepKey::text` und `reportOnly`) gleich ist. Der Schlüssel enthält die Schlüssel alles Gelesenen, also führt jede Änderung davor zu einem anderen Schlüssel und nie zu einem veralteten Ergebnis.
- **Abhängigkeiten:** Jedes Ergebnis merkt sich die Einträge, die der Schritt für seinen Schlüssel gelesen hat, als er gebaut oder zuletzt genommen wurde (`CachedStep::serial` und `inputs`; `Rebuild` merkt sich jeden Eintrag, den `step()` oder `body()` liefert). Ein Ergebnis überlebt diese Einträge nie: Wird einer verdrängt oder ersetzt, geht es mit (und was aus ihm gebaut wurde). Sonst könnte ein unter demselben Schlüssel neu gebauter Eingang (andere Formen) auf ein Ergebnis treffen, das Teilformen mit dem alten Eingang teilt. Ein Schlüssel, der einen Eingang absichtlich auslässt (eine Skizze auf einer Fläche liest den Körper, zählt aber nur Rahmen und Randkanten), trifft weiter, wenn sich nur der Körper ändert; das Ergebnis hängt danach an den Einträgen, mit denen es zuletzt genommen wurde. Ein zweiter Durchgang durch die Zeitleiste (Namen nach der Reihenfolge der Listen, Abschnitt 34.5) baut jeden Schritt neu und ersetzt damit auch die Einträge davor: die früheren Ergebnisse der Schritte danach fallen dann weg.
- **Grenzen** (`CacheLimits`, `Model::cacheLimits`): höchstens 4 Ergebnisse je Schritt (das neueste mitgezählt) und ein Speicherbudget von 256 MiB für alle früheren Ergebnisse zusammen; darüber geht das am längsten nicht benutzte zuerst, gleich welcher Schritt. Das neueste Ergebnis jedes Schritts zählt nicht mit und wird für die Grenzen nie verdrängt; mit Budget 0 verhält sich der Zwischenspeicher wie früher (ein Eintrag je Schritt).
- **Größe** (`estimatedBytes`): Anzeigenetze genau (ihre Puffer), Formen geschätzt aus Flächen, Kanten, Ecken, den Polen von Spline-Geometrie und den auf Flächen gespeicherten Triangulierungen, dazu Namen, Schlüssel und Status, die veröffentlichten Daten eines Schritts (`StepData`) pauschal 16 KiB. Teilformen, die ein Eintrag mit anderen teilt, zählen bei jedem; die Summe ist also eher zu hoch.
- **Gehaltene Einträge:** Was der laufende Durchgang durch die Zeitleiste übernommen hat, wird nie verdrängt (`CachedStep::walk`): der Neuaufbau, die Körper der Antwort und `bodyStep_` (Analysen und Messen nach dem Sync) zeigen hinein. Die Einträge liegen in `std::list`, damit ihre Adressen bleiben, wenn andere kommen und gehen.
- **Abbruch und Absturz:** Ein Schritt kommt erst nach der Abbruchprüfung hinter `build` in den Zwischenspeicher (wie bisher); ein abgebrochener Sync lässt nur fertige Ergebnisse zurück, und die Grenzen gelten auch dann, weil sie beim Speichern jedes Ergebnisses durchgesetzt werden. Ein Neustart der Engine (Wächter, Absturz) leert den Zwischenspeicher; die App schickt das Dokument neu.
- **Gemessen** (Release, Entwicklungs-PC, 2026-12-12, `engine/tests/unit/features/step_cache_test.cpp`): Platte mit 20 Löchern, Verrundung der Außenkanten mit Radius 2 → 3 → 2 → 3 → 2 vor zwei schweren Schritten (Verrundung und Fase an den 20 Löchern): 524 bis 595 ms je Schritt zurück vorher, 3,0 bis 3,3 ms nachher (je drei Läufe nacheinander, alter und neuer Bau im Wechsel); geschätzt 2,4 MiB für die drei früheren Ergebnisse dieses Modells.

Tests: `engine/tests/unit/features/step_cache_test.cpp` (zurück zum früheren Wert byte-gleich aus dem Zwischenspeicher, Änderung davor verfehlt und gibt das Ergebnis einer frischen Engine, Grenze je Schritt, Budget mit Verdrängung des ältesten und seiner Folgen, Namen nach der Reihenfolge der Listen bei einem Treffer, Abbruch an jeder Stelle, Zeitmessung).
- **Körperzustand:** Die Körper kommen aus den `components` des Dokuments, nicht mehr aus den `newBody`-Extrusionen. Jeder Schritt liest jeden Körper so, wie die Schritte davor ihn hinterlassen haben. Körper, die ein Schritt beendet, stehen in `ModelResult.endedBodies`.
- **Anzeige:** das Netz jedes Körpers, der am Ende noch da ist, und das Ergebnis.

**Über Programmstarts hinaus (`engine/src/cache/step_memory.*`).** `saveSteps` macht aus den Ergebnissen der Schritte Bytes, `loadSteps` liest sie zurück; `Model::saveSteps` und `Model::loadSteps` rufen sie. Gespeichert wird für jeden Schritt, dessen Ergebnis Formen hat: die Körper mit ihren Namen und Anzeigenetzen, die Werkzeugkörper, die spätere Schritte brauchen, der Status und woraus das Ergebnis gebaut wurde (`builtFrom`). Nicht gespeichert (`savable`) werden Schritte, die nur Zahlen veröffentlichen (Skizzen, Ebenen, Achsen; sie sind schnell neu gebaut), Schritte, die eine Datei hineinholen (Netz, STEP/IGES), und alles, was darauf gebaut ist. Ein Ergebnis wird über den Hash seines Schlüssels (`hashOfKey` von `StepKey`) gefunden; der Schlüsseltext mit den Namen des Benutzers steht nicht in den Bytes. Ein geänderter Schritt hat einen anderen Schlüssel und bekommt nie ein altes Ergebnis. Die Bytes kommen von außen und werden so geprüft: jede Zahl und jeder Verweis gegen das, was da ist, jeder Name gegen sein Teil, jeder Puffer eines Netzes gegen seinen Block, jeder Körper mit der eigenen Prüfung des Kernels. Stimmt etwas nicht, wird gebaut. Das Format kennt nur dieselbe Engine-Fassung: Der Hauptprozess siegelt die Datei mit einer Kennung der Engine-Programme (51.6).

## 7.4 Zustände und Probleme

| `StepStatus.state` | Bedeutung |
|---|---|
| `ok`, `warning` | Gebaut, mit oder ohne Hinweis. |
| `error` | Gescheitert; spätere Schritte, die ihn brauchen, scheitern mit `upstream_failed` oder werden übersprungen (`skipped`). |
| `suppressed` | Abgeschaltet oder abhängig von einem abgeschalteten Schritt (`upstream_suppressed`); nicht gebaut. |
| `rolledBack` | Hinter der Marke; nicht gebaut. |

## 7.5 Dateien

| Datei | Inhalt |
|---|---|
| `features/feature.hpp`, `feature.cpp` | `FeatureKind`, `StepContext`, `DocumentScan`, `Registry`, Hilfen (`makeProblem`, `exactNumber`, `hashOfKey`, `stepOfName`) |
| `features/registry.cpp` | Die Registerliste aus der erzeugten `feature_list.inc` |
| `features/sketch.cpp`, `sketch.hpp` | Art `sketch`: Ebene auflösen (Ursprungsebene oder Körperfläche), lösen, Bereiche |
| `features/extrude.cpp` | Art `extrude`: Bereich oder Fläche aufziehen, Neuer Körper oder Verbinden |
| `features/combine_ops.cpp`, `combine_ops.hpp` | `combine(Ziel, Werkzeug, CombineOp)`: Verbinden, Abziehen, Schneiden mit Namensweitergabe und Prüfung; für jede Art, die Körper kombiniert |
| `model/profile_face.cpp`, `extrude_ops.cpp`, `face_geometry.cpp`, `mesh.cpp`, `shape_tools.cpp`, `sketch_plane.cpp` | Kernoperationen: Fläche eines Bereichs, Prisma und seine Namen, Ebenen und Kanten benannter Flächen, Anzeigenetz, kleine Hilfen, Rahmenregel der Flächenskizze |

Tests: `engine/tests/unit/registry_test.cpp` (jede Art des Protokolls hat genau eine Art im Register; der Neuaufbau durch das Register gibt die aufgezeichneten Antworten byte-gleich), `timeline_state_test.cpp` (Unterdrücken, Marke, `noCache`, Schlüssel, beendete Körper).

# 8 Engine: Benennung, Mitführen und Auflösen

Jede Fläche, Kante und Ecke eines Körpers hat einen dauerhaften Namen, den die Engine selbst vergibt. Ein Schritt, der sich auf ein Teil bezieht (die Ebene einer Skizze, die Fläche einer Extrusion, später die Kanten einer Abrundung), speichert diesen Namen. `engine/src/naming/` hat zwei Teile: das **Mitführen** der Namen durch eine Operation und das **Auflösen** eines gespeicherten Namens am Körper.

## 8.1 Namen

Ein Name hat die Form `<Schritt>:<Rolle>[:<Herkunft>]`, zum Beispiel `f12:side:l7` oder `f2:end`. Die Herkunft ist immer eine Kennung aus dem Dokument (eine Skizzenkurve, eine Punktgruppe, der Name einer Eingangsfläche), nie eine Nummer des Kerns. Zerteilt eine Operation ein Teil, bekommt jedes Stück den Namen mit angehängtem `#1`, `#2` …, nach Lage geordnet (x, dann y, dann z). Auch Stücke von Stücken kommen vor (`#1#2`).

**Zwei Teile mit demselben Namen (`features/several_parts.*`).** Ein Schritt mit mehreren Bereichen setzt seinen Werkzeugkörper aus Teilen zusammen (`assembleParts`, `joinTouchingParts`). Ein Teil benennt seine Flächen nach seinen Kurven und Punkten; zwei Teile desselben Schritts können darum denselben Namen tragen (zum Beispiel zwei Zellen eines Gitters, die sich nur in einer Ecke treffen). Es wird zuerst mit den einfachen Namen zusammengesetzt, weil gespeicherte Bezüge von ihnen abhängen. Ergibt das keinen Körper (Name doppelt, Name verloren, ein Problem), läuft es noch einmal mit den geteilten Namen auseinandergehalten: Ein Name, der trotzdem zweimal da ist, bekommt beim späteren Teil das Suffix `+<Hash des Bereichsschlüssels>` vor den Stückzahlen (`f2:end#1` wird `f2:end+1a2b3c4d#1`). Der Schlüssel besteht aus den Ids der Kurven um den Bereich; die Marke bleibt also, solange sich nur Maße oder die Stelle in der Liste ändern. Jedes Modell, das mit den einfachen Namen gebaut werden konnte, behält genau diese; ein Bereich am Ende der Liste lässt die Namen der vorigen, wie sie sind. Zählt der zweite Lauf, wenn er einen Körper hat, sonst der erste.

## 8.2 Mitführen (`naming/carry.hpp`)

Jede Operation liefert ihren eigenen Verlauf (was sie entfernt hat, was aus jedem Eingangsteil wurde). Die Namen wandern über diesen Verlauf auf das Ergebnis; `BRepTools_History::Merge` wird nie benutzt, das Verketten über die Schritte ist Sache der Engine. Die Regeln gelten für jede Operation, die einen Körper verändert:

- Ein Teil, das die Operation an seinem Platz lässt, behält seinen Namen.
- Ein Teil, das sie in Stücke zerlegt, gibt jedem Stück seinen Namen mit `#1`, `#2` … nach Lage.
- Werden Teile mehrerer Eingänge eins, gewinnt der Name des Eingangs, der zuerst in der Liste steht (der Körper vor den eigenen Teilen des Schritts, `carryBody`).
- Ein Teil, das die Operation entfernt, verliert seinen Namen.
- Teile, die die Operation neu schafft, heißen nach ihren Nachbarn (`nameTheRest`: `<Präfix>:<Namen der Nachbarn mit | verbunden>`).
- Ein Teil, das aus allen Stücken eines zerlegten Namens wieder ganz wird, bekommt den Namen ohne `#` zurück.

| Funktion | Aufgabe |
|---|---|
| `carryNames` | Trägt die Namen einer Teileart über den Verlauf einer Operation. |
| `carryBody` | Dasselbe für einen ganzen Körper; Namen des Schritts zuletzt. Findet ein Teil keinen Namen, scheitert der Schritt (`NamingLost` → `kernel_failed`), statt einen zu erfinden. |
| `unifyPass`, `mergeSameDomain` | Fassen Flächen auf derselben Fläche und Kanten auf derselben Kurve zusammen, nur dort, wo eine Fläche des Körpers auf eine des Werkzeugs trifft (Namen beginnen mit `<Schritt>:`) oder zwei Stücke einer zerteilten Fläche sich wieder treffen. |

Offene Beobachtung: Die Namen aus `nameTheRest` enthalten die Stücknummern der Nachbarn (`f7:edge:f2:side:l1#1|f7:side:l14`); `baseName` schneidet am ersten `#`. Das Wieder-Ganz-Werden könnte solche Namen zusammenlegen. Prüfen, sobald Abrundung und Fase Kanten benennen.

## 8.3 Auflösen (`naming/resolve.hpp`)

Bei jedem Neuaufbau wird der gespeicherte Name am Körper gesucht, wie ihn die Schritte davor hinterlassen haben. Es gibt genau vier Regeln, in dieser Reihenfolge, sonst nichts:

1. **Ein Teil trägt genau diesen Namen:** Es ist das Teil.
2. **Kein Teil trägt den Namen, aber es gibt Stücke von ihm** (der Name mit `#1`, `#2` … angehängt, auch Stücke von Stücken): Ein Bezug auf **eine Menge** (`RefUse::Set`, zum Beispiel die Kanten einer Abrundung) nimmt alle Stücke, denn zusammen sind sie das ganze frühere Teil. Ein Bezug auf **genau ein Teil** (`RefUse::Single`, zum Beispiel die Ebene einer Skizze oder die Fläche einer Extrusion) nimmt das Stück nur, wenn es genau eines gibt. Sonst scheitert er mit `reference_ambiguous` und nennt die Stücke.
3. **Weder noch, aber das Teil oder Stücke von ihm gingen in andere Teile ein**, als Teile des Körpers eins wurden (`Named::absorbed`, siehe 34.5): diese treten an seine Stelle, bei einer Menge alle, bei einem einzelnen Bezug das eine nur, wenn es genau eines gibt, sonst `reference_ambiguous`.
4. **Sonst** ist der Bezug verloren (`reference_lost`).

Nichts wird geraten: Kein Teil wird nach Lage, Form, Größe oder Ähnlichkeit gewählt, und ein Bezug wandert nie von selbst zu einem anderen Teil. Ein gescheiterter Bezug bleibt im Dokument, wie er ist, bis der Nutzer das Teil neu wählt.

| Teil von `resolve.hpp` | Aufgabe |
|---|---|
| `NameIndex(parts).resolve(name, use)` | Liefert eine `Resolution`: `Found` (mit Teil oder Teilen), `Ambiguous` (mit den Namen der Stücke) oder `Lost`. |
| `NameIndex::shortestName(part)` | Der Name, den ein **neuer** Bezug auf das Teil speichert: sein Name ohne angehängte Stücknummern, wenn dieser kürzere Name das Teil als einziges Stück auflöst, sonst sein ganzer Name. Er steht als `refName` in `BodyFace` und `BodyEdge`, wenn er sich vom Namen unterscheidet. Stücknummern folgen der Lage und ändern sich, wenn sich vorn etwas ändert; ein Bezug behält sie nur, wenn er nicht ohne sie auskommt. |
| `referenceProblem(resolution, site)` | Macht aus einem nicht gefundenen Bezug das Problem `reference_lost` oder `reference_ambiguous` mit `refs` (Körper, Name) und `Problem.reference` (Schritt, Feld, Name, Stücke). Für einen gefundenen Bezug nichts. |
| `isPieceOf(kandidat, name)` | Ob `kandidat` ein Stück von `name` ist (`f2:end#1` ja, `f2:end1` und `f2:end#1:l3` nein). |

Ein Schritt, dessen Bezug scheitert, ist `error` und hat keine Körper. Eine Skizze, deren Ebene verloren ist, hat keinen Rahmen und keine projizierte Geometrie. Scheitert der Schritt, der den Namen erzeugt, im selben Neuaufbau, scheitert der abhängige mit `upstream_failed` statt mit `reference_lost`.

## 8.4 In der App

- `app/src/model/reference-names.ts`: `referenceName(part)` ist der Name, den ein neuer Bezug speichert (`refName` oder `name`); `isNamedBy(part, gespeichert)` sagt, ob ein gespeicherter Name ein Teil meint.
- `app/src/steps/extrude/extrude-reference.ts`: `inputReference(state)` erkennt aus der Antwort der Engine (Code und `Problem.reference`), ob der Eingang eines Schritts verloren oder mehrdeutig ist. Die Stücke eines mehrdeutigen Eingangs werden in der Ansicht markiert, nie gewählt (`pieceFaces`). „Neu wählen“ leert nur das Feld (`ExtrudeCommand.repick`); der gespeicherte Bezug bleibt, bis der Nutzer ein Teil anklickt.
- Die Auswahl der Ebene einer Skizze bildet `reference_lost` und `reference_ambiguous` auf die Ablehnungen `notFound` und `ambiguous` ab (`screens/main/sketch-plane-pick.ts`); die Skizze hat noch keine Oberfläche im Stil des Dialograhmens, ihre Reparatur ist „Skizzenebene neu wählen“.
- Analysen lösen ihre Ziele in der Engine auf; ein verlorenes oder mehrdeutiges Ziel wird als fehlend gemeldet. Gespeichert bleibt der volle Name; die Suche nimmt Namen und `refName` an.
- Regressionsrahmen: `engine/tests/unit/naming_regression_test.cpp`. Jeder Fall baut ein Modell, ändert etwas vor den benannten Teilen und erwartet dieselben Namen oder einen benannten Fehler (`reference_lost`, `reference_ambiguous`, `upstream_suppressed`). Jede neue Art bringt ihre Fälle mit. Der geschlossene Satz (Platte mit Loch, Rundung und Fase, Skizzenmaße ändern) und sein Gegenstück im echten Programm stehen in 46.1.

# 9 Engine: Abbruch in OCCT

Ein Abbruch (`cancel`) wirkt auf den laufenden Befehl über die Abbruchprüfung (`CancelCheck`, zwei atomare Lesezugriffe, ohne Sperre). Die Algorithmen von OCCT prüfen sie nicht von selbst; sie fragen einen Fortschrittsanzeiger (`Message_ProgressIndicator`), ob abgebrochen wird. `engine/src/kernel/interrupt.hpp` und `interrupt.cpp` stellen diesen Anzeiger für ein Stück Arbeit.

## 9.1 `kernel::Interrupt`

| Methode | Aufgabe |
|---|---|
| `Interrupt(cancelled)` | Mit der Abbruchprüfung des Befehls. Eine leere Prüfung heißt: nicht abbrechbar; die Bereiche sind trotzdem gültig. |
| `range()` | Der `Message_ProgressRange` für den nächsten OCCT-Aufruf, ein Bereich je Aufruf. Der `Interrupt` muss den Aufruf überleben. |
| `stopped()` | Ob abgebrochen werden soll. Die erste Antwort `true` wird festgehalten, damit OCCT und der Aufrufer bis zum Ende dieselbe Antwort sehen. |
| `throwIfStopped(was)` | Wirft `EngineError` mit dem Code `cancelled` („<was> was cancelled.“), wenn `stopped()`. |
| `polls()` | Wie oft OCCT gefragt hat (Messungen und Tests). |

## 9.2 Wo er benutzt wird

- **Boole'sche Operationen** (`combine` in `features/combine_ops.cpp`): `BRepAlgoAPI…::Build(range)`.
- **Netz** (`model/mesh.cpp`): `kernel::meshSurfaces` mit `range` (`kernel/surface_mesher.cpp`). Kanten, Ebenen, Zylinder, Kugeln und Flächen mit Spitze vernetzt OCCT; bei Kegeln, Tori, Freiformflächen und gezogenen oder gedrehten Kurven richten sich die Punkte im Flächeninneren nach der Krümmung, und jedes Dreieck wird gegen die Fläche geprüft. Dazu je Fläche, in der Suche nach dem Punkt einer Fläche (`planeOfFace`, vor jeder Zeile aus 32 Rasterzellen und vor jeder Kante der Ausweichsuche) und alle 256 Kanten eine Abfrage.
- **`Model::sync`:** zusätzliche Abfrage vor dem Schreiben in den Zwischenspeicher.

Nach **jedem** OCCT-Aufruf mit Bereich fragt der Aufrufer `throwIfStopped`, bevor er das Ergebnis liest. Ein abgebrochener Aufruf liefert ein unfertiges Ergebnis (eine Boole'sche Operation mit Fehlern statt einer Form, ein Netz mit einigen fertigen Flächen), das OCCT wie einen gewöhnlichen Fehler meldet. So wird ein abgebrochener Aufruf nie ein `kernel_failed`, nie ein Schrittergebnis und nie ein Eintrag im Zwischenspeicher: Der Befehl endet mit dem Fehler `cancelled`.

**Das Netz wird zurückgesetzt.** Der Netzer schreibt die Dreiecke jeder Fläche in die Form selbst, sobald die Fläche fertig ist, auch halb fertige, wenn der Abbruch mitten in einer Fläche kommt. Die Form ist ein zwischengespeichertes Schrittergebnis, deren Flächen sich frühere und spätere Körperzustände teilen, und der nächste Aufruf nimmt jede passende Triangulation für vollständig. `MeshWrites` (`mesh.cpp`) hält deshalb vor dem Netzen fest, was OCCT in Flächen und Kanten schreibt (Triangulationen, Kantendarstellungen, Zustandsmarken), und stellt es nach einem Abbruch exakt wieder her. Danach gibt dieselbe Arbeit dieselben Bytes wie ohne Abbruch (`engine/tests/unit/kernel_cancel_test.cpp`).

## 9.3 Was nicht von innen abbrechbar ist

`BRepPrimAPI_MakePrism` (das Aufziehen), `BRepCheck_Analyzer` (417 ms bei einer Platte mit 625 Löchern), `BRepGProp` (Volumen und Oberfläche), `ShapeUpgrade_UnifySameDomain` (Zusammenfassen) und die Vorbereitung der Delaunay-Triangulation im Netzer nehmen keinen Bereich. Der Aufrufer fragt `throwIfStopped` nach ihnen. Was länger dauert, fängt weiter die Frist des Hauptprozesses auf: 3 s nach der Antwort `cancelResult` mit `state: "running"` startet er die Engine neu (`cancelGraceMs`).

Gemessen am Entwicklungs-PC (Testfall `kernel cancel: a cancel that reaches the engine …`, der die Zeiten als Meldung ausgibt; Einzelwerte hier nicht nachgemessen): ein Abbruch in einer Verbindung oder im Netz kommt typisch nach 18 bis 160 ms an, der schlechteste Fall war 1,86 s bei einer Platte mit 625 Löchern. Die Frist von 3 s bleibt.

Die Suche in `planeOfFace` läuft bei jedem neuen Netz und jeder Flächen-Extrusion. Sie bereitet die Fläche einmal vor (`BRepTopAdaptor_FClass2d`: jeder Rand als Vieleck mit eigenem Kasten), prüft die Zellen des 32 × 32-Rasters vom Schwerpunkt aus nach Abstand geordnet und hört bei der ersten Zelle auf der Fläche auf (bestätigt durch den genauen `BRepClass_FaceClassifier`); früher wurde jede der 1024 Zellen gegen jede Kante geprüft (2,7 s bei 625 Löchern auf dem Entwicklungs-PC, gemessen 2026-12-12; jetzt 21 ms, derselbe Punkt). Eine Fläche, in die keine Zelle fällt (ein dünner Streifen), bekommt einen Punkt einen Schritt neben der Mitte einer Kante des Außenrands (höchstens 32 Kanten, Schritte von einem Achtel der Flächengröße, jeweils ein Viertel, bis 100 × Toleranz); früher blieb dort der Schwerpunkt neben der Fläche. Die Suche ist abbrechbar (vor jeder Zeile aus 32 Zellen und vor jeder Kante der Ausweichsuche); Messung und Vergleich mit dem alten Verfahren: `engine/tests/unit/plane_of_face_test.cpp`. Ein Zwischenspeicher je Fläche ist nicht gebaut: Das Modell hat keinen Schlüssel, der Flächenform und Lage sicher festhält, und die Suche ist jetzt so schnell, dass er sich nicht lohnt.

## 9.4 Vernetzen auf mehreren Kernen

`meshBodies` (`engine/src/model/mesh_bodies.*`) vernetzt die Körper eines Neuaufbaus gleichzeitig, soweit sie nichts gemeinsam haben; `runOnWorkers` und `workersFor` (`engine/src/core/workers.*`) liefern die Threads: die Kerne des Rechners minus einer, höchstens 16, nie mehr als Stücke; wo es keine Threads gibt, macht der Aufrufer die Stücke nacheinander. Jeder Körper bekommt dasselbe Netz bis aufs letzte Byte wie beim Vernetzen nacheinander, denn der Netzer schreibt die Dreiecke in die Flächen und Kanten und übernimmt, was er dort findet: Körper, die eine Fläche oder Kante teilen (Kopien eines Musters, verschobene Körper), bleiben auf einem Thread, in ihrer Reihenfolge. Der aufrufende Thread macht selbst kein Stück: Er wartet, und nur er fragt die Abbruchprüfung und meldet den Fortschritt, so dass beide nicht für mehrere Threads sicher sein müssen. `meshBodies` gibt die Zeiten getrennt nach Vernetzen und Antwort aufbereiten zurück (`MeshTimes`). Scheitern mehrere Körper, zählt der Fehler des ersten; die fertigen Körper sind vorher gespeichert.

# 10 App: Register der Schrittarten

Die App fragt alles, was nicht das Eigene einer Schrittart ist (Symbol, Name in Baum und Zeitleiste, ob sie einen Körper macht, welche Körper sie liest oder ändert, wovon sie abhängt, wo ihr Werkzeug sitzt), im Register `app/src/steps/registry.ts`, statt im gemeinsamen Code `if (type === "extrude")` zu schreiben.

## 10.1 Ein Ordner je Schrittart

```
app/src/steps/<art>/
  index.ts    default-exportiert den Beschreiber (defineStep)
  ui.tsx      default-exportiert das UI-Modul (defineStepUi)
  …           Befehl, Dialog, Formular, Meldungen der Art
app/src/i18n/de/<art>.ts, app/src/i18n/en/<art>.ts
```

`registry.ts` sammelt `steps/*/index.ts` mit `import.meta.glob`; der Ordner wird also durch sein Dasein gefunden. Die Sammlung entsteht erst beim ersten Gebrauch, nicht beim Laden der Datei (die Module der Ordner importieren Code, der `registry.ts` wieder importiert). Die Liste ist nach `type` sortiert und hängt nicht von der Reihenfolge der Dateien ab. Zwei Beschreiber mit demselben `type` oder ein Modul ohne Beschreiber bricht mit einer Meldung ab, die Typ oder Datei nennt.

`StepDescriptor` (`defineStep<ExtrudeFeature>({ … })`):

| Feld | Aufgabe |
|---|---|
| `type`, `is(feature)` | Das Protokoll-Wort und der Typwächter der Art. |
| `glyph`, `label(feature)` | Symbol und Name in Baum und Zeitleiste. |
| `glyphOf(feature)` | Optional: das Symbol eines einzelnen Schritts, wenn es davon abhängt, wie er gemacht ist (Muster: je Anordnung; Konstruktionsebene: je Methode). Ohne das Feld gilt `glyph`. `glyphOfStep` in `registry.ts` fragt es. |
| `makesBody(feature)` | Ob der Schritt einen eigenen neuen Körper macht. |
| `affectedBodies(feature)` | Körper, auf denen der Schritt arbeitet, ohne sie zu machen (die Fläche, die er aufzieht; der Körper, in den er verbindet). Ein Fehler des Schritts erscheint im Baum auch an diesen Körpern. |
| `needs(feature, doc)` | Die Spiegelung von `FeatureKind::needs` der Engine: die Schritte, die mit ihm gelöscht werden und deren Unterdrückung ihn unterdrückt. |
| `changesBodies(feature)` | Körper, deren Form der Schritt ändert (ein Verbinden), im Gegensatz zu denen, die er nur liest. |
| `defaults` | Startwerte; eine Länge startet bei 10 mm. |
| `toolbar` | Platz und Worte des Werkzeugs in der Werkzeugleiste (Kapitel 12). Ohne den Eintrag hat die Art kein eigenes Werkzeug. |
| `subSteps(feature, text)` | Die inneren Schritte, die die Zeitleiste unter dem Schritt zeigt (nur die Skizze). |
| `defineCommands(registry)` | Die Befehle der Art im Befehlsregister (die Namen, die Befehlsschnittstelle, Kürzel und Tests aufrufen). |

Für eine Art, deren Ordner es nicht gibt (Dokument einer neueren Version), liefert `stepFor` den Platzhalter `unknownStep`: schlicht angezeigt, mit Warnzeichen und eigenem Namen, ohne einen Körper zu berühren. Er wirft nie; Engine und Dokumentprüfung sagen, was an dem Schritt falsch ist.

## 10.2 Das UI-Modul

`steps/<art>/ui.tsx` default-exportiert `defineStepUi({ type, useCommand })`. `useCommand(context)` ist ein React-Hook, der den Funktionsbefehl der Art im Hauptfenster betreibt: Start aus der Werkzeugleiste, aus der Auswahl und mit der Taste, die Wahl in der Ansicht, Vorschau, Ziehpfeil, Esc, Dialog. Er liefert ein `StepCommandUi` (`start`, `edit`, `cancel`, `repick`, `draft`, `editingId`, `overlay` …). `ui-registry.ts` sammelt `steps/*/ui.tsx` getrennt von den Beschreibern, damit Dokument- und Baumcode eine Art nachschlagen können, ohne ihren React-Code zu laden. `use-step-commands.ts` ruft die Hooks aller Arten bei jedem Aufbau in der Reihenfolge der Arten auf; das Hauptfenster kennt nur „ein Funktionsbefehl läuft“ und „diese Befehle lassen sich starten“.

## 10.3 Texte

Die Texte einer Art stehen in `app/src/i18n/de/<art>.ts` und `en/<art>.ts`; die Datei heißt wie die Art und exportiert die Texte als Vorgabe. `i18n/core.ts` sammelt beide Ordner mit `import.meta.glob` und hängt sie als `steps.<art>.*` in den Katalog. Die deutsche Datei erweitert die Schnittstelle `StepMessages` (`declare module "../types.ts" { interface StepMessages { <art>: typeof <art> } }`); die englische ist mit `StepTexts<"<art>">` gegen die Form der deutschen getippt, die Sprachen können also nicht auseinanderlaufen. Der Ordner enthält auch Module, die keine Art sind (`timeline.ts`: die Texte zum Bearbeiten der Zeitleiste, Kapitel 14); maßgeblich ist nur der Dateiname als Schlüssel.

## 10.4 Warum die Dokumentebene je Art fest bleibt

`app/src/document/` kennt die Regeln der Arten ohne das Register der App. Jede Art hat dort eine Regeldatei `app/src/document/kinds/<art>.ts`, geschrieben mit `defineKind` (Typ `KindRules`):

| Feld | Aufgabe |
|---|---|
| `refs(feature)` | Alles, worauf der Schritt verweist, in der Reihenfolge der Dokumentprüfung. |
| `operation(feature)` | Was der Schritt mit seinem Körper macht (`newBody`, `join`, `cut`, `intersect`, die Zielkörper). Fehlt bei Arten, die über dieses Feld keinen Körper machen (Skizze, Bohrung, Rippe). |
| `bodiesPerCopy` | Muster und Spiegeln: Bei `newBody` gehört ein Körper zu jeder Kopie. |
| `reconcileBodies` | Bringt die Körper eines Schritts in Übereinstimmung mit seinen Werten, wenn sich deren Zahl nach den Werten richtet (Muster). |
| `fieldSigns`, `plainLengths` | Vorzeichenregeln von Werten nach ihrem Pfad im Schritt, und Längen in mm, die einfache Zahlen sind. |
| `problems(feature, check)` | Regeln, die die Bezüge nicht sagen können. |

Die Tabelle `KIND_RULES` in `kinds/index.ts` ist von Hand geschrieben. Der Compiler prüft sie gegen die Union `Feature`: Eine Art ohne Eintrag oder ein Eintrag für eine Art, die das Protokoll nicht hat, lässt sich nicht übersetzen. `step-problems.ts` (aufgerufen von `validate.ts`), `model-limits.ts`, `expression-bindings.ts` und `sketch-plane.ts` fragen diese Tabelle (`kindRules`, `fieldSign`); eine neue Art braucht dort keinen Code. Die Prüfungen der Extrusion stehen weiter in `extrude-input.ts`.

Grund für die Handarbeit: Sechs End-to-End-Spezifikationen, die Skripte und der Desktop-Prozess laden Module der App direkt in Node, wo `import.meta.glob` nicht existiert; ein Modul, das es aufruft, scheitert beim Laden. Die Dokumentebene darf darum das Register der App (`steps/registry.ts`) von keinem dieser Wege aus erreichen. Der Wächtertest `tests/unit/steps/node-safe.test.ts` geht die Importe dieser Einstiege durch (Typimporte zählen nicht) und nennt die Kette, die ein Modul mit `import.meta.glob` erreicht.

## 10.5 Was noch an die Art Extrudieren gebunden ist

Die neuen Arten der Körperschritte gehen eigene Wege und brauchen nichts davon: Jede hat in ihrem Ordner eine Datei `<art>-start.ts` mit einer Funktion `<art>ContextOf(model, t)` (zum Beispiel `coilContextOf`, `holeContextOf`). Sie nimmt Speicher und Vorschau aus dem Editor-Host des Modells (`app/src/model/preview-host.ts`) und gibt den Kontext, aus dem `start<Art>Editor` und `edit<Art>Editor` (zum Beispiel `startCoilEditor`) den Editor der Art bauen. Der Schrittname der Art steht in ihren Texten unter `steps.<art>.stepName`.

An die Art Extrudieren gebunden sind noch: `HalfCubeModel.startExtrude`, `startFaceExtrude` und `editExtrude` (`app/src/model/editors.ts`), `FeatureNames.extrude` (`model/texts.ts`) und `DevHooks.extrude` (`screens/main/main-model.ts`). Die Skizze behält ihre Sonderbehandlung in `screens/main/tree-model.ts` und `kind !== "sketch"` in `Timeline.tsx`, weil sie als einzige Art innere Schritte hat.

# 11 App: Skizzenformen und Zeichenwerkzeuge

Zwei weitere Register, nach demselben Muster: eine Datei je Eintrag, gefunden durch `import.meta.glob`, geprüft beim Laden (doppelte Ids brechen ab).

## 11.1 Skizzenformen

Eine **Form** sagt, welche Punkte, Kurven und Abhängigkeiten eine gezeichnete Form in die Skizze setzt (Linie, Rechteck, Kreis). Der Editor (`model/sketch-editor.ts`) öffnet einen Entwurf, lässt die Form ihn füllen, nimmt den einen Skizzenschritt auf, löst und übernimmt das Ergebnis.

- Ordner: `app/src/model/sketch-shapes/<form>.ts`, Register `model/sketch-shape-registry.ts`.
- Eine Datei default-exportiert ein `ShapeModule`: `id`, `step` (die Art des Skizzenschritts, die der Editor aufnimmt und die die Form benennt, zum Beispiel „Rechteck 2“) und `build(draft, input)`. `build` wirft `Invalid`, wenn die Eingabe keine Form ergibt.
- Die Eingabe ist nach der Id getippt: Das Modul trägt seinen Eintrag in `ShapeInputs` aus der eigenen Datei ein (`declare module "../sketch-shape.ts" { interface ShapeInputs { arc: ArcInput } }`). Dann ist `editor.addShape("arc", input)` geprüft, und keine gemeinsame Liste ändert sich.
- Der Entwurf (`ShapeDraft`) bietet neue Ids (`id(kind)`), Punkte (`newPoint`, `point(input)`), Linien, Abhängigkeiten und Maße; `sketch` darf auch direkt gefüllt werden.
- Eine neue Form braucht ein Teil des Protokolls (`protocol/parts/sketch/sketch.json`: Skizzenschrittart), eine Prüfung im Dokument und einen Wert in `SubStepKind` (`screens/main/timeline-model.ts`); die Befehle in `commands/builtin-sketch.ts` rufen `editor.addShape(id, input)`.
- Eine Form kann sich auch als Befehl beschreiben (`command`), das Löschen ihrer Elemente regeln (`removal`) und eine Normalform ihrer Skizze verlangen (`normalize`); `ShapeDraft` kennt alle Kurvenarten, `Invalid` kann einen Code tragen. Alles steht in 20.1.
- Eine Form fügt nur hinzu. Was ändert, ersetzt und entfernt (Stutzen, Abrunden, Versatz, Verschieben), ist ein **Ändern-Modul** mit eigenem Register nach demselben Muster (`model/sketch-modify/<modul>.ts`, `model/sketch-modify-registry.ts`); es steht in Kapitel 23.

## 11.2 Zeichenwerkzeuge

- Ordner: `app/src/screens/sketch/draw/<werkzeug>.ts`, Register `screens/sketch/draw-registry.ts`.
- Eine Datei default-exportiert ein `DrawToolModule`: `id`, `glyph`, `draws` (zeichnet es Geometrie: dann bekommt es den quadratischen Zeiger mit Symbol und rastet auf die Fangpunkte von Kurven ein), `order` (Reihenfolge in Werkzeugleiste und Menüs), `toolbar` (Gruppe und ob ein eigener Knopf), `repeatable` (ob die Leertaste das Werkzeug wieder einschaltet, Kapitel 16; **Pflicht**, das Register bricht beim Laden ab, wenn ein Modul es nicht als `true` oder `false` sagt) und `create(ctx)`, das die Zustandsmaschine des Werkzeugs (`Tool`) liefert. Die Taste eines Werkzeugs steht nicht im Modul, sondern in der Tastaturbelegung (Kapitel 41).
- Die Id kommt in den Typ `DrawToolId` aus der eigenen Datei (`declare module "../tool.ts" { interface DrawToolIds { circle: true } }`), ebenso die Hinweise (`DrawPromptIds`).
- Die Werkzeugleiste des Reiters „Skizze“ (`SketchToolbar.tsx`) baut ihre Gruppen aus diesem Register, mit denselben Regeln wie die des Reiters „Körper“ (Kapitel 12). Die Abhängigkeiten sind noch eingebaute Werkzeuge (`BuiltinToolId`).
- Der Test `tests/unit/sketch/sketch-cursor-session.test.ts` erwartet genau die heutigen Zeichenwerkzeuge; mit einem neuen ist er bewusst anzupassen.
- Die Ändern-Werkzeuge liegen im Ordner `app/src/screens/sketch/modify/<werkzeug>.ts` (zweiter Glob in `draw-registry.ts`), mit `toolbar.group: "modify"`, `draws: false` (sie zeigen den normalen Pfeil, nicht den Zeichenzeiger) und `repeatable: true`. Sie rufen ihr Ändern-Modul über `modifyThrough` und fragen die Engine über `curveOpsThrough` (Kapitel 23).
- Werkzeuge mit fester Klickzahl erben von `MultiPointTool`, ein Spline endet mit `Tool.finish`, und `toolbar.family` ordnet das Gruppenmenü nach Art. Die Einzelheiten stehen in 20.2.

# 12 App: Dialograhmen und Werkzeugleiste

## 12.1 Der Dialograhmen

`app/src/ui/feature-dialog/` ist der gemeinsame Rahmen aller Funktionsdialoge. Eine Art liefert ihre **Felder als Daten** (`FieldSpec`, `types.ts`); der Rahmen zeichnet sie im einen Aussehen aller Funktionsdialoge (eine Zeile je Feld, links der Name, rechts das Bedienelement) und schreibt nie das Gerüst einer Zeile.

| Teil | Aufgabe |
|---|---|
| `FeatureDialog.tsx` | Das schwebende Fenster mit Eck-Lasche (der Schließknopf bildet die rechte obere Ecke, `ui/CornerTabFrame.tsx`), Kopf (Symbol, Titel), eine Zeile je Feld, eine Meldungszeile unter den Feldern mit Platz für die längste mögliche Meldung von Anfang an (`messageReserve`, ohne Angabe zwei Zeilen), **Abbrechen** und **OK**. Bestätigt mit Enter. Keine Zeile verschiebt sich, wenn eine Meldung, ein Hinweis oder ein Problem kommt oder geht. Kopf und Knöpfe stehen fest, die Zeilen dazwischen scrollen (unten). `FeatureDialogPanel` und `PickHint` für die Meldung mit Fehlerkasten und die Hinweiszeile der Wahl. |
| `../CornerTabFrame.tsx` | Die Eck-Lasche für jedes Fenster, jeden Dialog und jeden Hinweis (ein Baustein, eine Klasse): `CornerTabFrame` ist der Rahmen (geschlossene 1-px-Linie, Kartenradius), `CornerTabHeader` die Kopfzeile, in der die Lasche ein Flex-Element ist (der Titel bricht links davon um, der Inhalt läuft nie darunter). `kind: "close"` zeichnet das X (Fenster, Dialog), `kind: "delete"` den Papierkorb (Karte, Kachel; der Aufrufer fragt in einem eigenen Dialog nach). Mit `line` steht eine Trennlinie unter der Kopfzeile; die Lasche ist dann so hoch wie die Kopfzeile (mindestens 48 px), endet auf der Linie und ist unten links eckig, sonst unten links klein gerundet. `stretch={false}` hält 48 px bei einer Karte mit wachsendem Inhalt. Gefüllt mit `destructive` und `onDestructive`; Hover im dunklen Design heller. Der Name des Knopfes nennt das Objekt (`common.closeWindow`, `common.closeNotice`). Test: `tests/unit/ui/corner-tab.test.ts`, `tests/e2e/specs/corner-tab.spec.ts`. |
| `failure.ts` | `FeatureFailure` (`headline`, `reason?`, `code`, `details`), `failureBlocks` (erst der Grund, dann die Einzelheiten), `failureReserveOf` (die Texte für den freigehaltenen Platz des zugeklappten Kastens). Alle Arten, auch das Muster, geben ihre Meldung als `FeatureFailure` ab. |
| `fields.tsx` | Die Feldarten: `NumberField` (Länge, Winkel, Zahl; ein `ValueField` mit Formeln), `PickField` (Auswahlfeld), `ChoiceField` (Wahl), `OperationField` (Neuer Körper / Verbinden / Abziehen / Schneiden), `CheckField`. |
| `types.ts` | `PickKind` (`profile`, `face`, `edge`, `body`, `axis`, `plane`, `point`), `FeatureOperation`, die Feldtypen. |
| `keys.ts` | Tastenregeln: Enter bestätigt (außer auf einem gewöhnlichen Knopf), wer die Tastatur nimmt (`useTakeKeyboard`: beim Öffnen und wenn die Wahl wechselt, nie von einem Textfeld außerhalb des Dialogs), Esc (`useEscapeToCancel`: für den ganzen Befehl, auch vor dem Öffnen des Fensters). |
| `number.ts`, `validate.ts`, `operation.ts`, `pick.ts`, `defaults.ts` | Lesen eines Zahlenfelds mit den Namen des Dokuments, Prüfung der Felder, Angebot der Vorgänge, Text eines Auswahlfelds, `FEATURE_START_LENGTH` (10 mm). |

**„Bezug verloren“ im Rahmen:** Ein `PickField` mit `lost: { onRepick, kind, text?, tip? }` zeichnet sich rot mit dem Symbol der gebrochenen Verbindung (`linkOff`, `ui/glyphs/reference.ts`), dem Text „Bezug verloren“ (bei `ambiguous` „Mehrdeutig: N Stücke“) und dem Knopf „Neu wählen“. `data-lost` und `data-lost-kind` sagen es dem Leser des DOM. Der Rahmen zeichnet nur; was verloren ist und was „Neu wählen“ tut, entscheidet der Befehl der Art.

**Eine Meldung unter dem Fenster:** Eine Art übergibt dem `FeatureDialogPanel` eine `FeatureFailure`. `headline` sagt kurz, was scheiterte („Vorschau nicht möglich“, „Spirale nicht übernommen“), und nie den Grund. `reason` ist der Grund in einfachen Worten, `code` die Kennung (`HC-<ART>-<PROBLEMCODE>`, bei einem Engine-Ausfall `…-ENGINE`, bei einer abgelehnten Eingabe `…-INVALID`), `details` der Rest (der einleitende Satz, die Zeile der Engine als `copyOnly`-Block). `ErrorNotice` (`app/src/ui/ErrorNotice.tsx`) zeigt die Überschrift mit dem Code in Klammern und den Pfeil „Details anzeigen“ / „Details ausblenden“. Hinter dem Pfeil steht der Grund als erster Absatz, dann die Einzelheiten (`failureBlocks`). „Kopieren“ legt den ganzen Text in die Zwischenablage (`buildErrorText`, `ui/errorText.ts`: Überschrift, alle Blöcke einschließlich der `copyOnly`-Blöcke, Code, Version, Umgebung, Zeit), auch bei zugeklappten Details. Das Muster macht es wie die anderen Arten. Ein Sonderfall: Lehnt die Dokumentprüfung die Werte ab und der Dialog hat dafür keine eigenen Worte (`InvalidReason` mit `kind: "document"`), sagt die Meldungszeile im Fenster den Grund in der Sprache der Oberfläche (`invalidWords`). Die Sätze der Prüfung selbst (englisch, mit Pfaden im Dokument) stehen nur im kopierten Text: `invalidFailure` in `app/src/steps/pattern/pattern-messages.ts` legt sie als `copyOnly`-Block unter `HC-PATTERN-INVALID`, und der aufgeklappte Kasten zeigt sie nicht.

**Platz und Scrollen:** Das Fenster ist 372 px breit, steht links oben in der Ansicht unter dem Kontextabzeichen und wird nie höher als der Platz, den `FeatureDialogPanel` ihm lässt. Kopf mit Titel und die Knöpfe **Abbrechen** und **OK** stehen fest, die Zeilen dazwischen liegen in einem `ScrollArea` (`app/src/ui/ScrollArea.tsx`). Dessen Leiste liegt über dem Inhalt und nimmt keinen Platz weg; sie erscheint nur, wenn es etwas zu scrollen gibt, beim Scrollen, beim Zeigen und beim Ziehen. Ein negativer Rand mit gleich großer Polsterung legt ihren Daumen an den Fensterrand. Unter dem Fenster hält `ErrorNoticeReserve` den Platz eines zugeklappten Kastens von Anfang an frei (unsichtbar, so hoch wie der längste mögliche Text; die Arten nennen ihre Überschriften mit `failureReserve(t, art)`, in der Sprache der Oberfläche). Das Fenster schrumpft dafür, und nichts springt, wenn ein Fehler kommt oder geht. Reicht der Platz unter dem Fenster für aufgeklappte Details nicht (weniger als `LEAST_DETAILS_ROOM`, 88 px), wächst der Kasten nach oben über den unteren Teil des Fensters, und seine Details scrollen in ihm.

**Die Meldungszeile im Fenster:** Unter den Feldern (unter dem Feld, das `messageAfter` nennt, sonst unter dem letzten) steht die Zeile mit dem Hinweis oder dem Grund, warum OK aus ist (`message`). Sie hat von Anfang an den Platz der längsten Meldung, die die Art zeigen kann: Die Art zählt alle ihre Hinweise und Ablehnungen in `messageReserve` auf, und die Texte liegen unsichtbar in derselben Zelle, sodass keine Meldung eine Zeile verschiebt. Was jedes Zahlenfeld zu einem nicht lesbaren Text sagt, kommt aus `quantityReserve` (`app/src/steps/common/message-reserve.ts`); es zählt auch alle Formelfehler mit (`expressionReserve`), weil sie schon beim Tippen erscheinen. Das Muster stellt seine Liste in `patternMessageReserve` (`pattern-messages.ts`) zusammen: die Hinweise aller drei Anordnungen, die Fehler der Zählfelder und `quantityReserve` für Länge und Winkel.

**Was beim Befehl der Art bleibt:** die Vorschau der Werte über `model.sync` und der eine Rückgängig-Schritt bei OK. Der Rahmen ruft nur `onConfirm` und `onCancel`.

## 12.2 Das Werkzeugleisten-Register

`app/src/screens/main/toolbar-registry.ts` (Typen in `toolbar-types.ts`). Eine Werkzeugleiste kennt kein Werkzeug mit Namen; die Zeile entsteht aus dem Register.

- **Gruppen:** Reiter „Körper“: `create`, `modify`, `construct`, `inspect`, `insert`; Reiter „Skizze“: `create`, `modify`, `dimension`, `constraints` (`TAB_GROUPS`). Eine Gruppe ohne Werkzeug wird nicht gezeigt.
- **Ein Werkzeug anmelden:** Eine Schrittart trägt es über `toolbar` in ihrem Beschreiber ein (`{ group, rank, button, repeatable, label, tip }`); es startet dann den Funktionsbefehl der Art (`stepTool`). Ein Werkzeug, das keine Schrittart ist (neue Skizze, eine Analyse, eine Messung), ist ein Modul `screens/main/toolbar/<name>.ts`, das `defineToolbarTools({ id, group, rank, button, repeatable, glyph, label, state, … })` als Vorgabe exportiert.
- **`repeatable` ist Pflicht:** Jedes Werkzeug sagt, ob die Leertaste es wieder starten darf (`ToolbarSlot.repeatable: boolean`, Kapitel 16). `buildToolbarTools` bricht ab, wenn ein Modul es nicht sagt; bei einer Schrittart erzwingt es der Typ. `true` gilt für ein Werkzeug, das einen eigenen Befehl startet (eine Funktion, eine neue Skizze), `false` für eines, das nur ein Menü öffnet oder etwas wählt (`toolbar/analysis.ts`).
- **Knopf und Fokus:** Die Knopfkomponenten `Tool`, `MenuTool` und `CompactTool` in `Toolbar.tsx` setzen `onMouseDown={releaseFocusOnPress}` (`app/src/ui/pointer-focus.ts`). Ein Mausklick behält den Fokus nicht auf dem Knopf, sonst nähme der Knopf die Leertaste für sich (Kapitel 16). Tab, Fokusring, Enter und Leertaste auf dem Knopf bleiben unberührt.
- **Begrenzte Knöpfe:** Eine Gruppe zeigt höchstens `MAX_GROUP_BUTTONS` (4) Werkzeuge mit `button: true` als Knöpfe, eine Gruppe aus kleinen Knöpfen (die Abhängigkeiten) `MAX_COMPACT_BUTTONS` (8). Alle übrigen stehen in einem Menü, das der Name der Gruppe öffnet (`layoutGroups`, `GroupMenu` in `Toolbar.tsx`). Eine Gruppe, in der kein Werkzeug `button` trägt, zeigt trotzdem das erste (nie nur ein Name).
- **Eine Zeile bei jeder Breite:** Brauchen die Wörter einer Sprache mehr als die Breite des Fensters, wandern Knöpfe in das Menü ihrer Gruppe, bis die Zeile reicht (`toolbar-fit.ts`, rein): zuerst aus `assembly`, dann aus den übrigen Gruppen von der letzten zur ersten, in einer Gruppe der höchste `rank` zuerst; ein Knopf bleibt immer. `useToolbarFit` misst die Breiten einmal je Beschriftung, Bildschirmskalierung und geladener Schrift an der vollen Zeile und rechnet danach nur noch, alles vor dem Zeichnen. Das Ergebnis hängt deshalb nur von der Breite ab, nicht vom Weg dorthin, und nichts flackert. Die festen Breiten (Lücke, Rand, Trennlinie, Pfeil) stehen dort als Konstanten und müssen zu den Klassen von `Group` und `GroupMenu` passen. Läuft ein Werkzeug aus einem Menü, ist der Name der Gruppe hinterlegt und der Eintrag markiert. Bei 960 px ergibt das in allen sechs Sprachen eine Zeile (`tests/e2e/specs/toolbar-fit.spec.ts`). Der Reiter der Skizze passt ohne das.
- **Das Gruppenmenü in Spalten:** `GroupMenu` (`Toolbar.tsx`) legt die Abschnitte mit `menuColumns` (`screens/main/menu-columns.ts`, rein, Test `tests/unit/screens/menu-columns.test.ts`) auf so wenige Spalten, wie die Höhe unter dem Knopf verlangt. Ein Abschnitt (eine Familie) wird nie geteilt, die Reihenfolge bleibt (erst die erste Spalte hinunter, dann die nächste), die Spalten sind ausgeglichen (`pack` sucht per Halbierung die kleinste Spaltenhöhe). Gerechnet wird mit festen Höhen: Eintrag `MENU_ENTRY_PX` (32), Eintrag mit zweiter Zeile `MENU_ENTRY_WITH_HINT_PX` (46), Trenner `MENU_SEPARATOR_PX` (9), Rahmen `MENU_BOX_PX` (10) und Spaltenbreite `MENU_COLUMN_PX` (296). Die Obergrenze der Spalten ist die Zahl der Abschnitte und was die Fensterbreite zulässt (`MENU_MAX_COLUMNS` ist nur der Vorgabewert von `menuColumns`; `GroupMenu` übergibt `Math.floor((window.innerWidth - 2 × MENU_MARGIN_PX) / MENU_COLUMN_PX)`). Reicht auch die größte Spaltenzahl nicht, scrollt das Menü in sich. Die zweite Zeile eines Eintrags (`menuHint`, `toolbar-registry.ts`) ist der Sperrgrund (`state.unavailable`); sonst der Hinweistext, aber nur, wenn er etwas anderes sagt als der Name (ohne Taste ist er gleich dem Namen und ergibt keine Zeile). Die Tasten bearbeitet `FloatingMenu.tsx`: Esc schließt das Menü und hält das Ereignis an (`stopPropagation`), Tab schließt es, Auf und Ab laufen mit `nextMenuIndex`, Links und Rechts wechseln mit `menuColumnStep` (`ui/menu-keys.ts`) in die nächste Spalte und nehmen den Eintrag, dessen Mitte der des aktuellen am nächsten liegt (nicht wählbare werden übersprungen, eine Spalte ohne wählbaren Eintrag wird übergangen). Die Spalten tragen `data-menu-column`.
- **Geplante Werkzeuge:** Eines ohne `state` bleibt als ausgegrauter Eintrag mit „Kommt in einer späteren Version.“ stehen (`toolbar/planned.ts`); beim Bau zieht der Eintrag in den Beschreiber der Art um und wird dort gelöscht.
- **Sperre durch einen laufenden Befehl:** `commandRunning` („Bestätige oder beende zuerst die offene Funktion.“) sperrt Werkzeuge, die dem Befehl in die Quere kämen, etwa „Skizze“.
- Der Reiter „Skizze“ (`screens/sketch/SketchToolbar.tsx`) baut seine Sicht mit denselben Regeln aus den Zeichenwerkzeugen (Kapitel 11) und zeichnet sie mit derselben Gruppenkomponente.

# 13 App: Ausdrücke

Die App rechnet Formeln aus, die Engine liest nur Zahlen. Ein Wert ist eine `Quantity` oder `Scalar` mit `value` (zählt) und optional `expression` (der Text, aus dem `value` berechnet wurde). Eine Zahl ohne Formel hat kein `expression`: Dokumente, Netzschlüssel und Dateien ohne Formeln bleiben, wie sie waren.

## 13.1 Bausteine (`app/src/document/`)

| Datei | Aufgabe |
|---|---|
| `expressions.ts` | Zerleger, Parser (rekursiver Abstieg) und Auswerter mit Größenrechnung. Reine Funktionen, kein `eval`: Der Text wird nur hier gelesen. Fehler tragen Code, Stelle und Länge und die Meldung `expression.error.<Code>`. |
| `expression-graph.ts` | Abhängigkeitsgraph über benannte Werte (Parameter, Maße `d0`, `d1` …, Felder von Schritten): Reihenfolge der Berechnung (Algorithmus von Kahn), Kreisbezüge, Neuberechnung dessen, was eine Änderung berührt. Alle Wege laufen iterativ, damit eine lange Kette in einer feindlichen Datei den Stapel nicht füllt. |
| `expression-input.ts` | Was ein Wertfeld mit dem getippten Text tut: `parseValueInput` (Länge und Winkel), `parseScalarInput`. Eine Zahl mit Einheit liest weiter `quantity.ts` und speichert sie ohne `expression`; nur eine echte Formel behält ihren Text. `NameScope` liefert die Namen und meldet einen Kreisbezug schon beim Tippen. |
| `expression-bindings.ts` | Formeln im Dokument: `collectSlots` (jeder Wert, der benannt wird oder eine Formel hat), `settleExpressions` (rechnet alle Formeln in der Reihenfolge ihrer Abhängigkeiten und schreibt die Ergebnisse in `value`, im selben Dokument, also im selben Rückgängig-Schritt), `documentScope` (die Namen für ein Feld), `removalRefusal` (was verhindert, dass ein Wert verschwindet, den eine Formel braucht), `recalculateOpened`, `expressionProblems` (die Dateiprüfung), `renameInFormulas`. |
| `parameter-names.ts`, `parameters.ts` | Namen der Maße (`d` + Nummer) und die Parameter des Dokuments (Befehle `parameter.add`, `.set`, `.rename`, `.remove`; den Dialog „Parameter ändern“ und die Tabellenbefehle beschreibt 25.3). |
| `model/expression-texts.ts` | Die Worte zu Verweigerungen (`bindingRefusalText`) und der Hinweis nach dem Öffnen (`recalculatedText`). |
| `sketch-counts.ts`, `model/sketch-count-rebuild.ts` | Anzahlen, die einer Formel folgen: die Plätze einer Anordnung und die Seiten eines Vielecks (13.6). |

**Sprache der Formeln:** Grammatik und Regeln stehen im Kopf von `expressions.ts` (Rangfolge, Zahlen ohne Einheit, Trigonometrie im Bogenmaß, Trennzeichen, Namen, Grenzen: `MAX_EXPRESSION_LENGTH` 1000, `MAX_EXPRESSION_DEPTH` 32). Der Text einer Formel wird mit der Einheit des Dokuments an jeder Stelle gespeichert, an der eine Zahl ohne Einheit auf eine Länge traf (`pinBareLengths`: „d0 + 5“ wird „d0 + 5 mm“), damit sie bei einer späteren Änderung der Einheit dasselbe bedeutet.

## 13.2 Wann gerechnet wird

- Der Speicher (`document/store.ts`) lässt bei jedem `commit` `settleExpressions` laufen. Ergibt eine Formel einen Fehler oder einen unzulässigen Wert für ihr Feld (Länge 0 einer Extrusion, negativer Durchmesser, Winkel zwischen zwei Linien über 180°), wird der Commit verweigert. Die Editoren rufen es vorher selbst auf, damit sie vor dem Lösen und vor der Frage an die Engine ablehnen können.
- Eine Skizze, die nicht offen ist, wird nicht neu gelöst, wenn ihre Maße einer Formel folgen. Ihre gespeicherten Punktlagen sind nur der Start des Lösers beim nächsten Neuaufbau, und beim Öffnen der Skizze wird sie gelöst.
- Beim Öffnen (`files/flow.ts`, `replaceWith`) rechnet `recalculateOpened` jede Formel; weicht ein gespeicherter Wert ab, gilt die Formel, und `host.recalculated(count)` zeigt den Hinweis in der Statuszeile. Das Dokument gilt dabei als so geöffnet, nicht als geändert. Ein Dokument mit einer Formel, die sich nicht berechnen lässt, besteht die Dateiprüfung (`expressionProblems`) nicht.

## 13.3 Was die Engine bekommt

`app/src/model/engine-input.ts`: `withoutFormulas(data)` entfernt jedes `expression` neben einer Zahl `value` (ein Parameter mit seinem eigenen Text behält ihn, die Engine las ihn schon immer); `forEngine(command)` wendet es auf `model.sync` und `sketch.solve` an. `model/engine-link.ts` ruft es bei jeder Anfrage. Die Engine sieht damit nur Zahlen: Ändert sich eine Formel, ohne dass sich ihr Ergebnis ändert, ist es für die Engine dieselbe Arbeit (ihr Zwischenspeicher ist nach dem Gesendeten verschlüsselt), und eine Engine, die das Feld noch nicht kennt, liest das Dokument weiter. `document.pack` und `document.unpack` bekommen die Formeln: Sie gehören in die Datei. Die Engine liest den Text von `history.json` beim Packen und Entpacken nicht als Dokument (3.5), die Formeln stehen daher in der Datei, ohne dass sie die Engine kennen muss. Dasselbe Prinzip gilt für die Formeln der Anzahlen (`withoutCountFormulas`), für Parameter mit der Einheit `number` und für Anordnungen mit der Anzahl 1 (`withoutSingleCounts`, `enginePattern`, 3.18).

## 13.4 Felder

`ui/ValueField.tsx` liest mit `names` (`ValueNames`: Art, `NameScope`, Einstellungen, Vorzeichenregel) bei jedem Tastendruck, wird rot, wenn der Text weder Wert noch Formel ist, und zeigt das Ergebnis klein anstelle der Einheit („= 24 mm“); die Größe des Feldes ändert sich nie. Die Meldung gehört dem Rahmen des Feldes (`readFieldText`, `quantityErrorText`). Verwendet in: dem Maßfeld der Skizze (`screens/sketch/SketchOverlay.tsx`, `session.dimNames()`), den Feldern beim Zeichnen (`TypedFields`, `NameScope` aus `documentScope`) und dem Dialograhmen (`ui/feature-dialog/number.ts`, `fieldNames`). Eine Extrusion mit Richtung umgekehrt speichert die Formel als `-(…)` (`signedDistance`), das Feld zeigt sie wieder ohne Vorzeichen.

## 13.5 Bedingungen und Vergleiche

Die Grammatik und alle Regeln stehen im Kopf von `expressions.ts`; 3.18 fasst sie für die Datei zusammen. Hier die Umsetzung:

- Der Syntaxbaum (`ExprNode`) hat die Knoten `CompareNode`, `LogicNode` (`and`, `or`), `NotNode` und `IfNode` neben Zahl, Bezug, Rechenzeichen und Aufruf. Der Auswerter führt neben Zahl und Größenart (Exponenten von Länge und Winkel) ein Kennzeichen `truth` mit. Ein Wahrheitswert wird nur dort angenommen, wo eine Bedingung hingehört (`evalTruth`), und ist nirgends ein Ergebnis (`conditionNeeded`, `truthNotNumber`, `truthResult`).
- Beide Zweige eines `if` werden gelesen und auf Größenart geprüft; Rechenfehler eines nicht gewählten Zweigs unterdrückt der Auswerter (`Ctx.quiet`, `valueFail` liefert dann NaN). Die Namen aus beiden Zweigen gehören zu `references` des Ergebnisses der Zerlegung, also zum Abhängigkeitsgraphen (`expression-graph.ts`), zur Kreisprüfung und zum Umbenennen.
- Die Wörter `if`, `and`, `or` und `not` sind in `CONDITION_WORDS` aufgeführt; sie werden nach ihrer Stelle gelesen, damit ein bestehender Parameter gleichen Namens weiter gilt. Ein fremdes Wort („wenn“, „und“, „sonst“) beantwortet der Zerleger mit `foreignWord` und `elseWord`; hat das Dokument aber einen Namen so, ist es `unexpectedToken` (`evaluateExpression`).
- `canonicalExpression` schreibt Zeichen und Wörter der Bedingungen in die gespeicherte Form (`respellings` der Zerlegung). Das Lesen eines getippten Feldes ruft sie auf (`evaluateTyped` in `expression-input.ts`); wird der Text dadurch länger als `MAX_EXPRESSION_LENGTH`, bleibt der getippte erhalten.
- Die Art eines neuen Parameters, dem niemand eine Art nennt, ergibt `inferParameterKind` (`parameters.ts`): Winkel, wenn der Text eine Winkeleinheit nennt; eine einfache Zahl, wenn die Formel nur eine solche sein kann (`Breite / Würfel`) oder eine Bedingung zwischen Zahlen ohne Einheit ist (`if(…)`, meist eine Anzahl); sonst Länge.
- Tests: `tests/unit/document/expression-conditions.test.ts`, `expressions.test.ts`, `expression-bindings.test.ts`, `expression-graph.test.ts`; `manual-if-formulas.test.ts` prüft die Beispiele des Benutzerhandbuchs gegen den Auswerter.

## 13.6 Anzahlen als Formeln

Ein Zählfeld nimmt eine einfache ganze Zahl (`parseCount`) oder einen Text, der keine einfache Zahl ist, als Formel (`parseScalarInput` mit dem Bereich `count`; 20.4). Gespeichert wird die Anzahl **und** der Text (3.18): `count1Expression`, `count2Expression`, `sidesExpression`, bei einem Schritt `pattern` `Scalar.expression`. `document/sketch-counts.ts` kennt sie (`sketchCounts`, `SketchCount`, `withCountExpression`); `collectSlots` macht jede zu einem Wert des Graphen mit dem Bereich `SKETCH_PATTERN_COUNT` (1 bis `MAX_PATTERN_INSTANCES`) oder `POLYGON_SIDES` (3 bis 100).

Eine neue Anzahl heißt: Kopien oder Seiten müssen entstehen oder wegfallen. Das tut `model/sketch-count-rebuild.ts` (`rebuildCounts`) im Dokument, ohne Engine und auch, wenn die Skizze nicht offen ist; die Schicht des Dokuments importiert das Modell nicht und bekommt die Funktion mit `registerSketchCountRebuild` eingetragen. Eine Anordnung ändert sich nach denselben Regeln wie beim Bearbeiten von Hand (`sketch-modify/pattern-edit.ts`): Ein Platz, der bleibt, behält seine Kopien und ihre Ids, damit sich nichts verschiebt, was darauf verweist (ein Maß, der Bereich einer Extrusion). Ein Vieleck (`setSides`) behält Ecken und Seiten von der ersten an, hängt neue am Ende an oder nimmt die letzten weg und behält, was der Benutzer bemaß: den Kreis durch die Ecken, den Kreis, den die Seiten berühren, oder die Länge der ersten Kante. Geht eine Anzahl nicht, ist es ein Fehler ihrer Formel: `countTooLarge` (die Skizze hat nur Platz für weniger Plätze oder kopierte Werte), `countLimit` (eine andere Grenze der Skizze), `countInUse` (ein Maß oder eine Spiegelung, die sich auf eine wegfallende Kurve stützt, würde verloren gehen). Nichts davon erreicht die Engine; sie löst die Skizze beim nächsten Neuaufbau aus Lagen, die schon passen.

Die Zahl der Schritte `pattern` (`count1`, `count2` als `Scalar`) folgt demselben Weg über `kindRules(...).counts` (`kinds/pattern.ts`: 1 bis `PATTERN_MAX_COPIES`); der Schritt bringt seine Körper in Einklang (`KindRules.reconcileBodies`), und für die Engine steht die Anzahl 1 in einer Form, die sie annimmt (3.18).

# 14 App: Zeitleiste bearbeiten

Löschen, Unterdrücken, Zurückrollen und Umbenennen eines Schrittes. Die Regeln sind reine Funktionen des Dokuments; Befehle, Menüs und später die KI-Schnittstelle rufen dieselben.

| Schicht | Datei | Inhalt |
|---|---|---|
| Regeln | `app/src/document/timeline-rules.ts` | `rollbackProblems`: Die Marke steht vor einem Schritt, den die Zeitleiste hat (die Engine lehnt sonst mit `bad_document` ab). |
| Gruppen | `app/src/document/step-groups.ts`, `app/src/model/timeline-groups.ts` | Dokument: `stepGroupProblems` (jede Gruppe hat Schritte, einen Namen unter den Gruppen, Mitglieder in Zeitleistenreihenfolge und nebeneinander; ein Schritt höchstens in einer Gruppe) und `settleStepGroups` (der Speicher ruft es bei jedem `commit`: gelöschte Mitglieder gehen, leere Gruppen verschwinden, ein Schritt, der mitten in eine Gruppe eingefügt wird, tritt ihr bei). Operationen: `canGroup`, `makeGroup`, `renameGroup`, `ungroup`, `freeGroupName`, `groupNameError`. Namen: wie Schrittnamen, eindeutig unter den Gruppen; eine Gruppe darf den Namen eines Schritts tragen (die Schritte vergeben ihre Namen selbst, eine Doppelung darf kein Dokument unspeicherbar machen), die Eingabe lehnt sie aber ab. |
| Operationen | `app/src/model/timeline-edit.ts` | `needsOf`, `dependentsOf`, `suppressedWith`, `planDelete`, `deleteSteps`, `withSuppressed`, `setSuppressed`, `rollTo`, `markerOf`, Namensprüfung (`stepNameError`, `bodyNameError`, `renameStep`, `renameBody`), Verschieben (`planMove`, `moveSteps`). |
| Befehle | `app/src/commands/builtin-timeline.ts` | `timeline.delete`, `timeline.setSuppressed`, `timeline.rollTo`, `timeline.rename`, `body.rename`, `timeline.move`, `timeline.group`, `timeline.renameGroup`, `timeline.ungroup`. Jeder Aufruf ist ein Rückgängig-Schritt. Löschen, Unterdrücken und Marke sind bei offener Skizze nicht verfügbar (`needsNoOpenSketch`); das Umbenennen berührt nur einen Namen. |
| Anzeige | `app/src/screens/main/timeline-edit-model.ts` | Welche Einträge ein Menü hat und warum einer aus ist (`editEntries`, `editBlockReason`, `renameBlockReason`, `lineAboveEntry`), wie ein Schritt aussieht (`stepLook`), wohin eine gezogene Marke fällt (`markerIndexAt`), was die Rückfrage zum Löschen aufzählt (`deleteSummary`). Ohne React. |
| Ablauf | `app/src/screens/main/use-timeline-edit.tsx` | Verbindet Menüs, Namensfeld, Rückfrage, Marke und Befehle; eine Sperre (offene Skizze, laufender Schritt) und eine belegte Engine zeigen eine Zeile in der Statusleiste, jeder andere Fehler den Fehlerdialog mit den Codes `HC-MAIN-027` (Löschen), `-028` (Unterdrücken), `-029` (Marke), `-030` (Umbenennen). |
| Zeichnen | `Timeline.tsx`, `BrowserTree.tsx`, `StepEdit.tsx` | Menü, Namensfeld (`NameField`), Zeichen für „unterdrückt“ und „zurückgerollt“ (`StateMark`: nie nur Farbe), Marke (`RollMarker`: Zeiger, Pfeiltasten, Esc, ein Befehl beim Loslassen). |

**Was von was abhängt.** Die Abhängigkeit eines Schritts ist die Liste `needs` seiner Art (`StepDescriptor.needs`, die Spiegelung der Engine). Es wird nichts geraten: Ein Bezug wird nie auf einen anderen Schritt umgehängt, wenn einer verschwindet. Zusätzlich gilt ein Schritt, dessen **Formeln** Werte eines verschwindenden Schritts benutzen, als abhängig (er könnte seinen Wert nicht mehr berechnen); die Formel eines Parameters oder eines bleibenden Schrittes verhindert dagegen das Löschen (`removalRefusal`).

**Sperre bei offener Skizze und laufendem Schritt.** Eine einzige Regel sagt, was wartet; Menü, Tasten und Marke fragen sie, damit keiner etwas startet, das das Modell ablehnen würde.

- `editBlockReason(block)` (`timeline-edit-model.ts`, `block` = `{ sketchOpen, commandRunning }`) liefert `"SketchOpen"` (zuerst), sonst `"StepRunning"` (ein Befehl mit eigenem Dialog läuft), sonst `null`. Sie sperrt Löschen, Unterdrücken, Zurückrollen und „Neu wählen“.
- `renameBlockReason(block)` ist die Regel des Umbenennens: nur `"StepRunning"`. Ein Name gehört nicht zu dem, was gebaut wird, darum bleibt „Umbenennen“ bei offener Skizze an.
- Das Menü (`editEntries`) lässt einen gesperrten Eintrag stehen, grau, mit dem Grund (`reasonText`: `steps.timeline.menuReason<Grund>`) als Hinweistext und `aria-description`.
- Die Tasten und die Marke melden die Sperre vor allem anderen in `use-timeline-edit.tsx`: `refuse(reason)` schreibt `reasonText(t, reason)` mit `tone: "warning"` in die Statusleiste und liefert `true`. `askDelete` und `moveMarker` rufen `refuseWhileBlocked()` (Regel `editBlockReason`) als Erstes, es gibt also weder die Rückfrage noch einen Befehl. `startRename` ruft `refuseRenameWhileBlocked()` (Regel `renameBlockReason`), bevor `setRenaming` das Feld öffnet; das gilt für F2 (Zeitleiste und Browser) und für den Menüeintrag.
- Die Marke bekommt die Sperre als Eigenschaften: `markerBlocked: string | null` (der Grund in Worten) und `onMarkerBlocked`. `RollMarker` (`Timeline.tsx`) startet bei `markerBlocked !== null` kein Ziehen (`onPointerDown` meldet nur), meldet eine Taste, die die Marke bewegen würde (am Rand ohne Bewegung nicht), zeigt den Grund als Hinweistext (`Tip` mit festem Platz, nichts verschiebt sich), trägt ihn in `aria-disabled` und `aria-description` und hat den Zeiger `cursor-not-allowed`.
- Die Codes `HC-MAIN-027` bis `-030` stehen damit nur für echte Fehler: `run` zeigt bei der Antwort `busy` die Zeile `steps.timeline.busy`, bei jedem anderen Fehler den Fehlerdialog. `needsNoOpenSketch` in den Befehlen bleibt die zweite Sicherung für Wege, die nicht über die Oberfläche gehen.
- `HC-MAIN-031` gehört nicht zur Zeitleiste, sondern zur Linienart in der Skizzen-Palette: `onLineType` in `screens/main/MainWindow.tsx` ruft `sketch.element.linetype` über `runCommand`. Scheitert der Befehl, zeigt das Fenster den Fehlerdialog mit dem Titel `sketch.palette.lineTypeFailed` („Linienart nicht geändert“) und diesem Code (20.3).
- **Linien im Menü:** Jeder `EditEntry` trägt `separatorAbove`. `lineAboveEntry(index, entry, separatorFirst)` entscheidet: Über dem ersten Eintrag steht eine Linie genau dann, wenn das Menü davor einen eigenen Eintrag hat (`separatorFirst`: „Skizzenebene neu wählen“ im Menü einer Skizze, „Durchsichtigkeit“ im Menü einer Körperzeile); über jedem späteren dort, wo er eine Gruppe beginnt (Unterdrücken, Löschen, und Umbenennen nach „Neu wählen“).

**Löschen.** `planDelete` bildet die Hülle (jeder spätere Schritt, der einen gelöschten braucht, einmal in Reihenfolge der Zeitleiste), entfernt die Körper, die die gelöschten Schritte gemacht haben, und räumt Analysen auf (`pruneAnalyses`). Eine Marke vor einem gelöschten Schritt rückt auf den nächsten bleibenden. `DeleteImpact` nennt, was geht und was sich ändert; die Rückfrage zeigt es mit den Namen, nie mit Ids. Den Körper-Eintrag im Baum löscht derselbe Befehl über den Schritt, der ihn gemacht hat.

**Marke.** `rollbackBefore` steht im Dokument (`rollTo(store, id | null)`; am Ende wird nichts gespeichert). Neue Schritte entstehen an der Marke: `insertionIndex` und `appendFeature` (`model/doc-edit.ts`) setzen sie vor den Schritt, vor dem die Marke steht, und lassen die Marke, wo sie ist. `bodiesBefore` (`document/extrude-input.ts`) nimmt für einen neuen Schritt die Körper vor der Marke.

**Umordnen.** Die Reihenfolge von `timeline` ist die Baureihenfolge: Die Engine geht `doc.timeline` der Reihe nach durch, der Zwischenspeicher hängt am Schritt und seinen Eingaben, ein umgestelltes Dokument baut also ab dem ersten veränderten Platz neu, was davor liegt, kommt aus dem Speicher (Test `reordered timeline` in `engine/tests/unit/timeline_state_test.cpp`; ein Schritt vor dem, worauf er aufbaut, scheitert für sich allein und ändert nichts an dem, was davor liegt). Die App lässt so etwas nicht zu: `planMove(doc, ids, before)` verschiebt einen Block benachbarter Schritte vor `before` (`null`: ans Ende) und lehnt nur **neue** falsche Paare ab (`needsOf` und Formeln, `stepFormulaUses`, als Abhängigkeit; Gründe `needs_step`, `needed_by`). Außerdem: Die Marke muss am Ende stehen (`marker_not_at_end`), ein Mitglied einer Gruppe bleibt in ihr (`leaves_group`), ein fremder Schritt kommt nicht zwischen ihre Mitglieder (`enters_group`). `moveSteps` schreibt das Ergebnis mit einem `commit`; `firstChanged` nennt den ersten Schritt, ab dem neu gebaut wird.

**Abspielen.** `use-timeline-play.ts` (reine Regeln in `timeline-play-model.ts`) bewegt `rollbackBefore` Schritt für Schritt: Ein Lauf öffnet **eine** Undo-Gruppe des Speichers (`beginGroup`) und ruft `rollTo` unmittelbar, nicht über die Befehle (die würden jeweils eine eigene Gruppe öffnen; Gruppen schachteln nicht). Ein Takt ist: abwarten, bis die Engine den zuletzt freigegebenen Schritt beantwortet hat (`playCheck`: ein Fehler beendet den Lauf), dann nach `800 / Tempo` ms die Marke einen Schritt weiter. Ende: `group.close()` (ein Rückgängig-Schritt) oder, wenn die Marke dort steht, wo der Lauf begann (`runLeavesStep`), und bei Esc `group.cancel()`. `UndoGroup.cancel()` (`document/store.ts`) schließt die Gruppe, nimmt ihren Eintrag aus dem Verlauf, setzt das Dokument auf den Stand vor `beginGroup` und stellt den Wiederholen-Stapel wieder her. Während die Gruppe offen ist, antworten andere Befehle mit `busy`; ein Rückgängig oder Neu-Laden, das die Gruppe beendet, beendet den Lauf. Tempo und Lauf sind Zustand der Oberfläche, nicht des Dokuments. Die Leertaste gehört „Letzte Aktion wiederholen“, das Abspielen hat Enter auf der Marke.

**Gruppen in der Oberfläche.** `timeline-layout.ts` (ohne React) macht aus Schritten und Gruppen die Elemente der Leiste (`layoutTimeline`), zählt „gebaut von allen“ bei einer Marke in der Gruppe (`groupCount`) und findet die Lücke unter dem Zeiger und für Alt + Pfeil (`nearestGap`, `keyGap`, `keyGapOfGroup`); `timeline-arrange-model.ts` baut die Sätze (`checkMove`, `dropText`, `groupWhy`). `use-timeline-arrange.tsx` führt aus (`HC-MAIN-032` Gruppieren, `-033` Gruppe umbenennen, `-034` Aufheben, `-035` Verschieben), `use-timeline-drag.ts` das Ziehen (Schwelle 4 px, Esc, Lücken aus `data-gap-before`), `TimelineGroups.tsx` und `TimelineTransport.tsx` zeichnen. **Aufgeklappt oder zu steht nicht im Dokument** (Zustand der Oberfläche, `GroupProps.open`): Eine Änderung des Aussehens soll weder ein Rückgängig-Schritt sein noch das Dokument als geändert zeichnen. Strg + G steht in `FIXED_CHORD`, kann also keinem Befehl zugewiesen werden.

**Namen.** Höchstens `MAX_NAME_LENGTH` (64) Zeichen, nicht leer, ohne Steuerzeichen; eindeutig unter den Schritten (gleichgültig welcher Art) bzw. unter den Körpern, ohne Rücksicht auf Groß- und Kleinschreibung und Leerzeichen an den Enden.

**Reparatur („Neu wählen“).** `editEntries(doc, target, block, repair?)` stellt der Aktion `repick` voran, durch eine Linie von `rename` getrennt, wenn `repair` sagt, dass der Eingang des Schrittes fehlt: `hasLostInput(status)` ist wahr bei Zustand `error` und einem Code aus `LOST_INPUT_CODES` (`reference_lost`, `reference_ambiguous`, das ältere `face_not_found` und `profile_not_found` für einen Bereich, den die Skizze nicht mehr hat), und die UI-Art des Schrittes kann es (`RepairInfo.repickable`, aus `StepCommands.canRepick(type)`; ein UI-Modul sagt es mit `StepCommandUi.repick`). Ein Schritt, der nur auf einem gescheiterten aufbaut (`upstream_failed`), hat keinen eigenen Eingang zu wählen und bekommt den Eintrag nicht; Skizzen bekommen ihn nicht, weil ihre Art keine solche UI hat, sie behalten „Skizzenebene neu wählen“. Für eine Körperzeile ist `repair` der Schritt, der an diesem Körper scheiterte (`row.failedStepId`, derselbe, den der Doppelklick öffnet), nicht immer der, der ihn erzeugt hat. Der Eintrag ist wie alle, die etwas ändern, bei offener Skizze (`SketchOpen`) oder laufendem Dialog (`StepRunning`) aus. `use-timeline-edit.tsx` ruft `StepCommands.repick(featureId, type)`; das öffnet den Dialog des Schrittes (`ExtrudeCommand.edit(id, { repick: true })`) gleich im Zustand der Wahl: Das Feld ist leer, `OK` ist aus, der alte Bezug bleibt gespeichert, bis etwas gewählt ist (Abbrechen ändert nichts), und die Wahl ist mit `OK` ein Rückgängig-Schritt.

**Fehler anzeigen.** Die Aktion `showError` (`EditAction`) steht in `editEntries` vor `repick`, wenn `repair.status` den Zustand `error` mit einem `problem` hat (für eine Körperzeile der Schritt, der an dem Körper scheiterte; `repickable` spielt keine Rolle), und ist nie aus: Sie ändert nichts, geht also auch bei offener Skizze und laufendem Dialog. `rename` bekommt die Linie davor, wenn `showError` oder `repick` davorsteht. `use-timeline-edit.tsx` ruft `showStepError(featureId)` aus den Optionen; `MainWindow.tsx` baut daraus über `failureOfStatus(status)` dasselbe `Failure` wie die Problemliste der Statusleiste (`showProblems`): Überschrift „Schrittname: Grund“, die Ursache als Text, der Text der Engine als technische Einzelheit, Code `HC-STEP-<PROBLEMCODE>`; `useReportFailure` öffnet es im vorhandenen Fehlerfenster (`ErrorNotice`, Details aufgeklappt, Kopieren-Knopf, der die ganze Meldung mit Version und Zeit kopiert). Ein Doppelklick auf einen roten Schritt öffnet weiter dessen Dialog, darum gibt es keinen zweiten Weg außer dem Menü (und seiner Taste, `ContextMenu` oder Umschalt+F10). Eine Warnung hat den Eintrag nicht. Tests: `timeline-edit-model.test.ts` (Einträge und Linien), E2E `step-error.spec.ts`.

**Hinweis bei Analysen für Körper ohne Netz.** `app/src/screens/main/analysis-unbuilt.ts` (reine Funktionen, ohne React): `unbuiltBodies(doc, view, bodyIds)` nennt die Körper des Ziels einer Analyse, die die Antwort der Engine nicht als festgeschriebenen Körper hat (eine Vorschau eines Dialogs zählt nicht) und deren erzeugender Schritt den Zustand `suppressed`, `rolledBack`, `error` oder `skipped` hat, jeweils mit dem Grund `suppressed`, `rolledBack` oder `failed` und, wenn alle denselben haben, als Gesamtgrund (sonst `mixed`). Nur ein Zustand, den die Engine nennt, zählt: Fehlt ein Körper, obwohl sein Schritt in Ordnung ist, lädt die Antwort noch, und der Eintrag sagt dazu nichts. `unbuiltHint(unbuilt, names)` wählt den Satz (`main.analysis.hint.unbuilt<Fall>`: ein Körper nennt sich und seinen Schritt, mehrere zählen nur, gemischte Gründe haben einen allgemeinen Satz). `analysis-content.ts` füllt damit `EntryStatus.unbuilt`, für Flächenziele wie für den Krümmungskamm an Kanten; `AnalysisProperties.tsx` zeigt es als Hinweiszeile (`analysis-hint-unbuilt`), mit Info-Zeichen bei bewusst abgeschaltetem Schritt, mit Warnzeichen bei einem fehlgeschlagenen. Die Größe der Eigenschaften ändert sich dabei nicht.

# 15 App: Ansicht, Gegenseite und Durchsicht

Zwei Funktionen der 3D-Ansicht (`app/src/viewport/`), die nichts am Dokument ändern: der Knopf „Gegenseite“ und die Durchsicht, solange die rechte Alt-Taste (AltGr) gehalten wird.

## 15.1 Gegenseite

Der Knopf zeigt das Ziel aus genau der Gegenrichtung.

| Teil | Datei | Aufgabe |
|---|---|---|
| Rechnung | `camera.ts`: `viewFromOppositeSide(view)` | Reine Funktion, getestet in Node. |
| Kamera | `three-viewport.ts`: `flipView(animate = true)` | Fährt die Ansicht an. Deklariert in `types.ts` (`Viewport.flipView`). |
| Mehrfachansicht | `view-group.ts`: `ViewGroup.flipView` | Ruft die aktive Pane; jede Pane hat ihren eigenen Knopf (`ViewportView.tsx` gibt `OppositeButton` das `PaneViewport` der Pane). |
| Knopf | `OppositeButton.tsx` | Symbol `flipSide` (`ui/glyphs/view.ts`), Name `viewport.opposite`. |

**Die Rechnung.** `cameraBasis(view)` liefert `forward`, `right` und `up` der Ansicht. `viewFromOppositeSide` baut mit `viewFromOrientation(view, [...view.target], −forward, up)` die Ansicht, die in die Gegenrichtung schaut und denselben `up` hat. Das ist eine halbe Drehung der Kamera um ihren eigenen Hochvektor: `forward` und `right` kehren sich um, `up` bleibt. Ziel, Abstand und Projektion kommen aus `view`. Eine Rolle steckt im `up` und bleibt damit auf dem Bildschirm, wie sie ist; an den Polen geht die Drehung um die Senkrechte in den Azimut, die Rolle ist 0 (`viewFromOrientation`). Die Funktion geht aus jeder Ansicht und in beiden Projektionen, ohne Fallunterscheidung; zweimal angewendet ergibt sie die Ausgangsansicht (`tests/unit/viewport/opposite-side.test.ts`).

**Der Unterschied zum Klick auf ein Achsenende.** `viewFromAxis` führt immer zu einer der sechs Standardansichten (`levelView`: eine Rolle fällt weg, der Azimut ist ein Vielfaches von 90°). `viewFromOppositeSide` lässt die Ansicht sonst, wie sie ist. Für die vier Seitenansichten kommt dieselbe Kamerabasis heraus wie bei `viewFromAxis` mit dem Gegenende. Oben und Unten unterscheiden sich um 180° auf dem Bildschirm (gerechnet mit `cameraBasis`, Azimut 0):

| Ansicht | `right` | `up` |
|---|---|---|
| Oben (`viewFromAxis(view, "+z")`) | +X | +Y |
| Gegenseite aus Oben | −X | +Y |
| Unten (`viewFromAxis(view, "-z")`, auch der zweite Klick auf „Oben“) | +X | −Y |

**Die Kamera.** `flipView` kehrt sofort zurück, wenn die Pane ihre Blickrichtung hält (`directionLock`, gekoppelte Ansicht; `setDirectionLock`, wie jedes Drehen). Sonst ruft es `moveTo(viewFromOppositeSide(this.animation?.to ?? this.view), animate)`. Der Ausgangspunkt ist das Ende einer laufenden Bewegung, nicht die halb gefahrene Ansicht, darum führen zwei schnelle Klicks zurück. `moveTo` fährt animiert (`TRANSITION_MS`) und springt, wenn die Bewegung reduziert ist (`motionReduced()`).

**Der Knopf.** `OppositeButton` nimmt `viewport` und `locked` (`pane.locked`). Bei `locked` ist er `aria-disabled` und nicht `disabled`, damit er mit Tab erreichbar bleibt und der Hinweis sichtbar ist; `onClick` tut dann nichts, `aria-description` und der Hinweistext tragen den Grund (`viewport.multi.lockedTip`, mit dem Namen des Knopfes davor). `ViewportView.tsx` setzt ihn in dieselbe Spalte wie `HomeButton`, darunter. Die Startansicht fehlt in einer gekoppelten Ansicht (`pane-chrome.ts`: `home: !locked`), der Knopf „Gegenseite“ bleibt dort allein, abgeblendet. Er hängt nicht vom Skizzenmodus ab. Er zeigt keinen Würfel und keine Fläche, Kante oder Ecke eines Körpers und folgt nicht dem Zeiger.

**Tests.** Unit: `tests/unit/viewport/opposite-side.test.ts`. E2E: `opposite-side.spec.ts`, `opposite-contrast.spec.ts`.

## 15.2 Durchsicht auf Tastendruck

Solange die Taste gehalten wird, zeichnet die Ansicht jeden Körper stark durchsichtig, mit durchgezogenen sichtbaren und gestrichelten verdeckten Kanten. Es ist nur eine Anzeige: kein Befehl, kein Rückgängig-Schritt, keine Änderung an Dokument oder Einstellungen.

| Teil | Datei | Aufgabe |
|---|---|---|
| Zustand der Taste | `see-through-key.ts`: `seeThroughAfter`, `attachSeeThroughKey`, `isTypingPlace` | Reine Zustandsfunktion plus Anbindung ans Fenster. |
| Look-Tabelle | `display-style.ts`: `SEE_THROUGH_LOOK`, `SEE_THROUGH_OPACITY`, `seeThroughOpacity`, `drawnLook` | Was gezeichnet wird. |
| Zeichnen | `three-viewport.ts`: `setSeeThrough`, `look()`, `shownOpacity`, `applyBodyOpacity`, `applyDisplayTo`, `syncGhostPasses`, `updateGround`, `configureRest` | Schaltet Sichtbarkeit und Material um. |
| Mehrfachansicht | `view-group.ts`: `setSeeThrough` | Sendet an alle Panes; steht in `replayOrder`, eine neue Pane übernimmt den Zustand. |
| Anbindung | `ViewportView.tsx` | Ein `useEffect` je Gruppe ruft `attachSeeThroughKey((on) => group.setSeeThrough(on))`, auch im Skizzenmodus. |

**Die Taste.** Gezählt wird die Lage der Taste, nicht ihr Zeichen: `event.code === "AltRight"` (`SEE_THROUGH_CODE`). Auf einer deutschen Belegung schickt Chromium `ControlLeft` und dann `AltRight` mit `key: "AltGraph"`, auf einer US-Belegung hat `AltRight` den `key` `"Alt"`. `seeThroughAfter(held, input)` entscheidet:

| Ereignis | Ergebnis |
|---|---|
| `away` (Fenster verliert den Fokus, wird unsichtbar) | aus |
| `keydown` von `AltRight` | `held \|\| !inField`: In einem Eingabeort startet sie nie (AltGr tippt dort @, €, Klammern), eine gehaltene Taste bleibt an (Tastenwiederholung) |
| `keyup` von `AltRight` | aus, auch wenn der Fokus inzwischen in einem Feld liegt |
| jedes andere Ereignis mit Modifikatoren (Zeiger, Rad) | aus, wenn sie anhielt und weder `altKey` noch `getModifierState("AltGraph")` gesetzt sind (ein verlorenes `keyup` nach Alt+Tab oder einem Systemdialog darf die Ansicht nicht durchsichtig lassen); sonst unverändert; schaltet nie ein |

`isTypingPlace(target)` ist `keysBelongToTarget(target)` aus `ui/typing-target.ts` (`input`, `textarea`, `select`, `[contenteditable='true']`, alles in `[role='dialog']`, `[role='alertdialog']` oder `[role='menu']`, ein Haken oder Radioknopf außerhalb von Dialogen nicht; ein offenes Menü besitzt seine Tasten: Esc schließt zuerst es, die Pfeile bewegen sich in ihm, und die Tastenkürzel des Fensters warten) oder ein Element mit `isContentEditable`. Der Funktionsdialog „Extrudieren“ hat `role="dialog"`, die Taste wirkt dort also nicht, solange der Fokus in ihm liegt.

`attachSeeThroughKey(apply, win = window, typing = isTypingPlace)` hört im Fangen-Durchgang (`capture`) und passiv auf `keydown`, `keyup`, `pointerdown`, `pointermove`, `pointerup` und `wheel` des Fensters, auf `blur` und auf `visibilitychange`. Es verhindert und stoppt nie ein Ereignis: Alt + Ziehen (Drehen), Alt + Umschalt + Ziehen (Verschieben), Alt + Mausrad (verdeckte Treffer) und AltGr + 8 oder 9 (`[` und `]`, Pinselgröße der Auswahlart Malen) arbeiten wie zuvor. `apply` wird nur bei einer Änderung gerufen; die zurückgegebene Funktion beendet einen laufenden Look und entfernt alle Hörer.

**Die Look-Tabelle.** `drawnLook(style, seeThrough)` liefert `SEE_THROUGH_LOOK`, solange die Taste gehalten wird, sonst den Look des Darstellungsstils:

| Feld | Wert | Wirkung |
|---|---|---|
| `faces` | `"ghost"` | Flächen mit `SEE_THROUGH_OPACITY` (`sharedOpacity.seeThrough`, 0,25, also 75 % Durchsichtigkeit). Ein Körper, der selbst durchsichtiger ist, behält seinen Wert (`seeThroughOpacity(own)` = `min(own, 0.25)`). |
| `edges` | `true` | Sichtbare Kanten durchgezogen (Stil `bodyEdge`). |
| `hiddenEdges` | `true` | Verdeckte Kanten gestrichelt (Stil `hiddenEdge`). |
| `silhouettes` | `true` | Umrisse gewölbter Flächen. |
| `linesSeeThrough` | `false` | Gilt nur für das Auswählen und wird dort nie aus diesem Look gelesen. |

**Die Fläche „ghost“.** Eine Geisterfläche wird im undurchsichtigen Durchgang zwischen den verdeckten und den sichtbaren Kanten gezeichnet, ohne Tiefentest und ohne Tiefenschreiben, mit eigener Mischung (`CustomBlending`, `SrcAlpha` und `OneMinusSrcAlpha` auf die Farbe, der Alphakanal der Zeichenfläche bleibt). Dadurch scheint jede Lage jedes Körpers durch die davor, und Raster, Achsen und Skizzen scheinen mit durch. Damit die Kanten sich trotzdem in sichtbar und verdeckt trennen, legt `syncGhostPasses` je Körper zwei Zusatzdurchgänge an (`GHOST_DEPTH_ORDER` vor den Flächen: nur Tiefe; `GHOST_RESET_ORDER` danach: gibt die Tiefe zurück). Sie teilen die Geometrie des Körpers und sind nur sichtbar, solange der Look gilt.

**Was ruht oder ausgeblendet ist.** Die Prüfung ist überall `look().faces === "shaded"`: `updateGround` (Bodenschatten und Spiegelboden), `configureRest` (Umgebungsverdeckung und Spiegelungen im Ruhebild), `updatePrepassLayer` (die Tiefen- und Normalen-Durchgänge dafür) und `analysis.setSurfacesVisible` (die Farbflächen von Zebra und Krümmungskarte; die Linien eines Krümmungskamms hängen nicht daran und bleiben). Beim Ende wird der Schatten einmal neu gemacht. Vorschaukörper eines Befehls (`b.preview`) bleiben unberührt. Das Umschalten lädt nichts hoch, es setzt nur Sichtbarkeit und Material.

**Das Auswählen liest den Look nie.** Die Auswahl in `three-viewport.ts` (Treffer unter dem Zeiger, Auswahl durch einen Strahl, Rahmen) liest `displayLook(this.displayStyle).linesSeeThrough`, also den Look des Darstellungsstils, nie `drawnLook`. Ein Klick trifft mit gedrückter Taste, was er ohne sie trifft.

**Tests.** Unit: `tests/unit/viewport/see-through.test.ts` (Look-Tabelle, Deckkraft, Zustand der Taste, Anbindung). E2E: `see-through.spec.ts`, `body-transparency.spec.ts`.

## 15.3 Drehen mit der Maus, Maustasten und vorherige Ansicht

**Eine Quelle für die Maustasten.** Wer wissen will, was ein Mausdruck in der Ansicht tut, fragt `mousePressOf(event)` (`app/src/keys/mouse-input.ts`). Das tun die 3D-Ansicht (`three-viewport.ts`), die offene Skizze (`SketchMode.tsx`, `SketchOverlay.tsx`), das Ringmenü (`use-ring-menu.tsx`) und die Zurück-Taste (`use-view-history.ts`). Niemand vergleicht selbst `event.button` mit Umschalt oder Alt.

| Datei | Inhalt |
|---|---|
| `app/src/keys/mouse-binding.ts` | rein: die Kombination (`MouseBinding`: höchstens eine gehaltene Taste und eine Maustaste), die Textform („Shift+Middle“), `classifyMousePress`, `stepKeyOf`, die Konflikte (`checkMouseBinding`) und das Tauschen (`withMouseBinding`) |
| `app/src/keys/mouse-input.ts` | `HeldKeys` (welche Tasten gerade gehalten werden), `mousePressOf`, `stepsHeldNow`, `installMouseInput` (in `main.tsx` vor dem ersten Rendern) |
| `app/src/keys/mouse-runtime.ts` | liest und schreibt die Einstellungen `mouseOrbit`, `mousePan`, `mouseRing` und meldet die gehaltenen Tasten der Tastaturbelegung |
| `app/src/screens/main/MouseRows.tsx` | die drei Zeilen im Reiter „Navigation“; die Aufnahme nutzt `recordKeys` der Tastaturseite |
| `app/src/viewport/orbit-drag.ts` | rein: ein Zug zum Drehen (`OrbitDrag`), das Geraderücken und die Namen der geraden Ansichten |
| `app/src/viewport/orbit-state.ts`, `OrbitHint.tsx` | die Mitte des Teils als Drehpunkt (`centreInSight`); das Kreuz und der Name der Ansicht |
| `app/src/viewport/view-history.ts`, `app/src/screens/main/use-view-history.ts` | die vorherigen Ansichten je Pane; Alt + Pfeil und die Zusatztasten der Maus |

**Regeln der Maustasten.**

- Weitere gehaltene Tasten stören nicht (Strg für die Schritte, AltGr für die Durchsicht). Passen zwei Kombinationen, gewinnt die mit gehaltener Taste.
- Alt + links dreht und Alt + Umschalt + links verschiebt immer zusätzlich, außer eine eigene Kombination belegt sie. Mit AltGr geht es ebenso, damit sich die Ansicht während der Durchsicht drehen lässt.
- Ein Druck mit links oder rechts ist erst ein Zug, wenn sich der Zeiger mehr als `CLICK_SLOP_PX` bewegt (`deferred`). Bis dahin bleibt er ein Klick, darum wirkt Strg + Klick weiter auf die Auswahl.
- AltGr erkennt der Code an der Lage der Taste (`AltRight`). Strg und Alt, die Windows dabei mitmeldet, zählen nicht.
- Ein Buchstabe, der in ein Feld getippt wird, gilt nicht als gehalten.
- Die Taste für die 15°-Schritte ist Strg, und Umschalt, wenn die Dreh-Kombination Strg oder AltGr enthält.
- Eine Taste, die zur Maus gehört, startet keinen Befehl: `KeymapState.mouse`, `keyOf` liefert für sie `""`, `checkKey` lehnt sie mit dem Grund `mouse` ab. Die gespeicherte Belegung bleibt unberührt.

**Drehen.** `OrbitDrag` berechnet jede Ansicht aus der Startansicht und dem ganzen Weg, darum entsteht keine Abweichung durch Aufsummieren. Während des Zugs rastet nichts. `goal()` nennt das Ziel beim Loslassen: Drehung und Neigung springen je für sich auf den nächsten geraden Wert, wenn er höchstens `RELEASE_ANGLE` (6°) entfernt ist. Ein Zug in Schritten, das freie Drehen und eine kleine Drehung aus einer geraden Ansicht heraus haben kein Ziel. In einer offenen Skizze auf einer schrägen Ebene liefert `straightDirection()` der Skizzenschicht die Blickrichtung auf die Ebene; sie ist dann die einzige gerade Ansicht, und die Schritte zählen von ihr aus. Das Setzen des Drehpunkts bewegt die Ansicht nie.

**Vorherige Ansicht.** `moveTo` merkt sich animierte Wechsel, jeder Zug und jede Folge von Mausradschritten ist ein Eintrag. Das Dokument und Rückgängig sind nicht beteiligt.

**Alte Einstellung.** `settings.orbitAtPointer` früherer Versionen wird noch gelesen: `off` gilt als `orbitPivot` = `target`, solange `orbitPivot` nicht gesetzt ist. Die erste Wahl oder das Zurücksetzen löscht sie.

**Tests.** Unit: `tests/unit/viewport/orbit-drag.test.ts`, `tests/unit/keys/mouse-binding.test.ts`, `tests/unit/prefs/navigation-settings.test.ts`. E2E: `mouse-navigation.spec.ts`, `viewport-camera.spec.ts`, `main-window-navigation.spec.ts`.

# 16 App: Letzte Aktion wiederholen

Die Leertaste startet den zuletzt gestarteten Befehl noch einmal, frisch, wie ein weiterer Klick auf seinen Knopf. Es gibt keine Liste früherer Befehle und keine Aufzeichnung von Werten; das Fenster merkt sich je Bereich genau eine Id.

| Teil | Datei | Aufgabe |
|---|---|---|
| Logik | `app/src/screens/main/repeat-last-model.ts` | `RepeatMemory`, `decideRepeat`, `sketchIsBusy`, `isRepeatKey`, `focusZoneOf`. Ohne React und ohne DOM. |
| Anbindung | `app/src/screens/main/use-repeat-last.ts` | Hook `useRepeatLast`: notiert, hört auf die Taste, liest den Zustand des Fensters, startet und meldet. |
| Verdrahtung | `MainWindow.tsx` | Besitzt `repeatMemory` (`useState(() => new RepeatMemory())`), gibt der `SketchSession` die Option `onTool`, der Werkzeugleiste `onToolStarted` und ruft `useRepeatLast`. |
| Fokus | `app/src/ui/pointer-focus.ts` | `releaseFocusOnPress`. |

## 16.1 Der Merker

`RepeatMemory` ist eine `Map` von Bereich zu Id mit `note(context, id)` und `recall(context)`. Die Bereiche (`RepeatContext`) sind `"part"` (die Werkzeuge des Reiters „Körper“) und `"sketch"` (die Werkzeuge einer offenen Skizze). Er ist nicht Teil des Dokuments und nicht persistent; es gibt einen je Hauptfenster.

Wer notiert:

- **Teil, Klick:** `toolViews` (`toolbar-registry.ts`) umhüllt `run` jedes Werkzeugs mit `repeatable === true`: erst `onToolStarted(tool.id)`, dann der Start. Das gilt für den Knopf und für den Eintrag im Menü einer Gruppe.
- **Teil, andere Wege:** Entsteht ein Schritt auf anderem Weg als über den Knopf (die Taste E), notiert `use-repeat-last.ts` die Art, die `stepCommands.creating` nennt, wenn `descriptorOf(kind)?.toolbar?.repeatable === true`. Das Ändern eines vorhandenen Schritts (Doppelklick) setzt `creating` nicht.
- **Skizze:** `SketchSession` ruft `onTool(id)` bei jeder Wahl eines Werkzeugs (Knopf, Taste, Esc, der Start durch die Wiederholungstaste selbst; das Werkzeug, mit dem die Sitzung beginnt, nicht). `MainWindow` notiert die Id, wenn `isRepeatableTool(id)`. Das Auswählen (`select`) ist nie wiederholbar und lässt den Merker, wie er war.

## 16.2 Die Entscheidung

`decideRepeat(last, busy, targets, running)` prüft in dieser Reihenfolge und liefert `{ kind: "start", target }` oder `{ kind: "idle", why }`:

| Reihenfolge | Bedingung | `why` |
|---|---|---|
| 1 | `busy` | `"busy"` |
| 2 | `last === null` | `"nothing"` |
| 3 | `last` ist nicht unter `targets` oder `target.unavailable !== null` | `"unavailable"` |
| 4 | `running === last` | `"already"` |

`targets` enthält nur die wiederholbaren Befehle des Bereichs, eine Id sonstiger Herkunft startet also nie.

- **Teil** (`repeatInPart`): `targets` aus `toolViews("body", …)` gefiltert nach `view.repeatable`; `unavailable` ist `view.state.unavailable`, sonst „Kommt in einer späteren Version“, wenn der Knopf noch kein `run` hat. `busy` ist `partBusy = commandRunning || pickingPlane || analysisPicking || analyses.menuAnchor !== null`. Start: erst die Zeile der Statusleiste, dann `view.state.run(new DOMRect())`; die Zeile kommt zuerst, damit die Meldung eines Befehls, der gleich ablehnt (keine ebene Fläche), nicht von ihr überdeckt wird.
- **Skizze** (`repeatInSketch`): `targets` aus `repeatableToolIds` (`sketch/tools.ts`: die Zeichenwerkzeuge mit `repeatable: true`, dann `constraintToolIds`), `unavailable` immer `null`. `busy` ist `sketchIsBusy(state, finishing)`, also `finishing || state.inProgress || state.dimEdit !== null || state.typed !== null`; `running` ist `state.tool`. Start: `session.setTool(id)`.

Die Zeile der Statusleiste ist `main.repeat.done` mit dem Namen des Werkzeugs (`view.label`; in der Skizze `sketch.tools.<id>`), `tone: "info"`.

## 16.3 Die Taste und der Fokus

`useRepeatLast` hört mit `window.addEventListener("keydown", …)` (Blasen-Phase), liest dann den Zustand frisch und ruft `isRepeatKey(event, facts)`:

- `event.code === "Space"` (die Taste, nicht das Zeichen), ohne `ctrlKey`, `altKey` (damit auch ohne AltGr), `metaKey` und `shiftKey`; nicht `defaultPrevented`, nicht `repeat`, nicht `isComposing`.
- `facts.zone !== "other"`: `focusZoneOf(target, document)` ist `"page"` für `null`, `document.body`, `document.documentElement` und Nicht-Elemente, `"view"` für `canvas,[data-view-area]`, sonst `"other"`. In allen anderen Elementen (Feld, Auswahlfeld, Knopf, Menüeintrag, Baumzeile, Dialog, die Bedienelemente über der Ansicht) behält die Leertaste ihre Bedeutung.
- `!facts.inert`: `#root` trägt `inert`, solange ein modaler Dialog das Fenster bedeckt.
- `!facts.menuOpen`: `menuIsOpen(document)` (`[role='menu'],[role='listbox']`).

Hat der Hook einen Befehl gestartet, ruft er `event.preventDefault()`.

**Knöpfe und Fokus.** Ein Knopf, der nach einem Mausklick den Fokus behält, nähme die nächste Leertaste für sich und drückte sich selbst noch einmal. Darum setzen die Werkzeugknöpfe `onMouseDown={releaseFocusOnPress}`: `preventDefault()` verhindert, dass der Knopf den Fokus nimmt, und was ihn hatte (eine Baumzeile, ein Feld), wird mit `blur()` entlassen, außer `document.body`. Der Klick bleibt ein Klick. Die Tastatur bleibt unberührt: Tab erreicht die Knöpfe, der Fokusring erscheint, Enter und Leertaste auf einem Knopf drücken ihn.

## 16.4 Wiederholbar angeben

Jedes Werkzeug sagt, ob es wiederholbar ist; es gibt keinen Vorgabewert, damit keines es aus Versehen wird.

| Wo | Feld | Prüfung |
|---|---|---|
| Schrittart: `StepDescriptor.toolbar` (`StepToolbar`, erweitert `ToolbarSlot`) | `repeatable: boolean` | der Typ |
| Werkzeugmodul `screens/main/toolbar/<name>.ts` (`defineToolbarTools`) | `repeatable` | `buildToolbarTools` bricht beim Laden ab: „does not say whether it is repeatable“ |
| Zeichenwerkzeug `draw/<werkzeug>.ts` (`DrawToolModule`) | `repeatable` | `buildDrawRegistry` bricht ebenso ab |
| Abhängigkeiten | `isRepeatableTool(id)` | alle `constraintToolIds` sind wiederholbar, `select` nie |

Die Regel für die Wahl: `true` für ein Werkzeug, das einen eigenen Befehl startet (eine Funktion, eine neue Skizze, ein Zeichenwerkzeug, das Maß, eine Abhängigkeit), `false` für eines, das nur ein Menü öffnet oder etwas auswählt. Heute ist `toolbar/analysis.ts` das einzige mit `false`: Der Knopf öffnet nur ein Menü, und eine verirrte Leertaste darf keinen weiteren Eintrag ins Dokument legen. Die Platzhalter in `toolbar/planned.ts` tragen `true`, weil sie wiederholbar werden, sobald es sie gibt; bis dahin sind sie grau, und die Taste startet sie nicht.

**Tests.** Unit: `tests/unit/screens/repeat-last.test.ts` (Merker, Entscheidung, Taste und Fokus, jedes Werkzeug sagt es). E2E: `repeat-last.spec.ts`, `repeat-last-contrast.spec.ts`.

# 17 Eine neue Schrittart anlegen: von Anfang bis Ende

Die Reihenfolge, in der eine Art entsteht (Beispiel: `revolve`). Jeder Punkt nennt die Dateien.

1. **Protokoll.** `protocol/parts/solid/revolve.json` mit `RevolveFeature` (`include: ["TimelineStep"]`, `type` als `const`), `unionVariants`, neuen Problemcodes (6.2). `node protocol/generate.mjs` erzeugt TypeScript, C++ und Schemas; `node protocol/generate.mjs --check` muss grün sein. Die Protokollversion steigt im Integrationsschritt, der Nachrichten ändert, nicht je Art. Neue gespeicherte Arten bringt das nächste `documentFormat` (3.14); die Art ist im Dokument eine neue Union-Variante, ältere Dokumente lesen sich unverändert.
2. **Engine.** `engine/src/features/revolve.cpp` mit einer Klasse von `FeatureKind` (`type`, `check`, `needs`, `key`, `build`) und am Ende `HC_REGISTER_FEATURE(revolve, hc::features::RevolveKind)` (7.1, 7.2). Körper verbinden, abziehen oder schneiden mit `combine` (7.5). Bezüge auf Flächen, Kanten und Ecken lösen mit `naming::NameIndex::resolve` und melden mit `naming::referenceProblem` (8.3); Namen der neuen Teile mit `carryBody` und `nameTheRest` (8.2). Nach jeder Kernoperation `BRepCheck_Analyzer` und Plausibilität (`kernel::inspectShape`, `checkResult`). Lange OCCT-Aufrufe bekommen einen Bereich von `kernel::Interrupt` und fragen danach `throwIfStopped` (Kapitel 9). Der Schlüssel enthält alles, was der Schritt auflöst, und den Schlüssel früherer Schritte, die er liest. Die Datei braucht keine Änderung einer gemeinsamen Datei.
3. **Engine-Tests.** `engine/tests/unit/revolve_test.cpp`, eingetragen in `engine/CMakeLists.txt` (Abschnitt `halfcube-engine-tests`); Fälle für den Regressionsrahmen der Benennung (`naming_regression_test.cpp`) und für Unterdrücken und Marke (`timeline_state_test.cpp`); die aufgezeichneten Antworten `tests/fixtures/engine/cases.ts` neu aufnehmen, wenn sich Antworten bestehender Fälle ändern.
4. **Dokumentebene.** Die Regeln der Art, die auch ohne Bündler laufen müssen, stehen in einer Datei `app/src/document/kinds/revolve.ts` (`defineKind`, 10.4): `refs`, `operation`, `fieldSigns`, `plainLengths`, `problems`. Sie wird von Hand in die Tabelle `KIND_RULES` in `kinds/index.ts` eingetragen; ohne Eintrag lässt der Compiler die Art nicht zu. Dokumentprüfung, Längen und Formelfelder holen sich die Regeln von dort. Der Wächtertest (10.4) muss grün bleiben.
5. **App-Ordner.** `app/src/steps/revolve/index.ts` mit `defineStepFromRules("revolve", glyph, { … })` (`app/src/steps/from-rules.ts`): Welche Körper der Schritt macht, liest und ändert und welche früheren Schritte er braucht, antworten die Regeln aus Punkt 4; die Datei liefert nur, was die Art darüber hinaus hat: `toolbar`, `defaults`, `defineCommands`, bei Bedarf ein eigenes `label`. Wer von den Regeln abweichen muss, nimmt `defineStep<RevolveFeature>({ … })` (10.1) mit allen Feldern. Das Symbol ist eine Datei unter `app/src/ui/glyphs/` (ein Satz Symbole je Datei, Namen aus der eigenen Datei) oder ein Eintrag in `glyph-data.ts`; selbst gezeichnet, isometrisch, Linien neutral, nur der geänderte Teil farbig.
6. **UI-Modul.** `app/src/steps/revolve/ui.tsx` mit `defineStepUi` (10.2): Start aus Werkzeugleiste, Auswahl und Taste, Wahl in der Ansicht, Vorschau, ein Dialog aus dem Rahmen (`FeatureDialog` mit `FieldSpec`s, 12.1), Esc mit `useEscapeToCancel`, ein Rückgängig-Schritt bei OK. Für den „Bezug verloren“-Zustand ein `lost` im Auswahlfeld und `repick` im `StepCommandUi`.
7. **Texte.** `app/src/i18n/de/revolve.ts` und `en/revolve.ts` (10.3) mit allen Worten der Art, auch den Meldungen der Probleme, die sie auslösen kann. Die Schlüssel stehen unter `steps.revolve.*`.
8. **Werkzeugleiste.** Der Eintrag `toolbar` im Beschreiber (12.2) mit `repeatable` (Pflicht: `true`, wenn die Leertaste den Befehl wiederholen darf, Kapitel 16); steht die Art noch in `screens/main/toolbar/planned.ts` (nur Werkzeuge, die es noch nicht gibt, stehen dort; heute nur Abrunden), wandert der Eintrag in den Beschreiber und wird dort gelöscht.
9. **Zeitleiste und Baum.** Nichts, wenn die Art die Felder des Beschreibers ausfüllt. Wie eine Art ohne die Stellen auskommt, die noch an Extrudieren gebunden sind, zeigt 10.5 (`<art>-start.ts`).
10. **Bearbeiten.** Löschen, Unterdrücken, Zurückrollen und Umbenennen laufen über `needs` und die Felder des Beschreibers (Kapitel 14); die Art braucht dafür keinen eigenen Code.
11. **Dokumentation.** `docs/funktionen/funktionen.json` (dann `npm run features`), die Kapitel im Benutzerhandbuch (Deutsch und Englisch) mit der Kennung für F1 und der Karte, bei einem Werkzeug dazu Karte, Clip und gegebenenfalls Hinweis (53.7), dieses Handbuch bei Änderungen am Format oder an den Regeln.
12. **Prüfung.** `npm run ci:checks` (Typen, Lint, Tests, Protokoll), die Engine-Tests und die Spezifikationen für die Art; für Flächenbezüge der Test der Benennung. Die End-to-End-Spezifikationen laufen mit `npm run test:e2e` gegen das echte Programm (Electron mit der nativen Engine). Welche Engine sie starten, bestimmt `tests/e2e/support/electron-app.ts`: die Umgebungsvariable `HALFCUBE_E2E_ENGINE_EXE`, wenn sie gesetzt ist (ein Pfad zu einer `halfcube-engine.exe`, etwa zu der Kopie `engine/_build/e2e-snapshot/bin/halfcube-engine.exe`; so läuft ein Test mit einem frischen Bau, während ein laufendes Programm den Ordner `windows-release` festhält), sonst `engine/_build/windows-release/bin/halfcube-engine.exe` und, wenn es den nicht gibt, `engine/_build/windows-release-testing/bin/halfcube-engine.exe`. Zeigt die Variable auf eine Datei, die es nicht gibt, bricht der Lauf mit einer Meldung ab. Nach einer Änderung an Engine oder Protokoll muss die Engine, die die Spezifikationen starten, neu gebaut sein; eine Engine mit anderer Protokollversion lehnt schon den Gruß `hello` ab, und eine ältere Engine derselben Version liefert die alten Antworten (zum Beispiel `face_not_found` statt `reference_lost`).

# 18 Protokoll 9: Kurvenarten der Skizze

Protokoll 9 erweitert die Skizze um Bögen, Ellipsen, Splines, Kegelschnitte, Text und Anordnungen, um die Mittellinie und um neue Abhängigkeits- und Maßarten. Dieses Kapitel beschreibt die Protokollseite. Kapitel 19 beschreibt, was die Engine damit tut, Kapitel 20 die App.

## 18.1 Das Teil `sketch-curves.json`

Die neuen Typen stehen in `protocol/parts/sketch/sketch-curves.json`, neben `parts/sketch/sketch.json`. Der Pfad sortiert vor `parts/solid/` (6.2). Die Hauptquelle `engine-protocol.json` änderte sich nur dort, wo ein Teil nichts ändern kann: die Version, die Aufzählungen und die zwei `include`.

| Typ | Felder (Kern) | Regel |
|---|---|---|
| `SketchArc` | `id`, `center`, `start`, `end` (Punkt-Ids), `construction` | Gegen den Uhrzeigersinn von `start` nach `end` um `center`. Der Radius ist \|start − center\| und nicht gespeichert; die Engine hält `end` auf demselben Kreis. `start` und `end` verschieden (ein ganzer Kreis ist ein `SketchCircle`). |
| `SketchEllipse` | `id`, `center`, `majorEnd`, `minorEnd`, `construction` | Drei Punkte der Skizze. `minorEnd` liegt eine Vierteldrehung gegen den Uhrzeigersinn von `majorEnd`; die Engine hält es auf der Senkrechten durch `center`. Hauptradius größer als Nebenradius. Gleiche Radien sind ein Kreis, den dieser Typ nicht beschreibt. |
| `SplineFitPoint` | `point`, `knot` | Der Punkt, durch den die Kurve beim Knoten `knots[knot]` läuft. |
| `SketchSpline` | `id`, `degree` (2 bis 5), `poles[]`, `knots[]`, `mults[]`, `periodic?`, `fit?[]`, `startTangent?`, `endTangent?`, `construction` | B-Spline ohne Gewichte. Offen (`periodic` fehlt): geklemmt, `mults` am Rand `degree + 1`, innen 1 bis `degree`, Summe der `mults` gleich Pole + Grad + 1. Geschlossen: Summe der `mults` ohne die letzte gleich der Polzahl, erste und letzte Vielfachheit gleich. `fit` nur beim Spline durch Punkte (Grad 3): jeder Knoten genau ein Anpassungspunkt, der erste und der letzte sind beim offenen Spline der erste und der letzte Pol (dieselben Ids). Die inneren Pole sind für den Nutzer unsichtbar. `startTangent` oder `endTangent` gleich `"free"` oder `"cut"`: Die natürliche Endbedingung (zweite Ableitung null) entfällt, bei `"free"`, weil etwas anderes die Richtung hält, bei `"cut"`, weil die Kurve hier gestutzt wurde und ihre Krümmung behält (21.6). |
| `SketchConic` | `id`, `start`, `apex`, `end`, `rho` (`Scalar`), `construction` | Rationaler quadratischer Bézier-Bogen mit den Polen `start`, `apex`, `end` und den Gewichten 1, rho / (1 − rho), 1. `0 < rho < 1`; `rho` ist nie eine Unbekannte des Lösers. |
| `TextContour` | `path` (Zahlenliste) | Eine geschlossene Umrisslinie im Textrahmen (mm, x entlang der Grundlinie vom Anker, y quer dazu nach links). Segmente: Code 0 `x y` (Start, genau einmal und zuerst), 1 `x y` (Linie), 2 `cx cy x y` (quadratisch), 3 `c1x c1y c2x c2y x y` (kubisch). |
| `SketchText` | `id`, `text`, `font` (`Geist` oder `Geist Mono`), `weight` (100 bis 900), `height` (`Quantity`, mm), `anchor`, `direction`, `advance`, `contours[]`, `construction` | Die Umrisse stehen fest im Dokument. Nur `anchor` und `direction` (Punkte der Skizze) sind Unbekannte; die Engine hält \|direction − anchor\| = `advance`. Der Text lässt sich verschieben und drehen, nicht strecken. Nie Bezug einer Abhängigkeit (seine zwei Punkte schon). |
| `SketchPatternInstance` | `index[]`, `copies[]`, `suppressed?` | Eine Stelle der Anordnung: die Kopie jeder Quelle in der Reihenfolge von `sources`. Rechteckig `[i, j]`, rund `[i]` mit `i ≥ 1`; die Quellen selbst (`[0, 0]`) sind nie eine Instanz. `suppressed: true` heißt: `copies` ist leer, nichts davon steht in der Skizze. |
| `SketchPattern` | `id`, `kind` (`rectangular` oder `circular`), `sources[]`, `count1`, `count2?`, `direction1?`, `spacing1?`, `direction2?`, `spacing2?`, `center?`, `angle?`, `instances[]` | Die Kopien sind gewöhnliche Elemente; die Engine bindet jeden ihrer Punkte linear an den Quellpunkt. `direction`, `spacing` und `angle` sind `Quantity` und dürfen Formeln sein; die Anzahlen sind ganze Zahlen. |

Zwei Feldgruppen hängen die neuen Felder an vorhandene Typen: `SketchCurveLists` an `SketchData` (`arcs`, `ellipses`, `splines`, `conics`, `texts`, `patterns`, alle optional) und `SketchLineRole` an `SketchLine` (`role: "centerline"`, immer mit `construction: true`). Der Generator schreibt eine optionale Liste nur, wenn sie etwas enthält.

Die Id-Buchstaben der neuen Arten sind `r` (Bogen), `e` (Ellipse), `n` (Spline), `o` (Kegelschnitt), `t` (Text), `m` (Anordnung) und `u` (Ellipsenbogen, Kapitel 21). Dazu kommen die bisherigen `p`, `l`, `c`, `k`, `d`, `f`.

## 18.2 Änderungen an der Hauptquelle

| Stelle | Änderung |
|---|---|
| `protocol.version` | 8 auf **9**. |
| `GeometricConstraint.kind` | zusätzlich `tangent`, `midpoint`, `concentric`, `collinear`, `symmetric`. |
| `Dimension.kind` | zusätzlich `arcLength`, `majorRadius`, `minorRadius`; `radius` und `diameter` gelten auch für Bögen, `distance` nimmt einen Bogen wie einen Kreis (sein Rand ist der ganze Kreis). |
| `SketchStep.kind` | zusätzlich `centerline`, `arc`, `polygon`, `slot`, `ellipse`, `spline`, `conic`, `point`, `text`, `mirror`, `pattern`. Ein Skizzenschritt gilt für alle Formen, die der Nutzer in einem Zug zeichnet. |
| `SketchData.shapeCounts` | Die Schlüssel sind die Formarten von `SketchStep.kind` außer `constraint` und `dimension`. |
| `maxSketchConstraints` | Zählt zusätzlich die Gleichungen der Anordnungen: je Anordnung 2 für jeden Punkt ihrer Quellen (Punkt 1, Linie 2, Kreis 1, Bogen 3, Ellipse 3, Spline seine Pole, Kegelschnitt 3, Text 2) mal die Instanzen, die nicht unterdrückt sind. |
| `maxSketchGeometry` | Zählt Punkte und Kurven (Linien, Kreise, Bögen, Ellipsen, Splines, Kegelschnitte) und je Text die Zahl der Segmente seiner Umrisse (Codes 1, 2 und 3 von `TextContour.path`). Projizierte Geometrie zählt getrennt (`maxProjectedGeometry`). |
| `maxPatternInstances`, `maxPatternCopiedValues`, `copiedValues*` | Höchstens 500 Plätze je Anordnung und höchstens 25 000 kopierte Werte je Skizze über alle Anordnungen (bis 2026-12-13: 800); die Zählregel und der Grund stehen in 19.6. |
| `maxSolverGroupSize` | Höchstens Größe 1500 je zusammenhängender Gruppe des Lösers (Grenze `solverGroup`, 45.5). |
| `StepProblemCode` (`problems`) | zusätzlich `sketch_unsupported` (19.3). |
| `Region` | Bereiche mit allgemeinen Kurven; Benennung siehe 19.5. |
| `FreedomFact`, `freedom` | Zusätzlich die Arten `majorRadius`, `minorRadius`, `arcLength` und `slide` und die Formen `arc` und `ellipse`. Für Skizzen mit Splines, Kegelschnitten oder Text leer: Diese Kurven werden nicht analysiert. |
| `entities` | Zustand auch für jede neue Kurve und jeden Text, aus allen ihren Parametern, den verborgenen eingeschlossen. |
| `sketch.solve` (Ziehen) | Zieht man einen Anpassungspunkt, hält die Engine die übrigen Anpassungspunkte desselben Splines mit derselben weichen Bindung fest. |

`sketchSolveResult` bekommt keine neuen Felder: Jede Kurve ist durch Punkte bestimmt (Bogenradius aus Anfang und Mittelpunkt, Ellipsenradien aus den Achsenenden, Pole sind Punkte, Text aus Anker und Richtung), und `points` liefert alle Punkte. Hilfsgrößen des Lösers wie der Brennpunkt einer Ellipse, Bogenwinkel und Kurvenparameter bleiben in der Engine.

Die neuen Listen gehören zu `documentFormat` 3 (3.14, seit 2026-12-11). Ein Programm, das nur Version 1 oder 2 liest, lehnt eine Datei mit ihnen als zu neu ab (`newer_format`), nicht als beschädigt.

## 18.3 Abhängigkeiten und Maße

| Art | `refs` | Bedeutung |
|---|---|---|
| `tangent` | Kurve, Kurve | Sie berühren sich. Teilen sie einen Endpunkt (dieselbe Punkt-Id oder zwei durch `coincident` verbundene Punkte), laufen sie dort mit gleicher oder entgegengesetzter Richtung weiter. Die Wahl trifft die Engine aus der aktuellen Lage, danach ist sie fest. |
| `midpoint` | Punkt, Linie oder Bogen | Der Punkt ist die Mitte der Linie oder des Bogens. |
| `concentric` | zwei aus Kreis, Bogen, Ellipse | Gleicher Mittelpunkt. |
| `collinear` | Linie, Linie | Beide auf einer Geraden. |
| `symmetric` | Punkt, Punkt, Linie oder Punkt; oder Kurve, Kurve, Linie | Spiegelbilder an der Linie oder am Punkt. Mit Kurven ist die zweite das Spiegelbild der ersten, beide von gleicher Art (eine Mittellinie zählt als Linie). Das ist die Abhängigkeit des Werkzeugs „Spiegeln“. |
| `equal` | zusätzlich Bogen und Bogen, Bogen und Kreis; Ellipse und Ellipse | Gleiche Radien, bei der Ellipse beide. |
| `pointOnCurve` | zusätzlich Punkt auf Bogen (ganzer Kreis), Ellipse, Spline oder Kegelschnitt (innerhalb des Parameterbereichs) | Würde die Lösung den Punkt über ein Ende des Splines oder Kegelschnitts hinaus schieben, lehnt die Engine sie als `sketch_conflicting` ab und nennt diese Abhängigkeit. Beim Ziehen bleibt der Punkt am Ende stehen. |
| `radius`, `diameter` | auch Bogen | Wie beim Kreis. |
| `arcLength` | Bogen | Länge entlang des Bogens. |
| `majorRadius`, `minorRadius` | Ellipse | \|majorEnd − center\| und \|minorEnd − center\|. |

Ein Text ist nie Bezug einer Abhängigkeit. Paarungen, die der Löser so nicht abbilden kann, sind **kein** Formatfehler, sondern das Problem `sketch_unsupported` der Skizze (19.3). Das gilt zum Beispiel für eine Tangente zwischen zwei Linien, zwischen Ellipse und Kreis oder Bogen und für einen Spline oder Kegelschnitt, der nicht an einem Endpunkt der anderen Kurve endet, auch wenn nur eine gelöschte Koinzidenz das herbeigeführt hat. `bad_document` mit Pfad bleibt für Aussagen ohne Inhalt, etwa eine Tangente oder Kollinearität einer Kurve mit sich selbst.

## 18.4 Prüfregeln beim Lesen und alte Dokumente

Die Engine prüft ein Dokument beim Lesen (`engine/src/model/document.cpp`, `checkSketchLimits`) und lehnt Verstöße mit `bad_document` und dem Pfad ab:

- Alle Punkt-Ids der Kurven existieren in der Skizze, Kurven-Ids sind über alle Listen eindeutig.
- Bogen: Mittelpunkt, Anfang und Ende paarweise verschieden, \|start − center\| größer als 0.
- Ellipse: drei verschiedene Punkte, Hauptradius größer als Nebenradius größer als 0.
- Spline: Grad 2 bis 5, die Vielfachheiten und Knoten wie in 18.1, Knoten endlich und streng steigend; `fit` nur mit Grad 3, `startTangent` und `endTangent` nur mit `fit`.
- Kegelschnitt: drei verschiedene Punkte, `rho` in (0, 1).
- Text: `advance` und `height` größer als 0, mindestens ein Umriss, jeder beginnt mit Code 0, jeder Code hat die richtige Zahl von Zahlen, alle endlich, jede Koordinate höchstens `maxModelExtentMm`, `anchor` ungleich `direction`.
- Anordnung: Quellen existieren und sind keine Kopien einer Anordnung; `count1` ab 1; die Pflichtfelder je `kind`; `angle` in (0°, 360°]; jede Instanz hat so viele Kopien wie Quellen, von gleicher Art und Rolle; ein Element ist Kopie in höchstens einer Instanz; unterdrückt heißt `copies` leer.
- `symmetric` mit Kurven: beide Kurven von gleicher Art, die dritte Referenz eine Linie, kein Text.
- **Zeichenregel für Ids:** Die Ids der Punkte, Kurven, Texte und Anordnungen einer Skizze enthalten keines der Zeichen `. [ ] ~ * # + , |` und beginnen nicht mit `@`. Die Engine baut aus ihnen die Namen von Bereichsstücken, Schnitten und Textumrissen (`<Kurve>[<von>~<bis>]`, `<a>*<b>#k`, `<Text>.<k>`), und ein Id mit einem dieser Zeichen machte die Namen mehrdeutig. Ein Verstoß ist `bad_document` mit Pfad (`kNameCharacters` in `engine/src/model/document.cpp`). Die Ids der App (Buchstabe plus Zähler, 18.1) halten die Regel von selbst ein.

**Alte Dokumente und Schlüssel.** Die neuen Listen und `role` fehlen in älteren Dokumenten. Generator und Engine schreiben fehlende optionale Felder nicht, darum bleiben das Skizzen-JSON, der Schrittschlüssel (`engine/src/features/sketch.cpp`) und die Netzschlüssel einer Skizze ohne die neuen Arten byte-gleich. Ein Test liest die aufgezeichneten Antworten `tests/fixtures/engine/solve-*.json` und schreibt sie wieder (`engine/tests/unit/sketch_format_test.cpp`). Das gilt nur, solange die App nie eine leere Liste schreibt. Sie entfernt eine leere Liste nach jeder Änderung (`withoutEmptyLists` in `app/src/model/sketch-normalize.ts`, 20.1).

# 19 Engine: Löser, Kopien und Bereiche mit allgemeinen Kurven

## 19.1 Dateien

| Datei | Inhalt |
|---|---|
| `engine/src/sketch/sketch.hpp`, `sketch.cpp` | Das Datenmodell der Engine: `Point`, `Line` (mit `centerline`), `Circle`, `Arc`, `Ellipse`, `Spline`, `Conic`, `Text`, `Pattern`, `Constraint` mit allen Arten. |
| `engine/src/sketch/sketch_curves.hpp`, `sketch_curves.cpp` | Die Kurven als reine Zahlen (Ellipse aus drei Punkten, Spline und Kegelschnitt als B-Spline mit Gewichten, ausgewertet nach de Boor) und die planegcs-Seite: Ellipsen, Splines, Kegelschnitte, Text und die Abhängigkeiten, die sie nehmen. |
| `engine/src/sketch/sketch_relations.hpp`, `sketch_relations.cpp` | Spiegeln und Anordnungen als Gleichungen zwischen Quelle und Kopie, einschließlich der Zeilenauswahl (19.3). |
| `engine/src/sketch/sketch_check.hpp`, `sketch_check.cpp` | Messen der Referenzmaße nach dem Lösen und Prüfen der Restfehler jeder Gleichung. |
| `engine/src/sketch/sketch_system.hpp` | Die Reihenfolge des Parameterblocks. |
| `engine/src/sketch/sketch_freedom.cpp` | Die Freiheitsanalyse für Punkte, Linien, Kreise, Bögen, Ellipsen und Ellipsenbögen; Splines, Kegelschnitte und Text nimmt sie nicht. |
| `engine/src/model/profile_curves.hpp`, `profile_curves.cpp` | Die allgemeinen Kurven der Bereiche (Schnitte, Fläche, Streckenzug), OCCT dahinter. |
| `engine/src/model/profile_face.cpp` | Baut aus einer Schleife die Kanten und die Fläche für das Extrudieren. |
| `engine/tests/unit/sketch_curves_test.cpp`, `sketch_relations_test.cpp`, `profiles_curves_test.cpp`, `sketch_format_test.cpp` | Die Tests dieses Kapitels. |

**Was die Tests prüfen.** `sketch_curves_test.cpp` prüft die Freiheitsgrade jeder Art allein, jede neue Abhängigkeit (Gleichungszahl, Lösen aus gestörter Lage, Name im Konflikt), die Referenzmaße, das Festhalten der Anpassungspunkte beim Ziehen, Ellipsen nahe am Kreis, Splines von Grad 2 bis 5 und geschlossene Splines. `sketch_relations_test.cpp` prüft Spiegeln und Anordnungen (eine gespiegelte Kette Linie, Bogen, Linie; ein gespiegeltes Langloch mit Mittellinie; sechs Kreise rund; drei mal zwei Rechtecke mit einer unterdrückten Stelle; ein Text, der mitdreht und nie gespiegelt wird; ein Zehn-mal-zehn-Raster als Messung). `profiles_curves_test.cpp` prüft die Bereiche (Ellipse, Schnitte mit `#1` und `#2`, Berührung, Spline und Kegelschnitt, die Acht, die Buchstaben H, t, o und 8, die Seitenflächen eines Buchstabens, die Stabilität der Namen).

## 19.2 Parameter und Kurven im Löser

Die Parameter von planegcs liegen zusammenhängend in einem Block in fester Reihenfolge. Das ist Pflicht (Zeiger auf die Parameter bleiben gültig, Ergebnisse hängen von der Lage im Speicher ab). Die Zahl der Parameter steht vor dem Befüllen fest (`countParameters`); eine Abweichung ist ein `std::logic_error`. Die Reihenfolge in `sketch_system.hpp`:

1. die festen Bezüge (6 Konstanten), nur wenn eine Abhängigkeit sie nennt,
2. Punkte in Listenreihenfolge (x, y), eigene vor projizierten,
3. Kreisradien,
4. Bögen: Radius, Anfangswinkel, Endwinkel,
5. Ellipsen: x und y des Brennpunkts 1 und der Nebenradius (verborgene Unbekannte),
6. Splines: ein Gewicht (Konstante 1) je Pol, die Knoten, bei einem Spline durch Punkte mit natürlichem Ende eine Konstante 0,
7. Kegelschnitte: drei Gewichte und zwei Knoten (Konstanten),
8. Texte: der Vorschub (Konstante),
9. je treibende Abhängigkeit in Listenreihenfolge: ihr Wert, der gesperrte Winkel einer Tangente an einem gemeinsamen Endpunkt, die Konstanten von „Fest“ und der verborgene Kurvenparameter bei „Punkt auf Spline oder Kegelschnitt“,
10. Anordnungen in Listenreihenfolge, mit ihren Konstanten,
11. die Ziele beim Ziehen (je zwei Konstanten), darunter die festgehaltenen Anpassungspunkte.

**Eine Skizze ohne die neuen Arten bekommt dieselben Parameter in derselben Reihenfolge wie vorher.** Ein Test in `sketch_curves_test.cpp` prüft es bitweise (`sketches without … kinds solve bit for bit as before`).

| Art | Abbildung auf planegcs | Freiheitsgrade allein |
|---|---|---|
| Bogen | `GCS::Arc` mit `addConstraintArcRules`; die Winkel starten über `atan2`, der Endwinkel liegt über dem Anfangswinkel | 5 |
| Mittellinie | wie eine Linie | 4 |
| Ellipse | `GCS::Ellipse` mit Mittelpunkt, Brennpunkt 1 und Nebenradius; `InternalAlignmentPoint2Ellipse` bindet die beiden Achsenenden (4 Gleichungen, Tag 0) | 5 |
| Spline mit Kontrollpunkten | `GCS::BSpline`, Pole sind die Punkte, Gewichte und Knoten Konstanten; Anfang und Ende sind Aliase der Endpole | 2 mal Pole |
| Spline durch Punkte | wie oben, dazu je innerem Anpassungspunkt `InternalAlignmentKnotPoint`; die natürlichen Enden als lineare Gleichung mit konstanten Faktoren (`naturalEndFactors`, zweite Ableitung am Ende null) | 2 mal Anpassungspunkte, plus 2 je freiem Ende |
| Kegelschnitt | `GCS::BSpline` Grad 2 mit den Polen `start`, `apex`, `end` | 6 |
| Text | `anchor` und `direction` als Punkte; `addConstraintP2PDistance` hält den Vorschub | 3 |

Gleichungen, die zu einer Kurve gehören (Bogenregeln, Ausrichtung der Ellipse, Knotenpunkte, natürliche Enden, Vorschub), haben **Tag 0**. `idsOfTags` übergeht Tags kleiner oder gleich 0, ein Konflikt nennt sie darum nie. Gleichungen einer Abhängigkeit tragen deren Tag. Die Gleichungen einer Anordnung tragen Tags hinter denen der Abhängigkeiten, und `idsOfTags` bildet sie auf die Id der Anordnung ab, damit ein Konflikt die Anordnung nennt.

Wie bisher gelten: Durchmesser verdoppeln wie FreeCAD, immer das sechsargumentige `addConstraintP2PAngle`, und **Referenzmaße gehen nie an planegcs**: Sie werden nach dem Lösen gemessen (`measure` in `sketch_check.cpp`).

**Ziehen.** Zieht der Nutzer einen Anpassungspunkt, bekommen die anderen Anpassungspunkte desselben Splines dieselbe weiche Ziel-Bindung an ihre Lage vor dem Ziehen wie der gezogene Punkt (Tag −1). Ohne das wandern sie mit. Die Knoten bleiben beim Ziehen unverändert.

**Ellipse nahe am Kreis.** Fällt der Unterschied der Radien beim Lösen unter 1e-6 mm, ist die Ausrichtung der Hauptachse unbestimmt. Die Engine meldet dann `sketch_unsolvable` und nennt die Ellipse in `refs`. Beim Lesen verlangt sie Hauptradius größer als Nebenradius.

## 19.3 Spiegeln und Anordnungen: die Abbildung auf den Löser

Eine Kopie ist ein gewöhnliches Element. Die Engine bindet seine Punkte an die der Quelle, nach der Rolle des Elements:

| Element | Gleichungen |
|---|---|
| Punkt, Linie, Mittellinie | alle Punkte als Paare |
| Kreis | Mittelpunkt als Paar, gleicher Radius |
| Bogen | beide Enden als Paare (beim Spiegeln `Kopie.start` mit `Quelle.end`), gleicher Radius; der Mittelpunkt nie |
| Ellipse | Mittelpunkt und `majorEnd` als Paare, gleicher Nebenradius; `minorEnd` folgt |
| Spline und Kegelschnitt | jeder Pol, bei Splines durch Punkte jeder Anpassungspunkt und bei freiem Ende der Nachbarpol, in gleicher Reihenfolge |
| Text (nur Anordnung) | der Anker als Paar, der Winkel zwischen den Grundlinien von Quelle und Kopie als Konstante (`addConstraintL2LAngle`) |

Ein Punktpaar entsteht je Gruppe (eine Spiegellinie, eine Instanz einer Anordnung) höchstens einmal, auch wenn mehrere Kurven den Punkt teilen. Paargleichungen: Spiegeln mit zwei Zeilen (die Verbindung senkrecht zur Linie, `addConstraintPerpendicular`, und die Mitte auf der Linie, `addConstraintMidpointOnLine`), rechteckige Anordnung mit `addConstraintDifference` (Versatz als Konstante), runde Anordnung als lineare Gleichung mit konstanten Drehfaktoren, deren Faktoren sich zu 1 summieren; die Konstanten stehen im Parameterblock. Ein Punkt, der sein eigenes Spiegelbild ist (er liegt auf der Linie), bekommt `addConstraintPointOnLine`.

**Warum eine Zeilenauswahl (Weg B).** Teilen Kopien Punkte, entstehen mehr Gleichungen, als es Freiheitsgrade gibt. Ein Beispiel ist ein gespiegeltes Langloch mit seiner Mittellinie: Die Mittellinie paart die beiden Mittelpunkte, die Seitenlinien paaren die Enden. planegcs unterscheidet redundant von widersprüchlich, indem es ohne die redundanten Zeilen löst. Bleibt dann eine Doppelwurzel (der Mittelpunkt eines Halbkreises aus seinen zwei Enden und dem Radius), nennt es die Beziehung widersprüchlich, obwohl sie es nicht ist. Die Engine reicht darum nicht alle Zeilen weiter. Je Beziehungsgruppe behält `planRelations` nur Zeilen, die von den Gleichungen der Kopierkurven und den schon behaltenen Zeilen linear unabhängig sind. Sie prüft das mit einem Rangtest der Gradienten an der Startlage, in der Planreihenfolge, bei einem Punktpaar die größere der beiden Zeilen zuerst. Die behaltenen Gleichungen legen jede Kopie genau einmal fest, und der Löser sieht unter ihnen nie eine Redundanz. Die Auswahl gilt gleich für jedes Lösen und jede Ziehanfrage, beim Ziehen wird nichts abgeschaltet. Eine Abhängigkeit des Nutzers, die eine Spiegelung wiederholt, bleibt redundant und wird gemeldet.

**Kopien, die nichts hält, löst der Löser nicht.** Bevor eine Skizze mit Anordnungen gelöst wird, nimmt `detachCopies` (`sketch_relations.cpp`) jeden Platz einer Anordnung heraus, dessen Kopien nichts anderes hält: Keine Abhängigkeit und kein Maß (auch kein Referenzmaß) nennt eine Kopie oder einen ihrer Punkte, keine Kopie ist fest, kein Punkt einer Kopie ist Quelle, Mittelpunkt einer runden Anordnung, Teil eines anderen Platzes oder Punkt eines Elements außerhalb der Kopien. Der Löser bekommt die Skizze ohne diese Kopien (der Platz gilt dort als unterdrückt); `placeCopies` setzt sie danach aus der gelösten Quelle mit der Bewegung der Anordnung (Verschiebung, Drehung um den gelösten Mittelpunkt oder den Ursprung) und übernimmt die Radien. Ein Platz mit einer gehaltenen Kopie bleibt mit seinen Gleichungen beim Löser wie oben; die übrigen Plätze derselben Anordnung werden trotzdem gesetzt. Das Ergebnis ist dasselbe wie mit den Gleichungen: dof und Status kommen aus der Quelle (eine Kopie hat keine eigene Freiheit), `freePoints`, `freeRadii` und `freeCurves` einer Kopie folgen ihrer Quelle (bei einer runden Anordnung auch dem freien Mittelpunkt), Zustände, Konflikte und Redundanzen nennen nur echte Abhängigkeiten. Beim Ziehen an einer Kopie zieht `sourceTarget` das Ziel mit der umgekehrten Bewegung auf den Quellpunkt; werden eine Kopie und ihre Quelle (oder zwei Kopien derselben Quelle) zugleich gezogen, bleiben diese Plätze beim Löser. Liegt eine gesetzte Kopie außerhalb der Modellgrenze, endet das Lösen wie sonst mit `failed` (`extent`). Die Reihenfolge der Parameter bleibt fest (die Restskizze behält die Reihenfolge der Listen). Folge: 300 Rechtecke einer Anordnung lösen in etwa 7 ms statt 25 s.

`planRelations` wirft eine `SketchUnsupported` (abgeleitet von `SketchError`, `sketch_solver.hpp`) bei Beziehungen, die sich nicht abbilden lassen: ein Text als Spiegelbild, Kopien, die ihrer Quelle nicht deckungsgleich sind (ein Spline mit anderen Knoten, ein Kegelschnitt mit anderem `rho`, ein Text mit anderem Vorschub), ein Punkt, den eine Verschiebung auf sich selbst abbildet, eine Kopie, die das Bild zweier verschiedener Quellen wäre, eine geschlossene Kopie eines offenen Splines. Dasselbe wirft der Löser bei einer Tangente ohne Gleichung (zwei Linien, Ellipse und Kreis, ein Spline oder Kegelschnitt ohne gemeinsamen Endpunkt, `sketch_curves.cpp`).

**`sketch_unsupported` ist ein Problem der Skizze, kein Formatfehler.** Es hängt davon ab, was die Skizze gerade enthält (eine gelöschte Koinzidenz kann es herbeiführen), und darf darum ein gültiges Dokument nicht unlesbar machen. `solve()` lässt die Ausnahme nie entweichen: Das Ergebnis hat den Status `failed` und `SolveResult::unsupported`, die Geometrie bleibt, wie sie gesendet wurde, nichts wird diagnostiziert, und die Skizze hat keine Bereiche (`markUnsupported`, `sketch_solver.cpp`). Der Skizzenschritt eines Neuaufbaus (`engine/src/features/sketch.cpp`) meldet es als Problem `sketch_unsupported` mit den `refs` der Ausnahme (die Abhängigkeit oder Anordnung zuerst, dann ihre Elemente); nur dieser Schritt scheitert, der Rest wird gebaut. Die App zeigt es als Skizzenmeldung mit dem Titel der Aktion (`HC-SKETCH-UNSUPPORTED`) und, am Schritt, als `HC-STEP-SKETCH_UNSUPPORTED` (Text `model.problem.sketch_unsupported`). Test: `engine/tests/unit/model_test.cpp` (`a tangency the solver cannot map fails its own sketch step`).

## 19.4 Was die Engine zurückgibt

- `points` enthält alle Punkte, auch Pole, Anpassungspunkte, Achsenenden und Textanker.
- `entities` nennt den Zustand jedes Punkts, jeder Linie, jedes Kreises und jeder neuen Kurve und jedes Textes. „full“ heißt: Alle Parameter der Kurve sind bestimmt, die Pole eines Splines durch Punkte mitgezählt. „over“ heißt: Eine widersprüchliche Abhängigkeit nennt sie.
- `reference` enthält die gemessenen Referenzmaße, auch der neuen Arten.
- `freedom` bleibt leer, sobald die Skizze einen Spline, einen Kegelschnitt oder einen Text hat (`analyseFreedom` kehrt vorher zurück). `dof` kommt wie bisher von planegcs. Die App liest die Tatsachen für diese drei Kurven selbst aus den Zuständen der Punkte (`screens/sketch/missing-curves.ts`: `curveFacts` liefert `splinePoints`, `splineShape`, `conicPoints`, `textPosition`, `textRotation`; die Texthöhe ist ein gespeicherter Wert und kein Unbekannter des Lösers, also nie frei). `missingEntries` (`missing-model.ts`) hängt sie hinter die Tatsachen der Engine; ein Klick wählt die Kurve samt ihren freien Punkten und holt sie ins Bild. Der Satz `sketch.missing.uncovered` steht nur noch, wenn danach andere Formen (`othersUnanalysed`) frei und unbenannt bleiben (`needsUncoveredNote`). Die Zahl im Feld zählt die Einträge, sobald es welche gibt, sonst `dof`. Für Ellipsenbögen gibt es weder in der Engine noch im Maßwerkzeug eine Bogenlänge; es bleibt bei dem Hinweis `extentEllipse`.
- **Bögen, Ellipsen und Ellipsenbögen werden analysiert.** Ihre Punkte (Mittelpunkt, Anfang, Ende, Achsenenden) sind die Parameter. Die Gleichungen, die sie zur Kurve halten (das Ende des Bogens auf seinem Kreis, die Nebenachse senkrecht zur Hauptachse, Anfang und Ende eines Ellipsenbogens auf der Ellipse), sind Zeilen der Jacobi-Matrix wie die Abhängigkeiten. Ihre freien Bewegungen werden also so gezählt wie bei planegcs. Neue `FreedomFact.kind`: `majorRadius` und `minorRadius` (Ellipsen und Ellipsenbögen), `arcLength` (die Ausdehnung eines Bogens oder Ellipsenbogens, der Winkel zwischen seinen Enden) und `slide` (der Bogen lässt sich bei gleicher Ausdehnung auf seinem Kreis oder seiner Ellipse entlangschieben; die Lage wird nicht noch einmal gesagt, wo dieselbe Bewegung schon die Ausdehnung ändert). `radius` nennt Kreise oder Bögen, nie beides in einer Tatsache. `direction` gilt auch für die Hauptachse. `shape` kennt zusätzlich `arc` und `ellipse` (auch für den Ellipsenbogen).
- **Tangenten.** Enden zwei Kurven an einem gemeinsamen Punkt tangential (`detail::tangentJoint`), nimmt die Analyse dieselbe Zeile wie der Löser in `addJointTangent`: den Sinus des Winkels zwischen den beiden Richtungen an dieser Stelle (`directionAt`: bei einer Linie ihre Richtung, bei einem Bogen senkrecht zum Radius, bei einem Ellipsenbogen die Tangente der Ellipse). Die Abstandsform hat dort eine Doppelwurzel, ihr Gradient ist null, und eine Linearisierung sähe sie nicht. Ohne gemeinsamen Endpunkt bleibt es bei der Abstandsform.
- **Nicht analysiert.** Hat eine treibende Abhängigkeit keine Gleichung für die Analyse (Krümmung, Versatz mit Bögen) oder hat eine verbundene Form mehr als 360 Parameter (`kMaxParameters`), meldet `analyseFreedom` `analysed = false`, und `freedom` bleibt leer, obwohl die Skizze Freiheitsgrade hat. Die App erkennt das an `isNotAnalysed` (`screens/sketch/missing-model.ts`: Zustand „offen“, keine Tatsachen, keine Splines, Kegelschnitte oder Texte, kein Ziehen, keine Vorschau) und zeigt statt einer leeren Liste den Satz `sketch.missing.notAnalysed` mit der Zahl der Freiheitsgrade.
- **Gemeinsame Regeln der App (`app/src/model/`).** `union-find.ts` (`UnionFind`) ist die eine Gruppierung für Punkt-Ids; `sketch-joints.ts` (`JoinedPoints`, `endPointsOf`, `curveJoint`) ist die eine Verbindungsregel und wird von `constraint-check.ts`, `offset-math.ts`, `sketch-modify/blend.ts` und weiteren benutzt; `sketch-relations.ts` (`copyGroups`) und `auto-constrain.ts` gruppieren mit derselben `UnionFind`. Test: `tests/unit/model/joint-rules-shared.test.ts`.
- **Mindestlänge beim Ziehen.** `drag-guard.ts` (`keepMinimumLength`, `MIN_DRAGGED_LENGTH_MM` = 0,01 mm) hält beim Ziehen eines einzelnen Punktes den Abstand zum anderen Ende jeder Linie über der Mindestlänge, statt die Linie auf null zu ziehen; `DragSession.send` ruft es nach `clampToExtent`. Es gibt keine Meldung, das Ende bleibt am Rand stehen. Test: `tests/unit/model/drag-guard.test.ts`.
- **Maß umschalten.** `SketchSession.setSelectedDimensionDriving` (`screens/sketch/session.ts`) ruft `SketchEditor.setDriving` in einem Schritt; die Karte `DimensionModeCard.tsx` (Auswahl in `dimension-mode.ts`) zeigt sich nur bei genau einem gewählten Maß ohne laufendes Werkzeug. Ein abgelehntes Umschalten zu treibend läuft durch `report` und `reject-model.ts` (`PendingDimension.switchToDriving`: kein Angebot „Als Referenzmaß anlegen“). Tests: `tests/unit/sketch/dimension-mode.test.ts`, `tests/unit/model/dimension-driving.test.ts`.
- **Geschlossene Splines.** Die Zeichenwerkzeuge (`screens/sketch/spline-points-tool.ts`) schließen mit einem Klick auf den ersten Punkt ab drei Punkten (`addShape("spline", { …, closed: true })`). Nachträglich schließt und öffnet `sketch-modify/spline-close.ts` (Befehl `sketch.splineClose.modify`, Karte `SplineCloseCard.tsx`), immer für die ganze Gruppe aus Quelle, Spiegelbildern und Kopien (`copyGroups`), weil die Engine deckungsgleiche Knoten verlangt. Die Mathematik steht in `model/spline-math.ts`: `interpolateClosed` löst das zyklische Gleichungssystem des kubischen Splines (m Punkte, m + 1 einfache Knoten, m Pole), `unrollClosed` rollt einen geschlossenen Spline in die Polordnung von OCCT ab und ist die eine Stelle dafür. Der letzte Eintrag von `fit` nennt den ersten Punkt noch einmal; `fitPointsOf` in `sketch-shapes/spline.ts` gibt jeden Punkt nur einmal. Nur Splines der Zeichenwerkzeuge (`isRegularFit`, `isRegularControl`) lassen sich schließen oder öffnen, sonst `splineCloseShape`. Tests: `tests/unit/model/spline-math-closed.test.ts`, `sketch-closed-spline.test.ts` und dieselben Fälle gegen die Engine in `sketch-closed-spline-engine.test.ts`, E2E `sketch-closed-spline.spec.ts`.
- **Maß ziehen und einrasten.** Das Auswählen (`SelectTool`, `screens/sketch/select-tool.ts`) zieht ein Maß, wenn der Druck auf einem Treffer `kind: "dimension"` liegt (Zahl oder Maßlinie). Die HTML-Zahl in `SketchOverlay.tsx` leitet Druck, Bewegung und Loslassen mit `numberPointer` an die Sitzung weiter und gibt den Treffer selbst mit (`SketchSession.pointerDown(…, on)`); ihr Klick und Doppelklick bleiben. Nach `DRAG_START_PX` zeigt `SketchEditor.previewLabel(id, punkt)` die Zahl am Zeiger (nur die Ansicht: keine Anfrage an die Engine, kein Dokumentschritt; der Griffpunkt bleibt erhalten). Beim Loslassen setzt genau ein `moveLabel` den Ort. Das ist **ein** Schritt für Rückgängig, ohne Lösen und ohne den Wert zu berühren. `Esc` und Rechtsklick (`cancelOpen`) rufen das `reset()` des Werkzeugs, das `cancelPreview()` aufruft; ein abgelehntes `moveLabel` und die Rückkehr zum Ausgangsort tun dasselbe. `Tool.inProgress()` gilt während des Ziehens, die Hinweiszeile sagt `dragLabel`. Das Einrasten ist reine Mathematik in `screens/sketch/dimension-snap.ts`: `directionOf` und `linearDimensions` (nur `distance`, `distanceX` und `distanceY` haben eine Richtung, andere Arten ziehen frei) und `snapLabel(richtung, nachbarn, punkt, pxPerMm)`, das den Ort, `across` (`row`, `spacing`), `along` und die Hilfslinien liefert. Nachbarn zählen nur, wenn sie parallel laufen (Sinus höchstens 1e-4). Quer zur Maßlinie rastet die Zahl auf die Reihe eines Nachbarn, auf die Fortsetzung des Abstands der zwei äußersten Reihen (auf beiden Seiten) und auf die Mitte zwischen zwei Reihen; längs der Linie auf die Zahl eines Nachbarn in einer anderen Reihe. Die Reichweite ist `DIMENSION_SNAP_PX` = 8 Bildpunkte, nie aus dem Zoom berechnet; eine Reihe schlägt einen gleich nahen Abstand. Nichts ordnet, sortiert oder platziert Maße von selbst: Das Einrasten wirkt nur unter dem ziehenden Zeiger. Strg (`Pointer.ctrl`, `SketchSession.setCtrl` aus Tastendruck und Loslassen in `SketchMode.tsx`) schaltet es ab; Alt gehört der Ansicht. Die Hilfslinien liefert `SelectTool.preview()` als `SketchPreview.dimensionGuides`; die Ebene `previewDimensionGuides` in `three-sketch-layer.ts` zeichnet sie mit dem Stil `sketch.dimensionGuide` (Farbe `dimText`, Strich-Punkt, Breite wie die Hilfslinien). Tests: `tests/unit/sketch/dimension-snap.test.ts`, `tests/unit/sketch/dimension-drag.test.ts`, `tests/unit/model/dimension-drag.test.ts`, `tests/e2e/specs/sketch-dimension-drag.spec.ts`.
- **Abstand der Zahl zur Geometrie in Bildpunkten.** Die gespeicherte Lage einer Maßzahl bleibt in Modelleinheiten (mm, relativ zur Geometrie, `document/dimension-label.ts`); gezeichnet wird sie an `displayedLabel(maß, geometrie, mmProPixel)` (`viewport/sketch/label-clearance.ts`): Die Zahl hält von der gemessenen Geometrie einen Mindestabstand in **Bildpunkten**, damit sie beim Herauszoomen nicht auf ihrer Geometrie und den Nachbarzahlen liegt. Der Abstand ist die halbe Ausdehnung des waagerechten Textkastens in Richtung der Zahl (`LABEL_HALF_WIDTH_PX` = 30, `LABEL_HALF_HEIGHT_PX` = 12 aus `pick.ts`) plus `LABEL_GAP_PX` = 6, also 18 Bildpunkte über oder unter einer waagerechten Linie und 36 neben einer senkrechten (`labelClearancePx`). Je Art: Länge einer Linie oder zweier Punkte quer zur Maßlinie, auf der Seite, auf die die Zahl gelegt wurde (genau auf der Linie: die positive Seite); Länge zwischen Linie, Kreis und Punkt längs der Maßlinie von Linie oder Kreis am Ende weg; waagerechte und senkrechte Länge von beiden Punkten weg; Winkel mindestens `ANGLE_MIN_RADIUS_PX` = 24 (oder der Kastenabstand) vom Scheitel, damit die Zahl auf dem gezeichneten Bogen liegt; Durchmesser und Radius außerhalb des Randes, Bogenlänge und Halbachsen einer Ellipse außerhalb des Endes; die Zahl innerhalb eines Randes und die Ringzahl eines Versatzes bleiben. Weiter weg liegende Zahlen werden nie herangezogen; hineingezoomt (gespeicherter Abstand größer als das Minimum) ändert sich nichts, und die gespeicherte Lage ändert sich auf keiner Stufe. `dimensionGraphic` zeichnet Zahl, Maßlinie und Hilfslinien an dieser Lage (`DimensionGraphic.label`), die Ebene baut die Grafik bei jeder Zoomänderung neu. Das Ziehen (`select-tool.ts`) beginnt an der gezeichneten Lage (kein Sprung), speichert die gezeichnete Lage statt einer näher an der Geometrie liegenden, und `linearDimensions(…, mmProPixel)` nimmt für die Nachbarn die gezeichneten Reihen, damit die feste Reichweite des Einrastens (8 Bildpunkte) zu dem passt, was zu sehen ist; liegt eine Reihe innerhalb des Abstands der eigenen Geometrie, rastet die Zahl nicht dort ein. Eine Zahl kann so nicht auf ihre Geometrie gelegt werden. Zwei Zahlen verschiedener Maße halten untereinander keinen Abstand; bei einem Rechteck, das kleiner als etwa 50 Bildpunkte ist, können sie sich an der Ecke berühren. Tests: `tests/unit/viewport/sketch-label-clearance.test.ts`, `tests/e2e/specs/sketch-dimension-zoom.spec.ts`.

## 19.5 Bereiche mit allgemeinen Kurven

`findRegions` in `engine/src/model/profiles.cpp` behält die Benennung für Linien, Kreise und Bögen und den analytischen Pfad. **Eine Skizze nur aus Linien, Kreisen und Bögen gibt exakt dieselben Bereiche und Schlüssel wie vor Protokoll 9.** Neu sind Ellipsen, B-Splines (Splines und Kegelschnitte) und die Umrisse von Text, die allgemeinen Kurven (`GeneralCurve`, `LoopEllipse`, `LoopBSpline`). Sie gelten wie alle Kurven, wenn sie nicht `construction` sind.

**Schnitte.** Nur Paare mit mindestens einer allgemeinen Kurve schneidet OCCT: `Geom2dAPI_InterCurveCurve` für Kreuzungen (auch eine Kurve mit sich selbst) und `Geom2dAPI_ExtremaCurveCurve` für Berührungen. Treffer, die näher beieinanderliegen als eine Toleranz, sind einer. Vorfilter sind die Hüllrechtecke (`profile_curves.cpp`, `intersect` und `selfIntersect`).

**Parameter und Namen.**

- Linie 0 am ersten, 1 am zweiten Punkt; Kreis der Winkel ab +u; Bogen der Winkel ab seinem Anfang; Ellipse `t` ab `majorEnd` gegen den Uhrzeigersinn; B-Spline seine Knoten, ein geschlossener ab Knoten 0.
- Ein Schnittpunkt ohne eigenen Punkt heißt `<a>*<b>` (kleinere Id zuerst). Schneiden sich zwei Kurven mehrfach, kommt `#1`, `#2` … nach dieser Regel (`generalPair`, `selfCrossings` in `engine/src/model/profiles.cpp`):
  - **Entlang einer offenen Kurve:** Hat eine der beiden Kurven zwei Enden (Linie ab `p1`, Bogen gegen den Uhrzeigersinn, offener Spline oder Kegelschnitt ab dem Anfang), zählt `#k` in deren Richtung; haben beide Enden, gilt die mit der kleineren Id. Entlang einer solchen Kurve tauschen zwei Kreuzungen ihre Reihenfolge nur dort, wo sie zusammenfallen und verschwinden.
  - **Zwei geschlossene Kurven mit genau 2 Schnitten:** wie zwei Kreise. `#1` liegt links der Linie vom Bezugspunkt der Kurve mit der kleineren Id zum Bezugspunkt der anderen (geometrische Regel). Der Bezugspunkt (`referenceOf`) ist der Mittelpunkt eines Kreises oder einer Ellipse, der Mittelwert der Pole eines geschlossenen Splines oder der Mittelpunkt des Rahmens eines Textumrisses (im Rahmen des Textes gerechnet, er wandert und dreht sich also mit dem Text). So folgt jede Nummer ihrer Kurve beim Verschieben und Drehen und ändert sich bei einem Maß nur wenig.
  - **Zwei geschlossene Kurven mit 3 oder mehr Schnitten** und **ein geschlossener Spline, der sich 3-mal oder öfter kreuzt:** nach dem Parameter der Kurve mit der kleineren Id (Ellipse ab `majorEnd` gegen den Uhrzeigersinn, geschlossener Spline ab Knoten 0). Das ist die eine Grenze der Regel: Wandert bei einer Maßänderung eine Kreuzung über diesen Anfang, werden die Schnitte neu nummeriert, und die Schlüssel der Bereiche dort ändern sich. Eine Extrusion eines solchen Bereichs scheitert dann mit `profile_not_found`, der Bereich muss neu gewählt werden. Der Text steht so im Protokoll (`Region`).

  Eine Kurve, die sich selbst kreuzt, heißt `<a>*<a>`, bei mehreren Kreuzungen mit `#k` in ihrer Parameterrichtung (offener Spline ab dem Anfang, Textumriss ab seinem ersten Punkt, der sich nur mit dem Text bewegt und dreht). Ein geschlossener Spline, der sich genau zweimal kreuzt, nennt `#1` die Kreuzung, von der aus die andere, vom Mittelwert seiner Pole gesehen, gegen den Uhrzeigersinn liegt; diese Drehung hängt nicht vom Knoten 0 ab.
- Stücke heißen `<Kurve>[<von>~<bis>]` in Parameterrichtung (Ellipsen gegen den Uhrzeigersinn). Eine Kurve, die sich kreuzt, kann mehrere Stücke zwischen denselben Ecken haben (die zwei Schleifen einer Acht). Das zweite und jedes weitere in Parameterfolge bekommt `+2`, `+3` … angehängt.
- Die Umrisse eines Textes sind die Kurven `<Text-Id>.<k>` (`k` der Index des Umrisses in `contours`). `elementIdOfCurve` (`app/src/document/element-kind.ts`) und `elementOf` in `profiles.cpp` nehmen den Teil vor dem Punkt, um den Zustand des Textes für den Umriss zu finden.
- Ordnung an Ecken: nach dem Tangentenwinkel, bei gleicher Tangente nach der vorzeichenbehafteten Krümmung, wie bei Bögen. Die Ableitungen kommen aus `Geom2d_Curve::D2`.

**Text nach der Nichtnull-Regel.** Die Umrisse einer Schrift überlappen sich bei vielen Zeichen (Geist und Geist Mono, gemessen an den mitgelieferten Dateien). Eine Kante zwischen zwei Flächen der Anordnung entfällt, wenn beide Seiten nach der Windungszahl der Umrisse desselben Textes innen liegen und die Kante zu diesem Text gehört. So wird ein Buchstabe ein Bereich, Gegenräume wie im „o“ bleiben Löcher und eigene Bereiche, und eine Kurve, die durch den Buchstaben läuft, teilt ihn weiter. Ein Umriss ist als periodischer kubischer B-Spline mit den Knoten 0, 1 … n (je Vielfachheit 3) ausgedrückt: ein Bézier-Stück je Knotenspanne. Umrisse mit weniger als zwei Stücken oder ohne Fläche entfallen (`textOutlines`).

**Die App speichert vereinigte Umrisse.** Die Schriften bauen viele Buchstaben aus Umrissen, die sich überlappen oder selbst kreuzen (das Dreieck im „L“, der Querbalken im „t“). `app/src/fonts/union.ts` (rein, auf Zahlen im Format von `TextContour.path`) schneidet jedes Segment an allen Treffern mit anderen, behält ein Stück, wenn die gefüllte Fläche nach der Nichtnull-Regel auf genau einer Seite liegt, und kettet die Stücke zu geschlossenen Umrissen. Die Stücke bleiben exakte Teile der Ursprungssegmente (Linie bleibt Linie, Bézier-Segment behält seinen Grad). Gespeichert sind also die Umrisse der gefüllten Fläche, ohne innere Linien: Ein „t“ ist ein Umriss, ein „B“ hat drei (außen und zwei Löcher). Lässt sich die Rechnung nicht schließen, gehen die Umrisse unverändert weiter. Die Engine verlässt sich nicht darauf: Rohe, sich selbst kreuzende Umrisse (etwa aus einer älteren Datei) schneidet sie Stück gegen Stück (`selfIntersectPieces`, `profile_curves.cpp`; aufgerufen in `selfCrossings`, `profiles.cpp`) und führt dann die Nichtnull-Regel wie oben aus.

**Fläche und Streckenzug.** Die Fläche eines Stücks liefert `chordArea` (Gauß-Legendre über jede Knotenspanne), den Streckenzug für `Region.loops` und `fill` `polyline` mit derselben Sehnenabweichung wie die Kreise (`GCPnts_TangentialDeflection`).

**Extrudieren.** `profile_face.cpp` baut aus den Daten einer Schleife Kanten: `Geom2d_Ellipse` und `Geom2d_BSplineCurve` auf die Skizzenebene übertragen, je glattem Abschnitt eine Kante. Die Seitenflächen nach dem Extrudieren tragen den Namen der Kurve mit `/k` je Abschnitt (`<Kurve>/<k>`, die Ecke zwischen Abschnitt `k` und `k+1` `<Kurve>/<k>~<k+1>`). Danach gilt wie immer `BRepCheck_Analyzer` plus die Plausibilitätsprüfung von Fläche und Volumen.

## 19.6 Grenzen der Anordnungen

Drei Grenzen betreffen Anordnungen. Die Engine prüft sie, **bevor** der Löser läuft, in `model.sync` (`document.cpp`: `checkPatternValues`, `checkSolverGroups`) und in `sketch.solve` (`sketch_solver.cpp`), und antwortet mit `limit_exceeded`.

| `limit.what` | Konstante | Wert | Was sie zählt |
|---|---|---|---|
| `patternInstances` | `maxPatternInstances` | 500 | Die Plätze **einer** Anordnung: `count1` × `count2` rechteckig, `count1` rund, der Platz der Quellen und unterdrückte Plätze eingeschlossen. Dieselbe Grenze halten die Werkzeuge der App. |
| `patternValues` | `maxPatternCopiedValues` | 25 000 | Die Werte, die **alle** Anordnungen einer Skizze zusammen kopieren. |
| `solverGroup` | `maxSolverGroupSize` | 1500 | Die Größe der größten zusammenhängenden Gruppe, die der Löser bekommt; Plätze, deren Kopien nach dem Lösen gesetzt werden (19.3), zählen nicht (45.5). |

**Zählregel für `patternValues`.** Je Anordnung zählen die Werte, die ein Platz kopiert, mal die Plätze, die nicht unterdrückt sind. Der Platz der Quellen kopiert nichts (`copiedValuesPerPlace`, `copiedValues`, `patternValuesOverrun` in `sketch_relations.cpp`; die App rechnet dasselbe in `app/src/model/pattern-values.ts`). Die Werte je Platz kommen aus den Protokollkonstanten:

| Konstante | Wert | Gezählt |
|---|---|---|
| `copiedValuesPoint` | 2 | je Punkt, den die Quellen benutzen, einmal, wie viele Quellen ihn auch nutzen (Enden einer Linie, Mittelpunkt eines Kreises, Mittelpunkt, Anfang und Ende eines Bogens, Mittelpunkt und Achsenenden einer Ellipse, jeder Pol und Anpassungspunkt eines Splines, Anfang, Spitze und Ende eines Kegelschnitts, Anker und Richtungspunkt eines Textes) |
| `copiedValuesLine` | 0 | zusätzlich zu den Punkten |
| `copiedValuesCircle` | 1 | der Radius |
| `copiedValuesArc` | 3 | Radius, Anfangs- und Endwinkel |
| `copiedValuesEllipse` | 3 | der Brennpunkt (zwei Werte) und der Nebenradius |
| `copiedValuesSpline`, `copiedValuesConic`, `copiedValuesText` | 0 | nichts zusätzlich |

Die Zahl der Plätze, die neben den vorhandenen Anordnungen noch passt, ist `1 + ⌊Rest / Werte je Platz⌋`, höchstens 500. In einer sonst leeren Skizze bindet bei jeder Quelle die Grenze von 500 Plätzen zuerst (ein Rechteck aus vier Linien kopiert 8 Werte je Platz, 499 Kopien sind 3992 Werte).

**Warum 25 000 und nicht mehr 800.** Bis 2026-12-13 war jede Kopie eine Unbekannte des Lösers, und planegcs löste alle Kopien einer Skizze als ein zusammenhängendes System mit dichten Matrizen: 100 Plätze eines Rechtecks (792 Werte) brauchten etwa 0,9 s, 300 Plätze 25 s. Darum galten 800 kopierte Werte je Skizze. Seit dem Setzen der Kopien nach dem Lösen (19.3) kosten Kopien, die nichts hält, den Löser nichts; Kopien, die eine Abhängigkeit hält, begrenzt die Gruppengrenze `solverGroup` mit dem, was sie wirklich kosten. `maxPatternCopiedValues` bleibt als Schutz gegen Skizzen, deren Kurven sich Punkte teilen (viele Bögen auf einem Mittelpunkt kopieren mehr Werte als Elemente); bei gewöhnlichen Quellen binden `maxPatternInstances` und `maxSketchConstraints` (die Gleichungen der Anordnungen zählen dort mit) zuerst. Die App rechnet mit derselben Konstante weiter (`patternRoom`), ohne Änderung ihres Codes.

**In der App.** `patternRoom(sketch, sources)` rechnet für die gewählte Quelle aus, wie viele Plätze neben den vorhandenen Anordnungen noch passen (`maxPlaces = min(1 + ⌊Rest / Werte je Platz⌋, 500)`, 1, wenn nicht einmal eine Kopie passt). Die Anzahlfelder der beiden Anordnungswerkzeuge (`draw/patternRect.ts`, `draw/patternCirc.ts`) melden bei zu vielen Plätzen schon beim Tippen den Fehler `valuesTooMany` mit `sketch.count.valuesMax`; die Form (`sketch-shapes/pattern.ts`) lehnt mit dem `InvalidCode` `patternValues` ab, mit denselben Zahlen, die die Engine nennen würde. Bleibt gar kein Platz für eine Kopie (`maxPlaces` unter 2), heißt der Fehler im Feld `sketch.count.valuesNone` und die Ablehnung `InvalidCode` `patternNoRoom`. Die Meldung zu `limit_exceeded` beim Öffnen einer Datei ist `HC-FILE-006` mit dem Namen der Grenze; `problemText` (`files/problem.ts`) hängt bei `patternValues` den Satz mit den möglichen Plätzen an (`files.limit.patternValuesPlaces`, bei weniger als 2 Plätzen `files.limit.patternValuesNone`), aus `pattern`, `perPlace` und `maxPlaces` des `LimitDetail`. Tests: `tests/unit/model/pattern-values.test.ts`, `tests/unit/model/sketch-pattern-values-engine.test.ts` (gegen die echte Engine), `engine/tests/unit/sketch_relations_test.cpp`.


# 20 App: Formen, Werkzeuge, Kopien und Text

## 20.1 Die Nähte der Skizzenformen

Eine Form ist ein `ShapeModule` in `app/src/model/sketch-shapes/<form>.ts` (11.1). Für die Kurvenarten wuchsen die Nähte so, dass eine neue Form nur neue Dateien anlegt:

- **`ShapeDraft`** (`model/sketch-shape.ts`) bietet jetzt `arc`, `ellipse`, `spline`, `conic`, `text` und `pattern`, dazu `line(…, { role: "centerline" })` und `constraint(kind, refs)` mit bis zu drei Bezügen (`symmetric`). Neue Ids kommen aus `id(kind)` mit den Buchstaben aus 18.1 (`IdKind` in `document/types.ts`, `element-kind.ts`).
- **`ShapeModule.command`** (`defineShapeCommand`) beschreibt die Form als Befehl. `defineShapeCommands` (`commands/builtin-sketch.ts`) macht daraus `sketch.<Formwort>.add`, wobei ein Bindestrich der Form-Id ein Großbuchstabe wird (`line-midpoint` wird `sketch.lineMidpoint.add`). Der Titel ist `commands.sketch.<Formwort>.add` im Katalog. Linie, Rechteck und Kreis haben eigene Befehle und keine Beschreibung.
- **`ShapeModule.removal`** gibt eine `RemovalHook` je Elementart (`line`, `circle`, `arc`, `ellipse`, `spline`, `conic`, `text`, `pattern`) an. Zwei Module, die dieselbe Art setzen, brechen beim Laden ab (`collectRemovalHooks`). Eine Art ohne Hook folgt `defaultFate` (`model/sketch-removal.ts`): Eine Kurve fällt mit jedem ihrer Punkte, die Punkte, die nur sie benutzte, fallen mit, Abhängigkeiten und Maße fallen mit jedem Element, das sie nennen.
- **`RemovalHook.fate(element, removed, points)`** antwortet `"keep"`, `"remove"` oder `{ replace, remove? }` (das Element geändert, dazu Ids, die mitgehen). `RemovalHook.together(sketch, removed)` nennt vor dem ersten Durchgang Ids, die mit den genannten gehen müssen, weil gleich gebaute Elemente gleich fallen müssen. Der Spline-Hook (`spline.ts`) benutzt das: Eine Spiegelung oder Anordnung eines Splines verliert denselben Punkt an derselben Stelle in allen Kopien, sonst fände die Engine Kopie und Quelle verschieden gebaut. Der Anordnungs-Hook (`pattern.ts`) macht aus dem Löschen einer Kopie das Unterdrücken ihrer ganzen Instanz (`suppressed`, die übrigen Kopien der Instanz gehen mit) und lässt die Anordnung erst mit einer Quelle oder dem Mittelpunkt fallen; die Kopien der übrigen Instanzen bleiben gewöhnliche Elemente.
- **Kopien nach einer Formel (`layPatternCopies`).** Folgt der Abstand, die Richtung oder der Winkel einer Anordnung einer Formel, ändert ein Parameter die Zahlen der Anordnung, ohne dass die Punkte des Dokuments sich bewegen. Der Löser startet aber bei den gesendeten Punkten und fände Quellen und Kopien gleich falsch. `layPatternCopies` (`model/sketch-relations.ts`) legt darum jede Kopie vor dem Senden auf das Bild ihrer Quelle nach den aktuellen Zahlen (Kopien innerhalb `SAME_PLACE_MM` bleiben, ein gelöstes Dokument, ein Zug und eine frische Anordnung kommen als dasselbe Objekt zurück; unterdrückte Plätze und eine Anordnung, der eine Zahl fehlt, bleiben). `forEngine` (`model/engine-input.ts`) ruft es für `model.sync` (jede Skizze der Zeitleiste) und `sketch.solve` auf, vor `withoutFormulas`. Beim Öffnen einer Skizze (`SketchEditorImpl.open`, `sketch-editor.ts`) zeigt die App danach das gelöste Ergebnis (`applySolved`), nicht die Punkte, wie das Dokument sie hält. Dieser gelöste Stand steht im Feld `shown`, solange das Dokument noch die älteren Punkte hält (nach einer Parameteränderung; sonst `null`). `workBasis()` liefert `shown ?? basis`: Jede Bearbeitung, jedes Ziehen und jede Messung beginnt auf dem, was der Nutzer sieht. Das Öffnen allein ändert das Dokument nicht und kostet keinen Rückgängig-Schritt; erst die erste Änderung schreibt die gelöste Skizze ins Dokument. Test: `tests/unit/model/sketch-pattern-formulas.test.ts`.
- **`ShapeModule.normalize`** nimmt `Normalizer`s auf (`model/sketch-normalize.ts`): Regeln, die jede Skizze nach jeder Änderung in ihre Normalform bringen und das gleiche Objekt zurückgeben, wenn nichts zu tun ist. Eingebaut sind `emptyLists` (leere optionale Listen nie schreiben, 18.4) und `forms`. Der Spline setzt `startTangent` und `endTangent` auf `"free"`, wenn eine Tangente das Ende hält, und nimmt sie zurück, wenn nicht; die Marke `"cut"` eines gestutzten Endes lässt er stehen (24.4).
- **`Invalid`** (`model/sketch-shape.ts`) ist die Ablehnung einer Eingabe. Ihre Meldung ist englisch (Befehle und Protokolle lesen sie). Hat sie einen **`code`** (`InvalidCode`), formuliert die Oberfläche sie selbst: `reject-model.ts` nimmt `sketch.reject.invalidCode.<code>` statt der Meldung. `INVALID_CODES` (`model/sketch-shape.ts`) ist die Liste aller Codes mit den Namen der Zahlen, die ihr Text nennt (nur ganze Zahlen: Eine Länge bräuchte die Einheit des Dokuments und das Dezimalzeichen der Sprache, darum nennen Sätze zu Längen keine Zahl). `InvalidCode` und `InvalidParams` sind daraus abgeleitet, und `new Invalid(Meldung, code, Zahlen)` ist so getippt, dass ein Code ohne seine Zahlen nicht übersetzt. Die Texte stehen in `i18n/de/sketch/invalid.ts` und `i18n/en/sketch/invalid.ts` (`reject.invalidCode.<code>`); die englische Datei ist gegen die deutsche getippt, ein fehlender Text bricht die Typprüfung. Ein Satz sagt, was an der Eingabe falsch ist und was zu tun ist; **was der Nutzer machte, steht im Titel** (`sketch.reject.<Werkzeug>Title`, zum Beispiel „Ellipse nicht übernommen“, „Spiegeln nicht möglich“; `reject-model.ts`). Ein Maß und eine Formel behalten den allgemeinen Titel („Diese Änderung ist nicht möglich“). Jede Ablehnung ohne Code erscheint mit ihrer englischen Meldung hinter „Diese Änderung ist nicht möglich“ (`HC-SKETCH-INVALID`); das ist nur dort erlaubt, wo nur ein Befehl oder ein Skript hinkommt (Prüfungen von Einheiten, Vorzeichen und Ids, die Werkzeuge und Felder vorher erledigen). Der Quelltexttest `tests/unit/model/invalid-codes.test.ts` liest `app/src` und bricht, wenn ein neues `new Invalid(…)` oder ein von Hand gebautes Ablehnungsergebnis (`reason: "invalid"`) ohne Code dasteht und nicht in `COMMAND_ONLY` mit Grund steht; ein Eintrag dort, den es nicht mehr gibt, bricht ihn ebenfalls. Er prüft außerdem, dass jeder Code einen deutschen und einen englischen Text hat (mit genau den Zahlen, die der Code nennt) und dass der Dialog (`rejectText`) den Satz unter dem Titel dessen zeigt, was der Nutzer machte.

## 20.2 Die Zeichenwerkzeuge

Ein Werkzeug ist ein `DrawToolModule` in `app/src/screens/sketch/draw/` (11.2). Neu:

- **`toolbar.family`** ordnet ein Werkzeug einer Familie zu (`line`, `rectangle`, `circle`, `arc`, `polygon`, `slot`, `curve` für Ellipse, Splines und Kegelschnitt, `mark` für Punkt und Text, `relation` für Spiegeln und die Anordnungen). `menuSections` (`screens/main/toolbar-registry.ts`) bildet daraus die Abschnitte des Gruppenmenüs, einen je Familie, mit einer Linie dazwischen; die Reihenfolge ist `order`, dann Id. Eine Familie, deren `order`-Nummern nicht zusammenhängen, teilte sich in zwei Abschnitte. Wie die Abschnitte auf Spalten verteilt werden, steht in 12.2. Eine Gruppe zeigt höchstens vier Knöpfe (`toolbar.button`): In „Erstellen“ sind es Linie, Rechteck und Kreis, alle anderen stehen im Menü.
- **`MultiPointTool`** (`screens/sketch/multi-point-tool.ts`) ist die Grundlage der Werkzeuge mit fester Klickzahl (`clicks`): Die Klicks bleiben als `Anchor` (Punkt der Skizze, Ursprung, Fangpunkt, Kurve oder frei). Beim letzten Klick ruft es `commit()`. Drücken, Ziehen und Loslassen setzt die ersten zwei Punkte. `commitTyped()` gilt, wenn nur der letzte Punkt fehlt. `SegmentTool` (Mittellinie, Linie von der Mitte), `TangentCircleTool`, `StraightSlotTool` und `ArcSlotTool` und die Polygonwerkzeuge bauen darauf.
- **`SplinePointsTool`** ist die Ausnahme: Ein Spline hat keine feste Klickzahl. Ein Doppelklick (`DOUBLE_CLICK_MS`, `DRAG_DRAW_PX`) oder **`Tool.finish()`** beendet ihn. `finish` ist optional im Vertrag `Tool` (`tool.ts`); die Sitzung (`finishTool` in `session.ts`) ruft es bei Enter, wenn kein Feld offen ist und das Werkzeug begonnen hat, und veröffentlicht danach den Zustand. Bis dahin steht nichts in der Skizze.
- **`RelationTool`** (`relation-tool.ts`) ist die Grundlage von Spiegeln und Anordnungen: Die Quellen sind die Auswahl beim Start (`copyableSources`) oder werden angeklickt, ein Klick ins Leere beendet die Wahl. `applyAndLeave` führt die Änderung aus, wenn kein Befehl eine Rückgängig-Gruppe offen hält, und schaltet danach auf Auswählen.
- **`TextTool`** (`draw/text.ts`) hält den Zustand des Dialogs; `TextDialog.tsx` ist nur die Ansicht darauf (`FeatureDialog`), und `text-form.ts` prüft rein: aus Text, Schrift, Stärke und Höhe wird `TextVerdict` (die Umrisse oder genau ein Problem).
- Der Test `tests/unit/sketch/sketch-cursor-session.test.ts` erwartet genau die vorhandenen Zeichenwerkzeuge.

## 20.3 Kopien, Gruppen und Linienart

`model/sketch-relations.ts` enthält die reinen Funktionen: `applyTransform`, `copySources` (legt die Kopien eines Satzes Quellen als neue Elemente an die Zielstelle; Quellen, die einen Punkt teilen, haben Kopien, die den kopierten Punkt teilen), `rectangularInstances`, `circularInstances`, `ownMirrorImage` (ein Element, das auf seinem Spiegelbild liegt, bekommt keine Kopie), `checkedSources` (Quellen prüfen, die Kopie einer Anordnung beim Spiegeln mit dem Code `mirrorPatternCopy` ablehnen) und **`copyGroups`**. `copyGroups(sketch)` bildet die Gruppen von Kurven, die Kopien voneinander sind: Quelle, Spiegelbilder (die `symmetric`-Abhängigkeit mit zwei Kurven und einer Linie) und Kopien einer Anordnung, über Spiegelungen von Spiegelungen. Zwei Dinge hängen daran: `withLineType` (`model/sketch-linetype.ts`) setzt die Linienart auf die ganze Gruppe, weil die Engine eine Kopie mit anderer Rolle als ihre Quelle ablehnt, und der Spline-Hook (20.1) löscht denselben Punkt in der ganzen Gruppe.

Der Befehl **`sketch.element.linetype`** (`ids`, `type`: `normal`, `construction` oder `centerline`) nimmt Linien, Kreise, Bögen, Ellipsen, Splines, Kegelschnitte und Texte; eine Mittellinie ist nur für Linien möglich. Die Skizzen-Palette (`SketchPalette.tsx`, `line-type-model.ts`) zeigt `Segmented` mit den drei Wahlen für die Auswahl. `MainWindow.tsx` ruft den Befehl mit `runCommand` und meldet einen Fehler mit dem Titel `sketch.palette.lineTypeFailed` („Linienart nicht geändert“) und dem Code **`HC-MAIN-031`**.

## 20.4 Anzahlfelder

Ein Feld der Art `count` (`TypedFields`, `screens/sketch/typed-fields.ts`) liest einen einfachen Text aus Vorzeichen und Ziffern mit `parseCount` (`document/quantity.ts`) als ganze Zahl ohne Einheit; jeder andere Text ist eine Formel, die `parseScalarInput` mit dem Bereich `count` liest (13.6). `formulaMin` nennt die kleinste Anzahl, die eine Formel ergeben darf, wenn sie von der einer festen Zahl abweicht (die Anordnungen erlauben 1). Eine `CountRule` hat `min`, `max` und `word` (`sides` oder `places`). Der Fehler (`notWhole`, `tooFew`, `tooMany`, bei der rechteckigen Anordnung `totalTooFew` und `totalTooMany`) wird mit `countErrorText` in `sketch.count.*` übersetzt; der Text nennt die getippte Zahl, damit er bei jedem Tastendruck stimmt. Regeln: `SIDES_RULE` 3 bis 100 (`arc-tool-parts.ts`), `CIRCULAR_COUNT_RULE` ab 2, `RECTANGULAR_COUNT_RULE` ab 1, beide bis `MAX_PATTERN_INSTANCES` (500, `sketch-shapes/pattern.ts`). Die rechteckige Anordnung prüft zusätzlich das Produkt der beiden Zahlen (`PlaceFields` in `draw/patternRect.ts`). Beide Anordnungswerkzeuge prüfen danach, ob die Plätze neben den vorhandenen Anordnungen der Skizze noch Platz haben (`patternRoom`, 19.6): Sonst ist der Fehler `valuesTooMany` (Text `sketch.count.valuesMax`: „Mit dieser Quelle gehen höchstens {places} Plätze (jeder Platz kopiert {perPlace} Werte, höchstens {limit} je Skizze).“). Der Gesamtwinkel der runden Anordnung hat die Grenze 360° (`MAX_ANGLE_DEG`, `draw/patternCirc.ts`); darüber meldet das Feld `angleTooLarge` (`model.quantity.angleTooLarge`: „Der Winkel darf höchstens {max}° betragen.“).

## 20.5 Text, Schriften und die Texte je Paket

`app/src/fonts/` macht aus Text, Schrift und Stärke die Umrisse: `load.ts` lädt die beiden mitgelieferten variablen WOFF2-Dateien beim Programmstart, `outline.ts` macht mit fontkit (Version 3, MIT) aus der Zeile mit `font.layout` (Kerning und Ligaturen der Schrift eingeschlossen) die Umrisse, `flatten.ts` macht sie für die Vorschau zu Streckenzügen. Die Stärke ist die Achse `wght` (100 bis 900). Die Höhe ist die der Großbuchstaben (`capHeight`). Die Koordinaten behalten fünf Nachkommastellen. Eine Höhe mit Formel lehnt die Form `text` ab (`sketch-shapes/text.ts`): Gespeicherte Umrisse folgen keinem Parameter. Nach `textOutline` prüft `text-form.ts` die Grenzen: Breite plus Lage höchstens `MAX_MODEL_EXTENT_MM`, Punkte, Kurven und Umrisssegmente höchstens `MAX_SKETCH_GEOMETRY`. fontkit steht mit seinen Abhängigkeiten in der Liste der Drittbausteine (`third_party/notices.sources.json`, `npm run check:notices`).

**Texte je Paket.** Die Texte der Skizzenwerkzeuge stehen nicht in `de.ts` und `en.ts`, sondern je Paket in `app/src/i18n/de/sketch/<paket>.ts` und `en/sketch/<paket>.ts` (`draw-lines`, `draw-arcs`, `draw-curves`, `relations`, `text`). Eine Datei trägt ihren Typ aus der eigenen Datei in `SketchMessages` ein (`declare module "../../types.ts"`), die englische Datei ist dagegen getippt (`SketchTexts<"draw-lines">`). `mergeSketchTexts` (`i18n/core.ts`) führt sie unter `sketch.*` zusammen und bricht bei einem Text ab, den zwei Dateien oder der Kern setzen.

## 20.6 Fangpunkte, Krümmungskamm und Tests der App

- **Fangpunkte** (`viewport/sketch/fractions.ts`, `fractionMarks`): Linie und Bogen 25, 50 und 75 Prozent, Kreis die vier Viertelpunkte, Ellipse die vier Achsenenden. Spline, Kegelschnitt und Text haben keine. `anchorOf` (`screens/sketch/snap.ts`) bindet einen Punkt auf einer Kurve der Skizze (Linie, Kreis, Bogen, Ellipse, Spline, Kegelschnitt) mit `onCurve`; auf einem projizierten Bogen und auf Text nimmt er nur die Lage. Die gedachte scharfe Ecke einer Rundung (`corners.ts`) bindet einen Punkt mit `onCurve` und `alsoOnCurve` an beide Nachbarn (die Befehle `sketch.point.add` und die Formen nehmen `alsoOnCurve` als Teil von `point`).
- **Krümmungskamm** (`model/curvature-comb.ts`, `curveOfSketch`): Linie und Kreis in geschlossener Form, Bogen, Ellipse, B-Spline und Kegelschnitt als parametrische Kurve mit einer Tabelle der Bogenlänge. Ein Text hat keinen Kamm (`SketchCurveType` in `document/analysis-targets.ts`); `drawnCurvesOf` lässt Hilfskurven aus.

**Tests.** `tests/unit/sketch/draw-<werkzeug>.test.ts` je Werkzeug, dazu `count-fields.test.ts`, `snap-fractions.test.ts`, `snap-corner.test.ts` (mit `tests/unit/viewport/sketch-corners.test.ts` und `tests/unit/model/point-on-two-curves.test.ts`), `line-type-model.test.ts`, `text-form.test.ts`, `text-session.test.ts`, `draw-spline.test.ts`, `draw-line-tangent-arc.test.ts`. Die Formen: `tests/unit/model/sketch-shapes-curves.test.ts`, `sketch-shapes-lines.test.ts`, `sketch-relations.test.ts`, `sketch-pattern-removal.test.ts`, `sketch-pattern-formulas.test.ts`, `sketch-copy-links.test.ts`, `sketch-copy-links-engine.test.ts` (gegen die echte Engine), `sketch-mirror-self-image.test.ts`, `sketch-normalize.test.ts`, `sketch-typed-dimensions.test.ts`, `spline-math.test.ts`. Die Schriften: `tests/unit/fonts/text-outline.test.ts`.

# 21 Protokoll: Ellipsenbogen, Maß `offset` und `sketch.curveOps`

Die Skizzenwerkzeuge zum Ändern (Stutzen, Verlängern, Unterbrechen, Abrunden, Fase, Verschmelzkurve, Versatz, Kopieren, Verschieben, Skalieren, Anordnung bearbeiten) brauchen vom Protokoll wenig: eine Kurvenart, eine Maßart, neue Schrittarten und einen lesenden Befehl. Die Buchführung (Ids, Abhängigkeiten, Kopien, Formeln, Schritte) bleibt vollständig in der App (Kapitel 23 und 24). Die Engine liefert nur, was die App nicht billig oder nicht genau selbst kann: die Schnittstellen aller Kurven und die Näherung eines Versatzes allgemeiner Kurven. Die Protokollversion bleibt **9**; die neuen Arten gehören zu `documentFormat` 3 (3.14).

## 21.1 Das Teil `sketch-modify.json`

`protocol/parts/sketch/sketch-modify.json` enthält den Dokumenttyp `SketchEllipseArc`, die Probleme `offset_too_large` und `curve_not_found` und den Befehl `sketch.curveOps`. Ein Teil darf keine `types` und `messages` und keine Aufzählungen erweitern (6.2). Darum stehen die Typen des Befehls (`CurveOp` und die Folgetypen), seine Antwort `sketchCurveOpsResult`, die Maßart `offset` und die Schrittarten in der Hauptquelle `engine-protocol.json` und die Liste `ellipseArcs` in `sketch-curves.json` (Feldgruppe `SketchCurveLists`).

| Stelle | Änderung |
|---|---|
| `SketchCurveLists` (`sketch-curves.json`) | zusätzlich `ellipseArcs`, optional wie `ellipses`. |
| `Dimension.kind` | zusätzlich `offset` (21.3). |
| `SketchStep.kind` | zusätzlich `trim`, `extend`, `break`, `fillet`, `chamfer`, `blend`, `offset`, `copy`, `ellipseArc`. Das sind die Schritte der Ändern-Werkzeuge; ihre Mitglieder sind die Elemente, die der Schritt angelegt hat. Verschieben, Skalieren und das Bearbeiten einer Anordnung legen keinen Schritt an, wie das Ziehen. |
| `SketchSpline.startTangent`, `endTangent` | zusätzlich zu `"free"` der Wert `"cut"` (21.6). |
| `Parameter` | zusätzlich `comment` (höchstens `maxParameterCommentChars` = 500 Zeichen, gezählt in Unicode-Codepunkten; die Engine liest es nur für diese Prüfung) und `favorite` (nur `true` oder fehlend). |
| Konstanten | `copiedValuesEllipseArc` = 5, `maxCurveCuts` = 100000, `maxParameterCommentChars` = 500. |
| `LimitDetail.what` | zusätzlich `curveCuts` (21.5). |
| `maxSketchConstraints` | Das Maß `offset` zählt mit seinen Zeilen (21.3). |
| Id-Buchstabe | `u` für den Ellipsenbogen (`IdKind` in `app/src/document/types.ts`). |

Der erzeugte Code steht wie immer in `app/src/engine/generated/protocol.ts` (`SketchEllipseArc`, `CurveOp`, `CurveCuts`, `OffsetSpline`, `SketchCurveOpsCommand`, `SketchCurveOpsResult`), `app/src/document/generated/document-schema.ts` und `engine/src/generated/protocol.hpp`.

## 21.2 Der Ellipsenbogen `SketchEllipseArc`

Ein Stück einer Ellipse, gegen den Uhrzeigersinn von `start` nach `end`.

| Feld | Regel |
|---|---|
| `id`, `construction` | wie bei den anderen Kurven. Ein Hilfs-Ellipsenbogen gehört zu keinem Bereich. |
| `center`, `majorEnd`, `minorEnd` | beschreiben die ganze Ellipse genau wie bei `SketchEllipse` (Hauptradius größer als Nebenradius, `minorEnd` eine Vierteldrehung gegen den Uhrzeigersinn nach `majorEnd`). `majorEnd` und `minorEnd` müssen nicht auf dem Stück liegen. |
| `start`, `end` | Punkte der Skizze auf dieser Ellipse; die Engine hält sie darauf, wie sie das Ende eines Bogens auf seinem Kreis hält. Alle fünf Punkte sind verschieden (`start` gleich `end` wäre eine ganze Ellipse, also eine `SketchEllipse`). |

Der Parameter eines Punktes ist der Winkel `t` der ganzen Ellipse: Punkt = `center` + cos t · (`majorEnd` − `center`) + sin t · (`minorEnd` − `center`), von `majorEnd` aus gegen den Uhrzeigersinn gezählt. Die Werkzeuge machen den Bogen durch Stutzen oder Unterbrechen einer Ellipse (24.2). Alles, was eine Ellipse nimmt, nimmt auch einen Ellipsenbogen als seine ganze Ellipse: `pointOnCurve`, `concentric`, `equal`, `majorRadius`, `minorRadius`.

## 21.3 Das Maß `offset`

`Dimension.kind` `offset` hält Kopien in einem festen Abstand zu ihren Quellen. Es ist immer treibend; ein Referenzmaß `offset` ist `bad_document`.

| Feld | Regel |
|---|---|
| `refs` | Paare `[Quelle, Kopie, Quelle, Kopie, …]`, mindestens ein Paar, gerade Zahl. Ein Paar ist Linie–Linie oder zwei aus Kreis und Bogen (Kreis–Kreis, Bogen–Bogen, Kreis und Bogen in beliebiger Reihenfolge). Jede Id kommt in dem Maß höchstens einmal vor. Quellen dürfen projiziert oder eine Achse sein, auch ein projizierter Bogen (ein fester Bogen des Lösers); das Versatzwerkzeug der App nimmt projizierte Bögen wie projizierte Linien und Kreise als Quelle (`offset-math.ts`, `findChain`). Kopien sind eigene Kurven der Skizze. |
| `value` | größer als 0, in mm. |

Falsche Paarungen sind Fehler des Dokuments (`bad_document` mit Pfad; `readOffset` in `engine/src/model/document.cpp`). Die App zeigt den Wert an dem ersten Paar.

**Zählung gegen `maxSketchConstraints`:** je Bezug eine Gleichung (2 je Paar) und zusätzlich 2 für jede Kopie, die eine Linie oder ein Bogen ist. Das ist das Höchste, was der Löser einem Paar gibt (22.5): eine Zeile für die Lage (parallel oder konzentrisch), die Wertzeile und je eine Normale an den beiden Enden der Kopie. Die Engine zählt in `offsetEquations` (`document.cpp`), die App ebenso in `app/src/document/model-limits.ts`.

## 21.4 Der Befehl `sketch.curveOps`

Zustandslos wie `sketch.solve`: Die Engine behält nichts. Der Befehl ändert nichts und schlägt keine Abhängigkeit vor.

| Feld | Regel |
|---|---|
| `sketch` | `SketchData`, wie ihn der letzte `sketch.solve` hatte. Die Skizze wird **nicht gelöst**, sondern genommen, wie sie ist. Sie wird wie bei `sketch.solve` gelesen und geprüft: `bad_document` und `limit_exceeded` nennen den Pfad unter `sketch`. |
| `projected` | optional, bei einer Skizze auf einer Körperfläche: ihre projizierte Geometrie (`StepStatus.projected`). Ihre Linien, Kreise und Bögen nehmen an `cuts` teil. |
| `op` | `CurveOp`, getaggt über `op`: `cuts` oder `offsetApprox`. |

Antwort `sketchCurveOpsResult`: `op`, je nach Operation `cuts` oder `offset`, bei einem Misserfolg `problem` (und sonst nichts von der Operation) und `timeMs`.

### Operation `cuts`

Eingabe: nur `{ "op": "cuts" }`. Antwort `cuts`: ein Eintrag `CurveCuts` je Kurve, die teilnimmt, in der Reihenfolge der Skizze (Linien, Kreise, Bögen, Ellipsen, Ellipsenbögen, Splines, Kegelschnitte, danach die projizierten Linien, Kreise und Bögen), auch für eine Kurve, die nichts trifft. Es nehmen alle Kurven teil, auch Hilfskurven und Mittellinien; Texte nicht. Eine Kurve ohne Länge oder ohne Form im Kernel hat einen leeren Eintrag.

| Feld von `CurveCuts` | Inhalt |
|---|---|
| `curve` | die Id der Kurve (eigen oder projiziert). |
| `cuts` | die Stellen, an denen sie eine andere Kurve (oder sich selbst) trifft, sortiert nach `t`, bei gleichem `t` nach `with`. |
| `extensions` | nur bei Linien, Bögen und Ellipsenbögen: die Treffer ihrer Verlängerung. Fehlt bei jeder anderen Kurve und bei einer Linie, einem Bogen oder Ellipsenbogen ohne Länge; leer, wenn die Verlängerung nichts trifft. |

`CurveCut`:

| Feld | Inhalt |
|---|---|
| `t` | der Parameter auf dieser Kurve (Tabelle unten). |
| `x`, `y` | der Ort in Skizzenkoordinaten (mm). |
| `with` | die Id der anderen Kurve; bei einem Spline oder Kegelschnitt, der sich selbst kreuzt, seine eigene Id (der Ort steht dann bei beiden Parametern). |
| `kind` | `end`: ein Endpunkt einer der beiden Kurven liegt dort (auf der anderen Kurve, oder beide enden dort). Sonst `cross`, wenn sich die Richtungen unterscheiden (Betrag des Kreuzprodukts der Einheitsrichtungen größer als 1e-5), und `touch`, wenn die Kurven dort entlang einander laufen. |

`CurveExtensionHit`: `end` (`start` oder `end`: über welches Ende hinaus verlängert wird), `t`, `x`, `y`, `with`. Je Ende steht der nächste Treffer zuerst. Ein Treffer am Ende selbst oder am anderen Ende eines Bogens ist ein Schnitt, kein Verlängerungstreffer. `t` liegt außerhalb des eigenen Bereichs der Kurve: bei einer Linie unter 0 oder über 1, bei Bogen und Ellipsenbogen auf dem ganzen Kreis oder der ganzen Ellipse (über das Ende hinaus bis wieder zum Anfang, oder vor dem Anfang zurück bis zum Ende).

**Der Parameter `t` je Kurvenart** (`CurveCut.t`, dieselbe Zählung wie in `app/src/model/curve-pieces.ts`, damit eine Antwort der Engine dort unverändert gilt):

| Kurve | `t` |
|---|---|
| Linie | 0 bei `p1`, 1 bei `p2`. |
| Kreis | Winkel in rad ab +u, gegen den Uhrzeigersinn, 0 bis 2 π. |
| Bogen | Winkel in rad ab seinem Anfang, gegen den Uhrzeigersinn, 0 bis zu seinem Öffnungswinkel. |
| Ellipse | der Winkel `t` der ganzen Ellipse ab `majorEnd` (21.2), 0 bis 2 π. |
| Ellipsenbogen | derselbe Winkel `t`, vom `t` seines Anfangs bis zu dem seines Endes; kann über 2 π hinausgehen. |
| Spline | seine Knoten, vom ersten bis zum letzten. |
| Kegelschnitt | 0 am Anfang, 1 am Ende. |
| projizierte Kurven | wie eigene Kurven ihrer Art. |

### Operation `offsetApprox`

Eingabe: `{ "op": "offsetApprox", curve, distance, tolerance }`.

| Feld | Regel |
|---|---|
| `curve` | Id einer eigenen Kurve (kein Text, nicht projiziert). |
| `distance` | mm, nicht 0, höchstens `maxModelExtentMm` im Betrag. **Positiv: links von der Richtung, in der die Kurve läuft** (von oben auf die Skizzenebene gesehen; Linie von `p1` nach `p2`, Bogen, Ellipse und Ellipsenbogen gegen den Uhrzeigersinn, also zu ihrer Mitte hin; Spline entlang der Knoten, Kegelschnitt von Anfang nach Ende). Negativ: rechts. OCCT zählt umgekehrt; die Engine dreht das Vorzeichen. |
| `tolerance` | größter erlaubter Abstand der Näherung vom genauen Versatz in mm, 1e-7 bis 1, Standard 0,001. |

Außerhalb dieser Grenzen antwortet die Engine mit `bad_message`; der erzeugte Leser prüft die Grenzen von Zahlen nicht, das tut die Engine selbst (`checkOffsetRequest` in `engine/src/sketch_ops/sketch_ops.cpp`).

Antwort `offset`: ein `OffsetSpline`, ein ungewichteter B-Spline, gebaut wie ein `SketchSpline` (Pole in Kurvenreihenfolge, Knoten streng steigend, offen und geklemmt mit der Vielfachheit Grad + 1 an beiden Enden). Grad 2 bis 5: Der Versatz einer Geraden kommt vom Kernel mit Grad 1 und wird auf Grad 2 angehoben, dieselbe Kurve. Der Versatz einer geschlossenen Kurve beginnt und endet an einem Ort (erster und letzter Pol gleich). `periodic` ist im Typ erlaubt, die Engine liefert aber nie einen periodischen Spline (`fitOffset` in `engine/src/model/profile_curves.cpp` weist ihn als falsche Art zurück). Die App macht daraus bei einem geschlossenen Spline selbst einen geschlossenen: `model/closed-offset.ts` legt einen geschlossenen kubischen Spline durch Punkte des genauen Versatzes und misst ihn dagegen; gelingt das mit 144 Punkten nicht innerhalb der Toleranz, bleibt die offene Antwort der Engine. `maxError` ist der größte gemessene Abstand zum genauen Versatz, höchstens `tolerance`.

## 21.5 Probleme, Fehler und Grenzen

Was die Operation nicht berechnen kann, ist eine **normale Antwort mit `problem`**, nie eine Fehlernachricht:

| Code | Wann | `refs`, `values` |
|---|---|---|
| `curve_not_found` | `curve` nennt keine eigene Kurve: keine Id, ein Punkt, eine Anordnung, ein Text, eine projizierte Kante. | `refs`: die Id, wie gesendet. |
| `offset_too_large` | Der Betrag von `distance` erreicht den kleinsten Krümmungsradius auf der Seite des Versatzes. Der Versatz würde sich zurückfalten (Spitzen). Nichts wird genähert. | `refs`: die Kurve; `values`: `distance` (wie gesendet, mm) und `minRadius` (mm). |
| `kernel_failed` | Der Kernel kann die Kurve nicht versetzen oder nicht innerhalb von `tolerance` nähern (Kurve ohne Länge, Spline mit Knick, zu lang oder zu stark gewunden), oder er liefert einen anderen B-Spline als einen offenen, nicht rationalen vom Grad höchstens 5. | `refs`: die Kurve; `values`: `maxError` (der letzte gemessene Fehler, bei einer Kurve ohne Form 0) und `tolerance`. |

Als Fehlernachricht kommen die allgemeinen Codes: `bad_message` (Feld außerhalb der Grenzen), `bad_document` (die Skizze ist fehlerhaft, mit Pfad unter `sketch`) und `limit_exceeded` (die üblichen Grenzen der Skizze, dazu die folgende).

**Grenze `maxCurveCuts` = 100000.** Gezählt werden alle Stellen der Antwort `cuts` zusammen, Schnitte und Verlängerungstreffer, jede Begegnung an beiden Kurven (bei kurzen Ids etwa 12 MB JSON, unter `maxHeaderBytes`, 256 MiB, 6.7). Mehr lehnt die Engine mit `limit_exceeded` und `limit.what` = `curveCuts` ab (`actual`: die Zahl, bei der sie aufgehört hat zu zählen; `allowed`: 100000), statt eine Antwort zu bauen, die der Rahmen nicht tragen könnte.

**Grenze der Näherung: 200 Segmente.** Die Näherung wird mit höchstens 200 Segmenten und Grad höchstens 5 gesucht. Reicht das nicht, ist es `kernel_failed`. Ist der gemessene Fehler größer als `tolerance` (der Kernel schätzt ihn nur), versucht die Engine es bis zu dreimal mit der halben Toleranz.

## 21.6 Spline-Enden: `"free"` und `"cut"`

`startTangent` und `endTangent` eines Anpassungs-Splines (offen, mit `fit`) sagen, dass an diesem Ende die natürliche Endbedingung (zweite Ableitung null) entfällt.

| Wert | Bedeutung |
|---|---|
| fehlt | natürliches Ende: die Anpassungspunkte allein bestimmen die Kurve. |
| `"free"` | Etwas anderes hält die Richtung, ein Tangential an einer anderen Kurve. Die App nimmt die Marke weg, sobald kein Tangential das Ende mehr hält. |
| `"cut"` | Die Kurve wurde hier gestutzt oder unterbrochen und behält die Krümmung, die sie dort hatte. Die Bedingung entfällt für immer; die App lässt die Marke stehen, auch wenn kein Tangential das Ende hält. |

Der Löser liest beide Werte gleich. Der Unterschied gilt nur der App: Ohne `"cut"` würde der Normalisierer die Marke am Schnittende wegnehmen, die Kurve bekäme die natürliche Endbedingung zurück und änderte ihre Form (24.4).

# 22 Engine: `sketch.curveOps` und Löser für Ellipsenbogen und Versatz

Dieses Kapitel beschreibt, was die Engine für die Ändern-Werkzeuge tut: den Befehl `sketch.curveOps` (22.1 bis 22.3), den Ellipsenbogen im Löser (22.4), das Maß `offset` (22.5) und die Wächter des Lösers (22.6). Die Protokollseite steht in Kapitel 21.

## 22.1 Dateien

| Datei | Inhalt |
|---|---|
| `engine/src/core/engine.cpp` | Der Befehl ist fest eingetragen (`cmd::kSketchCurveOps`), wie `sketch.solve`; es gibt kein Befehlsregister. Ein fehlerhaftes Feld unter `sketch` ist `bad_document` mit Pfad, jedes andere `bad_message`. |
| `engine/src/sketch_ops/sketch_ops.cpp` | `run`: prüft die Anfrage, liest die Skizze mit `model::readSketch` (wie `sketch.solve`) und ruft `computeCuts` oder `offsetApprox`. |
| `engine/src/sketch_ops/curve_set.cpp` | `collectCurves`: alle Kurven der Skizze als `CurveRec` (Art, Kernel-Geometrie, Enden und deren Parameter, Umrandungskasten), in der Reihenfolge der Antwort. |
| `engine/src/sketch_ops/cuts.cpp` | `computeCuts`: Schnittstellen und Verlängerungstreffer. |
| `engine/src/sketch_ops/offset.cpp` | `offsetApprox` und die Krümmungsprüfung (`detail::sideCurvature`). |
| `engine/src/model/profile_curves.cpp` | die Kurvenrechnung, die auch die Bereiche benutzen: `curves::intersect`, `selfIntersect`, `nearest` und `fitOffset`. |
| `engine/CMakeLists.txt` | sammelt alle `engine/src/sketch_ops/*.cpp` mit einem Glob; eine neue Quelldatei dort braucht keinen Eintrag. |
| `engine/tests/unit/sketch_ops_test.cpp`, `sketch_offset_test.cpp` | Tests des Befehls und des Maßes `offset`. |

Die Operationen sind abbrechbar (`throwIfCancelled`, bei `cuts` alle 64 Kurvenpaare, bei `offsetApprox` vor und nach der Krümmungsprüfung).

## 22.2 Schnittstellen (`cuts`)

Die Stellen kommen aus derselben Rechnung wie die Schnitte der Bereiche: gleicher Berührabstand `kTouch` = 1e-6 mm, gleiches Zusammenfassen von Treffern, die näher als `kCluster` = 1e-5 mm beieinander liegen. Eine Stelle dieser Antwort liegt darum dort, wo ein Stück eines Bereichs endet.

1. **Paare finden.** Die Kurven werden nach der linken Kante ihres Umrandungskastens sortiert; nur Paare, deren Kästen sich berühren (Abstand `kBoxGap` = 2 · `kTouch`), werden gerechnet. Ohne diese Vorprüfung wären es bei 1.000 Kurven bis zu 500.000 Paare.
2. **Treffer je Paar.** Linien, Kreise und Bögen untereinander rechnen mit den geschlossenen Formeln (`exactMeetings`), jedes Paar mit einer Ellipse, einem Ellipsenbogen, einem Spline oder einem Kegelschnitt mit `curves::intersect` von OCCT. Dazu kommen die Endpunkte, die auf der anderen Kurve liegen (`meetings`): OCCT meldet sie nicht immer, die Bereiche fügen sie genauso hinzu.
3. **Art der Stelle.** Liegt ein Ende einer der Kurven dort, ist es `end`, und `t` ist exakt der Parameter dieses Endes. Sonst entscheidet das Kreuzprodukt der Einheitsrichtungen: über 1e-5 `cross`, sonst `touch`.
4. **Selbstschnitte.** Ein Spline oder Kegelschnitt, der sich kreuzt (`selfIntersect`), bekommt die Stelle zweimal, bei beiden Parametern, mit seiner eigenen Id als `with`.
5. **Sortieren.** Jeder Eintrag wird nach `t`, dann nach `with` sortiert.
6. **Verlängerungen.** Für jede Linie, jeden Bogen und jeden Ellipsenbogen (auch projizierte) wird über jedes Ende hinaus eine Hilfskurve gelegt: bei einer Linie ein Strahl, bei einem Bogen und einem Ellipsenbogen der Rest des ganzen Kreises oder der ganzen Ellipse. Ihre Treffer mit allen anderen Kurven kommen als `extensions`, je Ende der nächste zuerst. Die Hilfskurve ist nie Teil der Skizze.
7. **Zählen.** Jede Stelle zählt gegen `maxCurveCuts` (21.5); die Zählung bricht bei der ersten Stelle über der Grenze ab.

## 22.3 Näherung des Versatzes (`offsetApprox`)

Reihenfolge in `offsetApprox` (`offset.cpp`):

1. Die Kurve wird unter den eigenen Kurven gesucht (`findOwnCurve`); keine: Problem `curve_not_found`. Hat sie keine Kernel-Geometrie: `kernel_failed` mit `maxError` 0.
2. **Krümmungsprüfung.** `detail::sideCurvature` tastet die Krümmung der Kurve auf der Seite des Versatzes mit 4096 Stützstellen ab und verfeinert jedes echte Maximum durch eine Goldene-Schnitt-Suche. Gilt |`distance`| · Krümmung ≥ 1 − 1e-12, ist es `offset_too_large` mit `minRadius` = 1 / Krümmung. Die Prüfung läuft vor der Näherung, damit sich nichts zurückfaltet.
3. **Näherung.** `curves::fitOffset` baut `Geom2d_OffsetCurve` (OCCT versetzt nach rechts, das Protokoll nach links: das Vorzeichen wird gedreht) und nähert sie mit `Geom2dConvert_ApproxCurve` (Stetigkeit C2, höchstens 200 Segmente, Grad höchstens 5). Der Fehler wird gegen den genauen Versatz am selben Parameter gemessen, dicht in jeder Spanne und an beiden Enden; liegt er über `tolerance`, kommt ein Versuch mit der halben Toleranz, höchstens dreimal. Das Ergebnis muss ein offener, nicht rationaler B-Spline sein; ein Grad-1-Ergebnis wird auf Grad 2 angehoben.
4. Eine Kurve mit Knick (ein Spline mit einem Knoten voller Vielfachheit) kann OCCT nicht versetzen; das ist `kernel_failed` („the kernel cannot offset this curve“).

Linien, Bögen und Kreise versetzt die App selbst und genau (23.7); diese Operation ist für Ellipse, Ellipsenbogen, Spline und Kegelschnitt da und nimmt auch jede andere Kurve.

## 22.4 Der Ellipsenbogen im Löser

Der Ellipsenbogen ist die ganze Ellipse (Mittelpunkt, Endpunkte der beiden Achsen, dazu die verborgenen Größen Brennpunkt und Nebenradius, wie bei der Ellipse) plus zwei verborgene Winkel, den Parameter `t` seines Anfangs und seines Endes. Pro Bogen sind es fünf eigene Unbekannte: Brennpunkt (x, y), Nebenradius, Anfangswinkel, Endwinkel (`PlanegcsModel::addCurves` in `sketch_curves.cpp`).

- Der Aufbau nimmt die Winkel aus den Punkten der Skizze (`ellipseParameter`); liegt der Endwinkel nicht über dem Anfangswinkel, kommt 2 π dazu.
- Die Punkte `majorEnd` und `minorEnd` sind wie bei der Ellipse mit vier Ausrichtungsgleichungen an die Ellipse gebunden (`addConstraintInternalAlignmentPoint2Ellipse`). Dazu kommen die Bogenregeln von planegcs (`addConstraintArcOfEllipseRules`: Anfangs- und Endpunkt liegen auf der Ellipse bei ihren Winkeln). Beides gehört dem Bogen selbst und hat die Kennung 0.
- Abhängigkeiten, die eine Ellipse nehmen, nehmen den Ellipsenbogen als ihre ganze Ellipse (`pointOnCurve`, `concentric`, `equal`, die Radien). Ein Tangential einer Linie zu einem Ellipsenbogen, der nicht an der Linie endet, ist ein Tangential zur ganzen Ellipse, wie ein Bogen zu seinem ganzen Kreis. Ein Tangential am gemeinsamen Endpunkt geht über denselben Weg wie bei anderen Kurven (`calculateAngleViaPoint`, Richtung beim Aufbau festgelegt).
- `fix` hält Mittelpunkt, Brennpunkt, Nebenradius und beide Winkel auf ihren Werten.
- Der Bogen zählt in den Grenzen mit fünf Punkten (`copiedValuesEllipseArc` = 5) und einer Geometrie. Die Prüfung beim Lesen verlangt fünf verschiedene Punkte und die Maße einer Ellipse.

## 22.5 Das Maß `offset` im Löser

`planOffset` (`engine/src/sketch/sketch_relations.cpp`) zerlegt das Maß beim Aufbau in gewöhnliche Zeilen, jede mit der Kennung des Maßes. Ein Konflikt oder eine Redundanz nennt darum das Maß, nicht eine Zeile. Die Zeilen sind zweiseitig: Zieht man an einer Kopie, darf sich die Quelle mitbewegen; es gibt keine Rechenreihenfolge von der Quelle zur Kopie.

| Paar | Zeilen (`OffsetRowKind`) |
|---|---|
| Linie–Linie | `Parallel`: Kopie parallel zur Quelle. `LineDistance`: der erste Punkt (`p1`) der Kopie hat den Wert als Abstand von der Quellgeraden. |
| Kreis oder Bogen | `Concentric`: die Mittelpunkte fallen zusammen (entfällt, wenn beide derselbe Punkt sind; ein Paar von Mittelpunkten nur einmal je Maß). `RadiusDifference`: Radius der Kopie minus Radius der Quelle gleich dem Wert, oder Radius der Quelle minus Radius der Kopie bei einer Kopie innen. Innen oder außen wird beim Aufbau aus der aktuellen Lage festgelegt, wie das Tangential seine 0 oder π. |
| offenes Kettenende | Ein Endpunkt einer Kopie, der kein Endpunkt einer anderen Kopie desselben Maßes ist (derselbe Punkt oder durch `coincident` verbunden), liegt auf der Normalen der Quelle am passenden Ende; Punkte passen nach Rolle (`p1` zu `p1`, `start` zu `start`). `LineNormal`: senkrecht zur Quelllinie durch ihr Ende. `ArcNormal`: auf der Geraden durch Quellmittelpunkt und Quellende. Quellen ohne Ende dort (eine Achse, ein Kreis) geben keine Normale. |

**Glatte Gelenke.** Setzen sich zwei Quellen an einem Gelenk ohne Knick fort (kollinear, Linie und tangentialer Bogen, tangentiale Bögen, Bögen um einen Mittelpunkt; an der Geometrie erkannt, innerhalb 1e-7), bilden ihre Kopien einen Lauf. Dann gilt:

- Nur eine Kopie des Laufs (die erste in der Reihenfolge der Bezüge) behält die Wertzeile.
- Jedes glatte Gelenk bekommt statt einer Wertzeile die Normale der späteren Quelle an ihrem Ende.
- Ein geschlossener Lauf hat eine Zeile zu viel. Eine Linie im Lauf behält die Wertzeile und verliert ihre `Parallel`-Zeile; ein Lauf nur aus Bögen verliert die Normale am schließenden Gelenk oder legt den Mittelpunkt der späteren Kopie auf diese Normale.

Der Grund: An einem exakt tangentialen Gelenk haben die einfachen Zeilen eine doppelte Nullstelle; der Rangtest liest sie als einen freien Freiheitsgrad oder als Konflikt, sobald das Gelenk genau ist, so wie die App die Kopien anlegt. Mit der Normalen an jedem glatten Gelenk und einer Wertzeile je Lauf ist jeder Gelenkpunkt der Schnitt einer Kurve mit einer Normalen. Ein Langloch und ein Oval haben so Freiheitsgrad 0 und einen Rest unter 1e-9 mm, auch wenn sie genau gestartet werden.

## 22.6 Wächter des Lösers

Der Löser prüft das gelöste Ergebnis (`checkSolved` in `engine/src/sketch/sketch_solver.cpp`) und setzt bei einem Verstoß die Geometrie auf die Eingabe zurück.

| Wächter | Prüft | Ergebnis |
|---|---|---|
| `turnedOffset` | Die Zeilen des Maßes `offset` sind ohne Vorzeichen (Abstand von einer Linie, Radiusdifferenz mit einmal festgelegter Richtung, Normalen). Ein Wert, der größer ist als der Platz der Kopie, würde die Kopie darum umdrehen. Verglichen werden Eingabe und Lösung je Paar: ein Kreis oder Bogen mit Radius ≤ 1e-9 mm, eine Kopie auf der anderen Seite der Quelle (Linie: Seite ihres Anfangspunkts; Kreis und Bogen: außen oder innen), eine Linie, die gegen die Richtung ihrer Quelle läuft. Eine Kopie, die vorher genau auf der Quelle lag oder keine Länge hatte, hat keine Seite und keine Richtung zu halten; für sie gilt nur der positive Radius. | Problem `sketch_conflicting`; `refs` und `conflicting` nennen **das Maß** (seine Id). |
| `nonPositiveRadius` | Ein eigener (nicht fester) Kreis oder Bogen mit Radius ≤ 0 in der Lösung. planegcs führt Radien als gewöhnliche Unbekannte und kann sie durch 0 führen. | Problem `sketch_unsolvable`; `refs`: die Id des Kreises oder Bogens. |

Dahinter prüft der Löser noch die Ausdehnung des Modells (`extent_exceeded`) und entartete Ellipsen (`sketch_unsolvable`). Die Zuordnung der Wächter zu Problemen steht in `solveProblem` (`engine/src/features/sketch.cpp`).

## 22.7 Bereiche mit Ellipsenbögen

Der Ellipsenbogen nimmt als getrimmte Ellipse (`PlaneCurve::ellipseArc`) an der Bereichserkennung teil (`profiles.cpp`). Sein Parameter ist der Winkel der ganzen Ellipse ab `majorEnd`; ein Bogen behält den Winkel ab seinem Anfang. Namen und Stücke folgen den Regeln der allgemeinen Kurven (19.5).

# 23 App: Die Ändern-Naht

Eine **Form** (11.1) fügt nur hinzu. Ein **Ändern-Modul** ändert, was da ist: Es ersetzt und entfernt Elemente und schreibt die Bezüge um, die auf sie zeigen. Stutzen, Verlängern, Unterbrechen, Abrunden, Fase, Verschmelzkurve, Versatz, Kopieren, Verschieben, Skalieren und das Bearbeiten einer Anordnung sind solche Module. Der Editor besitzt alles drumherum wie bei den Formen: Er öffnet einen Entwurf, lässt das Modul darauf arbeiten, nimmt den einen Schritt auf, lehnt ein Ergebnis ab, das einen Wert aus einer Formel nähme, löst und übernimmt das Ergebnis als einen Rückgängig-Schritt. Ein Modul ist eine reine Funktion vom Entwurf und seiner Eingabe zum geänderten Entwurf und lässt sich ohne Engine testen.

## 23.1 Ein Ändern-Modul

- Ordner: `app/src/model/sketch-modify/<modul>.ts`, Register `model/sketch-modify-registry.ts` (`import.meta.glob`, doppelte Ids brechen beim Laden ab, `modifyModule(id)`, `modifyIds`). Typen und Entwurf: `model/sketch-modify.ts`.
- Eine Datei default-exportiert ein `ModifyModule`:

| Feld | Bedeutung |
|---|---|
| `id` | die Id des Moduls; auch der Schlüssel in `ModifyInputs`. |
| `step` | die Art des einen Skizzenschritts, den der Editor aufnimmt und der den Schritt benennt („Stutzen 2“). **Fehlt** bei Modulen, die keinen Schritt sind (Verschieben, Skalieren, Anordnung bearbeiten): Der Editor nimmt nichts auf und übernimmt nichts, wenn nichts geändert wurde. |
| `apply(draft, input)` | ändert den Entwurf. Wirft `Invalid` mit Code, wenn die Eingabe nicht anzuwenden ist; ein Fall, den keine Regel deckt, wird abgelehnt, nicht geraten. Darf `{ notes }` zurückgeben (23.4). |
| `verify?(context, input)` | prüft das **gelöste** Ergebnis, bevor es übernommen wird. `apply` sieht die Skizze vor dem Lösen; der Löser ist der letzte Richter und kann verschieben, was das Modul irgendwohin gesetzt hat. `VerifyContext` hat `before` (die Skizze vorher), `asked` (was an den Löser ging) und `solved` (was zurückkam, in Normalform). Wirft `Invalid`, wird nichts übernommen. |
| `command?` | bietet das Modul als Befehl an (25.1). |

Die Eingabe ist nach der Id getippt wie bei den Formen: Das Modul trägt seinen Eintrag aus der eigenen Datei in `ModifyInputs` ein, dann ist `editor.modify("trim", input)` geprüft und keine gemeinsame Liste ändert sich.

```ts
// app/src/model/sketch-modify/trim.ts (shortened)
declare module "../sketch-modify.ts" {
  interface ModifyInputs { trim: TrimInput }
}

const trim: ModifyModule<"trim"> = {
  id: "trim",
  step: "trim", // the one step the editor records
  apply(draft, input) {
    const refusal = modifyRefusal(draft.sketch, input.curve);
    if (refusal) throw refusal; // an Invalid with a code
    return { notes: [{ kind: "dropped", items: cutCurve(draft, input).dropped }] };
  },
  command: defineModifyCommand({ params, input }), // optional: sketch.trim.modify
};
export default trim;
```

Aufruf aus der App: `await editor.modify("trim", input)`. Aus einem Werkzeug: `ctx.run(action, () => modifyThrough(ctx, "trim", input))` (`screens/sketch/tool.ts`), damit eine Ablehnung die Meldung öffnet wie jede andere Änderung.

## 23.2 Der Entwurf `ModifyDraft`

`ModifyDraft` erweitert den `ShapeDraft` der Formen (neue Ids, Punkte, alle Kurvenarten einschließlich `ellipseArc`, Abhängigkeiten, Maße; jede vergebene Id gehört zum Schritt des Moduls) um:

| Aufruf | Wirkung |
|---|---|
| `replace(element)` | setzt `element` an die Stelle des Elements mit derselben Id (Punkt, Kurve, Anordnung, Abhängigkeit, Maß), an dieselbe Listenstelle. Die Bezüge darauf bleiben, wie sie sind. Wirft `Invalid` für eine unbekannte Id. |
| `remove(ids)` | entfernt die Elemente und alles, was an ihnen hängt, nach den Regeln des Löschens (`model/sketch-removal.ts` mit den Lösch-Haken der Formen): eine Kurve mit ihren Punkten, die Punkte, die nur sie benutzten, die Abhängigkeiten und Maße, die eines davon nennen. Unbekannte Ids werden übergangen. |
| `rewriteRefs(map)` | lässt jeden Bezug auf einen Schlüssel der Abbildung auf den Wert zeigen: Bezüge von Abhängigkeiten und Maßen, die Punkte der Kurven, Quellen, Mittelpunkt und Kopien der Anordnungen, die Mitglieder der Schritte. So behält ein Kreis, der ein Bogen wurde, seine Maße. Die Schlüssel selbst bleiben stehen; sie entfernt das Modul mit `remove`. |
| `joinStep(stepId, members)` | fügt Elemente einem Schritt hinzu, der schon in der Skizze steht (23.5). |
| `projected` | die festen Kanten der Fläche, auf der die Skizze liegt (Linien, Kreise, Bögen, Punkte; Ids `@edge:…`, `@vertex:…`, `@center:…`), oder `null` auf einer Ursprungsebene. Nur lesend; projizierte Geometrie wird nie geändert. |
| `formulaUses` | wie die Formeln des Dokuments die Maße dieser Skizze benutzen (`formulaUses` in `curve-rewrite.ts`): jedes Maß, das eine Formel benutzt, mit Namen, Slot und den Slots der Werte, die es benutzen. Wird beim ersten Zugriff aus dem Dokument gelesen, wie es **vor** der Änderung war. |

Beispiel „Kreis wird Bogen“: `draft.arc(…)`, dann `draft.rewriteRefs(new Map([[circleId, arcId]]))`, dann `draft.remove([circleId])`.

**Projizierte Kanten.** Ein Werkzeug reicht sie als Teil der Eingabe weiter (`projected`); ein Befehl oder ein Skript kann das nicht. Ein Modul liest darum `input.projected ?? draft.projected ?? undefined`. Auf einer Ursprungsebene ist es `null` oder fehlt.

**Formeln.** Ein Modul, das Maße entfernt (alles, was Kurven schneidet), nennt das Maß, das eine Formel benutzt, mit `modifyFormulaInUse` aus `formulaUses`. So bekommt jede Änderung, die Kurven schneidet, die benannte Ablehnung, ob Werkzeug, Befehl oder Skript. Unabhängig davon prüft der Editor nach dem Modul noch einmal (23.3).

## 23.3 Der Weg durch den Editor

`SketchEditor.modify(id, input)` (`model/sketch-editor.ts`) läuft in der Warteschlange der Änderungen der Skizze (`serial`) und gibt ein `Promise<EditOutcome>` zurück. In dieser Reihenfolge:

1. **Modul suchen** (`deps.modifiers(id)` für Tests, sonst die Registry). Keines: `Invalid`.
2. **Entwurf** aus der Arbeitsgrundlage der Skizze (`workBasis`) anlegen, `module.apply` aufrufen. Ein einfacher `Error` des Moduls (eine unbekannte Id, Stücke in falscher Reihenfolge) wird zu `MalformedInput` (23.4).
3. **Hinweise** sammeln: Von den „Entfallen“-Einträgen bleiben nur die Abhängigkeiten und Maße, die der Nutzer vor der Änderung kannte (was das Modul selbst anlegte und wieder wegnahm, ist kein Verlust); `mergeNotes` führt gleiche Arten zusammen (23.4).
4. **Schritt:** mit `step` hängt `draft.finish(step)` genau einen Schritt an; ohne `step` gilt `finishWithoutStep`, und eine Änderung, die nichts geändert hat (`sameElements`), bleibt ohne Übernahme und ohne Rückgängig-Schritt.
5. **Formelprüfung:** Ist ein Maß weggefallen, das Formeln anderer Werte benutzen (`removedDimensionSlots`, `removalRefusal`), wird die ganze Änderung abgelehnt (`binding`), wie beim Löschen.
6. **`solveAndCommit`:** Formeln der Skizze rechnen (`settle`), die Skizze in Normalform bringen, die Grenze der Modellausdehnung prüfen, an die Engine geben (`sketch.solve`). Ist der Status nicht `solved`, ist das Ergebnis `rejected` mit dem Problem der Engine. Sonst wird die Lösung normalisiert und, falls das Modul `verify` hat, geprüft: wirft es `Invalid`, wird nichts übernommen und die Ansicht springt auf den übernommenen Stand zurück. Dann folgt die Übernahme als **ein** Rückgängig-Schritt (`store.commit`).
7. Das Ergebnis `{ ok: true, notes? }` trägt die Hinweise des Moduls.

Die `edit`-Schicht fängt `Invalid` als „invalid“-Ergebnis und einen `RangeError` der Splinerechnung als Ablehnung `splineNoFit`; alles andere wirft sie weiter.

## 23.4 Ergebnis, Ablehnungen und Hinweise

`EditOutcome`:

| Ergebnis | Bedeutung |
|---|---|
| `{ ok: true, notes? }` | Die Änderung ist gemacht (ein Rückgängig-Schritt oder keiner). `notes` nur, wenn es etwas zu sagen gibt. |
| `{ ok: false, reason: "rejected", problem, conflicting, redundant }` | Die Engine hat die vorgeschlagene Skizze abgelehnt (widersprüchlich, überbestimmt, nicht lösbar). Nichts ist übernommen. |
| `{ ok: false, reason: "engine", error }` | Die Engine hat nicht geantwortet. |
| `{ ok: false, reason: "invalid", message, code?, params?, binding?, malformed? }` | Die Änderung selbst ist nicht möglich. `code` und `params` für eine Ablehnung, die die Oberfläche in der Sprache des Nutzers formuliert; `message` bleibt Englisch. `binding`, wenn Formeln der Grund sind. `malformed`, wenn die Eingabe selbst fehlerhaft war. |

**Ablehnungen (`Invalid`).** `new Invalid(englischeMeldung, "code", { name })` (`model/sketch-shape.ts`). Die Codes stehen in `INVALID_CODES` mit den Namen der Zahlen, die ihr Text trägt (`{name}` bei `moveBound`, `scaleFormula`, `modifyFormulaInUse`: der Name, den der Nutzer sieht, etwa `d3`), die Texte in `i18n/{de,en}/sketch/invalid.ts` als `sketch.reject.invalidCode.<code>`. Der Test `tests/unit/model/invalid-codes.test.ts` liest den Quelltext: Ein `new Invalid(…)` ohne Code ist nur dort erlaubt, wo nur ein Befehl oder ein Skript hinkommt, und jede solche Stelle steht dort mit einem Grund.

| Gruppe | Codes |
|---|---|
| Was sich nicht ändern lässt | `modifyProjected` (projizierte Geometrie ist fest), `modifyText` (ein Text wird nie gestutzt), `modifyPatternCopy` (Kopie einer Anordnung: die Quelle ändern, die Kopien folgen), `conicRhoFormula` (die Fülle eines Kegelschnitts ist eine Formel), `modifyFormulaInUse` (ein Maß, das Formeln benutzen, würde wegfallen) |
| Stutzen, Verlängern, Unterbrechen | `trimNoCut`, `extendNoHit`, `breakNoCut`, `breakGap` |
| Ecke | `cornerNoCorner`, `filletTangent`, `filletTooLarge`, `chamferNotLines`, `chamferNoFit` |
| Verschmelzkurve | `blendNoEnds`, `blendSameCurve` |
| Versatz | `offsetTooLarge`, `offsetApproxFailed` |
| Bewegen | `moveBound` (die bindenden Abhängigkeiten werden genannt), `scaleFormula` (ein Maß mit Formel würde dem Faktor nicht folgen) |
| Anordnungen | `patternValues` und `patternNoRoom` (die neuen Stücke einer Anordnungsquelle würden mehr Werte kopieren, als die Skizze erlaubt), `patternTooFew` und `patternTooMany` (Anzahl der Stellen beim Bearbeiten einer Anordnung) |

**`MalformedInput`.** Eine Eingabe, die nur ein Befehl oder ein Skript falsch schicken kann (eine unbekannte Id, ein Schnitt ohne Parameter `t`, Stücke außer der Reihe, eine Anzahl, die keine ganze Zahl ist), ist ein `MalformedInput` (eine `Invalid` ohne Code). Auch ein einfacher `Error` des Moduls wird dazu gemacht (`isMalformedInput`). Das Ergebnis trägt `malformed: true`, und der Befehl antwortet mit `invalid_params` (`failParams`, `commands/common.ts`) statt mit einem Fehler des Programms. Ein Werkzeug schickt so etwas nie.

**Hinweise (`ModifyNote`).** Eine Änderung, die gelungen ist, kann dem Nutzer etwas sagen, ohne eine Ablehnung zu sein. Zwei Arten:

| Art | Inhalt |
|---|---|
| `dropped` | `items`: Abhängigkeiten und Maße, die die Regeln der Änderung weggenommen haben (die Länge einer Linie nach dem Stutzen, der Mittelpunkt eines Bogens, ein Tangential an einem Gelenk, das es nicht mehr gibt). Jedes Element nennt, was der Nutzer kannte: ein Maß mit Namen und Art, eine Abhängigkeit mit Art und Bezügen (`DroppedItem`). |
| `offsetOpen` | `curves`: die Quellkurven an Ecken, an denen sich die Kopien eines nicht verknüpften Versatzes nicht treffen (in Paaren). |

Nichts fällt still weg: Was die Regeln entfernen, steht in `SplitResult.dropped` und wird als Hinweis weitergegeben (Statuszeile und Befehlsantwort, 25.5).

## 23.5 Ein Element gehört genau einem Schritt

Jeder Schritt der Skizze führt seine Mitglieder; jedes Element gehört **genau einem** Schritt. `Draft.finish` hängt den Schritt des Moduls an und listet als Mitglieder nur, was der Entwurf angelegt hat, was noch keinem Schritt gehört und was nach einer Entfernung noch lebt. Ein Element, das an die Stelle eines anderen getreten ist (der Bogen, der aus einem Kreis wurde, über `rewriteRefs`), bleibt im Schritt des anderen.

Neue Elemente in einen schon vorhandenen Schritt kommen mit `draft.joinStep(stepId, ids)`: Die neue Kopie einer Anordnung gehört zum Schritt der Anordnung, damit die Zeitleiste sie nicht als loses Element zeigt (Beispiel `model/sketch-modify/pattern-edit.ts`). Bereits vorhandene Mitglieder werden übersprungen. Ein unbekannter Schritt oder ein unbekanntes Element wirft eine `Invalid` ohne Code, die nur der Befehlsweg erreicht. Entfernt der Entwurf danach ein Mitglied, bereinigt `ModifyDraft.remove()` den Schritt mit: Es läuft über `removeElements` (`model/sketch-removal.ts`, Abschnitt "Schritte"), das die entfernten Ids aus den Schritten nimmt und einen Schritt ohne Mitglieder fallen lässt.

Alle Schrittarten außer `constraint` und `dimension` sind Formarten und werden nummeriert (`isShapeStep`, `shapeCounts`): „Stutzen 2“.

## 23.6 Fragen an die Engine: `curveOps`

Die Engine liefert, was ein Werkzeug vor dem Klick wissen muss (Schnitte, die Näherung eines Versatzes). Ein Modul ruft sie nie selbst, denn `modify` rechnet synchron. Das Werkzeug fragt vorher und gibt die Antwort als Teil der Eingabe mit (`approx` beim Versatz, die Stücke aus den Schnitten bei Stutzen, Verlängern, Unterbrechen).

- `SketchEditor.curveOps(op)` (`model/sketch-editor.ts`): wartet auf laufende Änderungen, damit die Antwort die Skizze beschreibt, die der Nutzer sieht, schickt `sketch.curveOps` mit der Arbeitsgrundlage der Skizze und ihrer projizierten Geometrie (Zeitgrenze `SKETCH_SOLVE_TIMEOUT_MS`, 60 Sekunden). Nichts wird übernommen, es gibt keinen Rückgängig-Schritt.
- Antwort `CurveOpsOutcome<T>`: `{ ok: true, value }` (`CurveCuts[]` für `cuts`, `OffsetSpline` für `offsetApprox`), `{ ok: false, reason: "problem", problem }` (was die Engine nicht berechnen konnte, 21.5) oder `{ ok: false, reason: "engine", error }` (Absturz, Neustart, Zeitüberschreitung).
- Aus einem Werkzeug: `curveOpsThrough(ctx, { op: "cuts" })` und `curveOpsThrough(ctx, { op: "offsetApprox", curve, distance, tolerance })`. Der Text des Problems kommt aus `problemText(t, problem)`.

## 23.7 Die Module

| Modul (Befehl) | Schritt | Eingabe (Kern) | Was es tut |
|---|---|---|---|
| `trim` (`sketch.trim.modify`) | `trim` | `curve`, `pieces` (die Stücke, die bleiben) | Das Stück zwischen zwei Schnitten oder zwischen einem Schnitt und einem Ende geht. |
| `extend` (`sketch.extend.modify`) | `extend` | wie `trim`, ein Stück | Linie, Bogen oder Ellipsenbogen wird bis zum Treffer verlängert. Anderes: `extendNoHit`. |
| `break` (`sketch.break.modify`) | `break` | wie `trim`, die Stücke decken die Kurve ohne Lücke | Teilt eine Kurve in mehrere. |
| `fillet` (`sketch.fillet.modify`) | `fillet` | `corners` (je `a`, `b`, `pickA`, `pickB`), `radius`, `projected?` | Rundet Ecken: Beide Kurven werden an den Berührpunkten geschnitten, der neue Bogen ist ein gewöhnlicher Bogen mit zwei Tangentialen und einem Radiusmaß. Mehrere Ecken teilen einen Radius: Der erste Bogen trägt das Maß, jeder weitere ist `equal` zu ihm. |
| `chamfer` (`sketch.chamfer.modify`) | `chamfer` | `corners`, `mode` (`equal`, `distAngle`, `twoDist`), `distance`, `distance2?`, `angle?` | Nur Linien. Die Fase ist eine gewöhnliche Linie; ihre Maße hängen am Eckpunkt, der immer bleibt (24.3). Mehrere Ecken: Die Maße der weiteren sind Formeln auf die Namen des ersten. |
| `blend` (`sketch.blend.modify`) | `blend` | `a`, `endA`, `b`, `endB` | Verschmelzkurve (G1) zwischen zwei freien Enden: ein Kontrollpunkt-Spline mit vier Polen. Pol 0 und 3 sind die Endpunkte, Pol 1 und 2 liegen auf den Tangenten im Abstand eines Drittels der Sehne. Zwei Freiheitsgrade bleiben. Nur freie Enden offener Kurven. |
| `offset` (`sketch.offset.modify`) | `offset` | `curve`, `chain?`, `distance`, `toward?`, `projected?`, `approx?` | Siehe unten. |
| `copy` (`sketch.copy.modify`) | `copy` | wie `move` | Legt die Auswahl verschoben und gedreht als neue Elemente gleicher Art an. Abhängigkeiten und Maße kommen mit, wenn alle ihre Bezüge in der Auswahl liegen und auf der Kopie noch gelten; Formeln auf kopierte Maße verweisen auf die Kopien. Eine ganze Anordnung wird eine neue Anordnung (mit Prüfung von `patternRoom`). |
| `move` (`sketch.move.modify`) | keiner | `ids`, `dx`, `dy`, `angle?`, `pivot?` | Verschiebt und dreht Punkte, Kurven und ganze Anordnungen und löst von dort. |
| `scale` (`sketch.scale.modify`) | keiner | `ids`, `factor` (größer als 0), `center?` | Skaliert um einen Punkt; Längenmaße der Auswahl folgen dem Faktor, Text bekommt `height` mal Faktor und neue Umrisse. |
| `pattern-edit` (`sketch.patternEdit.modify`) | keiner | `pattern`, `count1?`, `count2?`, Abstände, Richtungen, Winkel, unterdrückte Stellen | Ändert eine Anordnung nachträglich: Vorhandene Stellen behalten ihre Kopien (Schlüssel `index`); neue Stellen bekommen Kopien über `copySources` und `joinStep`; wegfallende verlieren sie über `remove`. |

**Versatz.** Linien, Bögen und Kreise versetzt die App selbst (`model/offset-math.ts`) und genau: Die Kopien teilen ihre Gelenke, bei einem glatten Gelenk den Punkt im Abstand entlang der Normalen, an einer Ecke den Punkt, an dem sich die verlängerten Versatzkurven treffen (außen bleibt die Ecke scharf, innen wird sie abgeschnitten). **Ein** Maß `offset` mit allen Paaren `[Quelle, Kopie, …]` (die angeklickte Kurve zuerst; die Zahl steht an diesem Paar) hält sie danach (22.5). Eine Kopie, die sich umdrehen oder verschwinden würde, ist `offsetTooLarge`; nichts fällt still weg. Die Kette sind die angeklickte Kurve und alle, die an einem Ende an sie anschließen (gleicher Punkt oder `coincident`, gleiche Linienart), bis zu einem Punkt, an dem mehr als eine andere Kurve zusammenkommt; `chain: false` nimmt nur die eine Kurve.

Enthält die Kette eine Ellipse, einen Ellipsenbogen, einen Spline oder einen Kegelschnitt, kann der Löser sie nicht im Abstand halten: Die ganze Kette wird **ohne Verknüpfung** versetzt. Linien, Bögen und Kreise exakt, die anderen Kurven als die Näherung der Engine (`approx`, je Kurvenid ein `OffsetSpline`, Toleranz `APPROX_TOLERANCE_MM` = 1e-3 mm), und jede Kopie bekommt `fix`. Wo die Kopien glatt weiterlaufen, teilen sie ihr Gelenk (die Enden der Näherung dürfen höchstens 2e-3 mm auseinanderliegen); an einer scharfen Ecke neben einer Näherung treffen sie sich nicht, und das Ergebnis trägt den Hinweis `offsetOpen`. Das Werkzeug zeigt außerdem den festen Hinweis „Näherung, nicht verknüpft“ (25.5).

**Verschieben und Skalieren** (`model/sketch-transform.ts`) lösen keine Abhängigkeiten auf. Abhängigkeiten und Maße zur übrigen Skizze bleiben. Ob die Auswahl ihr Ziel erreichen kann, beantwortet `checkMotion` **vor** dem Lösen, indem es jede Abhängigkeit an der Geometrie nach der Bewegung misst; was das nicht messen kann (ein Tangential von Splines, eine Symmetrie von Kurven, alles an projizierter Geometrie), gilt als gehalten, wenn alles, was es nennt, mit der Auswahl als ein Stück wandert, sonst als bindend. Bindet etwas, lehnt das Modul mit `moveBound` ab und nennt die Namen. `verify` prüft nach dem Lösen mit `missedArrival`, dass die Punkte der Auswahl bis auf `BIND_TOLERANCE_MM` = 1e-6 mm dort angekommen sind, wohin das Modul sie gesetzt hat; sonst lehnt es ebenfalls mit `moveBound` ab. Nichts wird abgeschaltet und später wieder eingeschaltet.

Der Text von `moveBound` ist neutral, weil auch das Skalieren ihn benutzt: „Die Auswahl lässt sich so nicht ändern. Festgehalten wird sie von: …“ (`sketch.reject.invalidCode.moveBound`). Die Ids der haltenden Elemente stehen in `Invalid.ids` und gehen nicht in den Text; `heldBack` (`model/sketch-modify/move.ts`) setzt sie dort ein und nennt sie dem Befehlsweg weiter als `params.name` (`d3, k7`). Die Oberfläche benennt die Elemente wie die Skizze selbst, zum Beispiel „d3 · 60 mm; Vertikal: Rechteck 1“ (`namedParams` in `screens/sketch/reject-model.ts` über `describeElement`), nie mit Ids.

## 23.8 Texte und Befehlstitel eines Moduls

Die Texte eines Pakets stehen je Paket in `app/src/i18n/{de,en}/sketch/<paket>.ts` (11.2, 20.5), neu auch die Titel der Befehle in `app/src/i18n/{de,en}/commands/<paket>.ts` (Schlüssel `commands.sketch.<wort>.modify`) und Texte des Hauptfensters in `app/src/i18n/{de,en}/main/<paket>.ts` (`main.*`). `app/src/i18n/core.ts` sammelt sie mit je einem Glob; ein Schlüssel, den zwei Teile setzen, bricht beim Laden ab. `de.ts` und `en.ts` bleiben unberührt. Die Ablehnungstexte jedes Codes stehen in `i18n/{de,en}/sketch/invalid.ts`.

# 24 App: Der Regelkern des Änderns

Stutzen, Verlängern, Unterbrechen, Abrunden und Fase schneiden Kurven. Was dabei mit dem Rest der Skizze geschieht, regeln drei reine Dateien ohne Engine und Editor; die Module (23.7) sagen nur, welche Stücke bleiben, und der Kern erledigt alles Übrige für alle gleich:

| Datei | Inhalt |
|---|---|
| `app/src/model/curve-pieces.ts` | exakte Stücke aller Kurvenarten, Parameter und Punkt ineinander. |
| `app/src/model/curve-rewrite.ts` | die Regeln: `splitCurve`, `modifyRefusal`, `formulaUses`, die Eckpunktregel. |
| `app/src/model/curve-cuts.ts` | der Zwischenspeicher der Schnitte und die Suche der Stücke unter dem Zeiger. |

Dazu kommen `corner-build.ts` und `fillet-math.ts` (Ecken, 24.3), `offset-math.ts` und `sketch-transform.ts` (23.7). Nichts hier läuft von selbst: Die Funktionen laufen nur, wenn ein Werkzeug sie für einen ausdrücklichen Klick ruft.

## 24.1 Stücke (`curve-pieces.ts`)

Der Parameter `t` jeder Art ist derselbe wie `CurveCut.t` des Protokolls (21.4), sodass eine Schnittstelle der Engine hier unverändert gilt. Ein Stück ist wieder eine Kurve einer Art, die die Skizze kennt, und liegt genau auf der ursprünglichen Kurve:

| Art | Stück |
|---|---|
| Linie | wieder eine Linie. |
| Kreis | ein **Bogen** (derselbe Kreis, zwei Winkel). |
| Bogen | wieder ein Bogen. |
| Ellipse | ein **Ellipsenbogen**. |
| Ellipsenbogen | wieder ein Ellipsenbogen. |
| Spline | Einfügen der Parameter der Enden als Knoten (Boehm) bis zur Klemmung, die Pole dazwischen bleiben. Das Stück eines Anpassungs-Splines hat wieder zwei Pole mehr als Knoten (dieselbe Zahl einfacher innerer Knoten wie vorher); das Stück eines geschlossenen Splines ist **offen**. |
| Kegelschnitt | rationale de-Casteljau-Teilung seiner Bézier-Kurve, zurück auf die Standardform mit Endgewichten 1: das neue mittlere Gewicht w′ = W1 / √(W0 · W2) ergibt die neue Fülle ρ = w′ / (1 + w′). |

Die Funktionen: `curveGeometry(quelle, id)` (eigene oder projizierte Kurve als `CurveGeom`), `parameterRange`, `wrapParameter`, `pointAt`, `derivativesAt`, `curveEnds`, `nearestParameter` (der nächste Punkt auf der Kurve, mit Newton-Schritten verfeinert) und `curvePiece(g, t0, t1)`. Auf einer geschlossenen Kurve läuft ein Stück von `t0` vorwärts nach `t1` und darf über die Naht gehen; auf einer offenen gilt `t0 < t1`, und Linie, Bogen und Ellipsenbogen dürfen über ihre Enden hinausreichen (Verlängerung). Ein leeres Stück wirft `RangeError`. `pieceKind` sagt, welche Art ein Stück hat (`circle` wird `arc`, `ellipse` wird `ellipseArc`).

## 24.2 Ein Schnitt: `splitCurve`

Eingabe `SplitInput`: `curve`, `pieces` (die Stücke, die bleiben, in Kurvenreihenfolge, mindestens eines), `keep` (das Stück, das die Id behält; Standard: das, das den Anfang hält, sonst das erste), `keepPoints` (Punkte, die bleiben, auch wenn keine Kurve sie mehr braucht: der Eckpunkt, 24.4), `formulaUses`, `projected`.

Ein Ende eines Stücks (`PieceEnd`) ist `{ at: "start" }`, `{ at: "end" }` oder ein Schnitt `{ at: "cut", t, point?, boundary? }`. `point` ist ein vorhandener Punkt, der dort liegt und das Ende wird; fehlt er, entsteht ein neuer Punkt bei `t`. `boundary` ist die Kurve, die das Stück dort begrenzt: Der neue Endpunkt bekommt `pointOnCurve` zu ihr, außer an einem projizierten Bogen (die Werkzeuge binden an ihn nicht von selbst, wie beim Einrasten) oder wo ein Bogen ihn selbst hält (Abrunden).

Die Begriffe: Das **behaltene Stück** behält die Id; jedes andere Stück ist ein **neues Stück** mit neuer Id. Ein Kreis oder eine Ellipse wird ein Bogen oder Ellipsenbogen mit neuer Id, und jeder Bezug darauf wird auf die neue Id umgeschrieben (`rewriteRefs`). Neue Bögen teilen den Mittelpunkt, neue Ellipsenbögen Mittelpunkt und Achsenpunkte mit dem Original.

**Was die neuen Stücke zusammenhält** (`tieRootPieces`): Linien `collinear`; Bögen `equal` (nur wo sie keinen Endpunkt teilen, sonst wäre es redundant); Ellipsenbögen über ihre geteilten Punkte; Splines und Kegelschnitte `tangent` an einem gemeinsamen Punkt, wenn die Kurve dort glatt war. Ist die Kurve mit `fix` festgelegt, bekommen die neuen Stücke ebenfalls `fix` und sonst keine Bindungen.

**Regeln für Abhängigkeiten und Maße** (`ruleOf`; die Auswahl ist erschöpfend über alle Arten, eine Art ohne Regel kompiliert nicht):

| Art | Regel |
|---|---|
| `horizontal`, `vertical`, `parallel`, `perpendicular`, `concentric`, `collinear`, `angle`, `radius`, `diameter`, `majorRadius`, `minorRadius`, `fix` | Lage und Form: gelten für die unendliche Gerade, den ganzen Kreis, die ganze Ellipse, bleiben also beim behaltenen Stück. |
| `coincident`, `distanceX`, `distanceY` | bleiben; fällt ein Punkt weg, geht sie mit ihm (das Entfernen erledigt das). |
| `equal` | Bei Linien ist es die Länge (Ausdehnung): fällt. Bei Kreisen, Bögen, Ellipsen die Radien (Form): bleibt. |
| `arcLength`, `midpoint` | Ausdehnung: fallen. |
| `distance` | Mit einer Bezugsgröße die Länge der Linie: fällt. Mit zweien ein Abstand von der unendlichen Geraden oder dem ganzen Kreis: bleibt. |
| `pointOnCurve` | Liegt der Punkt jetzt am Ende eines Stücks, ist sie überflüssig und fällt. Bei Linie, Bogen und Ellipsenbogen bleibt sie beim behaltenen Stück (unendliche Gerade, ganzer Kreis, ganze Ellipse). Bei Spline und Kegelschnitt hält sie den Punkt nur im Parameterbereich: Sie geht zu dem Stück, auf dem der Punkt liegt, und fällt, wenn er auf dem Weggeschnittenen liegt. |
| `tangent` | Am Gelenk (die Kurven enden an einem Punkt oder an zwei durch `coincident` verbundenen) folgt sie dem Stück, das dieses Ende noch hat, und fällt, wenn das Ende weg ist. Ein Tangential, das kein Gelenk ist (eine Linie an einem Kreis), ist Lage und bleibt. |
| `symmetric` | als Spiegellinie (dritter Bezug): bleibt. Als Kurvenpaar: siehe unten. |
| `offset` | bleibt unverändert stehen. Ob es nach dem Schnitt noch hält, entscheidet der Löser (22.6); kann er das Ende nicht halten, lehnt er die Änderung ab und nennt das Maß. |

Was fällt, steht in `SplitResult.dropped` (`droppedBy`: die Abhängigkeiten und Maße, die vorher da waren und nachher nicht mehr; eine `coincident`, deren Punkte alle weg sind, zählt nicht). Die Punkte, die keine Kurve und keine Anordnung mehr braucht, gehen mit allem, was sie nennt; Punkte, auf die eine Anordnung verweist, werden nie entfernt.

**Spiegelbilder und Anordnungen ändern sich mit.** Eine Kurve, die eine `symmetric`-Abhängigkeit zu einer anderen hält, wird gleich geschnitten (Spiegeln ist eine Involution, beide Seiten sind erlaubt); die neuen Stücke werden neue Spiegelpaare mit neuer `symmetric`. Ist die geschnittene Kurve die Quelle einer Anordnung, wird jede nicht unterdrückte Stelle gleich geschnitten; die neuen Stücke werden neue Quellen der Anordnung mit je einer Kopie an jeder Stelle (`index` bleibt). Die Punkte der Kopien sind Bilder der Punkte der Quelle und bekommen keine eigenen Abhängigkeiten. Die neuen Kopienstücke gehören zum Schritt des Schnitts, nicht zu dem der Anordnung.

**Ablehnungen** (alle mit Code, 23.4): projizierte Geometrie, ein Text, die Kopie einer Anordnung, ein Kegelschnitt, dessen Fülle `rho` eine Formel ist (`modifyRefusal`, auch für die Anzeige beim Überfahren, bevor geklickt wird; die Prüfung gilt auch für jedes Spiegelbild und jede Kopie, die sich mitändern würde). Dazu `patternValues` oder `patternNoRoom`, wenn eine Anordnung mit den neuen Stücken mehr Werte kopieren würde, als die Skizze erlaubt (`checkPatternRoom`), und `modifyFormulaInUse`, wenn ein wegfallendes Maß von der Formel eines Werts benutzt wird, der bleibt (`checkFormulaUses`). Fehlerhafte Eingaben (unbekannte Ids, Stücke außer der Reihe) sind einfache `Error` und damit `MalformedInput` (23.4).

## 24.3 Die Eckpunktregel

Beim Abrunden und bei der Fase fragt `cornerPointRule(s, [a, b], eckpunkte, art)`, ob der Eckpunkt zwischen den Kurven stehen bleibt. Der Eckpunkt ist ein gewöhnlicher Skizzenpunkt mit je einem `pointOnCurve` zu beiden Nachbarn; keine Rundung speichert, wo sie relativ zu den Kurven liegt.

- **Fase:** immer. Ihre Maße sind Abstände von ihm.
- **Abrunden:** nur wenn etwas den Eckpunkt an andere Geometrie bindet **und** beide Kurven einen Punkt über ihr neues Ende hinaus tragen können. Gebunden heißt: eine Abhängigkeit oder ein Maß am Eckpunkt, die etwas anderes nennen als die beiden Kurven und die Eckpunkte selbst; eine andere Kurve, die einen Eckpunkt benutzt; eine Anordnung, die auf ihn verweist. Tragen können Linie, Bogen, Kreis, Ellipsenbogen und Ellipse (ihre unendliche Gerade, ihr ganzer Kreis, ihre ganze Ellipse); ein Spline oder Kegelschnitt hält einen Punkt nur innerhalb seines Bereichs, dort kann der Eckpunkt nicht stehen bleiben, und was ihn hält, fällt.
- Sonst fällt der Eckpunkt mit den abgeschnittenen Teilen; ein Maß, das Formeln benutzen, lehnt die Änderung dann ab.

`keepCorner(draft, regel, [a, b])` hält den Eckpunkt nach dem Schneiden beider Nachbarn: Die Eckpunkte werden zu einem (dem ersten), die Koinzidenz zwischen ihnen geht, und der Punkt bekommt `pointOnCurve` zu jedem behaltenen Stück, sodass er im Schnittpunkt der Verlängerungen bleibt. `trimCorner` und `finishCorner` (`corner-build.ts`) schneiden beide Kurven an ihren neuen Enden; die Geometrie von Rundung, Fase und Verschmelzkurve rechnet `fillet-math.ts` in der App, weil die Startlage schon beim Bewegen des Zeigers gebraucht wird. Genau wird das Ergebnis erst im Löser: Der Bogen ist tangential an beiden Kurven mit einem Radiusmaß.

Die Lage der Rundung: Für Linie, Kreis und Bogen als Kreis geschlossen (`tangentCircles`, das Problem des Apollonius), für jedes andere Paar (Ellipse, Ellipsenbogen, Spline, Kegelschnitt) mit einem Newton-Verfahren auf den zwei Kurvenparametern. Welcher der bis zu acht Kreise gemeint ist und welcher Teil jeder Kurve bleibt, entscheidet der Zeiger: der Weg „behaltener Teil von A, Rundungsbogen, behaltener Teil von B“ muss glatt sein, und der Zeiger wählt den Kreis, dessen Berührpunkte der Stelle am nächsten liegen. Der Rundungsbogen ist immer der kurze (weniger als eine halbe Drehung). Abgelehnt wird mit `filletTooLarge` (kein Kreis dieses Radius oder eine Kurve zu kurz für den Berührpunkt), `filletTangent` (die Kurven berühren sich dort schon tangential), `cornerNoCorner` (dieselbe Kurve zweimal, eine Kurve ohne Enden, parallele Linien, Kurven, die sich an der Ecke kreuzen). Die Fase gibt es nur für Linien (`chamferNotLines`).

## 24.4 Spline-Enden im Normalisierer

Eine Skizze wird nach jeder Änderung normalisiert (`sketch-normalize.ts`). Für Anpassungs-Splines legt der Normalisierer `spline.ends` (`model/sketch-shapes/spline.ts`) fest, welche Marke jedes Ende trägt (`endMarks`):

- `"cut"` bleibt `"cut"`: Die Krümmung, die die Kurve beim Schneiden dort hatte, ist ihre Form; nichts hält sie, nichts darf sie wegnehmen.
- Ein Ende, das eine andere Kurve tangential hält, ist `"free"`; sobald das Tangential geht, hat es wieder die natürliche Endbedingung.
- Jedes andere Ende hat keine Marke, ebenso jeder Spline, der kein offener Anpassungs-Spline ist.
- Eine Kopie (Spiegelbild, Kopie einer Anordnung) hat die Marken ihrer Quelle, was immer sie selbst hält: Die Engine prüft, dass Quelle und Kopie dieselben freien Enden haben.

`splitCurve` schreibt am Schnittende `"free"`, was der Normalisierer wieder wegnähme, sobald kein Tangential das Ende hält: Die Kurve bekäme die natürliche Endbedingung zurück und änderte ihre Form. Deshalb ruft jedes Schneiden danach `markCutEnds(draft, pieces, result)` (`cutCurve` in `model/cut-input.ts` und `corner-build.ts` tun es): Die Schnittenden des behaltenen Stücks, der neuen Stücke und ihrer Kopien werden `"cut"`; ein Ende, das schon ein Ende der alten Kurve war, behält seine Marke. Ein Kontrollpunkt-Spline bekommt alle Pole neu und braucht keine Marke.

## 24.5 Zwischenspeicher und Suche (`curve-cuts.ts`)

Die Werkzeuge Stutzen, Verlängern, Unterbrechen und die Eckwerkzeuge brauchen die Schnitte der Kurven, aber nicht bei jeder Mausbewegung eine Frage an die Engine.

`CurveCutsCache` hält die Antwort auf `sketch.curveOps` (`cuts`) **einmal je Skizzenstand**:

- Der Schlüssel ist der übernommene Stand der Ansicht (`SketchEditor.getView()`, solange `view.preview` falsch ist). Er ändert sich genau dann, wenn sich die Skizze ändert, auf der der Editor aufbaut: eine Änderung, Rückgängig, Wiederholen, eine Formel, die die Skizze bewegt hat. Ein neuer Schlüssel vergisst die alte Antwort.
- `get(schlüssel, frage)` fragt einmal; fragt man mit demselben Schlüssel, während die erste Frage läuft, kommt dasselbe `Promise` zurück.
- Ein Fehler der Engine (`reason: "engine"`) wird **nicht** gespeichert, die nächste Frage fragt wieder. Ein Problem der Skizze (`reason: "problem"`) wird mit dem Stand gespeichert.
- `current(schlüssel)` liefert die Antwort, wenn sie da ist, sonst `null` (der Zeiger zeigt dann noch kein Stück). `clear()` vergisst alles (das Werkzeug endet).

Aus der Antwort rechnet `curve-cuts.ts` lokal: `cutsOf(alle, kurve)`; `curveUnderPointer` (die Kurve, die dem Zeiger am nächsten liegt, innerhalb einer Toleranz, die das Werkzeug aus der Pickweite in Pixeln und dem Maßstab der Ansicht in mm umrechnet; eigene und, wenn gewünscht, projizierte Kurven); `dividingCuts` und `pieceAround` (das Stück um den Zeiger, für die Vorschau); `trimPieces` (die Stücke, die bleiben; `null` heißt `trimNoCut`), `breakPieces`; `nearerEnd`, `extensionHit` und `extendPieces` (`null` heißt `extendNoHit`). Aus einem Schnitt wird das Ende eines Stücks mit `t`, dem vorhandenen Punkt, der dort liegt (ein T-Stoß an einem Ende), und der Kurve, die begrenzt. Gerechnet wird nur für die Kurve unter dem Zeiger und nur, um zu zeigen und beim Klick zu übergeben.

# 25 App: Befehle, Feldfehler und Hinweise der Ändern-Werkzeuge

Dieses Kapitel beschreibt, wie ein Skript oder ein Werkzeug von den Ändern-Modulen (Kapitel 23) hört: über Befehle, über Fehler an einem Wert und über Hinweise nach dem Schritt.

## 25.1 Die Befehle der Ändern-Module

`defineModifyCommands` (`app/src/commands/builtin-sketch.ts`) bietet jedes Modul, das ein `command` hat, als **`sketch.<wort>.modify`** an, wie die Formen als `.add`. Das Wort ist die Id des Moduls mit camelCase statt Bindestrichen (`commandWord`: `pattern-edit` wird `patternEdit`). Ein neues Modul braucht keine Befehlsdatei; sein Titel steht unter `commands.sketch.<wort>.modify` im Katalog (23.8).

| Befehl | Parameter (Kern) |
|---|---|
| `sketch.trim.modify`, `sketch.extend.modify`, `sketch.break.modify` | `curve`, `pieces[]` (je `from` und `to`), `keep?` |
| `sketch.fillet.modify` | `a`, `b`, `radius`, `pickA?`, `pickB?` (eine Ecke je Aufruf) |
| `sketch.chamfer.modify` | `kind` (`equal`, `distAngle`, `twoDist`), `a`, `b`, `distance`, `distance2?`, `angle?`, `pickA?`, `pickB?` |
| `sketch.blend.modify` | `a`, `endA`, `b`, `endB` |
| `sketch.offset.modify` | `curve`, `distance`, `toward?`, `chain?` |
| `sketch.move.modify`, `sketch.copy.modify` | `ids[]`, `dx`, `dy`, `angle?`, `pivot?` |
| `sketch.scale.modify` | `ids[]`, `factor`, `center?` |
| `sketch.patternEdit.modify` | `pattern`, `count1?`, `count2?`, `direction1?`, `spacing1?`, `direction2?`, `spacing2?`, `angle?`, `suppressed?` |

Alle sind nur verfügbar, solange eine Skizze offen ist (`needsOpenSketch`). Der Befehl liest die Parameter mit den Namen und Einheiten des Dokuments (`parseEnvOf`; Werte mit Einheit und Formeln sind erlaubt), baut daraus die Eingabe des Moduls (`command.input`) und ruft `editor.modify(modul, eingabe)`. Die Parameter eines Befehls sind nicht immer die Eingabe des Moduls: Der Befehl `fillet` rundet eine Ecke je Aufruf, und `sketch.offset.modify` kann keine Näherung der Engine mitgeben. Eine Kette mit Ellipse, Ellipsenbogen, Spline oder Kegelschnitt lehnt er darum mit `offsetApproxFailed` ab; das Werkzeug fragt die Näherung vor dem Klick und gibt sie als `approx` mit.

**Antwort.** `{ added, notes? }`:

- `added` sind die angelegten Ids je Art (`SketchIds` in `commands/common.ts`): immer `points`, `lines`, `circles`, `constraints` (Maße stehen bei den Abhängigkeiten), dazu `arcs`, `ellipses`, `ellipseArcs`, `splines`, `conics`, `texts`, `patterns`, wenn etwas davon hinzukam.
- `notes` nur, wenn die Änderung etwas zu sagen hat: die `ModifyNote` des Moduls (23.4). Ein Skript erfährt so, was ein Werkzeug in der Statuszeile zeigt.

```json
{
  "added": { "points": ["p9"], "lines": [], "circles": [], "constraints": ["k12"] },
  "notes": [
    { "kind": "dropped", "items": [ { "id": "d7", "what": "dimension", "kind": "distance", "name": "d3" } ] }
  ]
}
```

**Fehler.** `expectOk` (`commands/common.ts`) übersetzt das Ergebnis des Editors:

| Ergebnis des Editors | Fehler des Befehls |
|---|---|
| `rejected` | `refused`, mit `problem`, `conflicting` und `redundant` in den Details, dazu `explained` (die Ids der beteiligten Abhängigkeiten und Maße, siehe 28.7), wenn der Editor sie genannt hat; die Meldung hängt sie an („ Taking part with it: …“). |
| `engine` | `engine`. |
| `invalid`, `malformed` gesetzt | `invalid_params` (`failParams`): Die Parameter sind falsch, etwa ein Schnitt ohne `t`. |
| `invalid` sonst | `invalid` mit der englischen Meldung; hat die Ablehnung einen Code, stehen `invalidCode` und `invalidParams` in den Details. `commandErrorText` formuliert sie dann in der Sprache des Nutzers (`sketch.reject.invalidCode.<code>`). |

## 25.2 Der Befehl `sketch.curveCuts`

Die Befehle Stutzen, Verlängern und Unterbrechen nehmen die Stücke einer Kurve als Parameter entlang der Kurve (`t`), die nur die Engine sagen kann. `sketch.curveCuts` ist die lesende Seite dazu für ein Skript: Er fragt `sketch.curveOps` (`cuts`) und ändert nichts (`undo: "none"`, kein Rückgängig-Schritt), verfügbar bei offener Skizze.

| Parameter | Bedeutung |
|---|---|
| `curve?` | die Id einer Kurve. Fehlt sie, kommen alle Kurven, die teilnehmen (eigene und projizierte Kanten; Texte nicht). |

Antwort: `{ sketch, curves }`. Je Kurve ein Eintrag `{ curve, cuts, extensions? }` wie in 21.4 (`t`, `x`, `y`, `with`, `kind`; bei Verlängerungen `end` statt `kind`). Jede Stelle trägt zusätzlich **`point`**, wenn an dem Schnitt schon ein Punkt der anderen Kurve liegt (ein T-Stoß an deren Ende): derselbe vorhandene Punkt, den auch die Werkzeuge als Ende des Stücks nehmen (`cutPoint` in `model/curve-cuts.ts`). Fehlt `point`, entsteht ein neuer Punkt. Gibt ein Skript `point` und `with` weiter, schneidet es genau wie das Werkzeug:

```json
{
  "curve": "l1",
  "pieces": [
    { "from": { "at": "start" }, "to": { "at": "cut", "t": 0.4, "point": "p7", "boundary": "l2" } }
  ]
}
```

(Parameter von `sketch.trim.modify`: `l1` behält das Stück vom Anfang bis zur Stelle, an der `l2` sie bei `t` = 0,4 schneidet; `p7` ist der Punkt von `l2`, der dort liegt, `boundary` die Kurve, die das Stück begrenzt. Was dahinter lag, geht.)

Fehler: ein Problem der Engine ist `refused` („The cuts could not be worked out“, mit `problem`); die Engine antwortet nicht: `engine`; eine Id, die keine Kurve mit Schnitten ist: `not_found` mit der Id.

## 25.3 Die Parameterbefehle

Die Befehle des Parameterdialogs stehen in `app/src/commands/builtin-parameters.ts`. Sie antworten mit `{}`, nicht mit `added` und `notes`.

| Befehl | Parameter | Verhalten |
|---|---|---|
| `parameter.comment` | `id`, `comment` | setzt die Notiz eines Parameters, höchstens `MAX_PARAMETER_COMMENT_CHARS` = 500 Zeichen (Unicode-Codepunkte). Ein leerer Text entfernt sie (die App schreibt nie `""`). Zu lang: `invalid_params` mit dem Code `tooLong`, nichts ändert sich. Derselbe Text ist keine Änderung und kein Rückgängig-Schritt. Unbekannte Id: `not_found`. Nur verfügbar, wenn das Dokument Parameter hat. |
| `parameter.favorite` | `id`, `favorite` | setzt oder nimmt die Favoritenmarke (gespeichert wird `favorite: true` oder nichts). |
| `parameter.setModelValue` | `slot`, `value` | setzt einen Wert des Modells außerhalb seines Schritts. `slot` ist `dimension:<skizze>/<maß>` oder `field:<schritt>/<feld>`, wie der Dialog sie auflistet; `value` eine Zahl mit Einheit oder eine Formel über Parameter und Maße. Der Wert behält seine Art. Nicht verfügbar, solange eine Skizze offen ist (sie besitzt ihre Werte, bis sie beendet ist). Unbekannter Slot: `not_found`; nicht lesbarer Wert: `invalid_params`; eine Formel, die sich nicht rechnen lässt: `refused` (Grund `formula_failed`). |
| `parameters.open` | – | bittet das Hauptfenster, den Dialog „Parameter ändern“ zu öffnen (für die S-Suche; die Werkzeugleiste öffnet ihn auf demselben Weg). Kein Rückgängig-Schritt, läuft auch bei offenem Dialog. Hört kein Fenster zu: `unavailable` (Grund `no_window`). |

Jeder Befehl, der das Dokument ändert, ist ein Rückgängig-Schritt. Die Rechenlogik steht in `app/src/document/parameters.ts` und `document/model-values.ts`.

## 25.3a CSV-Import und -Export, Automatische Berechnung

Die Befehle stehen in `app/src/commands/builtin-parameter-table.ts` (`defineParameterTableCommands`, aufgerufen in `commands/index.ts`):

| Befehl | Parameter | Verhalten |
|---|---|---|
| `parameters.exportCsv` | `separator?`, `fileName?` | schreibt die **Benutzerparameter** (Name, Einheit, Ausdruck, Kommentar, Favorit) als CSV über die Brücke `tables.save` des Desktops (Speichern-Fenster des Systems; die Seite nennt nie einen Pfad). Antwort `{saved, name, path, count}` oder `{saved:false}` bei Abbruch. Kein Rückgängig-Schritt. Nicht verfügbar ohne Desktop (`needs_desktop`) oder ohne Benutzerparameter (`no_parameters`). Fehler: `refused` mit `details.reason` `write_failed` (mit `exportError`) oder `too_large`, `unavailable` mit `bridge_refused`. |
| `parameters.importCsv` | `csv`, `dryRun?` | liest den Text einer Tabelle ins Dokument, **ein** Rückgängig-Schritt (die Gruppe des Befehls, ein Commit). Mit `dryRun` nur der Plan. Antwort `{applied, added, updated, unchanged, skipped, rows[{line, name, result, reason?}]}`. Eine unlesbare Datei ist `invalid_params` mit `path: "csv"` und dem Code `unclosedQuote`, `tooManyRows`, `empty` oder `noColumn`. |
| `parameters.apply` | `changes[{target, id, value}]` | setzt mehrere Werte zusammen (`target` `parameter` oder `model`), **ein** Rückgängig-Schritt, alles oder nichts: scheitert eine Änderung (auch erst im Zusammenspiel), ist es `refused` mit `details.reason: "changes_refused"` und `failures[{index, id}]`. Modellwerte bei offener Skizze: `unavailable` (`sketch_open`). |

**Module** (`app/src/parameters/`):

| Datei | Inhalt |
|---|---|
| `csv-table.ts` | Die Textschicht: `parseCsv` (Kennung, `sep=`-Zeile, Trennzeichen aus der Kopfzeile, Anführungszeichen, CR, LF, CRLF, leere Zeilen; Fehler `unclosedQuote`, `tooManyRows` bei `MAX_CSV_ROWS` = 1001), `serializeCsv` (CRLF, Kennung wahlweise), `guardCell`/`unguardCell` (Schutz vor Formeln nach OWASP: ein Hochkomma vor `=`, `+`, `-`, `@`, Tab, CR, auch hinter Leerzeichen; beide Richtungen sind genaue Umkehrungen, auch für Text, der schon mit Hochkomma und Formelzeichen beginnt). |
| `parameter-csv.ts` | Die Spalten (`PARAMETER_COLUMNS`, deutsche und englische Kopfwörter, Fusions `Comments`, `Value` als Ausdruck, wenn `Expression` fehlt), `parametersToCsv`/`parametersCsvBytes` (nur Benutzerparameter), `readParametersCsv`, `decodeCsvBytes` (UTF-8, sonst windows-1252 wie Excels einfaches CSV), `favoriteOf`, `unitKindOf`. |
| `parameter-import.ts` | `planParameterImport(doc, records)`: der Plan je Zeile (`add`, `update`, `same`, `skip` mit Grund) auf einer Arbeitskopie (`new DocumentStore(doc, {validate:false})`); eine fehlgeschlagene Zeile wird nach den anderen erneut versucht, solange eine Runde etwas angewendet hat (Reihenfolge egal, Kreise werden gemeldet). `applyParameterImport` macht denselben Plan gegen den echten Speicher und schreibt das Ergebnis mit **einem** `commit`; `counterAdjusted` hebt vorher die Zähler der Ids auf die des Speichers (ein Undo gibt keine Id zurück). |
| `value-changes.ts` | `simulateChanges` (die Warteschlange auf einer Arbeitskopie, Ergebnis je Änderung) und `applyValueChanges` (alles oder nichts, ein Commit). |

**Warteschlange im Dialog.** `ParametersDialog.tsx` hält `pending` (Text je Zeilenschlüssel). `queueState` (`screens/main/parameters-table-model.ts`) lässt nur Texte gelten, die vom Wert der Zeile abweichen, und simuliert die ganze Warteschlange gemeinsam: daraus kommen die Vorschauwerte (alter Wert durchgestrichen, neuer) und die Fehler einer Änderung, die nur zusammen mit den anderen scheitert. Veraltete Einträge (Zeile weg, Undo brachte den alten Text) fallen im Render heraus. Nur Ausdrücke werden vorgemerkt; Namen, Kommentare, Favoriten, Anlegen, Kopieren und Löschen sind sofortige Schritte. `ParametersTableDialogs.tsx` enthält `ImportSummary` (die Zusammenfassung vor dem Import) und `CloseConfirm` (Berechnen und schließen / Verwerfen und schließen / Zurück).

**Dateien am Desktop.** Eigene Kanäle `table-save` und `table-open` (`app/src/files/table-file-types.ts`, `desktop/src/files/table-ipc.ts`, `table-main.ts`, Brücke `tables` in `preload.ts`), nicht der Export-Dialog (`EXPORT_FORMATS` bleibt bei `bom-csv`). Wie beim Export: nur der Hauptframe der eigenen Seite, Argumente werden im Hauptprozess erneut geprüft (UTF-8 ohne NUL, höchstens `MAX_TABLE_BYTES` = 1 MiB, Namensvorschlag ohne Ordner, Beschriftungen), kein Pfad von der Seite, die Endung ist `.csv` (Lesen auch `.txt`), atomares Schreiben, ein Fenster fragt nur eine Sache zugleich, Fehler tragen nur den Dateinamen. Die Zeilen-Grenze (1001 Zeilen) und die Größe sind zusätzliche Grenzen gegen große Dateien.

Tests: `tests/unit/parameters/` (CSV-Schicht, Spalten, Import, Änderungen), `tests/unit/commands/parameter-table-commands.test.ts`, `tests/unit/screens/parameters-queue.test.ts`, `tests/unit/files/table-ipc.test.ts`, `tests/unit/ui/parameters-dialog.test.ts`; Ende-zu-Ende `tests/e2e/specs/parameters-table.spec.ts`.

## 25.4 Feldfehler im Werkzeug (`fieldNote`)

Ein Wert, der als Zahl lesbar ist, kann trotzdem nicht zur Geometrie passen: ein Radius, der an der Ecke nicht untergebracht werden kann, ein Versatz, der eine Kopie umdrehen würde. Das Werkzeug sagt es mit `Tool.fieldNote?(id)` (`screens/sketch/tool.ts`):

```ts
import { BaseTool, fieldNoteOf, type FieldNote } from "../tool.ts";

override fieldNote(id: string): FieldNote | null {
  if (id !== "filletRadius") return null;
  try {
    planFillet(this.ctx.view(), /* … */ this.radius());
    return null;
  } catch (e) {
    // e.g. Invalid("…", "filletTooLarge"): the code and its numbers become the note
    if (e instanceof Invalid) return fieldNoteOf(e);
    throw e;
  }
}
```

- `FieldNote` ist `{ code, params? }`: ein Ablehnungscode aus `INVALID_CODES` mit den Zahlen, die sein Text nennt. `fieldNoteOf(e)` baut ihn aus einer `Invalid`; eine `Invalid` ohne Code gibt `null`, denn es gäbe keinen Text.
- Die Sitzung fragt das Werkzeug **bei jedem Zustand für jedes gezeigte Feld** (Taste, Zeigerbewegung). Die Prüfung muss billig sein; das Werkzeug merkt sich das Ergebnis (Beispiel: `evaluate` in `screens/sketch/modify/offset.ts`).
- Liest sich der Text nicht als Wert, zeigt das Feld den Lesefehler. Eine Notiz kommt **nie zusammen** mit einem Lesefehler (`TypedFieldState.note` in `session.ts`).
- Das Feld wird rot (`aria-invalid`) und zeigt in einer reservierten Zeile den Text `sketch.reject.invalidCode.<code>` (`SketchOverlay.tsx`). Eigene Texte braucht die Notiz nicht.
- Solange eine Notiz steht, übernimmt nichts den Wert: nicht Enter im Feld, nicht ein Klick bei offenem Feld (er steht für Enter) und nicht Enter ohne offenes Feld (`hasNote` in `session.ts`). Das Werkzeug sperrt nichts selbst.
- Das Werkzeug prüft beim Übernehmen trotzdem noch einmal, falls `finish()` direkt kommt: eine Ablehnung dann über `ctx.run` (Beispiel `OffsetTool.commit`).

## 25.5 Hinweise nach dem Schritt (Statuszeile)

Ein Hinweis ist eine kurze, ruhige Zeile in der Hinweisleiste, die an die Stelle der Aufforderung tritt, bis zum nächsten Klick oder zur nächsten Taste. Er sagt etwas über einen Schritt, der gelungen ist.

`ctx.notify(notice)` nimmt eine `Notice`: eine `NoticeId` oder `NoticeLines` (`{ id: "lines", lines }`, jede Zeile ist eine `NoticeId` oder eine `ModifyNote`). Feste Hinweise (`NoticeId`): `alreadyFixed`, `noDistance`, `fixedReference`, `fixedConstraint`, `noTangentCurve`, `tangentCurveTaken` und `approxNotLinked` („Die Kopie ist eine feste Näherung und nicht mit der Quelle verknüpft: Ändert sich die Quelle, folgt sie nicht.“).

```ts
this.ctx.done();
// Always AFTER done(): done() goes back to selecting, which clears the notice.
notifyOutcome(this.ctx, outcome, notLinked ? ["approxNotLinked"] : []);
```

`notifyOutcome(ctx, outcome, fixed)` (`screens/sketch/tool.ts`) macht aus dem Ergebnis einer gelungenen Änderung den Hinweis: nichts, wenn es nichts zu sagen gibt; ein einzelner fester Hinweis bleibt eine einfache `NoticeId`; sonst `NoticeLines` mit den festen Hinweisen zuerst und danach den `notes` des Ergebnisses. Die Leiste zeigt jede Zeile für sich, nichts wird abgeschnitten (`SketchMode.tsx`). Der Hinweis verschwindet mit dem nächsten Klick oder Tastendruck; ein Werkzeug, das aktiv bleibt (Stutzen, Dehnen, Unterbrechen), ruft `notifyOutcome` gleich nach dem Schritt auf, die Werkzeuge, die danach zum Auswählen zurückkehren, erst nach `ctx.done()`.

Die Worte stehen in `screens/sketch/notice-text.ts`: eine feste Zeile aus `sketch.notice.<id>`, eine `ModifyNote` über `modifyNoteText` (`model/texts.ts`): `dropped` als „Entfallen: d0 (Länge), Mittelpunkt“ (die Liste getrennt mit `sketch.dropped.separator`; ein Maß mit Namen und Art, eine Abhängigkeit mit ihrem Wort), `offsetOpen` als „Kontur nicht geschlossen: An einer Ecke neben einer angenäherten Kurve treffen sich die Kopien nicht.“

Ein neuer Hinweis: die Id in `NoticeId` ergänzen und den Text unter `notice.*` in die eigene i18n-Datei des Pakets schreiben (Deutsch und Englisch); der Schlüssel darf nicht doppelt zu `design.ts` und `modify-seam.ts` stehen.

# 26 Protokoll: Abhängigkeiten, Erklärung und Vorschläge

Dieses Kapitel gehört zu den Abhängigkeiten der Skizze. Es beschreibt, was das Protokoll 9 dafür kennt. Die Versionsnummer bleibt 9; die neuen Arten gehören zu `documentFormat` 3 (3.14). Die Quelle ist `protocol/engine-protocol.json` (die Texte stehen dort im Feld `doc`; die Dateien `engine-protocol.schema.json`, `document.schema.json` und `app/src/engine/generated/protocol.ts` entstehen daraus mit `protocol/generate.mjs`).

## 26.1 Neue Arten von Abhängigkeiten

`GeometricConstraint.kind` kennt jetzt fünfzehn Arten: `coincident`, `pointOnCurve`, `horizontal`, `vertical`, `parallel`, `perpendicular`, `equal`, `fix`, `tangent`, `midpoint`, `concentric`, `collinear`, `symmetric` und neu `curvature` und `polygon`.

| Art | `refs` | Bedeutung |
|---|---|---|
| `curvature` | Kurve, Kurve | Zwei Kurven mit Enden (Linie, Bogen, Ellipsenbogen, offener Spline, Kegelschnitt) laufen an einem gemeinsamen Endpunkt mit gleicher Tangente und gleichem Krümmungsvektor ineinander über (G2). Das Wort „gemeinsam“ gilt wie bei `tangent`: dieselbe Punkt-Id oder Punkte, die `coincident` verbindet. Bogen und Bogen: gemeinsamer Endpunkt und gleicher Mittelpunkt. |
| `polygon` | Kreis, Linie 1 … Linie n (n ≥ 3) | Ein regelmäßiges Polygon: Die Linien sind eigene Linien der Skizze in Kettenreihenfolge, die Ecken liegen auf dem Kreis, alle Seiten sind gleich lang. Die Engine nimmt sie als n Gleichungen „Punkt auf Kreis“ und n − 1 Gleichungen „gleiche Länge“; ein Konflikt nennt das Polygon, nie einen Teil davon. |

Fehler beim Lesen: Eine Kette, die nicht in dieser Reihenfolge geschlossen ist, weniger als drei Linien, ein erster Bezug, der kein Kreis ist, und eine doppelt genannte Linie oder Ecke sind `bad_document`. Eine Krümmung einer Kurve mit sich selbst oder zweier Linien ist ebenfalls `bad_document`; was die Engine nur nicht abbilden kann (kein gemeinsamer Endpunkt, Kreis, Ellipse, geschlossener Spline), ist das Problem `sketch_unsupported` der Skizze. Eine Linie mit Bogen, Ellipsenbogen oder Kegelschnitt wird angenommen, lässt sich aber nicht lösen (ihre Krümmung ist nie 0): Die Engine meldet `sketch_conflicting` mit dieser Abhängigkeit.

Das Dokument speichert beide Arten wie jede andere Abhängigkeit (`SketchStep` mit der Art `constraint`). Die App schreibt ein Polygon als **einen** Eintrag `polygon`, nicht mehr als Einzelgleichungen (Kapitel 28.5).

## 26.2 `sketch.solve`: neue Anfragefelder

| Feld | Bedeutung |
|---|---|
| `explain` | Id einer Abhängigkeit oder eines Maßes, das neu ist. Ist die Skizze danach redundant oder widersprüchlich, sucht die Engine die kleinste Menge der anderen Abhängigkeiten und Maße, die zusammen mit dieser die Redundanz oder den Widerspruch ergibt. Nur eine Diagnose: Zustand und Listen `conflicting` und `redundant` bleiben wie ohne das Feld. Eine Id, die es nicht gibt, ist `bad_message`. Die Suche bricht nach 1 s ab. |
| `proposals` | Ids von Abhängigkeiten (keine Maße), die nur Vorschläge sind, in der Reihenfolge ihrer Wichtigkeit, jede höchstens einmal. Nie zusammen mit `drag` (`bad_message`). |

`explain` hat zwei Ausnahmen. Erstens: Eine Skizze, deren Lösung scheiterte, obwohl der Löser nichts nannte (Zustand `failed` ohne Namen, zum Beispiel ein Vertikal neben einem Horizontal gegen ein Winkelmaß von 89,7°), wird durch Lösen untersucht. Findet sich ohne die neue Abhängigkeit eine Lösung und eine Menge, ist die Antwort `conflicting` mit der Menge in `explained`. Zweitens: Eine gelöste Skizze, deren Diagnose an der gelösten Geometrie eine Redundanz nennt, die die Diagnose an der gezeichneten Geometrie nicht sah (ein Senkrecht neben einem Horizontal und einem Vertikal auf leicht schief gezeichneten Linien), wird dort als redundante untersucht: Der Zustand bleibt `solved`, `explained` nennt, was die neue Abhängigkeit an der Lösung wiederholt.

Ohne `explain` (ein Neuaufbau mit `model.sync`, eine Änderung, die nichts nennt) wird nur eine Lösung untersucht, die eine Kurve zusammenfallen ließ (27.3, `explainCollapse`): Zwei oder mehr Abhängigkeiten, die eine Kurve gemeinsam auf nichts schrumpfen lassen (Horizontal und Vertikal auf einer Linie), werden als `conflicting` mit ihnen in `conflicting` beantwortet, ohne `explained`; das Problem des Skizzenschritts ist dann `sketch_conflicting` mit ihnen als Bezügen. Eine einzelne Abhängigkeit gegen die Form ihrer Kurve (beide Enden einer Linie verbunden) bleibt `failed` mit `sketch_unsolvable` und der Kurve. Jede andere gescheiterte Lösung bleibt ohne `explain` `failed`.

## 26.3 `sketchSolveResult`: neue Antwortfelder

| Feld | Bedeutung |
|---|---|
| `explained` | Die Ids der kleinsten Menge, in Skizzenreihenfolge, ohne die erklärte Abhängigkeit selbst. Sie nennt nur, was beteiligt ist, und schlägt nichts vor. Fehlt, wenn die Suche die Zeit überschritt oder nichts fand. Auch mit Zustand `solved` vorhanden, wenn sich die Redundanz erst an der Lösung zeigt (26.2). |
| `dropped` | Nur mit `proposals`: die Vorschläge, die die Engine ausgelassen hat (leer, wenn alle bleiben), in der Reihenfolge der Anfrage. Geometrie, Zustände und Freiheitsgrade der Antwort sind die der Skizze ohne sie. |
| `proposalsCut` | Nur mit `proposals` und nur wahr: Die Prüfung brauchte mehr als 2 s; die nicht mehr geprüften Vorschläge stehen in `dropped`. |

Die Zeiten sind Festwerte der Engine (Kapitel 27.3). Ein Vorschlag bleibt nur, wenn die Skizze mit ihm weder redundant noch widersprüchlich noch teilweise redundant noch unlösbar wird. Fehlt schon ohne Vorschläge etwas (Skizze redundant oder widersprüchlich), fallen alle Vorschläge weg, und die Antwort ist die der Skizze ohne sie.

## 26.4 Ziehen

`drag` bleibt wie in Kapitel 19 beschrieben. Neu: Ein Widerspruch, der nur entstand, weil ein Ziehziel unerreichbar ist, gilt nicht als Widerspruch. Die Engine diagnostiziert die Skizze dann noch einmal ohne die Ziele. Ist sie danach weder widersprüchlich noch redundant, zieht sie weiter (die Punkte bewegen sich, soweit die Abhängigkeiten es zulassen). Eine Skizze, die auch ohne Ziele widersprüchlich oder redundant ist, wird nicht gezogen (Zustand und Geometrie bleiben wie gesendet).

## 26.5 Nachprüfung nach dem Lösen

Die Engine misst jede Lösung noch einmal mit einfachen Formeln nach (`unsatisfiedBy` in `engine/src/sketch/sketch_solver.cpp`; die Toleranz ist `kSatisfiedTolerance = 1e-6`, in mm, rad oder dem Sinus des Winkels bei Parallel und Senkrecht). Der Grund: planegcs prüft seine eigenen Gleichungen, und eine entartete Lösung kann sie erfüllen, ohne die Abhängigkeit zu erfüllen (ein Senkrecht-Produkt wird 0, wenn eine Linie auf fast nichts schrumpft). Eine solche Lösung gilt nicht als gelöst: Die Geometrie wird auf die Eingabe zurückgesetzt, die nicht erfüllten Abhängigkeiten stehen in `conflicting`, und das Ergebnis trägt `unsatisfied` (`worst`, `residual`). Sind nur innere Gleichungen einer Kurve nicht erfüllt, ist der Zustand `failed`.

Danach prüft die Engine, ob die Lösung eine eigene Kurve, die in der Eingabe eine Größe hatte, auf nichts schrumpfen ließ (`collapsedCurve`, dieselbe Toleranz): eine Linie, deren Enden sich trafen, ein Kreis oder Bogen, dessen Radius, eine Ellipse oder ein Ellipsenbogen, dessen Nebenradius auf 0 fiel, ein Bogen oder Ellipsenbogen, dessen Enden sich trafen, ein Spline, dessen Pole und Durchgangspunkte alle in einem Punkt zusammenfielen (treffen sich nur seine beiden Enden, ist das eine Schleife, kein Nichts), ein Kegelschnitt, dessen Anfang und Ende sich trafen, ein Text, dessen Anker und Richtungspunkt sich trafen (ihr Abstand ist an die Laufweite gebunden, das ist also nur eine Absicherung). Eine solche Lösung wird mit `collapsed` (Kurve und Beschreibung) und Zustand `failed` abgelehnt; die Suchen aus 26.2 machen daraus `conflicting`, wenn sie die Abhängigkeiten finden, die es bewirken.

# 27 Engine: Krümmung, Erklärung, Vorschläge und Verbindungsstellen

Dateien im Ordner `engine/src/sketch/` (neu oder geändert für die Abhängigkeiten):

| Datei | Inhalt |
|---|---|
| `curvature_constraint.hpp/.cpp` | Die eigene Gleichung der Krümmungsstetigkeit. |
| `sketch_explain.hpp/.cpp` | `explainDependency`, `explainCollapse` und `checkProposals` (Erklärung und Vorschläge). |
| `sketch_relations.hpp/.cpp` | Wie jede Abhängigkeit auf Gleichungen des Lösers abgebildet wird; die Verbindungsstellen. |
| `sketch_system.hpp` | `detail::JoinedPoints`, `TangentJoint`, `curveJoint`. |
| `sketch_solver.cpp` | Lösen, Nachprüfung (`unsatisfiedBy`), die Klemme der Freiheitsgrade. |
| `sketch_check.cpp` | Messen jeder Abhängigkeit mit einfachen Formeln (`checkConstraints`). |

## 27.1 Die Krümmungsklasse

Die Krümmungsstetigkeit (G2) ist eine **eigene Zeile** des Lösers, keine Zusammensetzung aus vorhandenen. In `curvature_constraint.hpp` steht die Regel:

- Der Krümmungsvektor am Ende einer Kurve C ist K = (C″ − (C″·t) t) / |C′|² mit t = C′ / |C′|. Er hängt nicht von der Laufrichtung ab. Die Zeile ist r = (K_a − K_b) · n, n die Normale der gemeinsamen Tangente an der Verbindungsstelle.
- Die Tangente selbst hält eine zweite Zeile (der feste Winkel 0 oder π, wie bei `tangent` an einem gemeinsamen Endpunkt). Eine Krümmungsabhängigkeit gibt dem Löser also zwei Zeilen.
- Bogen und Bogen laufen nicht über diese Zeile, sondern über den gemeinsamen Endpunkt und „konzentrisch“: Zwei Bögen mit gleicher Krümmung an einer glatten Stelle liegen auf einem Kreis, während „gleicher Radius und tangential“ auch eine S-Kurve zuließe.
- Keine neuen Unbekannten: Die Zeile liest nur Parameter, die die Kurven schon haben; der Parameterblock behält Reihenfolge und Größe (die Ergebnisse hängen von den Speicheradressen ab, siehe Kapitel 19.2).
- Der Gradient ist exakt (Vorwärtsmodus mit Dualzahlen, ein Durchgang je Parameter eines Endes), nie eine Differenz. `rescale()` behält den Faktor 1.
- Es ist eine gewöhnliche Gleichung, die mit allen anderen zusammen gelöst wird. Es gibt keinen Mehrgitter-Löser, keine hinzugefügten Knoten oder Punkte, kein Verschieben von Kontrollpunkten nach Schwellen und keine Kurve mit Krümmung als Polynom der Bogenlänge. (Das sind feste Bauregeln; Kapitel 28.8.)

Die unterstützten Kurvenarten sind in `CurveEndKind` aufgezählt: Linie, Bogen, Ellipsenbogen, Spline, Kegelschnitt. Für Spline und Kegelschnitt liest die Zeile die drei Pole nächst der Verbindungsstelle (ein Kegelschnitt ist der rationale quadratische Spline).

## 27.2 Verbindungsstellen: eine feste Regel

Bei `tangent` und `curvature` fragt die Engine, wo zwei Kurven sich an einem Endpunkt treffen. Dafür gibt es **eine** Regel, `detail::JoinedPoints` (`sketch_system.hpp`; die Umsetzung in `sketch_relations.cpp`): ein Union-Find über Punkt-Ids, das alle treibenden `coincident`-Abhängigkeiten über Ketten verfolgt. Feste Bezüge und projizierte Punkte nehmen wie jeder Punkt teil. `curveJoint(s, a, b)` wendet in dieser Reihenfolge an:

1. Ein Ende von a und ein Ende von b sind dieselbe Punkt-Id (Enden von a in der Reihenfolge Anfang, Ende; von b ebenso).
2. Ein Ende von a und ein Ende von b sind durch eine treibende `coincident`-Abhängigkeit unmittelbar verbunden, die erste in Skizzenreihenfolge.
3. Ein Ende von a und ein Ende von b liegen in derselben Gruppe von Punkten, die `coincident`-Abhängigkeiten über Ketten verbinden (drei Kurven an einer Ecke, jede mit demselben Punkt verbunden). Das erste Paar in der Reihenfolge von Regel 1.

Regel 3 kam mit der Code-Prüfung der Abhängigkeiten; Skizzen von früher behalten die Verbindungsstellen der Regeln 1 und 2. Zwei Kurven können sich an beiden Enden treffen (ein D aus Bogen und Spline); der Löser hält die Abhängigkeit an **einer** Stelle, und die Nachprüfung (`sketch_check.cpp`) misst an derselben. Dieselbe Regel benutzt die Planung des Versatzes (`planOffset`). Die App urteilt „diese Kurven teilen einen Endpunkt“ gleich (`app/src/model/constraint-check.ts`).

## 27.3 Erklärung und Vorschläge

Beides steht in `sketch_explain.hpp/.cpp` und wird nur von `solve()` aufgerufen. Beide verändern nur eines: Sie lassen Abhängigkeiten **weg**, um zu diagnostizieren. Sie tauschen keine aus, zeigen keine Vorschau und wählen keinen Ersatz (feste Bauregel, Kapitel 28.8).

**`explainDependency`** sucht die kleinste Menge der übrigen Abhängigkeiten und treibenden Maße, die zusammen mit der erklärten redundant (Zustand `Redundant`) oder widersprüchlich (`Conflicting`) ist.

- Kandidaten sind die Abhängigkeiten und treibenden Maße der zusammenhängenden Gruppe der erklärten (Geometrie, die über Abhängigkeiten, Kurven und Anordnungen verbunden ist; feste Bezüge und feste Geometrie verbinden nichts). Die inneren Gleichungen der Kurven und die Anordnungen gehören zu jeder Diagnose, Abhängigkeiten außerhalb der Gruppe zu keiner.
- Verfahren: ein Löschen mit Halbieren (wie QuickXplain): Einen Block der Kandidaten weglassen und diagnostizieren, ob die erklärte mit dem Rest noch von ihnen abhängt; ist das so, bleibt der Block draußen, sonst wird er geteilt. Das braucht O(k log n) Diagnosen für k von n Kandidaten.
- „Hängt ab“ heißt bei `Conflicting` eine Liste `conflicting`, bei `Redundant` irgendeine Liste (redundant, widersprüchlich oder teilweise redundant über das hinaus, was die Gruppe ohne die erklärte schon hatte).
- `bySolving` gilt für einen Widerspruch, den `solve()` nur durch Messen der Lösung fand (`unsatisfied`) oder eine gescheiterte Lösung ohne genannte Abhängigkeit: Jede Teilmenge wird dann so gelöst wie von `solve()` statt diagnostiziert, und die Gruppe ohne die erklärte muss sauber lösen.
- Zeitbudget `kExplainBudgetMs = 1000` (1 s). Danach gibt es kein `explained`, und die App nennt die Abhängigkeiten wie vorher. Zwischen zwei Diagnosen wird `options.cancelled` abgefragt (`EngineError "cancelled"`).
- Nichts kommt zurück, wenn die Gruppe ohne die erklärte schon redundant oder widersprüchlich ist oder keine Abhängigkeit des Nutzers beteiligt ist (nur innere Gleichungen).
- Eine gelöste Skizze, deren zweite Diagnose (an der gelösten Geometrie) eine Redundanz nennt, wird an der gelösten Geometrie mit Zustand `Redundant` untersucht; der Zustand der Antwort bleibt `Solved`.

**`explainCollapse`** ist die Suche ohne erklärte Abhängigkeit, für eine Lösung ohne Ziehen, die eine Kurve zusammenfallen ließ (`SolveOptions::nameCollapse`, standardmäßig an; die Proben beider Suchen schalten es ab). Kandidaten sind die treibenden Abhängigkeiten der zusammenhängenden Gruppe der Kurve; jede Teilmenge wird gelöst und lässt die Kurve zusammenfallen, wenn sie abgelehnt wird (`failed` oder `conflicting`). Dasselbe Löschen mit Halbieren ergibt eine Menge, aus der keine mehr weggelassen werden kann; zwei oder mehr machen die Antwort zu `conflicting` mit der Menge in `conflicting`. Eine einzelne widerspricht nur der Form der Kurve und wird nicht genannt. Eine Teilmenge, die eine Linie nur wegen ihres Starts schrumpfen ließ (ein Vertikal auf einer genau waagerechten Linie), wird noch einmal mit der um einen halben Radiant gedrehten Linie gelöst (`turnedLine`); löst sie von dort, zählt sie nicht, in beiden Suchen. Gleiches Zeitbudget, Abbruch wird ebenso abgefragt.

**`checkProposals`** gibt zurück, was bleibt (`kept`), was ausgelassen wurde (`dropped`) und ob die Zeit ablief (`cut`). Jede Probe wird so gelöst wie von `solve()` und nach der Diagnose beurteilt, die zu ihrem Zustand gehört, an der gelösten Geometrie.

1. Die Skizze ohne jeden Vorschlag lösen; lehnt `solve()` sie ab oder lässt sie sich nicht lösen, entfallen alle Vorschläge.
2. Mit allen Vorschlägen lösen; ist sie gelöst und nennt keine Liste etwas Neues, bleiben alle.
3. Sonst die auslassen, die planegcs als redundant oder teilweise redundant nennt, und neu lösen (höchstens 3 Runden). Nennt planegcs einen Widerspruch, nennt seine Liste die ganze Gruppe, die nicht zusammenhält, auch Vorschläge, die ohne die anderen passen. Dann werden die Vorschläge in der Reihenfolge ihrer Wichtigkeit halbiert: Eine Hälfte, die die Skizze sauber lässt, bleibt, eine andere wird weiter geteilt, ein einzelner Vorschlag, der es nicht tut, entfällt.
4. „Neu“ ignoriert, was die gelöste Skizze ohne die Vorschläge schon nennt.

Die Proben führen die Abhängigkeiten des Nutzers in Skizzenreihenfolge und danach die Vorschläge in der Reihenfolge der Wichtigkeit; planegcs nennt von gleich beliebten Zeilen die letzte, also zuerst die Vorschläge mit der niedrigeren Wichtigkeit. Zeitbudget `kProposalsBudgetMs = 2000`; die danach noch nicht geprüften Vorschläge gelten als ausgelassen (`proposalsCut`). Auch hier wird `options.cancelled` abgefragt.

## 27.4 Winkelzeile für Parallel und Senkrecht

`parallel` und `perpendicular` laufen als Winkelzeile (`lockedLineAngle`, `addLineAngle` in `sketch_relations.cpp`). Das Prüfmaß ist der Sinus des Winkels. Eine Linie ohne Länge erfüllt beide nie (die Nachprüfung 26.5 lehnt die Lösung ab).

## 27.5 Freiheitsgrade

Mit vollem Rang zählt planegcs Freiheitsgrade = Parameter − nicht redundante Zeilen. Eine innere Gruppe von Bogenregeln, die voneinander abhängen (zwei Bögen, die einen ganzen Kreis bilden), löst es nie auf; die Zählung ist dann um eins zu klein (−1). Ohne Widerspruch ist der Rang hier voll, also ist der wahre Wert 0: `sketch_solver.cpp` (um Zeile 976) klemmt `dof < 0` ohne Widerspruch auf 0. Eine Skizze mit Widerspruch behält die Zählung von planegcs. Was planegcs als teilweise redundant nennt, steht in `partiallyRedundant`; die App zeigt es als „Zum Teil schon festgelegt“ (Kapitel 28.7).

## 27.6 Tests

`engine/tests/unit/sketch_explain_test.cpp` (Erklärung und Vorschläge) und `engine/tests/unit/sketch_satisfied_test.cpp` (Nachprüfung). Die Engine-Tests laufen mit dem Ziel `halfcube-engine-tests`.

# 28 App: Abhängigkeiten als Register, Symbole, Automatik und Diagnose

## 28.1 Ein Modul je Werkzeug (`screens/sketch/constraints/`)

Jedes Abhängigkeits-Werkzeug ist eine Datei in `app/src/screens/sketch/constraints/*.ts`, die ein `DrawToolModule` als Standardwert ausgibt. `draw-registry.ts` findet sie mit `import.meta.glob("./constraints/*.ts")`; ein neues Werkzeug braucht darum nur eine neue Datei. Die Ids stehen als Schnittstellen-Ergänzung in `ConstraintToolIds` (und die Aufforderungen und Hinweise in `DrawPromptIds` und `ConstraintNoticeIds`) im jeweiligen Modul.

```ts
const tangent: DrawToolModule<"tangent"> = {
  id: "tangent", glyph: "cTangent", draws: false,
  order: 1045, repeatable: true,
  toolbar: { group: "constraints", button: true },
  create: (ctx) => new ConstraintTool(ctx, "tangent"),
};
```

Ein Modul sagt nur, wo das Werkzeug steht: `order` (Rang in der Gruppe und in der Reihenfolge der Leertaste), `toolbar.button` (ein kleiner Knopf der Gruppe) oder `toolbar.family` (ein Eintrag des Gruppenmenüs, nach Familie getrennt), `repeatable`. Alle Abhängigkeits-Werkzeuge sind `repeatable` und haben keine Taste. Die Reihenfolge: coincident 1010, horizontal 1020, vertical 1030, fix 1040, tangent 1045, parallel 1050, perpendicular 1060, equal 1070, pointOnCurve 1080, midpoint 1100, concentric 1110, collinear 1120, symmetric 1130, curvature 1140, auto 1200. Acht davon haben einen Knopf, die anderen stehen im Menü.

Die Regeln des Auswählens und der Aufruf der Engine stehen in `constraint-tool.ts`:

- Eine Spezifikation je Werkzeug sagt, welche Wahl als Nächste passt (`judgePick`; die Ansicht hebt nur auf, was passt, ein Klick auf etwas anderes ändert nichts), was die Hinweiszeile bei jedem Schritt fragt und in welcher Reihenfolge die Engine die Bezüge will (`makeConstraint`).
- `constraintMadeFromSelection` wendet dieselben Regeln auf die Auswahl an, die schon da ist: Passt sie, wird die Abhängigkeit sofort gesetzt, die Auswahl danach geleert und das Werkzeug eingeschaltet gelassen; passt sie nicht, wird das Werkzeug eingeschaltet.
- `applyConstraint` fügt hinzu und kann zwei Sonderfälle: `toggleFix` (fest schaltet um; sind alle Gewählten schon fest, wird gelöst, sonst werden die nicht festen fest, ein Rückgängig-Schritt) und `replaceTangent` (Krümmung ersetzt eine Tangente an denselben Kurven; Entfernen und Hinzufügen laufen als **ein** Bearbeiten über `changeConstraints`, damit das Rückgängig einen Schritt braucht).
- Die Regeln der Geometrie (welche Kurven Enden haben, welche sich treffen) stehen in `constraint-ends.ts`; `model/constraint-check.ts` benutzt dieselbe Verbindungsstellen-Regel wie die Engine (27.2).
- Rechtsklick oder Esc ruft `cancelStep` und nimmt nur die letzte Wahl zurück.

Das Werkzeug „Abhängigkeiten automatisch setzen“ (`constraints/auto.ts`, `AutoConstrainTool`) wählt nichts: Seine `launch()` führt `autoConstrainSketch` aus, und das Werkzeug beendet sich selbst.

## 28.2 Auswahlregeln im Überblick

Die Regeln stehen im Code, nicht im Handbuch für Benutzer; die wichtigsten:

- Tangential: Linie mit Kreis, Bogen, Ellipse oder Ellipsenbogen und Kreis/Bogen mit Kreis/Bogen gehen überall; alle anderen Paare nur an einem gemeinsamen Endpunkt, und beide Kurven brauchen Enden. Zwei Linien gehen nicht.
- Krümmung: nur Kurven mit Enden am gemeinsamen Endpunkt; zwei Linien und Linie mit Bogen, Ellipsenbogen oder Kegelschnitt gehen nicht, Linie mit Spline geht.
- Koinzident: Punkt und Punkt, oder Punkt und Kurve (daraus wird `pointOnCurve`). Horizontal und Vertikal: eine Linie.
- Symmetrie: zwei Punkte oder zwei Kurven gleicher Art, die Spiegellinie zuletzt; bei der Auswahl vorab darf sie an beliebiger Stelle stehen.
- Konzentrisch lehnt Paare ab, die schon denselben Mittelpunkt haben.

## 28.3 Symbole in der Skizze

Die Symbole sind HTML-Knöpfe im Überlagerungs-Element (`SketchOverlay.tsx`). Zustand und Rahmen legt `constraint-badge.ts` fest, die Platzierung `viewport/sketch/anchors.ts` (zwei Anker, `#2`, bei Parallel, Senkrecht, Gleich, Kollinear und Symmetrie; das Polygon hat eines in der Mitte seines Hilfskreises). Die Zustände: in Ordnung (schmaler Rahmen), teilweise redundant (gestrichelter Rahmen in der Hinweisfarbe), widersprüchlich oder doppelt (kräftiger roter Rahmen und Eckmarke), gewählt (Ring), Zeiger darüber (dunkler Rahmen).

Der Zeiger über einem Symbol hebt die beteiligten Elemente hervor (`setRelated`); über einer Kurve oder einem Punkt macht er die zugehörigen Symbole dunkel. Die Symbole nehmen **nur im Auswahlmodus** Zeiger und Klick an: Klick wählt, Entf löscht. Mit einem aktiven Werkzeug gehen Klicks durch zur Geometrie. Die Symbolzeichnungen sind eigene (`app/src/ui/glyphs/`, Kapitel 28.8).

## 28.4 Richtungen beim Zeichnen von Linien

`auto-constraints.ts` (Auswahl der Richtung), `snap.ts` (`inferLineEnd`) und `draw/line.ts` setzen beim Zeichnen die passende Abhängigkeit:

- Reihenfolge: waagerecht/senkrecht, tangential, senkrecht, parallel; die erste, die passt, gilt.
- Bezüge: die vorige Strecke oder die Linie, die am Startpunkt endet, und die Bezugslinie (die zuletzt überfahrene Linie).
- Der Fangabstand ist `DIRECTION_TOLERANCE_PX = 7` Bildpunkte, ein fester Wert, **nie** aus dem Zoom (`matchDirection` rechnet mit `pxPerMm`, vergleicht aber in Bildpunkten).
- Die Linie und ihre Abhängigkeit sind **ein** Rückgängig-Schritt. Lehnt die Engine die Abhängigkeit ab, bleibt die Linie, und es gibt keine Meldung.
- Nichts greift bei getippter Länge oder getipptem Winkel oder wenn das Ende auf einem Punkt oder einer Kurve liegt. Bekannte Folge: Am Ende eines Bogens mit waagerechter oder senkrechter Tangente gewinnt waagerecht/senkrecht.

## 28.5 Das Polygon als eine Abhängigkeit

Die Form (`model/sketch-shapes/polygon.ts`) schreibt eine einzige Abhängigkeit `polygon` mit den Bezügen `[Kreis, Linien …]`. Es gibt kein Werkzeug dafür. Das Löschen einer Seite, einer Ecke oder des Hilfskreises entfernt die Regel ganz; die übrigen Seiten bleiben (`tests/unit/model/sketch-polygon-bundle.test.ts`).

## 28.6 „Abhängigkeiten automatisch setzen“

Ein Lauf ist `autoConstrainSketch(editor)` (`model/auto-constrain-run.ts`). Er ist für drei Dinge derselbe: den Befehl `sketch.autoConstrain` (`commands/builtin-sketch.ts`), das Werkzeug der Gruppe und die Einstellung „beim Beenden“.

1. `proposeAutoConstraints` (`model/auto-constrain.ts`) ist eine reine Funktion: Skizze hinein, Vorschlagsliste heraus; keine Engine, kein Dokument, kein Zoom. Die Toleranzen sind feste Zahlen: `AUTO_POINT_TOLERANCE_MM = 0.05` und `AUTO_ANGLE_TOLERANCE_DEG = 0.5`. Kein Wert hängt vom Zoom oder von der Größe der Skizze ab, und keine Einstellung ändert sie.
2. Die Reihenfolge der Vorschläge ist die Wichtigkeit: koinzident, Punkt auf Kurve, horizontal/vertikal, tangential, senkrecht, parallel (als Kette, nicht jede mit jeder), konzentrisch. Nie vorgeschlagen werden gleich, symmetrisch, Mittelpunkt, Krümmung, fest und Maße. Ursprung, Achsen, projizierte Geometrie und Anordnungskopien sind keine Ziele. Das Modul lässt außerdem schon weg, was die vorhandenen Abhängigkeiten und früheren Vorschläge ohnehin sagen.
3. `SketchEditor.propose` (`model/sketch-editor.ts`) legt alle Vorschläge in **einen** Entwurf und ruft `sketch.solve` mit `proposals` auf; der Rest läuft wie jede Bearbeitung und endet als **ein** Rückgängig-Schritt. Antwort: `ProposeOutcome` mit `added`, `dropped` und `proposalsCut`. Kein Vorschlag, keine Anfrage.
4. Hinweise: „n Abhängigkeiten gesetzt.“, „Keine passenden Abhängigkeiten gefunden.“, „Nicht alle geprüft, führe den Befehl erneut aus.“ (`autoNone`, `autoCut`). Hat der Editor kein `propose` (der Ersatz in den Unit-Tests), meldet das Werkzeug `autoUnavailable`, der Befehl `fail("unavailable")`.

Die Einstellung `sketchAutoOnFinish` (`prefs/settings.ts`, Standard `"off"`; Schalter Ein/Aus im Reiter „Skizze“ von `SettingsDialog.tsx`): `workspace.finishSketch()` führt den Lauf vor dem Beenden aus (`provideAutoConstrainOnFinish` in `commands/index.ts`); die Statuszeile sagt „Skizze beendet. n Abhängigkeiten automatisch gesetzt.“ Ein Fehler im Lauf verhindert das Beenden nicht. Die Abhängigkeiten sind ein **eigener** Rückgängig-Schritt (`SketchEditor.propose`), den das Rückgängig des Dokuments nach dem Beenden zurücknimmt. Steht beim Beenden aber eine offene Gruppe von Bearbeitungen (zum Beispiel das Wertfeld eines Maßes), gehört der Schritt zu dieser Gruppe, denn `finishSketch` kann keine Gruppe schließen, die es nicht geöffnet hat (`workspace.ts`, `autoConstrainBeforeFinish`). `finishSketch({ auto: false })` lässt den Lauf aus; das nimmt der Ablauf der Dateien, wenn ein anderes Dokument das offene ersetzt.

## 28.7 Diagnose: Ablehnung und „Zum Teil schon festgelegt“

- `reject-model.ts` baut den Dialog „Abhängigkeit nicht übernommen“ und nennt die Beteiligten aus `explained`: „Widerspricht:“ oder „Schon festgelegt durch:“. Die neue Abhängigkeit heißt „diese Abhängigkeit“. Fehlt `explained` (Zeit abgelaufen), steht die Liste der Engine wie vorher da. Der Dialog zeigt nur an; „Als Referenzmaß anlegen“ gibt es nur bei Maßen. Es gibt keine Vorschau mit vertauschter Abhängigkeit und keinen Ersatzvorschlag.
- `SketchPartlyFixed.tsx` zeigt den Kasten „Zum Teil schon festgelegt: {Liste}. Die Skizze wird trotzdem gelöst.“ unter der Skizzenpalette. Die Liste ist `partiallyRedundant` der Antwort (`status-model.ts`, Zeile 36); der Kasten erscheint nur, solange es Einträge gibt, und das Symbol der Abhängigkeit bekommt den gestrichelten Rahmen (28.3). Die Texte stehen in `i18n/{de,en}/sketch/diagnosis.ts`.
- `SketchEditor.addConstraint` und `addDimension` übergeben `explain` mit der Id der neuen Abhängigkeit oder des neuen Maßes an die Engine; `opts.explain: false` lässt die Suche aus (die Automatik beim Linienzeichnen und das Maß-Werkzeug, die die Ablehnung selbst behandeln). `changeConstraints` erklärt nur, wenn `explain` den Index in `add` nennt, etwa beim Ersetzen von Tangente durch Krümmung. Die Ids kommen als `explained` im Ergebnis `rejected` an.
- Für Skripte gilt dasselbe: `expectOk` (`commands/common.ts`) legt `explained` in die Details des Fehlers `refused` und hängt die Beteiligten an die englische Meldung. Das betrifft `sketch.constraint.add` und `sketch.dimension.add`; Befehle ohne neue Abhängigkeit haben kein `explained`.
- Eine Abhängigkeit, die eine Kurve auf nichts zusammenfallen ließe (Horizontal und Vertikal auf einer Linie, alle Pole eines Splines in einem Punkt), erkennt die Engine nach dem Lösen (`collapsedCurve`, `sketch_solver.cpp`) und lehnt sie ab: `conflicting` mit den Abhängigkeiten, die es bewirken (mit `explain` auch `explained`; ohne, wie beim Neuaufbau, findet sie `explainCollapse`), `sketch_unsolvable` mit der Kurve, wenn eine einzelne Abhängigkeit es bewirkt. Beim Ziehen gilt der Schritt, der eine Kurve zusammenfallen ließe, als nicht gegangen.
- Eine Redundanz, die sich erst an der Lösung zeigt, kommt mit Zustand `solved` und mit `explain` samt `explained`; der Editor übernimmt eine solche Skizze und zeigt `explained` nicht an (der Ablehnungsdialog gilt nur für eine abgelehnte Skizze).
- Ein Horizontal, Vertikal, Parallel oder Senkrecht, das in der Eingabe nicht gilt (um mehr als 1e-4 rad, `kTurnStartRadians`), wird zusätzlich von einem Start aus gelöst, in dem seine Linie schon in die Lage gedreht ist, mit gleicher Länge (`turnedStart`, `sketch_solver.cpp`). Zuerst Horizontal und Vertikal (`turnAlongAxis`), weil sie absolut sind: die Linie dreht sich auf dem kürzeren Weg zur näheren der beiden Richtungen der Achse, um ihr eines festgehaltenes Ende, sonst um ihr eines Ende, an dem anderes hängt (eine andere Kurve, eine andere Abhängigkeit; das Ende, an dem eine Linienkette weitergeht), sonst um ihre Mitte; liegt sie genau quer zur Achse, geht ihr bewegtes Ende (um die Mitte das zweite) bei Vertikal nach +v, bei Horizontal nach +u. Danach Parallel und Senkrecht: die Linie, die nur die Abhängigkeit drehen kann, sonst die, die weniger andere Abhängigkeiten nennen (bei Gleichstand die zweite), um das Ende, das sie mit der anderen Linie teilt, sonst um ihr eines festgehaltenes Ende, sonst um ihre Mitte. Diese Lösung gilt, wenn sie gelöst ist und die Längen der Linien weniger ändert als die Lösung von der Eingabe aus; eine Linie, die sich nur drehen muss, behält ihre Länge genau. Ohne das lässt die Winkelzeile eine Linie, die sich um eine Vierteldrehung dreht, auf etwa das 1,6-Fache wachsen, und Vertikal auf einer (fast) waagerechten Linie verschiebt nur die x-Werte ihrer Enden: genau waagerecht fiel sie auf einen Punkt zusammen (`failed`, die Linie genannt), 0,3° schräg schrumpfte eine 10-mm-Linie auf 0,05 mm; Horizontal auf einer senkrechten Linie ebenso. Horizontal und Vertikal zusammen auf einer Linie fallen von jedem Start aus zusammen und bleiben ein Widerspruch mit beiden (`explainCollapse`). Eine Linie, deren Abhängigkeiten schon gelten (eine gespeicherte Skizze beim Neuaufbau), bekommt keinen zweiten Start; das Ziehen (`dragSteps`) nimmt diesen Weg nicht.

## 28.8 Feste Bauregeln der Abhängigkeiten

Diese Regeln gelten für alle Änderungen an diesem Teil; der Code hält sie ein:

| Regel | Wo |
|---|---|
| Alle Abhängigkeiten sind zweiseitige Gleichungen ohne Richtung. | Löser, Kapitel 27.1 |
| Krümmung ist eine gewöhnliche Gleichung: kein Mehrgitter-Löser, keine Knoten oder Punkte hinzugefügt, keine Kontrollpunkte nach Schwellen verschoben. | `curvature_constraint.hpp` |
| Schwellen beim Fangen und bei der Automatik sind feste Zahlen in Bildpunkten oder mm/Grad, nie aus dem Zoom, lokal gerechnet. | `auto-constraints.ts`, `auto-constrain.ts` |
| Automatisches Setzen ist ein eigener Befehl und setzt nur gewöhnliche Abhängigkeiten. | `sketch.autoConstrain` |
| Die Ablehnung zeigt Beteiligte nur an, ohne Vorschau, ohne ausgewählte Ersatzkandidaten. | `reject-model.ts`, `sketch_explain.hpp` |
| Symbolzeichnungen und die Platzierung sind eigene. | `app/src/ui/glyphs/`, `anchors.ts` |

# 29 Protokoll: Körperschritte

Mit den Körperschritten kamen zwanzig Schrittarten dazu: `revolve`, `sweep`, `loft`, `rib`, `web`, `emboss`, `hole`, `thread`, `box`, `cylinder`, `sphere`, `torus`, `coil`, `pipe`, `pattern`, `mirror`, `thicken`, `constructionPlane`, `constructionAxis` und `constructionPoint`. `extrude` bekam neue Felder. Alles steht in Protokoll 9: Die Versionsnummer blieb, wie bei den Skizzenarten (6.4); die Arten gehören zu `documentFormat` 3 (29.5). Die Quelle sind die Teile unter `protocol/parts/` (6.1).

## 29.1 Teile und Schrittarten

| Teil | Typen | Neue Problemcodes |
|---|---|---|
| `solid/body-operation.json` | Feldgruppe `BodyOperation` | `unsupported_feature`, `cut_misses`, `intersect_empty`, `taper_closes`, `taper_unsupported`, `to_object_misses` |
| `solid/geom-ref.json` | `GeomRef` und seine Varianten, `ConstructionPlaneRef`, `BodyVertexRef`, `OriginAxisRef`, `OriginPointRef` | `reference_unsuitable`, `datum_degenerate` |
| `solid/extrude.json` | `ExtrudeFeature` mit `extent` `twoSides`/`toObject`, `taper`, `taper2`, `distance2`, `startOffset`, `regions`, `toObject` | (siehe `body-operation`) |
| `solid/revolve.json` | `RevolveFeature` | `revolve_zero_angle`, `revolve_axis_crosses` |
| `solid/sweep.json` | `SweepFeature` | `sweep_self_intersects` |
| `solid/loft.json` | `LoftFeature`, `LoftSection`, `LoftRail` | `loft_incompatible`, `rail_off_section` |
| `solid/hole.json` | `HoleFeature`, `HolePlacement`, `HoleStandard`, `CosmeticThread` | |
| `solid/thread.json` | `ThreadFeature`, `ThreadGeometry` | `thread_not_cylinder`, `thread_size_mismatch`, `thread_too_long` |
| `solid/primitive.json` | `BoxFeature`, `CylinderFeature`, `SphereFeature`, `TorusFeature` | |
| `solid/coil.json`, `solid/pipe.json` | `CoilFeature`, `PipeFeature` | |
| `solid/pattern.json`, `solid/mirror.json` | `PatternFeature`, `PatternPlace`, `MirrorFeature` | `pattern_overlap_none`, `pattern_too_many`, `pattern_path_too_short`, `pattern_centre_on_axis`, `pattern_directions_parallel`, `mirror_overlap_none` |
| `solid/rib.json` | `RibFeature`, `WebFeature` | `rib_no_contact` |
| `solid/emboss.json` | `EmbossFeature` | `emboss_outside_face`, `emboss_trimmed` |
| `solid/thicken.json` | `ThickenFeature` | `thicken_failed` |
| `construction/plane.json`, `axis.json`, `point.json` | `ConstructionPlaneFeature`, `ConstructionAxisFeature`, `ConstructionPointFeature` mit je einer Definition je Methode (neun Ebenen, fünf Achsen, sechs Punkte, siehe 33.1) | `datum_point_beyond_curve` (Warnung) |
| `construction/coordinate-system.json` | `CoordinateSystemFeature`, `CoordinateSystemAxesDefinition`, `CoordinateSystemThreePointsDefinition`, `CoordinateSystemGeomRef`, `CoordinateSystemPlaneRef` | |
| `construction/path-position.json` | `PathPosition` mit `PathFractionPosition` und `PathDistancePosition` | |
| `sketch/sketch-project.json` | `SketchProjection`, `ProjectionSource`, `WholeBodyRef`, `ProjectedOrigin` | `projection_empty` |

Jede Art ist eine Variante der Union `Feature` mit `include: ["TimelineStep"]` und `type` als Konstante (6.2).

## 29.2 Die Feldgruppe BodyOperation

Körperbildende Arten nehmen `BodyOperation` mit `include` über. Sie sagt, was der Schritt mit dem Körper macht, den er erzeugt (seinem Werkzeugkörper):

| Feld | Bedeutung |
|---|---|
| `operation` | `newBody`, `join`, `cut` oder `intersect`. |
| `body` | Bei `newBody` die Id des neuen Körpers, sonst die Id des (ersten) Zielkörpers aus einem früheren Schritt. |
| `moreTargets` | Nur bei `cut` und `intersect`: weitere Zielkörper. Bei `newBody` und `join` ist das Feld `bad_document`: Ein Verbinden mit mehreren Körpern würde sein Material in jedem wiederholen oder die Körper zusammenfassen, und das tut nur der Schritt Kombinieren. |

`join`, `cut` und `intersect` beenden nie einen Zielkörper. Ein Zielkörper, den das Werkzeug nicht erreicht, bleibt wie er ist. Erreicht es keinen, scheitert der Schritt mit `cut_misses`; bei `intersect` mit `intersect_empty`, wenn nichts übrig bliebe. Ein Zielkörper, der beim Abziehen in mehrere Stücke zerfällt, bleibt ein Körper.

## 29.3 GeomRef

`GeomRef` nennt eine Ebene, eine Achse oder einen Punkt, auf dem ein Schritt aufbaut. Die Varianten:

- ein Ursprungselement (`OriginAxisRef`, `OriginPointRef`, eine Ursprungsebene),
- ein Konstruktionsschritt (`ConstructionGeomRef`),
- ein Teil eines Körpers über seinen dauerhaften Namen: Fläche, Kante, Ecke (`BodyFaceGeomRef`, `BodyEdgeGeomRef`, `BodyVertexGeomRef`),
- ein Element einer Skizze: Kurve oder Punkt (`SketchCurveGeomRef`, `SketchPointGeomRef`),
- ein Teil eines Koordinatensystems: Ebene, Achse oder Ursprung (`CoordinateSystemGeomRef` mit `step` und `part`).

`ConstructionPlaneRef` ist die Ebene einer Skizze auf einer Konstruktionsebene, `CoordinateSystemPlaneRef` die auf einer Ebene eines Koordinatensystems; beide sind Varianten von `PlaneRef`.

Die Engine prüft einen Bezug in drei Stufen (`engine/src/features/geom_ref.hpp`), passend zu den drei Fragen des Neuaufbaus (7.3):

1. `checkGeomRef` bei `checkDocument`: Was das Dokument allein sagen kann. Eine Art von Bezug, die nie passt (eine Ursprungsachse als Ebene, eine Ecke als Achse), und ein Bezug auf einen Schritt oder ein Element, das es nicht gibt oder das nicht früher kommt, sind `bad_document`.
2. `geomNeeds`: Welche früheren Schritte der Bezug braucht (für `needs`).
3. `resolveGeom` bei jedem Neuaufbau: Die Geometrie, wie die Schritte davor sie hinterlassen haben. Teile von Körpern werden über ihren dauerhaften Namen gefunden (Kapitel 8). Passt das Teil nicht zu dem, was der Schritt braucht, entsteht `reference_unsuitable`; fehlt es oder ist es mehrdeutig, `reference_lost` oder `reference_ambiguous`. Die Engine rät nie, was gemeint war.

`datum_degenerate` meldet ein Konstruktionselement, das aus seinen Bezügen nicht entsteht. Der Grund steht im Feld `Problem.reason` als stabiler Name, nach dem die App ihren Satz wählt (nie nach dem englischen Text); die Zahlen des Satzes stehen in `values`. Die Namen (28): `axis_tilted_out_of_plane`, `axis_beside_plane`, `planes_identical`, `planes_parallel`, `points_coincide`, `points_collinear`, `axis_points_coincide`, `curve_in_plane`, `line_parallel_to_plane`, `curve_misses_plane`, `curve_misses_plane_unmeasured`, `crossing_number_too_large`, `point_at_curve_centre`, `point_no_foot_on_face`, `path_no_length`, `fraction_off_path`, `distance_off_path`, `position_not_found`, `plane_perpendicular_to_axis`, `three_planes_two_parallel`, `three_planes_parallel_to_line`, `curves_identical`, `curves_parallel`, `curves_skew`, `curves_miss`, `lines_skew`, `lines_identical` und `axes_nearly_parallel`. Ein Grund, den die Engine noch nicht benennt, kommt ohne `reason`; die App sagt dann den allgemeinen Satz des Codes. Die Texte stehen in `app/src/i18n/{de,en}/problem/datum.ts` unter `datum_degenerate_<reason>`.

**Rollen, die es nur als Menge gibt.** Die Flächen der Nut eines modellierten Gewindes (`flank+`, `flank-`, `root`, `start`, `end`) kommen in Stücken, deren Zahl mit den Werten des Gewindes wechselt. Ein anderer Schritt darf sie darum nur als Menge nennen, mit dem Namen ohne Stücknummer (`threadSetName` in `app/src/document/kinds/thread.ts`; die App setzt ihn bei jedem Klick in der Ansicht, `storedFaceName` in `steps/common/part-name.ts`). Welche Rollen das sind, sagt `StepData::setOnlyRole` (`feature.hpp`). Ein einzelner Bezug darauf als Ebene, etwa für die Spirale, ist `reference_unsuitable` mit dem Feld `plane.face` (`geom_ref.cpp`, Test `coil_plane_test.cpp`); ein Stück, das es nicht gibt, bleibt `reference_lost`.

## 29.4 Projektionen einer Skizze

`SketchFeature.projections` (Typ `SketchProjection`) hält die Quellen, die in die Skizze projiziert werden: eine Kante, eine Fläche oder ein ganzer Körper (`WholeBodyRef`). Gespeichert werden nur die Quellen. Die projizierte Geometrie rechnet die Engine bei jedem Neuaufbau und schickt sie als `ProjectedGeometry`. Jedes Element trägt ein `ProjectedOrigin` mit dem Index der Projektion (`projection`) und der Quelle in ihr (`source`), aus dem die App erkennt, woher es stammt; ohne beide Felder ist es eine Kante oder Ecke der Fläche, auf der die Skizze liegt. Die Geometrie ist fest im Löser (5.5): Jeder Wert ist eine Konstante, nie eine Unbekannte. `projection_empty` meldet eine Quelle, aus der nichts Neues entsteht.

Die Kanten der Fläche, auf der die Skizze liegt, bestimmt `model::projectFaceEdges` (`engine/src/model/face_geometry.cpp`) für sich: Es kennt nur Linien, Kreise und Kreisbögen. Ellipsen und Splines am Rand der Fläche bringt erst eine Projektion der Quelle `project` hinein (`sketch_project.cpp` kennt sie und überspringt nur die Kanten, die `projectFaceEdges` schon geliefert hat).

**Befehl „Projizieren“.** Das Werkzeug schreibt eine gewählte Kante oder Fläche mit dem Modus `project`, einen ganzen Körper mit `silhouette` (`modeFor` in `app/src/model/sketch-projections.ts`). Kanten dürfen außerhalb der Skizzenebene liegen: `projectEdge` projiziert sie senkrecht und exakt (Linie bleibt Linie, Kreis parallel zur Ebene bleibt Kreis, schräg wird er Ellipse, von der Kante gesehen eine Linie, eine Kante entlang der Normalen ein Punkt; B-Splines behalten ihre Knoten mit projizierten Polen, rationale werden innerhalb von 1e-7 mm durch nicht rationale ersetzt, wo der Kern das kann). Der Umriss eines Körpers (`outlineOf`) kommt aus der exakten Verdeckungsrechnung `HLRBRep_Algo`, nie aus dem Anzeigenetz: Die sichtbaren Kanten teilen eine Hilfsebene in Zellen, eine Zelle liegt im Schatten, wenn die Gerade entlang der Normalen durch sie den Körper trifft, und der Rand der zusammengefassten Schattenzellen ist der Umriss. Messung (Spike `spikes/block4/src/project_spike.cpp`, Doctests `sketch_project_body_test.cpp`): Quader mit allen Kanten r 5 von oben 5,5 ms für die ganze Kette, 4 Linien und 4 Bögen, Abstand zum wahren Umriss 1,8e-15 mm; liegender Zylinder 1,4 ms, 4 Linien. Polygon-HLR auf dem Netz verfehlt denselben Quader um 0,019 mm (Netz 0,05 mm / 20°) bzw. 0,0012 mm (0,005 mm / 5°, 38 ms) und liefert nur Polygonzüge mit Dutzenden bis Hunderten Kanten statt Radien und Mittelpunkten. Linien, Kreise und Bögen sind feste Geometrie im Löser. Ellipsen, Ellipsenbögen und Splines bleiben exakt: Sie werden gezeichnet, sind Einrastziel, begrenzen Bereiche und sind feste Kurven des Lösers, soweit dessen Regeln sie zulassen (5.5, „Bögen, Ellipsen, Splines“). Eine Näherung durch Linien und Bögen wäre ungenau und würde bei jedem Neuaufbau andere Stücke liefern.

Die Ids folgen den dauerhaften Namen (Kopf von `sketch_project.hpp`). Ändert ein Schritt davor einen Wert, rechnet der nächste Neuaufbau die Geometrie unter denselben Ids neu. Fehlt eine Quelle, meldet der Schritt `reference_lost` mit dem Feld der Quelle als Warnung und rechnet den Rest; nichts wird an ihrer Stelle geraten. Ein neues `documentFormat` war nicht nötig: `projections` ist optional und gehört schon zu Version 3 (29.5).

## 29.5 documentFormat

Die Körperschritte kamen mit `documentFormat` **3** (seit 2026-12-11). Heute ist `documentFormat` **8**; geschrieben wird immer die kleinste Version, die reicht, mindestens **4** (3.14). Die Beschreibung der Konstante in `protocol/engine-protocol.json` zählt auf, was jede Version gegenüber der vorigen bringt, darunter alle Arten der Körperschritte in Version 3. Ein Programm, das nur eine ältere Version liest, lehnt eine Datei einer neueren als zu neu ab (`newer_format`, `HC-FILE-005`), nicht als beschädigt; Dateien älterer Versionen öffnen weiter und werden mit der kleinsten gespeichert, die reicht (3.14).

# 30 Engine: Körperschritte

Jede Art ist ein Modul unter `engine/src/features/` (Kapitel 7): `<art>.cpp` mit der Klasse von `FeatureKind` und `HC_REGISTER_FEATURE`, und `<art>_ops.cpp` mit der Kernarbeit ohne Dokument, damit sie sich einzeln messen lässt.

## 30.1 Der Weg eines Schritts

Eine körperbildende Art baut ihren **Werkzeugkörper** und gibt ihn an `applyBodyOperations` (`body_operation.cpp`) weiter. Dort entscheidet `BodyOperation` (29.2), was daraus wird; das Verbinden, Abziehen und Schneiden selbst macht `combine_ops.cpp`. Besteht ein Werkzeug aus mehreren Solids, die sich berühren oder überlappen (Prägen mit Bereichen, die sich eine Kurve teilen; Spiegeln oder Muster mit überlappenden Kopien), gibt `combine_ops.cpp` jedes Solid als eigenes Werkzeug an die Boolesche Operation, die sie dann wie ihre Vereinigung behandelt; OCCT verschneidet die Teile eines einzelnen Arguments nicht miteinander. Getrennt liegende Solids bleiben ein Werkzeug, damit sich Ergebnis und Namen nicht ändern. Wird ein solches Werkzeug ein neuer Körper (`newBody`), vereinigt `uniteMeetingSolids` in `combine_ops.cpp` die sich berührenden oder überlappenden Solids zu einem gültigen Körper, dessen Volumen die Vereinigung ist; die Flächennamen folgen der Historie dieser Vereinigung wie beim Verbinden, und liegen alle Solids getrennt, bleibt der Körper unverändert. So gibt es die vier Wahlen nur einmal für alle Arten. `ToolBodyData` hält, was ein Schritt vor dem Verbinden gemacht hat; das braucht das Muster mit `source: "steps"`.

`replicate.cpp` ist der gemeinsame Teil von Muster und Spiegeln: Eine Art sagt nur, wohin die Kopien kommen (eine `gp_Trsf` je Ort); das Einsammeln der Quellen, die Kopien mit ihren Namen (`naming::transformedCopy`, jeder Name bekommt `@<Kopiewort>`) und ihre Prüfung (gültig, dieselben Flächen und Körper, Volumen mal Maßstabsfaktor hoch drei) sind für alle gleich.

## 30.2 Wege im Geometriekern

Was im Code steht, nicht der ursprüngliche Plan:

| Art | Weg | Dateien |
|---|---|---|
| `extrude` mit Verjüngung | `BRepOffsetAPI_DraftAngle` an den Seitenflächen; wo das nicht geht (freie Kurven), ein `BRepOffsetAPI_ThruSections` | `extrude_taper.cpp` |
| `extrude` mit mehreren Bereichen | Jeder Bereich wird einzeln gebaut (`extrudeShapedRegions`), danach werden die Stücke, die sich berühren, zu einem Körper verbunden; jedes Verbinden wird am ganzen bisherigen Körper geprüft. Zwei Bereiche berühren sich, wenn dasselbe Stück einer Kurve (`LoopCurve::id`) beide begrenzt. Grenzen: `maxExtrudeRegions` = 5000 (Profil und `regions` zusammen; mehr lehnt die Prüfung des Schrittes als `bad_document` ab, `extrude.cpp`; die App prüft es ebenso, `MAX_EXTRUDE_REGIONS`) und `maxTouchingExtrudeRegions` = 256 für die größte Gruppe, die zusammenhängt (`largestTouchingGroup`, vor dem Bauen). Die Zeit wächst mit dem Quadrat dieser Zahl (100 Bereiche etwa 6 s, 255 etwa 46 s, so die Angabe am Protokoll); Bereiche, die getrennt bleiben, kosten je unter einer Millisekunde. Eine größere Gruppe lässt den Schritt mit dem Problem `extrude_too_many_touching` scheitern (`values`: `regions`, `allowed`); es wird nichts gebaut. Text der App: `app/src/i18n/de/problem/extrude.ts` | `extrude_taper.cpp`, `extrude.cpp` |
| `revolve` | `BRepPrimAPI_MakeRevol` | `revolve_ops.cpp` |
| `hole` | Der Werkzeugkörper entsteht mit `BRepPrimAPI_MakeRevol` aus dem Lochprofil | `hole_ops.cpp` |
| `sweep`, `pipe` | `BRepOffsetAPI_MakePipeShell` | `sweep_ops.cpp`, `pipe_ops.cpp` |
| `loft` | `BRepOffsetAPI_ThruSections`; bei Schienen eigene Querschnitte (`loft_rails.cpp`) | `loft_ops.cpp` |
| `coil` | Schraubenlinie aus `HelixBRep_BuilderHelix`, Draht mit `BRepOffsetAPI_MakePipeShell` | `helix.cpp`, `coil_ops.cpp` |
| `thread` (modelliert) | Gewindegang aus der Schraubenlinie, dann `BRepAlgoAPI_Common` mit dem Körper | `thread_model.cpp`, `helix.cpp` |
| `rib`, `web` | Eigener boolescher Weg, Wand für Wand. Nicht `BRepFeat_MakeLinearForm`: Mit einem Bogen beendet es den Prozess (gemessen im Spike) | `rib_ops.cpp` |
| `emboss` | Platte mit der Tiefe, geschnitten mit einem Prisma: `BRepAlgoAPI_Common` | `emboss_ops.cpp` |
| `thicken` | `BRepOffset_MakeOffset` im Verdickungsmodus mit Verbindungsart „Schnitt“; vorher prüft `thicken_net.cpp` Kanten und Ecken der gewählten Flächen, und ein Wert über dem Krümmungsradius oder ein Fall, den der Kern nicht kann, wird als `thicken_failed` abgelehnt, weil der Kern sonst einen falschen Körper ohne Fehler liefert. Flächen, die in einem Winkel aneinanderstoßen, baut `thicken_pieces.cpp` aus Stücken (33.6) | `thicken_ops.cpp`, `thicken_net.cpp`, `thicken_pieces.cpp` |
| `pattern`, `mirror` | Kopien mit `gp_Trsf` (30.1) | `replicate.cpp`, `pattern_ops.cpp`, `mirror_ops.cpp` |
| `constructionPlane`, `constructionAxis`, `constructionPoint` | Reine Geometrie, kein Körper; eine Datei je Methode (33.2) | `construction_def_<methode>.cpp`, `datum_geometry.cpp`, `curve_contacts.cpp` |
| `coordinateSystem` | Reine Geometrie: Ursprung und drei Achsen (33.4) | `coordinate_system.cpp` |
| Projektionen der Skizze | `project`: Kante exakt, Fläche als ihre Kanten; `silhouette`: Umriss über `HLRBRep_Algo`; `intersect`: `BRepAlgoAPI_Section` | `sketch_project.cpp` |

`thread_model.cpp`, `helix.cpp` und `sketch_project.hpp` erklären im Kopf, warum sie so gebaut sind und welche Fälle gemessen wurden.

## 30.3 Benennung

Die Namen folgen `<Schritt-Id>:<Rolle>[:<Herkunft>]`, zum Beispiel `f5:base:<Fläche>` beim Verdicken, wobei `<Fläche>` der dauerhafte Name der gewählten Fläche ist. Dadurch folgt ein Bezug auf das Ergebnis den Namen des Körpers (Kapitel 8). Die Kopien von Muster und Spiegeln hängen `@<Kopiewort>` an. Die Flächen der Nut eines modellierten Gewindes tragen die Rollen aus 29.3; ihre Stücke werden mit `#1`, `#2` … durchnummeriert.

# 31 App: Körperschritte, Dialoge und Konstruktionsanzeige

## 31.1 Ein Ordner je Art, Regeln je Art

Jede Art hat einen Ordner `app/src/steps/<art>/` mit `index.ts`, einem UI-Modul `ui.tsx` und den Hilfsdateien (Befehl, Editor, Formular, Meldungen, `<art>-start.ts`, 10.5). Gemeinsam gebaut sind die Grundkörper (`primitive-common`: `box`, `cylinder`, `sphere`, `torus`), Rippe und Steg (`wall-common`) und die Konstruktionsschritte (`construction-common`). Die Beschreiber entstehen mit `defineStepFromRules` (`app/src/steps/from-rules.ts`): Die Fragen, welche Körper ein Schritt macht und braucht, beantworten die Regeln der Art in `app/src/document/kinds/<art>.ts` (10.4), und das nur einmal. Der Ordner liefert nur Symbol, Werkzeugleiste, Befehle und Dialog. Die Texte stehen in `app/src/i18n/{de,en}/<art>.ts` unter `steps.<art>.*`.

`app/src/document/kinds/` hält auch die gemeinsamen Regeln: `body-operation.ts` (die Wahl und die Zielkörper), `geom-ref.ts` und `refs.ts` (Bezüge prüfen), `plane-ref.ts` (Skizzenebenen), `derive.ts` (was ein Schritt macht und braucht, aus den Regeln abgeleitet) und `reconcile.ts`.

## 31.2 Der Dialograhmen

`app/src/ui/feature-dialog/` ist der gemeinsame Rahmen (12.1). Für die Körperschritte kamen dazu:

- `operation.ts`: die Zeile Ergebnis (`newBody`, `join`, `cut`, `intersect`); eine Art meldet nur, welche sie anbietet. Die Worte stehen unter `featureDialog.operation.*`.
- `targets.ts`: die Wahl der Zielkörper. Verbinden nimmt genau einen, Abziehen und Schneiden einen oder mehrere (`toggledTargets`, `targetsForOperation`).
- `geom-pick.ts`: das Wählen eines Bezugs in der Ansicht.
- `keys.ts`: Enter bestätigt, Esc bricht ab (`useEscapeToCancel`).
- `failure.ts`: die `FeatureFailure` (12.1). Jede Art baut sie in ihrer Meldungsdatei (`<art>-messages.ts`, `messages.ts`, bei Bohrung, Spirale und Leitung im Dialog, bei den Konstruktionswerkzeugen in `construction-common/datum-dialog.ts`) und nennt ihre Überschriften für den freigehaltenen Platz mit `failureReserve(t, art)` (die Konstruktionswerkzeuge rufen `failureReserveOf` selbst). Die Worte stehen unter `steps.<art>.*` (`previewFailedTitle`, `commitFailedTitle`, `previewFailedLead`, `engineTitle`, `invalidTitle` und so fort, bei den Konstruktionswerkzeugen `failedTitle` und `failedEditTitle`), die Codes heißen `HC-<ART>-…` (Rippe und Steg `HC-WALL-`, die Grundkörper `HC-PRIMITIVE-`, die Konstruktionswerkzeuge `HC-CONSTRUCT-`).
- `app/src/steps/common/message-reserve.ts`: die Texte, für die der Platz freigehalten wird: `failureReserve` für den Kasten und für die Meldungszeile die Bausteine `quantityReserve` (was ein Zahlenfeld zu einem nicht lesbaren Text sagt, mit allen Formelfehlern über `expressionReserve`), `namedTexts` und `inUseText` (Namen in realistischer Länge für die Platzhalter).
- Eine eigene Meldung der Spirale: Lehnt die Berechnung die Ebene der Spirale als Bezug ab (`reference_unsuitable` am Feld `plane.face`, etwa eine einzelne Fläche der Nut eines modellierten Gewindes), nimmt `failureText` in `CoilDialog.tsx` statt des Katalogtexts `steps.coil.planeUnsuitable`, denn der Katalogtext spricht von Drehachsen.
- Steigungen der Gewinde: `app/src/steps/common/metric-pitches.ts` hält die feinen Steigungen je Größe, die Bezeichnung nach der Norm (`threadDesignation`) und die größte Steigung, die einen Kern stehen lässt (`maxPitch`: ein Zehntel des Nenndurchmessers); Gewinde und Bohrung benutzen sie gemeinsam. Der Schritt speichert Größe (`M12`) und Steigung getrennt, die Bezeichnung wird nur angezeigt. Im Formular (`steps/thread/form.ts`) ist die Steigung entweder eine der Tabelle (`tablePitch`) oder das Feld `pitch` (`customPitch`); ein gespeicherter Wert außerhalb der Tabelle oder eine Formel öffnet als eigene Steigung und bleibt unverändert, solange sein Text steht. `tests/unit/engine/thread-pitch-native.test.ts` baut die Grenzen mit der Engine. Dieselbe Grenze prüft die Engine (`largestPitch`, `pitchProblem` in `features/thread_ops`), auch beim kosmetischen Gewinde und beim Gewinde einer Bohrung (`CosmeticThread.diameter` ist dessen Nenndurchmesser): Wächst eine Steigung später über eine Formel, scheitert der Schritt mit `thread_size_mismatch` und dem Wert `allowed`, der den eigenen Text `thread_size_mismatch_pitch` wählt.

Ein verlorener Bezug zeigt der Rahmen als Zeile „Bezug verloren“ mit „Neu wählen“ (`featureDialog.lost`, `featureDialog.repick`). Die Zeile für die Zielkörper heißt bei Verbinden `featureDialog.targets.labelJoin`, sonst `featureDialog.targets.labelMany`. Meldung, Kasten und Scrollen: 12.1.

## 31.3 Werkzeugleiste und Symbole

Jeder Beschreiber hat einen `toolbar`-Eintrag mit Gruppe, `rank`, `button` und `repeatable` (12.2, Kapitel 16). Die Gruppe `create` hat in dieser Version vier Knöpfe (`MAX_GROUP_BUTTONS`): Skizze (`rank` 10), Extrudieren (20), Drehen (30) und Bohrung (40). Die übrigen stehen im Menü, nach `rank` geordnet: Entlang Pfad 45, Erhebung 50, Quader bis Torus 60 bis 63, Spirale 70, Leitung 71, Muster 75, Spiegeln 77, Rippe 80, Steg 81, Prägen 85, Gewinde 90, Verdicken 95. Die Konstruktionswerkzeuge stehen in `screens/main/toolbar/construction.ts`, Gruppe `construct`: eine Methode je Werkzeug, mit dem Knopf „Ebene versetzt“ (`rank` 10); im Menü folgen Ebene im Winkel 20, Mittelebene 30, tangential 31, tangential im Winkel 32, lotrecht zur Kurve 33, durch zwei Geraden 34, durch drei Punkte 35, entlang Pfad 36, dann die Achsen (40, 50, 55, 56, 57) und die Punkte (60 bis 65). Das Koordinatensystem steht in `toolbar/coordinate-system.ts` (`rank` 70). `toolbar/planned.ts` hält nur noch die Werkzeuge, die es noch nicht gibt: heute Abrunden.

Jede Art hat ein eigenes Symbol (`glyph`, die Zeichnungen unter `app/src/ui/glyphs/`). Hängt das Symbol davon ab, wie ein einzelner Schritt gemacht ist, gibt `glyphOf(feature)` im Beschreiber es an, und `glyphOfStep` in `steps/registry.ts` fragt zuerst danach: Das Muster hat je Anordnung eines (`steps/pattern/glyphs.ts`: rechteckig, rund, entlang eines Pfads), die Konstruktionsebene je Methode.

## 31.4 Konstruktionsanzeige und Baum

`app/src/viewport/construction.ts` bestimmt als reine Funktionen, aus welchen Linien und Flächen eine Konstruktionsebene, -achse und ein -punkt bestehen und in welcher Farbe (Linienart `datum`) in den drei Zuständen Ruhe, Zeiger und Auswahl; `three-construction.ts` bringt das auf den Bildschirm, `construction-pick.ts` und `construction-extent.ts` liefern das Wählen und die Größe. Der Baum (`screens/main/tree-model.ts`) hat den Ordner `folder:construction` mit einem Auge, das alle ein- und ausblendet, und je einer Zeile je Schritt. Ein Koordinatensystem hat sieben Teilzeilen (drei Ebenen, drei Achsen, Ursprung) und ein Auge für das ganze System; ein Klick auf eine Zeile der Konstruktion hebt sie in der Ansicht hervor. Die Zeichnung des Koordinatensystems steht in `viewport/coordinate-system-view.ts` und `CoordinateSystemLabels.tsx`, die Ringe der Schnittpunkte in `crossing-marks.ts` und `CrossingLabels.tsx`.

## 31.5 Projektionswerkzeuge

`app/src/screens/sketch/project/` hat die Werkzeuge „Projizieren“ und „Schnittmenge“ (`tools/project.ts`, `tools/intersect.ts`, beide über `ProjectionPickTool` in `projection-tool.ts`) und „Verknüpfung lösen“ (`unlink.ts`, `UnlinkCard.tsx`). Jeder Klick schreibt über `model/sketch-projections.ts` eine Quelle in `SketchFeature.projections`, mit einem Schritt für Rückgängig. „Verknüpfung lösen“ macht aus den Kurven einer Quelle eigene Geometrie, gehalten durch `fix`-Abhängigkeiten, und lässt jede Abhängigkeit, die sich auf sie bezog, die Kopie nennen. „Projektion entfernen“ (`SketchEditor.removeProjected`, Befehl `sketch.projection.remove`) nimmt die Quelle eines projizierten Elements aus den Projektionen. Mit ihr gehen ihre Kurven, ihre Punkte, die keine Kurve einer anderen Quelle braucht (`idsOfSource`), und die Abhängigkeiten und Maße darauf (`constraintsOn`), in einem Schritt für Rückgängig. Abgelehnt wird es für die Kanten der Fläche (`removeNotProjected`) und für ein Maß, das Formeln benutzen. `remove()` überspringt projizierte Ids weiterhin. Die Oberfläche ruft `removeProjected` auf: Die Karte „Projektion entfernen“ (`RemoveProjectionCardView` in `UnlinkCard.tsx`, `SketchSession.removeSelectedProjections`) und die Entf-Taste (`SketchSession.removeSelection`) gehen beide über `project/remove.ts`. `deleteSelection` nimmt eigene Elemente und die Quellen der gewählten projizierten Elemente (eine pro Quelle, `onePerSource` in `unlink.ts`) in einer `editor.group`, also mit einem Schritt für Rückgängig. Lehnt eine Quelle ab, bleibt, was vor ihr durchging, im selben Schritt, wie bei jeder Gruppe. Sind nur Kanten der Fläche gewählt, kommt die Ablehnung `removeNotProjected` im Fenster des Titels „Projektion nicht geändert“.

## 31.6 Muster: ausgelassene Kopien

Das Feld `skipped` von `PatternFeature` (29.1) hält die Stellen (`PatternPlace`: `index1`, `index2` ab 0), an denen die Engine keine Kopie macht; die eigene Stelle der Quelle (0, 0) steht nie darin. Die App hält das Wissen darum in `app/src/steps/pattern/pattern-skip.ts` (reine Funktionen, laufen in Node):

- `toggledPlace` nimmt eine Stelle auf oder wieder heraus. `copiesLeft` zählt, was zu kopieren bleibt; wäre es danach nichts, nimmt `PatternCommand.toggleSkipped` den Klick nicht an und liefert `"last"`, und `ui.tsx` zeigt die Zeile `steps.pattern.skippedLast`. Auch das Dokument lehnt ein Muster ohne Kopie ab (`patternCopies` in `document/kinds/pattern.ts`).
- Welche Stelle ein Klick in der Ansicht meint, liest `placeOfName` aus dem Namen der Fläche oder Kante: Die Kopien tragen ihre Stelle im Namen (`<Quellname>@<Schritt>.<index1>[.<index2>]`, `engine/src/features/replicate.hpp`). `copyOfFace` erkennt so die Kopie des Schritts und die Kopie seines Schattens, `facesOfCopy` liefert alle Flächen der Kopie für die Hervorhebung beim Zeigen.
- Die ausgelassenen Kopien zeigt die Vorschau als Umriss: `PatternEditor` baut neben dem Schritt einen zweiten, den Schatten (`ghost`, `ghostSkips`), der genau die ausgelassenen Stellen als neue Körper kopiert und kurz vor dem Schritt in der Zeitleiste der Vorschau steht. Seine Körper (`ghostBodies`) zeichnet die Ansicht als Umrisse (`setPreviewOutline`). Sie erreichen nie das festgeschriebene Dokument: Übernehmen und die Prüfungen bauen das Dokument ohne sie.
- Ändert sich die Zahl der Kopien oder entfällt die zweite Richtung, behält das Dokument nur die Stellen, die es noch gibt (`livePatternSkips`). Im Dialog warten die übrigen im Vorrat (`splitPlaces`, `stashed` in `pattern-command.ts`), bis eine Zahl sie wieder hat; ein Wechsel der Anordnung (`setLayout`) leert Auslassungen und Vorrat.

Die Zeile „Ausgelassen“ in `PatternPanel.tsx` zeigt „Keine“ oder die Zahl und bietet „Alle wieder kopieren“ an. Die Spaltenköpfe der Zahlenfelder („Anzahl“ / „Abstand“, „Gesamtlänge“, „Winkel“) stehen unter `steps.pattern.*`.

## 31.7 Tests

Je Art gibt es `tests/unit/steps/<art>.test.ts` (Knoten, kein Fenster). Dazu kommen `registry.test.ts` (alle Arten sind angemeldet), `switchover.test.ts`, `node-safe.test.ts` (kein Modul der Dokumentebene ruft `import.meta.glob`) und `construction.test.ts`. Die Engine-Tests liegen unter `engine/tests/unit/`.


# 32 App: Kopieren und Einfügen (Strg + C, Strg + V)

Strg + C und Strg + V arbeiten mit der eigenen Zwischenablage des Programms. Es gibt keinen Dialog, keine Vorschau und keine Einstellung. Die Regeln stehen in den Befehlen, das Fenster hört nur auf die Tasten und zeigt, was geschah.

## 32.1 Dateien

| Datei | Aufgabe |
|---|---|
| `app/src/commands/builtin-clipboard.ts` | Die Befehle `clipboard.copy` und `clipboard.paste` mit allen Regeln und Ablehnungen. |
| `app/src/clipboard/store.ts` | `ClipboardStore`: hält, **was** kopiert wurde (Ids), nie die Kopie selbst. Einer je `DocumentStore` (`clipboardOf`), geleert, wenn der Speicher ein anderes Dokument lädt (Öffnen, Neu). Nichts geht in die Zwischenablage von Windows. |
| `app/src/clipboard/place.ts` | Reine Rechnung: wohin die Kopie eines Körpers kommt (`placeCopy`, `placeCentre`). |
| `app/src/clipboard/sketch-bounds.ts` | Das Rechteck um kopierte Skizzenelemente und seine Mitte (der Ankerpunkt). |
| `app/src/clipboard/keys.ts` | `clipboardKeyAction`: welche Tastenereignisse uns gehören (rein, ohne DOM). |
| `app/src/clipboard/use-clipboard.ts` | Verbindet die Tasten mit dem Hauptfenster: liest Auswahl und Zeiger, führt die Befehle aus, meldet Ergebnis und Ablehnung. |
| `app/src/clipboard/notice.ts`, `ClipboardNotice.tsx` | Aus dem Grund einer Ablehnung (`details.reason`) wird der ruhige Hinweis über der Ansicht. |
| `app/src/viewport/paste-target.ts`, `three-paste-target.ts` | Die Markierung der Zielfläche und das Ankerkreuz. |
| `app/src/i18n/de/clipboard.ts`, `en/clipboard.ts` | Alle Texte (`steps.clipboard.*`). |

## 32.2 Die Befehle

| Befehl | Parameter | Wirkung |
|---|---|---|
| `clipboard.copy` | genau eines von `bodies` (Körper-Ids) und `elements` (Ids von Punkten, Kurven und Anordnungen der offenen Skizze) | Legt die Auswahl auf die Zwischenablage; was dort lag, ist weg. Ändert das Dokument nicht (`undo: "none"`). Projizierte Geometrie wird nicht kopiert. Maße und Abhängigkeiten zählen nicht als Elemente: Sie gehen mit den Elementen mit. |
| `clipboard.paste` | Körper: `point` (Pflicht, mm) und optional `normal`; Skizzenelemente: `at` (Pflicht, mm) | Fügt in **einem** Schritt für Rückgängig ein. |

- **Körper.** Das Einfügen ist ein Schritt `move` mit `copy: true`, gebaut mit denselben Bausteinen wie `move.create` (`commitMotion`, `moveDraftFrom`), nicht durch Aufruf dieses Befehls: Ein Befehl, der in einem laufenden Befehl einen anderen aufruft, würde ewig auf ihn warten (`CommandRegistry.run`). Der Anker ist die Mitte des Kastens (`bbox`) aller kopierten Körper, so wie sie beim Einfügen sind. Ohne `normal` kommt die Mitte des Kastens auf `point`. Mit `normal` (die nach außen zeigende Richtung der Fläche an `point`) liegt der Kasten mit der zugewandten Seite auf der Tangentialebene, nur verschoben und nicht gedreht. Im freien Raum (Zeiger über nichts) schneidet das Fenster die Zeigerlinie mit der Ebene parallel zum Boden durch den Anker des Originals; nur X und Y ändern sich.
- **Skizzenelemente.** Nur in die offene Skizze, aus der sie stammen (`other_sketch` sonst). Das Einfügen läuft über die Änderung `copy` des Skizzeneditors (`editor.modify("copy", { ids, dx, dy })`), den Weg des Werkzeugs Verschieben mit dem Schalter „Kopieren“ (`model/sketch-modify/copy.ts`): ein Schritt für Rückgängig der Skizze, Maße und Abhängigkeiten unter den kopierten Elementen gehen mit. Der Anker ist die Mitte des Rechtecks um die Elemente.
- Die Zwischenablage hält Verweise. `clipboard.paste` liest das Dokument, wie es dann ist: Ein Körper, der nach dem Kopieren geändert wurde, wird so eingefügt, wie er jetzt ist; einer, den es nicht mehr gibt, wird ruhig genannt, und es wird nichts eingefügt.
- Verschiebungen werden mit höchstens 1e-6 mm geschrieben (`tidy` in `place.ts`).

## 32.3 Ablehnungen

Jede Ablehnung trägt `details.reason`. `notice.ts` macht daraus den Satz aus `steps.clipboard.notice…`. Eine Ablehnung ohne eigenen Grund (die Engine antwortet nicht, ein Schritt scheitert) hat keinen Hinweis: Das Fenster zeigt dann seinen gewohnten Fehlerdialog (Titel `failCopyTitle` / `failPasteTitle`).

| `reason` | Wann |
|---|---|
| `nothing_chosen` | `clipboard.copy` ohne Auswahl (nur im Fenster). |
| `clipboard_empty` | `clipboard.paste` ohne Inhalt. |
| `no_open_sketch`, `sketch_open` | Skizzenelemente ohne offene Skizze; Körper bei offener Skizze. |
| `other_sketch` | Die Elemente stammen aus einer anderen Skizze (`details.sketch`). |
| `source_gone` | Das Original gibt es beim Einfügen nicht mehr (`details.ids`, `details.names`). |
| `copy_source_gone` | Das Gewählte gibt es beim Kopieren nicht mehr. |
| `on_original` | Die Kopie läge genau auf dem Original. |
| `out_of_range` | Das Ziel liegt außerhalb der Modellgrenze (`withinModelExtent`). |
| `projected_only`, `constraints_only` | Die Auswahl besteht nur aus projizierter Geometrie oder nur aus Maßen und Abhängigkeiten. |
| `not_copyable` | Die Skizze kann die Auswahl nicht kopieren (`invalidCode`, `invalidParams` des Skizzenfehlers, falls vorhanden). |

Nur im Fenster entstehen außerdem „der Zeiger steht nicht über der Ansicht“, „kein Punkt im Raum“ (Blick parallel zum Boden) und „es läuft noch eine Änderung“.

## 32.4 Die Tasten

`clipboardKeyAction` entscheidet, wie bei der Leertaste (Kapitel 16): Nur mit dem Fokus auf der Seite oder in der 3D-Ansicht, nie in einem Textfeld, einer Auswahlliste, einem Menü oder einem Dialog; `Strg` oder `Cmd` genau eines, `Umschalt` und `Alt` (auch AltGr) machen ein anderes Kürzel; eine gehaltene Taste fügt nur einmal ein; Ereignisse eines früheren Handlers und einer Eingabemethode gehören nie uns. Das Fenster liest die Auswahl erst beim Druck, nie beim Zeichnen. Ein eingefügter Körper bleibt in Ansicht, Baum und Zeitleiste gewählt (`select`, `selectStep`). Die Markierung der Zielfläche bleibt `MARK_MS` (2,5 s) oder bis zum nächsten Mausdruck oder Tastendruck; ein Hinweis bleibt `NOTICE_MS` (5 s).

Tests: `tests/unit/clipboard/`, `tests/unit/commands/clipboard.test.ts` und `tests/unit/engine/clipboard-engine.test.ts`.

# 33 Konstruktion: Ebenen, Achsen, Punkte, Koordinatensystem

Dazu kamen zwölf Konstruktionsmethoden und das Koordinatensystem. Das Protokoll blieb bei Version 9; die neuen Arten gehören zu `documentFormat` 3 (3.14). Alles hier steht im Code; wo etwas nicht geprüft ist, sagt es der Text.

## 33.1 Methoden im Protokoll

Jede Methode ist eine Variante der Definitionsunion (`kind` ist die Marke) in `protocol/parts/construction/`:

| Art | Neue Methoden (`kind`) |
|---|---|
| `constructionPlane` | `tangent` (`face`, `point`), `tangentAngle` (`face`, `plane`, `angle`), `normalToCurve` (`curve`, `point`), `twoLines` (`line1`, `line2`), `planeAlongPath` (`path`, `position`, `flip`) |
| `constructionAxis` | `normalToFace` (`face`, `point`), `twoPlanes` (`plane1`, `plane2`) |
| `constructionPoint` | `at` (`point`), `twoCurves` (`curve1`, `curve2`, `which`), `threePlanes` (`planes`), `curvePlane` (`curve`, `plane`, `which`), `pointAlongPath` (`path`, `position`, `flip`) |
| `coordinateSystem` | `axes` (`origin`, `xAxis`, `second`, `secondAxis`, `flipX`, `flipSecond`) und `threePoints` (`origin`, `xPoint`, `planePoint`) |

- **Pfad:** `PathPosition` ist eine Union mit der Marke `mode`: `fraction` (Anteil 0 bis 1 der Länge der Kette) oder `distance` (mm vom Anfang). `flip` dreht die Kette um, bevor gemessen wird. Die Kette ist eine Liste von `GeomRef` (Skizzenkurven und Körperkanten). Mehrere Kurven laufen in ihrer Reihenfolge, eine einzelne in ihrer eigenen Richtung, eine geschlossene beginnt an ihrer Naht. Werte außerhalb sind `datum_degenerate` mit den Gründen `fraction_off_path`, `distance_off_path` und `path_no_length`.
- **`which`** zählt ab 0 entlang der ersten Kurve, der Dialog zählt ab 1. Der Schritt meldet in `StepStatus.datum.crossings`, wie viele Schnittpunkte es gibt (`twoCurves` und `curvePlane`; sonst fehlt das Feld). Ein `which` darüber ist `datum_degenerate` mit `crossing_number_too_large`; die Werte `count` und `crossing` nennen beide Zahlen.
- **Warnung:** Liegt der Punkt bei `normalToCurve` hinter dem Ende der Kurve, baut die Engine die Ebene im Endpunkt, senkrecht zur Kurve, und meldet `datum_point_beyond_curve`. Das ist eine Warnung: Der Schritt hat den Zustand `warning` (`StepStatus.state`), nicht `error`, und `values.distance` nennt den Abstand in mm.
- **Koordinatensystem:** `StepStatus.frame` führt bei einem gelungenen `coordinateSystem`-Schritt Ursprung (`origin`) und Achsen (`u` = X, `v` = Y, `normal` = Z). Bezüge auf ein Teil gehen über `CoordinateSystemGeomRef` (`step`, `part`: Ebenen `xy`, `xz`, `yz`, Achsen `x`, `y`, `z`, der Ursprung); als Ebene einer Skizze, eines Grundkörpers oder einer Spirale über `CoordinateSystemPlaneRef`. Dessen Rahmen ist der der gleichnamigen Ursprungsebene, in das System übertragen.

## 33.2 Engine: eine Datei je Methode

`engine/src/features/construction_def_<methode>.cpp` löst die Bezüge auf (`geom_ref.hpp`), reicht Flächen, Kanten und Ebenen an `datum_geometry.cpp` und liefert das Ergebnis oder `datum_degenerate`; angemeldet sind sie in `construction_defs.cpp` (`construction_defs.hpp` erklärt den Vertrag). `construction_ops.cpp` hat die gemeinsamen Maße: Die Länge, unter der zwei Orte als einer gelten, ist `kLinearTolMm` (1e-6 mm). `datum_geometry.cpp` ist reine Geometrie ohne Dokument, damit `datum_geometry_test.cpp` sie einzeln prüft; seine Funktionen sagen nur, was der Kern fand, und die aufrufende Definition macht daraus Grund und Zahlen.

Das Lot auf eine Fläche (`tangent`, `normalToFace`): Ebene, Zylinder, Kegel, Kugel und Torus zählen mit ihrer ganzen Fläche ohne Rand, andere Flächen nur im eigenen Parameterbereich. Das Lot gilt nur, wenn die Linie vom Fußpunkt zum Punkt senkrecht auf der Fläche steht (Toleranz `kLinearTolMm`); ein Kernergebnis am Rand einer Freiformfläche wird so abgelehnt. Kein Fußpunkt oder keine Normale (Punkt auf der Achse eines Zylinders oder Kegels, Mitte einer Kugel, Spitze eines Kegels) ist `point_no_foot_on_face`.

`curve_length.cpp` (unter `engine/src/kernel/`) misst die Länge einer Kette; `planeAlongPath` und `pointAlongPath` rechnen damit Anteil und Abstand um.

## 33.3 Schnittpunkte zählen

`curve_contacts.cpp` liefert jeden Ort, an dem eine Kurve eine andere Kurve oder eine Ebene trifft, genau einmal. Die Nummer eines Schnittpunkts muss stabil sein: Ein übersehener Ort verschiebt alle späteren Nummern, und die Abstandsfunktion des Kerns übersieht Orte bei welligen Kurven. Darum rät das Verfahren nicht:

1. Die Kurven werden halbiert. Für jedes Stück ist ausgerechnet, wie weit es höchstens von der Geraden zwischen seinen Enden abweicht (Pole eines Splines, Biegung eines Kegelschnitts).
2. Paare, deren Streifen zu weit auseinanderliegen, scheiden aus.
3. Was bleibt, wird von jedem Paar aus gesucht, das sich von geraden Stücken nicht mehr unterscheiden lässt.

**Was als ein Ort zählt:** ein Stück der ersten Kurve, das ganz höchstens `tol` (`kLinearTolMm`) von der anderen entfernt liegt. Zwei Kurven, die sich nur berühren, ein wenig überlappen oder um weniger als `tol` verfehlen, ergeben **einen** Ort, und zwar die Mitte dieses Stücks. Geht die erste Kurve auf die andere Seite, ist der Ort der Schnittpunkt selbst. Die Reihenfolge ist die entlang der ersten Kurve, in der Richtung, die sie unter ihrem Namen behält (33.5). Kurven, die ganz aufeinander liegen, und eine Kurve in der Ebene sind `curves_identical` und `curve_in_plane`.

Jede Kurve zählt als die **ganze** Kurve, von der sie ein Stück ist. Linien und Kreise werden über ihr Ende hinaus verlängert, Ellipsen und Splines nur so weit, wie sie reichen. So behält ein Schnittpunkt seine Nummer, wenn ein Schritt davor ein Ende abschneidet. Windschiefe Linien haben keinen Schnittpunkt (`curves_skew`, `lines_skew`); die Engine nimmt nicht den Punkt der größten Nähe.

**Nicht geprüft:** ob die Nummern bei zwei geschlossenen Kurven mit mehreren Treffern und bei geschlossenen, welligen Splines mit mehreren Eintritten stabil bleiben, wenn sich die Form ändert. Das Handbuch sagt das offen (9.30, „Grenzen“).

## 33.4 Das Koordinatensystem

`coordinate_system.cpp` baut den Rahmen. Bei `axes` bleibt die X-Achse genau die gegebene Richtung (mit `flipX` umgekehrt); die zweite Achse (`second`: `y` oder `z`) wird nach dem Verfahren von Gram-Schmidt senkrecht zu X gestellt, die dritte ergibt sich aus beiden nach der Rechte-Hand-Regel. Liegen X und die zweite Achse weniger als 1° auseinander (in jeder Richtung), ist das `axes_nearly_parallel`. Bei `threePoints` läuft X vom Ursprung zu `xPoint`, und `planePoint` legt die XY-Ebene und die Seite von Y fest; drei Punkte auf einer Geraden sind `points_collinear`, zwei am selben Ort `points_coincide`.

Die App (`app/src/steps/coordinateSystem/`) hat einen eigenen Dialog, weil er mehr Felder und die Wahl der Art hat. Der Schalter `COORDINATE_SYSTEM_READY` in `ready.ts` ist an, und `commands.ts` dort lehnt den Befehl mit `not_ready` ab, solange er aus ist. Die zwölf Methoden hängen an den Listen in `steps/construction-common/ready-planes.ts`, `ready-axes.ts` und `ready-points.ts` (alle eingetragen): Eine Methode, die dort fehlt, lässt die Werkzeugleiste weg, und `use-datum-step.tsx` startet sie nicht.

Die Ebenen eines Koordinatensystems zeichnet die Ansicht nur beim Zeigen, bei Auswahl oder wenn ein Werkzeug eine Ebene verlangt (`viewport/coordinate-system-view.ts`). Skizze, Grundkörper und Spirale auf einer Ebene des Systems nehmen dessen Ursprung als Nullpunkt; eine solche Skizze zeigt keine projizierte Geometrie von Körperflächen.

## 33.5 Die Richtung bleibt beim Namen

Eine Achse oder Kette hat zwei Richtungen, und der Kern hält keine davon beim Namen. Eine Kante hat die Richtung, die ihr der Schritt gab, der sie machte; ein Zusammenfassen (`ShapeUpgrade_UnifySameDomain`), ein Versatz oder ein Schnitt wählt eine neue. Darum wird die Richtung **mit dem Namen** gehalten (`Named::against`), und die Geometrie des Kerns wird nicht umgedreht:

- `naming/edge_direction.*`: Eine Kante, die ihren Namen behält, behält ihre Richtung (`carriedAgainstCurve`). Eine Kante, die ein Schritt neu macht, läuft so, wie ihre erste Fläche nach Namen sie umläuft (`directByFaces`: gegen den Uhrzeigersinn von außen gesehen, das Material links). Eine Naht behält die Richtung ihrer Kurve.
- `naming/face_direction.*`: dasselbe für die Achse einer runden Fläche. Die Wand, die eine Extrusion aus einem Kreis oder Bogen macht, läuft nach der Rechte-Hand-Regel um die Normale der Skizze, gleich in welche Richtung extrudiert wurde. Die Fläche einer Drehung läuft wie die Achse, um die sie entstand; eine Rundung oder Fase wie die Kante.

Gebraucht wird das für die Richtung von `axisThroughFace` und `axisAlongEdge`, Anfang und Richtung eines Pfads, die Nummer eines Schnittpunkts, die X-Richtung eines Koordinatensystems, die Richtung eines Musters und den Anfang einer Rundung mit wechselndem Radius. Eine Regel „Seite einer festen Richtung“ hätte einen Ort, an dem sie die Seite wechselt, und eine immer weiter gekippte Achse kommt dort an.

## 33.6 Verdicken aus Stücken

`thicken_ops.cpp` fragt für zusammenhängende Flächen zuerst den Kern (`BRepOffset_MakeOffset`, Verbindungsart „Schnitt“). Wo zwei gewählte Flächen in einem Winkel aneinanderstoßen, muss die Gehrung dort enden, wo der Rand der Menge die Kante kreuzt. Das kann der Kern nur, wenn beide Randwände in einer Ebene liegen; sonst liefert er keinen Körper oder einen ungültigen, läuft ohne Ende oder beendet den Prozess (eine versetzte Kante an einem Kreis bleibt ohne Ecke, und die allgemeine Verschmelzung liest eine Liste, die es nicht gibt). Deshalb gilt:

- **Vorher prüfen** (`thicken_net.cpp`, `endsFit`): Der Kern wird nicht gefragt, wo seine Antwort falsch wäre: eine Kante, die auf null schrumpft und sich umdreht, ein Rand, der an ein Loch stößt, Wände in einer Ebene mit Flächen auf beiden Seiten. Zwei Flächen, die enger als etwa 2,6° gefaltet sind, haben eine Gehrung, die davonläuft, und werden abgelehnt.
- **Aus Stücken** (`thicken_pieces.cpp`): Die Menge wird an den Kanten, wo zwei Flächen in einem Winkel stoßen, in Teile geschnitten, jedes Teil für sich vom Kern verdickt und die Teile werden verschmolzen. Wo sie auseinanderstehen, füllt die Gehrung die Lücke (ihr Querschnitt, an der Kante entlang gezogen); wo sie sich überlappen, ist die Verschmelzung die Gehrung. Wo drei ebene Flächen an einer Ecke mit Lücke zusammenkommen, wird die Ecke bis zu den drei Versatzebenen gefüllt. Das ist genau für eine gerade Kante zwischen ebenen Flächen und für eine Kreiskante zwischen Flächen um ihre Achse (Ebene, Zylinder, Kegel); jede andere Kante wird abgelehnt.
- **Volumenprobe:** Das Volumen des Ergebnisses wird mit der Summe der Teile minus dem Gemeinsamen verglichen. Teile, die an anderer Stelle ineinanderreichen oder sich nur zum Teil überlappen, scheitern daran.

Die Meldung ist `thicken_failed` mit dem Grund im Text; die App zeigt den Kasten „Vorschau nicht möglich“. Freiform- und Torusflächen kann `thicken_net.cpp` nicht vollständig vorab prüfen (Handbuch 9.29).

## 33.7 App: Dialog, Blätterleiste, Warnung

- `construction-common/methods.ts` ist die Tabelle der Methoden: Felder, Auswahlregeln, Symbole und Werkzeugleiste je `kind`. `datum-dialog.ts` baut daraus den Dialog (Felder, Zeile mit dem nächsten Schritt, Kasten); `pick.ts` und `commands.ts` nehmen Klicks in der Ansicht und im Baum an, `use-datum-step.tsx` hält den Schritt im Dialog.
- `crossing-model.ts` rechnet die Blätterleiste (Feld „Schnittpunkt“, „3 von 10“, im Kreis) und `viewport/crossing-marks.ts` die Ringe der Ansicht; markiert wird nur der gewählte. Vor der ersten Antwort der Engine steht „1 von –“, und die Pfeile sind aus.
- Die Warnung zeigt der Kasten mit `ErrorNotice` im Ton `warning`; die Überschrift ist `<warnedTitle>: <erster Satz>`, der Code `HC-CONSTRUCT-DATUM_POINT_BEYOND_CURVE`. Er sperrt OK nicht. In der Zeitleiste sitzt ein Dreieck an der Ecke des Schritts (`timeline-warning-mark`), im Baum steht eins hinter der Zeile; beide haben die Warnfarbe des Farbthemas.
- Lange Menüs blenden ihren Rand aus und zeigen einen Pfeil (`ui/ScrollArea.tsx`).
- Tests der App: `tests/unit/steps/construction-*.test.ts`, `coordinate-system-*.test.ts`, `coordinateSystem.test.ts` und `datum-confirm.test.ts`; der Engine: `engine/tests/unit/features/datum_geometry_test.cpp`, `coordinate_system_*_test.cpp`, `thicken_*_test.cpp` und `curve_length_test.cpp`; die Dialoge gegen die echte Engine: `tests/e2e/specs/construction-*.spec.ts`.

# 34 Prüfen: Messen, Analysen, Netzkörper

Das Prüfen brachte das Werkzeug Messen, acht neue Analysearten und das Einfügen von Netzdateien. Das Protokoll blieb bei Version 9; die neuen Arten gehören zu `documentFormat` 3 (3.14), so dass eine ältere Engine ein Dokument mit dem neuen Feld `showEach` als zu neu ablehnt und nicht als fehlerhaft (die Engine liest unbekannte Felder nicht, siehe 34.2), und ein Dokument mit Netzen braucht den Eintrag `meshes` im Container (34.1). Alles hier steht im Code; wo etwas nicht geprüft ist, sagt es der Text.

## 34.1 Befehle und Antworten

Die Teile liegen in `protocol/parts/inspect/` (je Befehl und je Analyseart eine Datei) und `protocol/parts/solid/mesh-import.json`.

| Befehl | Antwort | Zweck |
|---|---|---|
| `inspect.measure` | `MeasureResult` | Werte eines Dings (`a`) oder zweier (`a`, `b`): Fläche, Länge, Radius, Volumen, Lage und beim Paar `MeasuredPair` mit kürzestem Abstand samt beiden Fußpunkten (`from`, `to`), Winkel (`angleDeg`) mit `angleAt {apex, a, b}` (fehlt, wenn es keinen Winkel gibt), `centerDistance` und `sharedEdgeLength`. |
| `inspect.sectionProperties` | `SectionPropertiesResult` | Exakte Schnittfläche je Körper (Schnitt der Körper mit einer großen ebenen Fläche). |
| `inspect.interference` | `InterferenceResult` | Überlappungen und Berührungen je Paar; höchstens `maxInterferencePairs` (2000) Paare nach dem Hüllquader-Vorfilter, sonst `limit_exceeded` (`interferencePairs`). |
| `inspect.minRadius` | `MinRadiusResult` | Kleinster Radius je Seite, auf Freiformflächen abgetastet und verfeinert. |
| `analysis.isocurves` | `IsocurvesResult` | Linien je Fläche in der Nutzlast (siehe unten). |
| `analysis.accessibility` | `AccessibilityResult` | Eigenes Netz mit frei und verdeckt (siehe unten). |
| `analysis.meshFaceGroups` | `MeshFaceGroupsResult` | Gruppen eines Netzkörpers mit `areas`, `labelPoints` und `labelNormals`. Namen wie „Oberseite“ gibt es nicht. |
| `mesh.load` | `MeshLoadResult` | Liest eine Netzdatei (STL binär oder ASCII, OBJ) und hält sie im `MeshStore` unter ihrer Prüfsumme (SHA-256). Prüfsumme, Format, `triangleCount`, `vertexCount`, Hüllquader. |

**Fehler und Grenzen:** `unsuitable_body` (ein Netzkörper, wo Flächen oder ein Volumenkörper nötig sind, oder umgekehrt bei `analysis.meshFaceGroups`), `mesh_unreadable` mit `reason` (`checksum`, `truncated`, `syntax`, `notFinite`, `badIndex`, `empty`), das Problem `mesh_missing` (ein `meshImport`-Schritt nennt ein Netz, das die Engine nicht hat; die App schickt es mit `mesh.load` nach), `limit_exceeded` mit `meshBytes` (`maxMeshBytes`, 256 MiB) und `meshTriangles` (`maxMeshTriangles`, 5 000 000). `unsupported_command` meldet die Engine für keinen Befehl mehr; der Eintrag in `protocol/engine-protocol.json` beschreibt noch die früheren Stummel (nicht geprüft, ob er gestrichen wird).

**Neue Analysearten im Dokument** (`Analysis` ist eine Union über `kind`, `unionVariants` in den Teilen `analysis-<art>.json`): `section`, `interference`, `centerOfMass`, `draft`, `minRadius`, `isocurves`, `environmentMap`, `accessibility`, `meshFaceGroups`. Ihre Ziele stehen in `analysis-targets.json`.

**Schritt `meshImport`** (`MeshImportFeature`): `checksum`, `format` (`stl`, `obj`), `unit` (`mm`, `cm`, `m`, `in`, `ft`), `placement` (`MeshPlacement`, drei `Quantity`) und `body`. Die Datei steht unverändert als `meshes/<Prüfsumme>.bin` im Container; `document.pack` und `document.unpack` tragen sie im optionalen Feld `meshes` (Prüfsumme je Datei einmal, jede höchstens `maxMeshBytes`, alle zusammen höchstens `maxUnpackedBytes`; jede Prüfsumme, die ein Schritt nennt, muss dabei sein, sonst `bad_document`).

**`BodyResult`** hat `kind` (`solid` oder `mesh`) und `mass` (`BodyMass`: `center` und `inertia` mit `xx`, `yy`, `zz`, `xy`, `xz`, `yz`, Dichte 1, die Produkte mit Minuszeichen). Ein Netzkörper hat genau eine Fläche `<Schritt>:mesh`, keine Kanten und keine Ecken; sein Volumen ist das seiner geschlossenen Oberfläche, sonst 0. `BodyResult.area` kommt aus derselben genauen Rechnung wie Messen.

## 34.2 Änderungen nach den ersten Paketen

Fünf Felder kamen erst bei der Durchsicht dazu. Alle sind optional und für eine neuere App auf einer alten Engine nicht abwärtskompatibel, soweit sie ins Dokument geschrieben werden:

| Feld | Bedeutung |
|---|---|
| `CenterOfMassAnalysis.showEach` | Bei mehreren Zielkörpern auch den Schwerpunkt jedes Körpers zeigen. Vorgabe `true`, fehlt das Feld, gilt `true`. Neue Einträge der App tragen das Feld (Vorgabe `true`), ein Eintrag ohne es gilt als `true`; eine Engine ohne das Feld lehnt ein Dokument ab, das es enthält (unbekanntes Mitglied). |
| `model.sync.heldMeshes` | Liste von `HeldMesh {meshKey, revision}`: die Körpernetze, die die App schon hat. Ein Körper, dessen Netz darunter ist, kommt ohne Puffer, mit `BodyMesh.held: true` und `BufferRef`s mit Länge 0; alles andere am Körper (Flächen, Kanten) kommt wie immer. Die Engine lässt Puffer nur weg, wenn das Netz, das sie schicken würde, genau dasselbe ist: der Schlüssel allein genügt nicht, weil dieselbe Geometrie beim zweiten Vernetzen (nach einem Neustart oder mit `noCache`) in andere Dreiecke geschnitten sein kann. Ein Eintrag, der zu keinem Körper passt, ist kein Fehler: der Körper kommt voll. Die App darf also jedes Netz nennen, das sie hält, und keines, das sie verworfen hat. |
| `model.sync.omitHeldBodies` | `true`: Ein gehaltener Körper kommt auch ohne alles andere, mit `BodyResult.held: true`. Dann zählen nur `bodyId`, `featureId`, `meshKey`, `preview` und `mesh` (Anzahlen, Ursprung, `held`); Volumen, Fläche und Hüllquader sind 0, Flächen und Kanten leer, Ecken, Art und Masse fehlen. Additiv in Protokoll 10: Ohne das Feld ist die Antwort die von vorher. |
| `BodyMesh.held` | Siehe oben. Die Anzahlen (`vertexCount` usw.) sind die der gehaltenen Puffer. |
| `IsocurveFace.failedLines` | Wie viele der `2 · count` Linien der Fläche ganz oder zum Teil fehlen, weil der Kern sie nicht rechnen konnte (Fläche ohne endliche Punkte dort, beschädigter Rand); `2 · count`, wenn von der Fläche nichts berechnet werden konnte. Eine Linie, die nur außerhalb des Randes der Fläche läuft, fehlt nicht. Fehlt das Feld, fehlt nichts. `IsocurveFace.uLineCount` sagt, wie viele der Linien ab `lineStart` entlang u laufen (u ändert sich, v bleibt); der Rest läuft entlang v. |
| `BodyFace.absorbed` | Namen von Flächen, die in diese aufgegangen sind, als andere Flächen des Körpers eins wurden und ein anderer Name blieb (sortiert, je einmal). Siehe 34.5. |

`AccessibilityResult` trägt jetzt ein eigenes Netz: `mesh` (`AccessibilityMesh`: `positions`, `normals`, `indices`, `free` in der Nutzlast; die Dreiecke sind dort geschnitten, wo sich die Antwort ändert, jedes Dreieck ist ganz frei oder ganz verdeckt, ein Rand hat seine Punkte doppelt), `freeArea`, `coveredArea` (mm²) und `borderTolerance` (mm). Die früheren Felder `vertexCount` und `free` sind weg; die Protokollversion blieb 9, weil das Prüfen noch nicht veröffentlicht ist.

## 34.3 Engine: Dateien

| Ort | Inhalt |
|---|---|
| `engine/src/inspect/` | Ein Befehl je Datei: `measure.cpp`, `section.cpp`, `interference.cpp`, `min_radius.cpp`, `isocurves.cpp`, `accessibility.cpp`, `mesh_groups.cpp`; dazu `mesh_store.cpp` (der Speicher der geladenen Netze), `sight.*` (34.4), `surface_integral.*` (Integrale über Flächen für Masse und Trägheit), `inspect_geometry.*` (`massOf`, `lengthOf`, `areaOf`, Dreiecke, ein Hüllkörperverzeichnis `TriangleBvh`), `inspect_context.*`. Die Signaturen stehen in `commands.hpp`. |
| `engine/src/mesh/` | Die eigenen Leser für STL und OBJ (`stl_reader.cpp`, `obj_reader.cpp`, kein OCCT-Leser), `mesh_builder.*` (Dreiecke, Punkte am selben Ort werden vereint, Grenzen), `mesh_body.*`, `mesh_data.*`. |
| `engine/src/features/mesh_import.cpp` | Die Schrittart `meshImport`. Die Summe aller Netze eines Dokuments ist auf `2 · maxMeshTriangles` (10 Millionen Dreiecke) begrenzt; mehr ist ein `kernel_failed` mit `meshTriangles` und `allowed`. |
| `engine/src/file/project_file.cpp`, `zip_writer.*`, `zip_reader.*` | Netze im Container (34.7). |

`InspectContext` (`inspect_context.hpp`) ist die Sicht der Befehle auf die Körper des letzten `model.sync`: `find`, `body`, `solid`, `meshBody` (werfen `unknown_body` oder `unsuitable_body`), `face`, `edge`, `vertex`, `faces`, `revision`, `accuracy`, `stopIfCancelled`. Befehle lesen nur: ein Befehl, der ein anderes Netz braucht, arbeitet an einer Kopie, und Boolesche Operationen laufen mit `SetNonDestructive(true)`. Jede Antwort trägt `revision` und die `meshKey`s ihrer Körper, damit die App eine veraltete Antwort erkennt.

**Rechenwege (bewusst):** Masse, Schwerpunkt und Trägheit rechnet `massOf` mit einem eigenen Integrator (`surface_integral`), nicht mit der adaptiven Regel von `shape_check.cpp`, die ohne die Schalter `CGFlag` und `IFlag` Schwerpunkt und Trägheit falsch liefert. Längen und Flächen kommen aus `lengthOf` und `areaOf` mit Toleranz, nicht aus `GCPnts_AbscissaPoint::Length` ohne sie. Der Schnitt rechnet die Fläche mit `BRepAlgoAPI_Common` gegen eine große ebene Fläche (nicht mit `BRepAlgoAPI_Section`, das Löcher als eigene Flächen füllt); die Deckel der Ansicht schneidet die App aus ihrem Anzeigenetz. Die Isokurven rechnet `Geom2dHatch_Hatcher` auf dem Rand der Fläche; Stücke an der Naht einer geschlossenen Fläche werden zusammengefügt. Netzflächengruppen wachsen über gemeinsame Kanten bis zum Knickwinkel.

## 34.4 Zugänglichkeit: Schnitt an den Schattenrändern

`inspect/sight.*` entscheidet, welcher Teil eines Dreiecks aus einer Richtung zu sehen ist. Ein Strahl je Dreieck liefert an einem Rand nur „frei“ oder „verdeckt“ für das ganze Dreieck; der Rand liefe dann an den Dreiecksgrenzen statt dort, wo die gerade Linie wirklich endet. Darum:

1. Der verdeckte Teil eines Dreiecks ist der **Schatten**, den die verdeckenden Flächen entgegen der Richtung auf es werfen. Innerhalb eines Dreiecks ändert sich die Antwort nur entlang des Schattens der Ränder dieser Flächen (der Kanten, wo sie enden, in Blickrichtung gesehen) und entlang der Linien, wo eine von ihnen das Dreieck durchstößt.
2. Die Dreiecke werden genau an diesen Linien geteilt. Ein Punkt, der eine Kante teilt, gehört zu den Dreiecken auf beiden Seiten, so hat das Bild keine Lücken.
3. Je Stück entscheidet ein Strahl.

Ein Hindernis, das keine Ecke eines Dreiecks verdeckt oder kleiner als jedes Dreieck ist, wird so wie jedes andere gefunden. `SightSettings::maxCuts` (500 000) begrenzt die Schnitte; darüber wird alles mit größerer Toleranz neu geschnitten. Die Antwort trägt ihr eigenes Netz, `freeArea`, `coveredArea` und `borderTolerance`: die Grenze von eben gegen eben liegt um etwa 0,0002 mm daneben, bei gekrümmtem Ziel um 0,02 oder 0,005 mm, bei gekrümmtem Hindernis um 0,05 mm mehr. Die eigenen Dreiecke haben dieselbe Genauigkeit wie das Analysenetz; ein Strahl startet etwa 1 µm in der eigenen Fläche (sonst wäre der Rand einer Öffnung ein falscher Hinterschnitt). Gemessen: eine Platte mit 400 Löchern braucht im Programm für den ersten Blick 4,0 bis 6,0 s, das Umkehren der Richtung rund 0,25 s. Nicht geprüft sind streifende Linien an gekrümmten Wänden und der Spitzenspeicher.

## 34.5 Namen: Reihenfolge, `absorbed`, `combine_many`

**Viele Werkzeuge.** Ein Muster oder eine Bohrung mit vielen Punkten, und `Kombinieren` mit vielen Werkzeugen, schnitt früher jede Kopie einzeln aus dem wachsenden Körper; die Zeit wuchs mit dem Quadrat der Zahl (100 Löcher 5 s, 600 Löcher 4 Minuten). `features/combine_many.*` ersetzt das:

- `combineInTurn(target, tools, op, misses, paramsOf, oneByOne)` verbindet oder schneidet die Werkzeuge nacheinander in der gegebenen Reihenfolge. Läufe aus Werkzeugen, die frei voneinander liegen, macht es **gemeinsam** in einer Booleschen Operation, in Runden, falls sich einige überlappen oder fast berühren (Hüllquader). Ein Werkzeug, das eine Kante teilt, eines, das scheitert, und die Werkzeuge daneben nimmt es einzeln. `oneByOne` schaltet die Läufe ganz ab. Es braucht ab 3 Werkzeugen (`hole.cpp`, `body_operation.cpp`).
- `InTurn::together` sagt, dass der Körper aus mindestens einem gemeinsamen Lauf stammt.

**Die Namen müssen gleich ausfallen**, weil Dokumente sich über sie auf Teile beziehen. Ein Lauf wird nur übernommen, wenn kein Teil eines Körpers in Stücke zerschnitten wird, deren Nummern von der Reihenfolge der Schnitte abhängen (`f2:end#2#1`) und keine Teile verschiedener Körper eins werden. Bleibt die Reihenfolge der Listen des Körpers (die Reihenfolge der Teile im Kern) entscheidend, wird das gezählt: `naming::decidedByOrder()` (`naming/carry.hpp`) zählt jede Entscheidung, die eine Liste fällte, weil keine Regel sagte, wessen Name gewinnt, oder weil Stücke desselben Namens am selben Ort liegen (`sortByPlace`). Ein Lauf mit einer solchen Entscheidung wird nicht übernommen; kommt eine nach einem Lauf, beginnt alles ohne Läufe.

**Folgeschritte.** Hat die Reihenfolge einen Namen entschieden und haben Schritte davor ihre Werkzeuge gemeinsam kombiniert, baut `Model::sync` diese Schritte noch einmal einzeln, `StepContext::inTurn()`, und alles, was von ihnen abhängt (`model/model.cpp`). Die Namen eines Dokuments sind so immer die des Einzelwegs.

**`putInOrder(body, target, tools)`** bringt die Teile eines Körpers in eine Ordnung, die nur von dem abhängt, was hineinging, und von den Namen. Eine Fläche, die Ziel oder Werkzeug unverändert mitbrachten, bleibt, wie sie ist. Eine Fläche, die das Kombinieren baute, behält die Ordnung der Fläche, von der sie stammt (die ihres Namens oder die, von der sie ein Stück ist): ein Draht mit den Kanten dieser Fläche behält ihre Reihenfolge, jeder andere Draht läuft von der ersten Kante dieser Fläche an, die noch in ihm liegt, sonst von dem kleinsten Namen; der äußere Draht zuerst, dann die, die auf einen Draht dieser Fläche zurückgehen, dann die neuen. Die Flächen einer Schale und die Schalen und Körper gehen nach dem Ort der Fläche, von der sie stammen (erst die des Ziels, dann die jedes Werkzeugs), dann nach dem Namen. Geometrie, Namen und Richtungen bleiben. Grund: Eine Boolesche Operation für viele Werkzeuge und eine je Werkzeug geben dieselben Flächen in anderer Ordnung, und spätere Kernoperationen hängen von ihr ab (eine Rundung, die auf dem einen Weg scheiterte, stürzte auf dem anderen ab). `combineInTurn` bringt darum jeden Körper ab 3 Werkzeugen auf diesem Weg in diese Ordnung. Einzel- und Schnellweg sind danach BRep-gleich (200 von 200 Fällen), die Zeit steigt um höchstens 2 %.

> [!WARNUNG]
> Bei Schritten mit 3 oder mehr Werkzeugen weicht die Ordnung der Teilformen vom alten Kern ab. Ein Folgeschritt, der von der Ordnung abhängt (eine Rundung oder Fase), kann in bestehenden Dateien anders ausfallen als vorher. Nicht geprüft: wie viele echte Dateien es trifft.

**`absorbed`.** Werden mehrere Teile eines Körpers eins, behält das Teil die Namen, die **nicht** gewannen (`Named::absorbed`), damit ein Bezug auf einen von ihnen es noch findet. Nicht aufgenommen werden die Namen der eigenen Teile des Schritts und eines Werkzeugs (kein Bezug kann sie kennen) und Namen, die den anderen Weg liefen. In der Antwort steht die Liste als `BodyFace.absorbed` (sortiert, je einmal; fehlt, wenn die Fläche keinen Namen aufnahm).

**Auflösen** (`naming/resolve.hpp`) hat vier Regeln in dieser Reihenfolge: (1) ein Teil trägt genau den Namen; (2) kein Teil trägt ihn, aber es gibt Stücke von ihm (`#1`, `#2` …): eine Menge nimmt alle, ein einzelner Bezug nur, wenn es genau ein Stück gibt, sonst `reference_ambiguous`; (3) weder noch, aber das Teil oder Stücke von ihm gingen in andere Teile ein (`absorbed`): diese treten an seine Stelle, bei einer Menge alle, bei einem einzelnen Bezug das eine, wenn es genau eines gibt, sonst `reference_ambiguous` (`f2:end` findet eine Fläche, die `f2:end#2` aufnahm); (4) sonst ist der Bezug verloren. Geraten wird nichts. Vergleich gegen den Stand vor dem Prüfen an 6339 Bezügen: 0 verloren, 7 neu gefunden.

**App.** Eine über `absorbed` gefundene Fläche hebt die App hervor (Fläche teilen, Silhouette teilen). Für Menge und Einzelbezug gilt `isNamedBy` in `app/src/model/reference-names.ts`.

Zwei Bereiche eines Schritts, die denselben Namen trügen, unterscheidet das Suffix `+<Hash>` (8.1).

## 34.6 App: Analysearten

Eine Art liegt in `app/src/analyses/<art>/` mit diesen Dateien:

| Datei | Inhalt |
|---|---|
| `ready.ts` | `READY`: ob die Art im Menü angeboten wird (die Einträge im Dokument bleiben in jedem Fall erhalten). |
| `rules.ts` | `defineAnalysisRules`: Menügruppe (`faces`, `bodies`, `curves`) und Rang, `shows` (`colours`, `cut` oder `own`: was beim Einblenden mit anderen passiert), die Zielfamilie, die Vorgaben (`defaults()`), optional `settingIssues` für Grenzen zwischen zwei Feldern. |
| `index.ts` | `plan(ctx, entry)` liefert Anfragen `{channel, key, ask(service)}` (der Schlüssel enthält die `meshKey`s der Körper); `build(ctx, entry)` liefert `{status, range?, surfaces?, combs?, lines?, markers?, volumes?, sections?}` für die Ansicht. Antworten holt `ctx.answer(want)`, Teures `ctx.memo`, Zahlen für die Eigenschaften `status.facts`. Optional `entryName`, `noTarget`, `startSettings`, `onPreview` für Live-Werte beim Ziehen ohne Engine-Anfrage. |
| `ui.tsx` | `defineAnalysisUi<"<art>">({kind, Target, Settings, More?, Legend?, Active?})`; Gemeinsames in `analyses/common/` (Zeilen, Zahlenfelder, Ziele, Auswahl, Flächen). |
| Texte | `app/src/i18n/{de,en}/main/analysis-<art>.ts`. |

Das Register (`registry.ts`, `ui-registry.ts`) sammelt die Arten; die Dokumentebene (`app/src/document/analyses.ts`, `analysis-rules.ts`) fragt nur die Regeln, nie den Namen einer Art. **Importregel:** Hinter der `index.ts` einer Art importiert nichts Werte aus `model/index.ts`, `screens/main/analysis-model.ts` oder dem Register (ein Test wacht). Farben stehen nur in `app/src/theme/` (ein Objekt je Farbreihe), nie in Dateien der Ansicht. Die Ansicht (`app/src/viewport/`) hat je ein Zeichenmodul: `section-clip.ts`, `section-cap.ts`, `section-handle.ts`, `three-section.ts` (Schnitt), `analysis-interference.ts`, `analysis-marker.ts` (Schwerpunkt und Berührpunkte), `analysis-lines.ts`, `analysis-envmap.ts`, `analysis-scalar.ts` (Arten mit Wertskala), `analysis-guides.ts` (Pfeile und Ringe), `analysis-groups.ts`, `analysis-mesh-lines.ts`. `analyses/requests.ts` führt die Anfragen aus; `document/measured.ts` hat das eine Zahlenformat aller Prüfwerkzeuge; `model/mass-combine.ts` (`combineMass(parts)` mit `density?`) ist die Stelle, an der ein Material seine Dichte einsetzen wird (`densityOf(body)` in `analyses/centerOfMass/content.ts`).

**Schnitt in der Ansicht.** Der Schnitt gilt für den Körper und die Anzeigen der Komponenten seines Ziels (Zebra, Karten, Marken, Gewinde, Vorschauen); ein Teil, das die Ebene abschneidet, lässt sich weder picken noch mit Fenster oder Malen wählen. Schwerpunktmarken und die Pfeile der Formschräge bleiben, Berührmarken und der Ring des Mindestradius verschwinden mit der entfernten Seite. Mit mehreren Ansichten schaltet jede den Schnitt für sich ab (`PaneHeader.tsx`, `view-group.ts` sendet `view` auch nach einer Größenänderung).

## 34.7 Netzkörper: Dateien, gehaltene Netze, Container

**Eintrag im Container.** `meshes/<Prüfsumme>.bin` (34.1). Netze werden mit Deflate auf der schnellsten Stufe (1) gepackt: Eine höhere Stufe braucht etwa dreimal so lange und macht sie kaum kleiner. Gemessen kostet das Packen rund 1 s je 24 MB; ob „gespeichert“ (ohne Kompression) besser wäre, ist nicht entschieden. `document.unpack` prüft jede Prüfsumme, die der Verlauf nennt, gegen die Datei und meldet sonst eine beschädigte Datei.

**Zip-Leser.** `ZipReader::extract` (`engine/src/file/zip_reader.cpp`) meldete bei einem Ausgabepuffer, der genau voll ist, gelegentlich `HC-FILE-004` („unpacks to more than its declared …“). Etwa jede 8. bis 10. gespeicherte Datei ließ sich nicht wieder öffnen, schon seit `3f464e0`. Ursache: Beast füllt im Zustand LEN mehr Bits nach, als der letzte Code hat; endet der Strom mit einem Code und Füllbits, die kürzer sind als die erste Tabelle (bis 15 Bits), hält er an, als wolle er mehr. Lösung: Nach den Daten schiebt der Leser **vier Nullbytes** nach, und ob der Strom wirklich in den Daten endete, prüft er aus den eingelesenen und nicht benutzten Bits (`data_type`) und `total_in` (die echte Eingabelänge). 30 000 Zufallsströme ohne Fehler; ein Doctest ist gegen den alten Stand rot.

**Gehaltene Netze.** `model.sync` schickte früher jedes Netz in jeder Antwort neu (88 Byte je Dreieck: 2 Millionen Dreiecke 704 MB und 755 ms). `model/held-meshes.ts` hält die Netze der letzten Antwort und die der letzten Antwort für das Dokument selbst (die zeigt die App wieder, wenn ein Dialog abgebrochen wird) und nennt sie in `model.sync.heldMeshes`. Kommt ein Körper ohne Puffer, den die App nicht hält, wirft `MeshNotHeldError`, und alles wird voll nachgefragt. Gemessen: eine Änderung neben einem Netz mit 1 Million Dreiecken 400,9 ms → 5,7 ms und 352 MB → 0,001 MB (Node, ohne Ansicht).

**Gehaltene Namen und Werte.** Mit `omitHeldBodies` bleiben auch die Namen der Flächen, Kanten und Ecken und die Werte eines gehaltenen Körpers weg. Bei vielen Körpern sind sie der größte Teil einer Antwort: gemessen an einer Baugruppe mit 1321 Schritten und 419 Körpern, ein Maß geändert, Text der Antwort 14,0 MB → 0,5 MB, Rundlauf der Engine 532 ms → 367 ms (Node, ohne Ansicht) und Zeit bis zum neuen Bild 1304 ms → 1079 ms.

- **Nie veraltet.** Der Netzschlüssel ist ein Hash des Schrittschlüssels, und in dem steht alles, woraus ein Name entsteht: die Id des Schritts, die Ids der Skizzenelemente, die Körper, die Namen und Schlüssel dessen, was er liest. Dieselbe Geometrie aus einer anderen Linie, einem anderen Schritt oder einem anderen Bezug hat deshalb einen anderen Schlüssel und kommt voll. Umbenennen durch den Benutzer ändert keinen Namen der Engine; die Reihenfolge der Körper ist immer die der Antwort. Eine neue Schrittart muss sich daran halten (`StepKey::text` in `engine/src/features/feature.hpp`).
- **Der Schlüssel allein genügt nicht.** Zwei Ergebnisse eines Schritts können denselben Schlüssel haben (`StepKey::reportOnly`, das kosmetische Gewinde einer Bohrung), und ein Körper kann neu vernetzt werden. `Model::answered_` merkt sich deshalb je Netzschlüssel, welches Netz die letzten Antworten gaben (`CachedBody::made`) und seit welcher Revision; ein Körper gilt nur als gehalten, wenn die Revision, die die App nennt, nicht älter ist. Eine neue Engine hat noch nichts gegeben und schickt alles.
- **Vollständig, bevor jemand liest.** `HeldMeshes.name()` liefert die Liste für eine Anfrage zusammen mit `complete()`, das die Körper ihrer Antwort aus genau dem ergänzt, was genannt war, Netz und Beschreibung als Paar. `ModelSync` ruft es auf, bevor die Anfrage als beantwortet gilt, denn nicht nur die Ansicht liest die Antwort (Abrunden und Fase nehmen die Tangentenketten aus `message.bodies`). Passt etwas nicht, wird derselbe Stand noch einmal angefragt, ohne etwas zu nennen. Eine Engine, die das Feld nicht kennt, lehnt den Befehl ab; dann geht die Liste nicht mehr mit, und alles kommt voll.
- **Tests.** `held_meshes_test.cpp` und `held-meshes-engine.test.ts` nehmen eine Folge von Änderungen (Rückgängig, verschobene und abgeschaltete Schritte, andere Bezüge, Vorschau, Genauigkeit, anderes Dokument, Neustart der Engine) einmal mit und einmal ohne gehaltene Körper und vergleichen die Körper nach jeder.

**App-Seite.** `app/src/steps/meshImport/` hat `index.ts`, `commands.ts`, `ui.tsx`, `Dialog.tsx`, `form.ts`, `spec.ts` (Einheiten und `guessUnit`: ein Netz, das nirgends länger als 1 ist, wird als Meter geschätzt), `messages.ts` und `pick-guard.ts`; Texte in `i18n/{de,en}/meshImport.ts`. `steps/measure/` hat `session.ts` (die laufende Messung, nie eine veraltete Zahl), `pick.ts` (was ein Klick bedeutet), `format.ts`, `draw.ts`, `Panel.tsx`, `Layer.tsx`, `card-place.ts`; „measure“ steht in `COMMANDS_WITHOUT_KIND`, weil es keine Schrittart ist. Dateien: `app/src/files/pack.ts` wirft `MeshFileMissing` (dann `HC-FILE-015` mit `missingMeshes`); Sicherungen bis 8 MiB packt die Seite selbst, fehlt eine Netzdatei, schreibt die Sicherung einen Platzhalter mit Prüfsumme (normales Speichern lehnt weiter ab). Die automatische Sicherung wartet nach einer großen Sicherung länger: eine Sekunde je 2,4 MiB, höchstens `maxWaitMs` (60 s).

## 34.8 Tests und offene Punkte

- Engine: `engine/tests/unit/inspect/*_test.cpp` (je Befehl eine Datei, `inspect_fixture.hpp` als Hilfe), `mesh/*`, `features/combine_many_test.cpp`, `naming_order_test.cpp`, `project_file_test.cpp`. Stand: doctest 1637 grün unter Windows; unter Linux (GCC 13) 1634 von 1636, rot nur `registry_test` und `sketch_curves_test:66`, beide schon vor dem Prüfen.
- App: `tests/unit/analyses/`, `tests/unit/steps/`; Vitest 10061 grün.
- E2E: `measure.spec.ts`, `section.spec.ts`, `inspect-more.spec.ts`, `mesh-import.spec.ts`, `inspect-section.spec.ts` (Schnitt mit zehn Analysearten), `inspect-layout.spec.ts`. Voller Lauf: 1802 grün, 2 rot (`main-window-navigation:551`, `viewport-camera:213`), beide einzeln je 3 von 3 grün; Ursache Zeitverhalten, kein Programmfehler belegt.
- **Offen:** Muster, die Flächen oder Kanten teilen, überlappende Ketten, Schnittmengen, Löcher über der Zylindernaht und „Kombinieren“ mit sehr vielen Körpern sind weiter langsam. Picken auf Netzen ist linear (`rayMesh`). Ein direkt vor dem Neuladen eingefügtes Netz kann verloren gehen. Rückgängig über 512 MiB verwirft die älteste Datei. Die `MeshStore` gibt nie frei (5 Millionen Dreiecke brauchen rund 440 MB).

# 35 Material und Darstellung (Material, Darstellung, Stückliste, Export)

Körper bekommen ein physisches Material und eine Darstellung, daraus werden Massen gerechnet, alle Körper stehen in einer Stückliste, und diese wird als CSV-Datei geschrieben. Das Protokoll blieb bei Version 9; die neuen Felder gehören zu `documentFormat` 3 (3.14). Alle neuen Dokumentfelder sind optional: Ein Dokument ohne sie bleibt gültig und ändert sich beim Laden nicht. Die Engine **rechnet nichts** aus Material und Darstellung. Sie prüft die Felder nur und liefert wie bisher pro Körper Volumen und `BodyMass` bei Dichte 1. Gewichtet wird in der App.

## 35.1 Datenmodell und Protokoll

Die Teile liegen in `protocol/parts/document/materials.json`; die Konstanten stehen in `engine-protocol.json`.

| Typ oder Feld | Inhalt |
|---|---|
| `PhysicalMaterial` | `id` (Buchstabe `x`), `name`, `density` (g/cm³, größer als 0, höchstens `maxMaterialDensity` = 25), `source` (`library` oder `custom`), `libraryId?`, `appearance?` (Verweis auf eine `Appearance`). |
| `Appearance` | `id` (Buchstabe `y`), `name`, `baseColor` (`#rrggbb`), `metalness` (0 bis 1), `roughness` (0 bis 1), `source`, `libraryId?`. Es gibt bewusst keine Deckkraft (die Durchsichtigkeit bleibt `Body.transparency`), keinen Klarlack und keine Textur. Ob ein Körper wie Glas aussieht, folgt aus diesen Werten (Abschnitt 35.5). |
| `HalfCubeDocument.materials`, `.appearances` | Zwei optionale Listen mit höchstens `maxMaterialEntries` (4096) Einträgen je Liste. |
| `Body.material`, `Body.appearance` | Optionale Verweise auf eine `id`. |
| `Body.faceAppearances` | Optionale Liste `{face, appearance}`. `face` ist der Flächenname (siehe Kapitel 29 und 34). Ein Name, den der Körper nicht mehr hat, wird nie geraten: Der Eintrag bleibt stehen und wirkt nicht. |
| `DocumentSettings.massUnit` | `g`, `kg` oder `lb`. Standard `g`. |

**Namen:** `maxMaterialNameChars` = 200. Ein Name ist je Art eindeutig. **Ids:** Eine Id bezeichnet genau eine Sache (`app/src/document/id-rules.ts`): Die Buchstaben `x` und `y` sind neu, Körper, Skizzen und Schritte behalten ihre.

**Prüfung in der Engine:** `engine/src/model/document.cpp` (um Zeile 719) prüft die Listen, die Dichte, die Namen, die Verweise und die Grenzen und antwortet mit `bad_document` samt Pfad. Sie rechnet nichts. Die Felder `materials`, `appearances` und `massUnit` liegen in `MODEL_FREE_FIELDS` (`app/src/model/model-sync.ts`): Eine Änderung an ihnen löst **keinen Neuaufbau** aus. Auch `Body.material`, `Body.appearance` und `Body.faceAppearances` ändern die Form nicht. Sie gelten darum als modellfrei.

**Bibliothek:** `app/src/materials/library.json` (Version 1) hat 20 Materialien und 17 Darstellungen. Jeder Eintrag trägt einen Namen in `de` und `en` und eine eigene Quellenzeile. Ein Bibliothekseintrag wird beim Zuweisen ins Dokument kopiert (`libraryId` hält die Herkunft). Eine schon gemachte und nicht geänderte Kopie wird wiederverwendet. Die Bibliothek bleibt schreibgeschützt.

## 35.2 Masse und Steiner-Satz

**Einheiten:** Die Engine liefert Volumen in mm³ und `BodyResult.mass` (`BodyMass`: `center` und `inertia` mit `xx`, `yy`, `zz`, `xy`, `xz`, `yz`) bei Dichte 1. Die Produkte stehen mit Minuszeichen, sind also Einträge des Tensors. Die App rechnet in Gramm:

- Masse eines Körpers: `m = V[mm³] · ρ[g/cm³] · 1e-3` in Gramm (`massInGrams`, `app/src/materials/physical.ts`).
- `fromGrams` rechnet in die Masseneinheit um: 1 lb = 453,59237 g. Die Trägheit hat die Einheiten g·mm², kg·m² und lb·in² (1 in = 25,4 mm).
- Dichte in g/mm³ = g/cm³ · 1e-3. Mit ihr gewichtet `combineMass` (`app/src/model/mass-combine.ts`) den Tensor jedes Körpers.

**Zusammenfassen mit dem Steiner-Satz (Satz der parallelen Achsen):** `combineMass` bekommt eine Liste von `MassPart` (Masse, Schwerpunkt, Trägheit um den eigenen Schwerpunkt) und liefert Gesamtmasse, gemeinsamen Schwerpunkt `C = Σ mᵢ·cᵢ / M` und die Trägheit um `C`: Für jeden Körper wird zum gewichteten Tensor `ρᵢ·Iᵢ` der Beitrag `mᵢ·(|d|²·E − d·dᵀ)` mit `d = cᵢ − C` addiert (`E` ist die Einheitsmatrix).

**Anzeige:** `summarizeMass` und `physicalTotal` (`materials/physical.ts`) bauen daraus die Zahlen für Dialog, Messen und Stückliste. Die Zahl hat so viele Nachkommastellen wie `lengthDecimals` (3, nicht einstellbar), mindestens drei gültige Stellen und keine Nullen am Ende.

**Regeln, die nie verletzt werden:**

- Die Masse ist die eines **vollen Körpers**. Hohlräume und Füllgrad zählen nicht.
- Kein Material heißt „–“. Es wird nie eine Dichte geraten.
- Eine Summe ist leer, sobald ein Körper kein Material oder kein Volumen hat. Die Anzeige sagt, wie viele Körper fehlen. Es gibt nie eine Summe, die unvollständig wie vollständig aussieht, und nie die Zahl 0 für „nichts gewogen“.

**Schwerpunktanalyse:** Hat jeder Körper ein Material, ist sie der **Massenschwerpunkt** (Masse in der Karte, Trägheit in Masseneinheiten). Fehlt einem Körper das Material, ist sie der **Volumenschwerpunkt** (Dichte 1). Der Text sagt es und nennt die Körper ohne Material. Die Texte stehen in `app/src/i18n/{de,en}/main/analysis-centerOfMass.ts`.

## 35.3 Stückliste und CSV

`materials/bom-model.ts` baut die Tabelle aus Dokument und Modell: eine Zeile je Körper, der nach dem letzten Neuaufbau besteht (Körper ohne Volumen im Modell und Vorschaukörper fehlen), gruppiert nach Komponente in der Reihenfolge des Baums (`inTreeOrder`); eine Gruppe hat ihre `level`, und ihre Summe zählt die Komponenten darin mit (`nested`). Eine oberste Komponente ohne eigene Körper hat keine Zeile. Ausgeblendete Körper sind Zeilen mit einer Marke. Die Anzahl ist die Zahl der Stellen der Komponente (`placesByComponent`, 52.6), ausgeblendete mitgezählt; Volumen und Masse gelten für alle zusammen. Gleiche Körper werden nicht zusammengefasst, weil sie gleich aussehen. Eine Komponente, die in mehreren anderen liegt, steht einmal da, unter der ersten, und die Summe einer Gruppe ist die der Zeilen darunter. Die Sortierung ist eine reine Funktion (`BomSort`, Standard Spalte `nr` aufsteigend).

`materials/bom-csv.ts` schreibt die Datei aus demselben Modell, damit Dialog und Datei dieselben Zahlen und Summen haben:

- Die letzte Spalte „Pfad“ nennt den Weg zur Komponente von oben; die Spalten davor sind unverändert.
- Zeilenenden CRLF, Zitierregeln nach RFC 4180.
- Dezimalzeichen nach der Oberflächensprache, Einheiten in den Überschriften (`Masse [g]`).
- **Formelschutz:** Beginnt ein Textfeld (nach Leerzeichen, Tabulator oder CR) mit `=`, `+`, `-` oder `@`, steht ein `'` davor, damit ein Tabellenprogramm es nicht als Formel liest.
- Trennzeichen: Semikolon, Komma oder Tabulator (Standard `;` in der deutschen, `,` in der englischen Oberfläche); die UTF-8-Kennung ist wählbar (Standard an).
- Höchstens `MAX_EXPORT_BYTES` (16 MiB) je Datei.

## 35.4 Export: Wege und Sicherheitsregeln

Der Export ist ein eigener Befehl (`export.open`, `export.run`) mit einem Dialog für alle Formate. Die Formate stehen in einer festen Tabelle (`EXPORT_FORMATS` in `app/src/files/export-types.ts`). Jeder Eintrag hat Endung, Art (`mesh`, `cad`, `sketch`, `table`) und Größengrenze. Die Stückliste `bom-csv` baut die Seite (`app/src/export/export-file.ts`), die Geometrieformate baut die Engine (Kapitel 48). Ein neues Format ist ein neuer Eintrag, kein neuer Dialog.

**Die Seite sendet nie einen Pfad.** Der Hauptprozess (`desktop/src/files/export-ipc.ts`, `export-main.ts`, in der Seite über die Preload-Schnittstelle `exporter`) bekommt nur:

1. ein Format aus der festen Tabelle,
2. einen Namensvorschlag ohne Ordneranteil,
3. die Bytes.

Der Hauptprozess öffnet das Speichern-Fenster des Systems, hängt die Endung des Formats selbst an (`withExportExtension`) und schreibt **nur**, was der Nutzer dort gewählt hat. Ohne seine Wahl wird nichts geschrieben.

**Prüfung der Anfrage** (`parseExportRequest`):

- Strenge Argumentprüfung, unbekannte Schlüssel werden abgelehnt (`refuseUnknownKeys`). Nur der vertrauenswürdige Hauptframe darf anfragen.
- Die Bytes sind ein nicht leeres `Uint8Array` von höchstens `maxBytes` des Formats (256 MiB für Geometrie, 16 MiB für die Stückliste). Ihr Rahmen muss zum Format passen (`checkContent`): CSV und OBJ gültiges UTF-8 ohne NUL, DXF Text von „0 SECTION“ bis „0 EOF“, STEP Text ab `ISO-10303-21;`, IGES Text mit `S` in Spalte 73 der ersten Zeile, STL binär (80 Byte Kopf, der nicht mit `solid` beginnt, Dreieckszahl, 50 Byte je Dreieck, Länge passt genau), 3MF ein ZIP (`PK\3\4`).
- Im Namen sind `\ / : * ? " < > |`, Bidi-Steuerzeichen, „.“ und „..“ verboten.
- Windows-Gerätenamen, Datenströme und Pfade der Form `\\.\` oder `\\?\` werden abgelehnt (`isUnsafeTarget`).
- Das Schreiben ist atomar (`writeFileAtomically`): erst eine Datei neben dem Ziel, dann ersetzen.

**Fehlercodes:** `HC-EXPORT-001` kein Speicherplatz, `-002` keine Schreibrechte, `-003` Name oder Pfad ungültig oder zu lang oder Ordner weg, `-004` Datei in Benutzung, `-005` das System lehnt aus anderem Grund ab (Systemcode in der Meldung), `-006` der Export ließ sich nicht vorbereiten (auch zu groß), `-007` die Engine baute keine Datei (Kapitel 48), nichts geschrieben. `-001` bis `-005` sind die Dateifehler des Speicherns `HC-FILE-010` bis `-014` unter anderem Namen. Die Texte stehen in `app/src/i18n/{de,en}/export.ts`.

## 35.5 Darstellung im Bild: Vorschaukugel und Umgebung

**Vorrang:** Fläche vor Körper vor Material vor Farbe des Themas. Ein Körper mit Darstellung sieht in allen sieben Farbthemen, hell und dunkel, gleich aus. Auswahl, Überfahren, Analysen, `transparency`, die AltGr-Durchsicht und die blasse Anzeige der inaktiven Komponente liegen darüber.

**Ansicht:** `viewport/three-appearance.ts` ordnet jedem Körper Materialplätze und Flächengruppen (`faceGroups`) zu, wenn Flächen eine eigene Darstellung haben. `viewport/three-body-material.ts` hat `BodyMaterial` (ein `MeshStandardNodeMaterial` mit der Tonkurve des Projekts). Es gibt keinen Shader je Farbe.

**Metall:** Metallische Darstellungen spiegeln eine feste, erzeugte Studio-Umgebung (`materials/look-environment.ts`: Himmel und weiche Leuchtkästen). Dieselbe Funktion nutzen Ansicht und Vorschaukugel, damit beide gleich aussehen. Ein Körper ohne Darstellung ist von der Grafikoption für die Umgebung nicht betroffen.

**Spiegelungen und Rauheit:** Die Spiegelungen im Ruhebild sind ein scharfes Spiegelbild, das nur eine glatte Fläche zeigt. `reflectionShare` (`viewport/graphics.ts`) gibt darum den Anteil der Spiegelstärke des Farbthemas zurück, den eine Fläche je nach `roughness` behält: bis 0,3 voll, bis 0,6 ausgeblendet (glatte Überblendung, `REFLECTING_ROUGHNESS`), darüber keine. `ThreeViewport.paintBody` setzt ihn mit `setReflect` je Material des Körpers; ein Körper ohne eigene Darstellung behält die volle Stärke. Gummi (0,6) und Holz (0,7) der Bibliothek spiegeln deshalb nicht, Metalle und Glas voll.

**Glas und klarer Kunststoff:** Die Daten haben dafür kein Feld. `materials/glass.ts` (`glassTraits`) leitet es ab: Die Bibliothekseinträge `glass` und `acrylic` und ihre Kopien (`libraryId`) sind von selbst klar (`CLEAR_OPACITY` 0,12, mal der Deckkraft des Körpers). Jede andere Darstellung mit `roughness` ≤ 0,2 und `metalness` ≤ 0,05 ist Glas, sobald der Körper durchsichtig ist. Eine Materialdichte unter 1,8 g/cm³ macht daraus Acryl.

- **Rechnung:** `viewport/glass.ts` hat die Formeln und Zahlen als reine Funktionen, `viewport/three-glass.ts` dieselben als Shaderknoten. `BodyMaterial.glass` (`""`, `"full"`, `"simple"`) wählt den Zweig beim Bau des Shaders; ein Körper ohne Glas bekommt den unveränderten Shader. Glas liegt im durchsichtigen Durchgang, beide Seiten nacheinander. Die Farbe der Scheibe ist eine Durchlassfarbe und wird mit dem Bild dahinter malgenommen: Schwarz dahinter bleibt schwarz, Weiß bekommt einen leichten Ton. Dazu kommen nur das gespiegelte Licht und bei mattem Glas das gestreute. Beides steckt in einer Mischung (`setGlassBlending`: Bild = (Hintergrund + Licht) · Durchlass). Es gibt keine Brechung und keinen zusätzlichen Durchgang.
- **Spiegelung:** Sie steigt von 0,045 (gerade) auf 0,4 (flach) und zeigt einen gerechneten Lichtraum, der fest in der Welt steht. Ohne Umgebungslicht (Stufe Standard) hat er nur die breiten Leuchten.
- **Schnittkanten:** `edgeShares` misst je Fläche mit Strahlen, wie tief das Material dahinter ist, einmal je Netz, und legt den Anteil als Eckpunktattribut `hcGlassEdge` ab.
- **Schatten:** Ein Körper aus Glas steht nicht in der Schattenkarte der festen Körper. `viewport/three-glass-shadow.ts` hat ein zweites Licht mit einer eigenen Karte, die den geschluckten Anteil des Lichts aufsummiert (`glassShadow`). Beides gibt es nur, solange ein Körper aus Glas da ist; neu gezeichnet wird die Karte nur, wenn sich der Boden ändert.
- **Einfacher Look:** Bei AltGr-Durchsicht und blassen Körpern wird Glas wie jeder andere Körper gezeichnet.

**Saum:** Hover und Auswahl zeichnen ihre Linien mit einem schmalen schwarzen oder weißen Saum, je nach Körperfarbe gewählt, damit die Linie mindestens 3:1 sichtbar bleibt (`viewport/selection-rim.ts`).

**Vorschaukugel:** `ui/appearance-preview/render-sphere.ts` rechnet die Kugel in Software, ohne WebGL. Das Ergebnis liegt im Zwischenspeicher `sphere-cache.ts`, getrennt für hellen und dunklen Grund. So kostet eine Liste mit vielen Einträgen nichts, und Dialog und Verwaltung zeigen dieselbe Kugel wie die Ansicht. Glas ist eine durchsichtige Kugel mit derselben Oberfläche wie in der Ansicht (`SphereLook.seeThrough`): Klare Bibliothekseinträge sind es immer, jede andere glatte Darstellung nur, wenn ein durchsichtiger Körper des Dokuments sie als Glas zeigt (`ballOf` und `glassInUse` in `materials/appearance.ts`).

## 35.6 Vererbung

`document/kinds/reconcile.ts` (`inheritLook`) gibt einem neuen Körper Material und Darstellung des Körpers, aus dem er entsteht, aber **nicht** die Flächendarstellungen. Das gilt für Anordnung und Spiegeln mit `newBody` aus Körpern, für Verschieben und Ausrichten mit Kopie und für `splitBody` (über `copySources`). Bestehende Datensätze behalten ihre Felder. Die Rückführung (`reconcile`) übernimmt vorhandene Körper unverändert (`before.find(...) ?? inheritLook(...)`).

## 35.7 Befehle, Werkzeuge und Dialoge

| Befehl | Zweck |
|---|---|
| `body.setMaterial` | `{bodies?, components?, material?` oder `library?, language?}`: weist ein Dokumentmaterial oder ein Bibliotheksmaterial (samt Darstellung) zu. Ohne `material` und `library` nimmt er es weg. Ein Schritt für Rückgängig. |
| `body.setAppearance` | `{bodies/components` oder `bodies + faces, appearance?` oder `library?}`. |
| `document.setMassUnit` | `{unit}`. |
| `material.open`, `appearance.open`, `export.open`, `export.run` | Öffnen der beiden Dialoge, Öffnen des Exports und Ausführen des Exports. |

Die Werkzeuge der Gruppe „Ändern“ (Physisches Material, Darstellung, Materialien, Stückliste) stehen im Gruppenmenü (Rangfolge 910, 915, 920, 940; Dateien `app/src/screens/main/toolbar/{material,appearance,materials,bom}.ts`; Materialien und Stückliste haben keinen eigenen Befehl, nur den Werkzeugeintrag). Sie ändern nur das Dokument, kein Zeitleistenschritt. Die Dialoge liegen in `app/src/screens/main/` (`MaterialDialog`, `AppearanceDialog`, `AppearanceList`, `MaterialsDialog`, `BomDialog`, `ExportDialog`, `MassUnitChip`, `AppearanceDot`, `MaterialMenuEntries`).

**Dialogwirt:** Jeder Wirt belegt den Arbeitsbereich mit `claimDialog`. Die Werkzeugleiste sperrt dann mit dem Hinweis `main.toolbar.dialogOpen`, und Rückgängig wartet. Physisches Material und Darstellung wiederholt die Leertaste, Materialien und Stückliste nicht.

**Weitere Stellen:** die Messkarte hat eine Zeile „Masse“, der Browser einen Farbpunkt je Körper (`AppearanceDot`) und die Zeile „Masseneinheit“ unter „Dokumenteinstellungen“ (`MassUnitChip`), das Kontextmenü eines Körpers oder einer Komponente zwei Einträge (`MaterialMenuEntries`).

## 35.8 Tests und offene Punkte

- App: `tests/unit/materials/` (`appearance`, `assign`, `bom-csv`, `bom-model`, `dialog-model`, `dialog-render`, `glass`, `library`, `look-environment`, `mass-rows`, `mass-unit-chip`, `physical`, `shipped-library`), für Glas auch `tests/unit/viewport/glass.test.ts` und `tests/unit/ui/appearance-preview.test.ts`, im echten Programm `tests/e2e/specs/viewport-glass.spec.ts` und `glass-bodies.spec.ts`, und die Prüfungen der Datenform unter `tests/unit/document` und `tests/unit/commands`.
- Desktop: `tests/unit/files/export-ipc.test.ts` (Namen, Geräte, Größe, UTF-8).
- E2E: `materials.spec.ts`, `bom.spec.ts` und die Bildspezifikationen `manual-screenshots-material.spec.ts` (Handbuchbilder) und `block8-review-shots.spec.ts`.
- **Nicht geprüft:** das Verhalten einer älteren Engine bei einem Dokument mit den neuen Feldern.
- **Offen:** Weitere Exportformate (Geometrie) fehlen. Füllgrad und Hohlräume gehen nicht in die Masse ein.

# 36 Programm-Einstellungen (SQLite im Datenordner)

Die Einstellungen des Programms (Farbthema, Hell/Dunkel, Sprache, alle Einträge des Einstellungsdialogs, „Begrüßung nicht mehr zeigen“, Zeitpunkt der letzten Update-Suche, zuletzt gezeigtes „Was ist neu“) liegen in einer SQLite-Datei, die der Hauptprozess besitzt. Sie überleben Updates, das Deinstallieren (außer der Nutzer kreuzt im Setup **Einstellungen auch entfernen** an, Abschnitt 36.7) und eine Neuinstallation.

## 36.1 Ort und Anbindung

- **Datei:** `<userData>\settings.sqlite`. `userData` ist im installierten Programm `%APPDATA%\HalfCube` (Electron, `app.setName`), daneben liegen `recovery\` (Kapitel 3.15) und `setup-choices.json`. Velopack löscht beim Deinstallieren nur `%LOCALAPPDATA%\HalfCube` (Programmordner und Chromium-Daten unter `session\`) und lässt `%APPDATA%\HalfCube` stehen; das Setup löscht dort auf Wunsch die Einstellungsdateien (36.7).
- `HALFCUBE_USER_DATA` lenkt den Ordner um: `scripts/dev.ps1` nimmt `_build\dev-data`, die E2E-Tests je Programm einen Temp-Ordner. Entwicklung und Tests berühren die Datei des installierten Programms nie.
- **Anbindung:** `node:sqlite` (`DatabaseSync`) aus dem Node von Electron, kein natives Fremdmodul. Electron 45.5 bringt Node 24.22 mit SQLite 3.54; ab Node 24.15 ist das Modul ohne Schalter nutzbar („Stability: 1.2 – Release candidate“, https://nodejs.org/docs/latest-v24.x/api/sqlite.html). Die Unit-Tests laufen mit dem System-Node und echten Dateien.

## 36.2 Schema

| Tabelle | Spalten | Inhalt |
|---|---|---|
| `settings` | `key TEXT PRIMARY KEY`, `value TEXT` | ein Text je Schlüssel; was er bedeutet, prüft der Speicher der Seite beim Lesen |
| `meta` | `key TEXT PRIMARY KEY`, `value TEXT` | `legacyImported = "1"`, sobald localStorage übernommen ist |

Beide `STRICT, WITHOUT ROWID`. `PRAGMA application_id = 0x48437562` („HCub“), `PRAGMA user_version = 1`, `journal_mode = WAL`, `synchronous = NORMAL`, `busy_timeout` 2 s. Jede Anfrage ist eine Transaktion (`BEGIN IMMEDIATE`). Die Tabelle `settings` ist ein fester Vertrag: Spätere Versionen dürfen Tabellen ergänzen, sie aber nicht unverträglich ändern. Eine Datei mit höherer `user_version` wird so benutzt, wie sie ist; Schlüssel, die diese Version nicht kennt, bleiben in der Datei und gehen nicht an die Seite.

## 36.3 IPC-Vertrag

Kanäle (`app/src/prefs/settings-bridge.ts`), Präfix `halfcube:`:

| Kanal | Art | Inhalt |
|---|---|---|
| `settings-load` | `sendSync` beim Laden der Seite | `{ values, legacyImported, problem }` |
| `settings-write` | `invoke` | `{ set: {Schlüssel: Text}, remove: [Schlüssel] }` → `SettingsWriteResult` |
| `settings-import` | `invoke` | `{Schlüssel: Text}` aus localStorage → `SettingsWriteResult` |
| `settings-problem-seen` | `send` | die Seite hat den Startbefund gezeigt |

- `desktop/src/settings/settings-ipc.ts` lässt nur den Hauptframe der eigenen Seite zu und prüft jede Anfrage erneut: nur bekannte Felder, nur Schlüssel aus `app/src/prefs/setting-keys.ts`, Werte als Text mit 1 bis 1024 Zeichen ohne Steuerzeichen (die Anordnung der Bereiche `panels.layout` bis 4096 Zeichen und nur als gültige Anordnung, Kapitel 37.3; die Linienstile `lines.<thema>.<modus>` bis 2048 Zeichen und nur als gültige Linienstile, Kapitel 40.3; die Tastaturbelegung `keys.preset` und `keys.overrides` nur als gültige Vorlage und gültige eigene Tasten, Kapitel 41.6), höchstens ein Eintrag je Schlüssel, kein Schlüssel zugleich gesetzt und entfernt. Abgelehnte Anfragen werden geloggt, nichts davon wird geschrieben. Die Seite nennt nie einen Pfad.
- **Synchron beim Start:** Der Preload liest die Werte mit `sendSync`, bevor die Skripte der Seite laufen. `theme/runtime.ts` und `i18n/runtime.ts` lesen beim Import, also hat schon das erste Bild Thema und Sprache aus der Datei.
- **Preload** (`app/src/prefs/settings-client.ts`): hält die Werte der Seite, `get` antwortet synchron, `set`/`remove` ändern sie sofort und sammeln alle Änderungen einer Aufgabe zu einer Anfrage (Microtask). So wird `setMany` des Einstellungsdialogs eine Transaktion.
- **Seite** (`app/src/prefs/preferences.ts`): Mit Desktop-Brücke laufen alle Speicher über `bridge.settings` (Schlüssel ohne Präfix), ohne Brücke (nackte Dev-Seite, Unit-Tests) über localStorage mit Präfix `halfcube.` wie bisher.
- **Ein neuer Schlüssel** braucht seinen Eintrag in `setting-keys.ts`. `tests/unit/prefs/setting-keys.test.ts` vergleicht die Liste mit den Schlüsseln, die die Speicher wirklich benutzen.

## 36.4 Schäden und Fehler

| Fall | Verhalten | Code |
|---|---|---|
| SQLite meldet `SQLITE_CORRUPT` oder `SQLITE_NOTADB`, `quick_check` ≠ ok, fremde `application_id`, Tabelle `settings` mit anderer Form | Datei samt `-wal`/`-shm` wird zu `settings.damaged-JJJJMMTT-hhmmss.sqlite` umbenannt, neue Datei, Standardwerte | HC-SETTINGS-001 |
| Datei oder Ordner nicht nutzbar (Rechte, Platte voll, gesperrt) oder das Umbenennen scheitert | Datenbank `:memory:` mit demselben Schema für diesen Lauf, die Datei bleibt unberührt | HC-SETTINGS-002 |
| Schreiben scheitert im Betrieb | Antwort `{ ok: false, problem }`, der Wert gilt in der Seite bis zum Beenden | HC-SETTINGS-002 |

- SQLite löscht beim Schließen einer beschädigten Datei ein WAL, das es nicht nutzen kann. Darum kopiert `SettingsDb.open` ein vorhandenes, nicht leeres `-wal` vor der Prüfung (`settings.sqlite-wal.before-check`) und legt die Kopie bei einem Schaden mit beiseite; sonst wird sie gelöscht.
- Den Startbefund liefert `settings-load` bei jedem Laden, bis die Seite `settings-problem-seen` schickt. Gezeigt wird er mit `useReportFailure` nach Ladebildschirm und Begrüßung (`app/src/prefs/use-settings-problems.tsx`), jeder Code höchstens einmal je Seite.

## 36.5 Übernahme aus localStorage

Steht `legacyImported` nicht in der Datei, liest die Seite beim Start die `halfcube.*`-Einträge aus localStorage, behält erlaubte Schlüssel mit gültigem Text und schickt sie an `settings-import`. Der Hauptprozess schreibt sie nur, wo die Datei noch keinen Wert hat (`INSERT OR IGNORE`), und setzt `legacyImported` in derselben Transaktion. Erst wenn die Antwort `persisted: true` lautet, löscht die Seite die übernommenen Einträge aus localStorage: Nach einer beschädigten oder gelöschten Datei sollen die angekündigten Standardwerte gelten und keine alten Werte zurückkommen. Läuft das Programm nur im Speicher, bleibt localStorage, und die Übernahme wiederholt sich beim nächsten Start.

## 36.6 Tests

- Unit: `tests/unit/prefs/settings-db.test.ts` (echte Dateien: Anlegen, Neustart, Transaktion, Übernahme, neuere Version, Schaden mit WAL, fremde Datei, Speicherbetrieb), `settings-ipc.test.ts` (Frames, Form, Grenzen, Startbefund), `settings-client.test.ts` (Preload, Übernahme, Hinweise), `setting-keys.test.ts`.
- E2E: `settings-store.spec.ts` (Neustart, erstes Bild, Datenordner, Übernahme, beschädigte Datei). Die Fixture leert vor jedem Test die Tabelle `settings` des Testprogramms; Helfer und Specs lesen und schreiben die Datei aus dem Testprozess (`tests/e2e/support/settings.ts`, `app.open(search, settings, session)`).
- **Nicht geprüft:** ein echter Durchlauf Installieren – Deinstallieren – Neu installieren mit dieser Version; ein Datenordner auf einem umgeleiteten Roaming-Profil (Netzlaufwerk, WAL ist dort nicht vorgesehen).

## 36.7 Deinstallieren: das Kästchen „Einstellungen auch entfernen“

Entscheidung des Besitzers (2026-12-11): Das Deinstallationsfenster des Setups (`installer/setup/UninstallWindow.cs`) hat ein Kästchen **Einstellungen auch entfernen**, **standardmäßig nicht angekreuzt**. Ohne Häkchen bleibt alles wie in 36.1.

- **Was das Häkchen entfernt** (`installer/setup/SettingsCleanup.cs`, nur bekannte Dateinamen, nie ein Ordner samt Inhalt): `settings.sqlite` mit `-wal`, `-shm`, `-journal` und `-wal.before-check`, die Kopien `settings.damaged-<Datum>-<Zeit>[-<n>].sqlite` (mit `-wal`/`-shm`) und `setup-choices.json` (mit `.tmp`), außerdem von „3D drucken“ (Kapitel 51) die Slicer-Datei `print-slicer.json` (mit der Temp-Datei `~print-slicer.json.<8 hex>.tmp` eines unterbrochenen Schreibens, `desktop/src/print/print-store.ts`) und im Ordner `print-cache\` (`desktop/src/print/print-cache.ts`) jede gewöhnliche Datei direkt darin, wie es auch „Leeren“ im Programm tut; danach der Ordner, wenn er leer ist. Ein Unterordner oder eine Verknüpfung in `print-cache\` wird nicht angefasst und gemeldet. Der Datenordner `%APPDATA%\HalfCube` wird nur gelöscht, wenn er danach leer ist.
- **`recovery\` bleibt unberührt, solange ein Eintrag darin liegt** (`<id>.json` oder `<id>.<8 hex>.hcube`, Kapitel 3.15): Das ist nicht gespeicherte Arbeit nach einem Absturz, und HalfCube bietet sie nach einer Neuinstallation wieder an. Das Häkchen löscht sie nicht (Hinweistext des Kästchens nennt das). Liegt kein Eintrag darin, gehen nur die Betriebsdateien (Instanzmarken `instances\<32 hex>.json`, unterbrochene `~*.tmp`) und danach die leeren Ordner.
- **Reihenfolge und Fehler:** `UninstallEngine.RunAsync(…, removeSettings)` räumt erst, nachdem Velopacks `Update.exe --uninstall --silent` mit Code 0 geendet hat und der Programmordner weg ist. Scheitert Velopack, bleiben die Einstellungen liegen. Eine Datei, die sich nicht löschen lässt (gesperrt, schreibgeschützt ohne Recht), kommt in `SettingsRemoval.NotRemoved`; die Fertig-Seite nennt sie in einer zweiten Karte, die Deinstallation gilt trotzdem als gelungen (Exitcode 0).
- **Links:** Eine Verknüpfung oder Junction an der Stelle von `recovery\`, `instances\`, `print-cache\` oder einer der Dateien wird nicht betreten und nicht gelöscht, sondern gemeldet. Ist der Datenordner selbst eine Junction (der Nutzer hat ihn umgelegt), werden darin nur die bekannten Namen gelöscht und die Junction bleibt.
- **Deinstallieren über „Apps“ in Windows:** Velopack trägt `UninstallString` = `"<Programmordner>\Update.exe" --uninstall` und `QuietUninstallString` = `… --uninstall --silent` ein (Velopack 1.2.161, `src/bins/src/windows/registry.rs`, `commands/uninstall.rs`). Dieser Weg führt direkt in Velopack, nicht durch unser Fenster: Velopacks eigener Systemdialog, kein Kästchen, die Einstellungen bleiben immer. Das steht im Handbuch (Abschnitt 17.4).
- **Prüfung:** `HalfCube-Setup.exe --test-layout <Ordner>` prüft das Kästchen (Standard aus, Tastatur, Farben, jede Sprache mit Setup-Texten, hell und dunkel, 100/150/200 %), das Entfernen an echten Dateien in einem Temp-Ordner (bekannte Namen, `recovery` mit und ohne Eintrag, `print-cache` mit Unterordner, gesperrte Datei, Junction) und das Zusammenspiel mit dem Fenster (Wert geht an die Engine, ein Rest macht die Deinstallation nicht zum Fehler). `--selftest-gui <Ordner> --uninstall --remove-settings` fährt dieselbe Strecke mit der echten Engine und macht Bilder; `--headless --uninstall --remove-settings` ohne Fenster.
- **Mehrere Fenster:** Bereiche in eigenen Fenstern (Kapitel 37.5) laufen in derselben Seite und demselben Renderer wie das Hauptfenster (React-Portal), ohne eigenen Preload. Ein zweiter Stand der Einstellungen entsteht nicht, eine Änderungsmeldung an andere Fenster ist nicht nötig.

# 37 App: Bereiche verschieben und andocken

Der Browser und die Skizzen-Palette lassen sich an ihrer Kopfzeile herausziehen, frei schweben lassen und in Seitenspalten andocken (innerhalb des Programmfensters). Ein Bereich kann auch in ein eigenes Fenster außerhalb des Programmfensters gelegt werden, auch auf einen anderen Monitor (Abschnitt 37.5; nur im Desktop-Programm). Der Code liegt in `app/src/screens/main/panels/`, der Teil im Hauptprozess in `desktop/src/panel-windows.ts`.

## 37.1 Dateien

| Datei | Inhalt |
|---|---|
| `panel-layout-schema.ts` | Form der Anordnung, Grenzen, Standard, strenge Prüfung `parsePanelLayout` und `formatPanelLayout`. Ohne Imports: `prefs/setting-keys.ts` nutzt die Prüfung, und diese Liste wird in Preload und Hauptprozess gebündelt. |
| `panel-layout.ts` | reine Operationen: `placePanel` (Ablegen an einer Zone), `togglePanel` (Doppelklick), `setColumnWidth`, `setActiveTab`, `setFloatRect`, `visibleArrangement`, `columnWidth`, `isDefaultArrangement` |
| `dock-zones.ts` | Geometrie beim Ziehen: Spalten und Gruppen, die Symbole, `hitTest` und das Vorschaurechteck `previewRect` |
| `panel-store.ts`, `panel-runtime.ts` | Speicher über den Einstellungen (`createPanelLayoutStore`, `usePanelLayout`) und seine eine Instanz |
| `PanelDock.tsx` | Arbeitsbereich mit Spalten, Trennlinien, schwebenden Rahmen, Vorschau, Kopfzeile `PanelHead`, Tabs und dem Menü „Andocken an …“; Ziehen über Fenstergrenzen, Hinweis „Eigenes Fenster“ am Rand |
| `PanelWindow.tsx` | ein Bereich im eigenen Fenster: `window.open`, React-Portal, gespiegelte Stile und `<html>`-Attribute, Register der offenen Fenster (`panelWindowOf`, `panelWindowDocuments`) |
| `panel-window-bridge.ts` | ohne React und DOM, auch im Hauptprozess gebündelt: IPC-Kanäle, Fenstername, `panelWindowFeatures` (Seite) und die strenge Prüfung `parsePanelWindowRequest` (Hauptprozess) |
| `ui/host-window.tsx` | `HostWindowProvider`, `useHostWindow`, `windowOf`: Menüs und Popover öffnen im Fenster des Bereichs, aus dem sie kommen |
| `desktop/src/panel-windows.ts` | Hauptprozess: Open-Handler des Hauptfensters, Optionen und Platz der Kindfenster, Meldungen „bounds“ und „closed“ an die Seite, Inhaltsrechteck des Hauptfensters (`IPC_PANEL_MAIN_BOUNDS`) |
| `desktop/src/panel-window-place.ts` | rein: `placePanelWindow` (gespeicherter Monitor, sonst Rückfall-Monitor; Rechteck in dessen Arbeitsbereich) |

`MainWindow.tsx` beschreibt die Bereiche als `PanelSpec` (Name, Titel, `present`, `render(head)`). Die Palette wird an ihrem Stammplatz von `SketchMode` gezeichnet (`SketchColumn` mit `placement: "home"`), sonst im Rahmen des Docks (`placement: "panel"`).

## 37.2 Der Zustand

```ts
interface PanelLayout {
  left: DockGroup[];            // Gruppen der linken Spalte, oben nach unten
  right: DockGroup[];
  widths: { left: number | null; right: number | null }; // null = Standardbreite
  floating: Partial<Record<PanelId, FloatRect>>;          // Pixel im Arbeitsbereich
  lastDock: Partial<Record<PanelId, DockSpot>>;           // für Doppelklick und Stecknadel
  lastFloat: Partial<Record<PanelId, FloatRect>>;
  windows: Partial<Record<PanelId, WindowRect>>;          // Fenster: Bildschirm-DIP, Monitor-ID
  lastWindow: Partial<Record<PanelId, WindowRect>>;       // für „Eigenes Fenster“ im Menü
}
interface WindowRect { x: number; y: number; w: number; h: number; display?: string }
```

- Ein Bereich steht an genau einem Ort: in einer Gruppe (`DockGroup { tabs, active }`), schwebend, in einem eigenen Fenster oder am Stammplatz. Nur die Palette hat einen Stammplatz; ein Bereich, der weder angedockt noch schwebend ist, steht dort. Der Browser muss immer einen Ort haben.
- Gruppen einer Spalte teilen sich die Höhe gleich. Eine leer gewordene Spalte verschwindet und vergisst ihre Breite.
- Breite: Standard 252 px, ab 1100 px Fensterbreite 280 px für eine Spalte mit dem Browser (wie die frühere feste Spalte). Gespeichert 220 bis 480 px, gezeichnet nie breiter als 45 % des Arbeitsbereichs.
- Schwebende Rechtecke werden in ganzen Pixeln gespeichert, mindestens 220 × 150, und beim Zeichnen in den Arbeitsbereich geschoben (`fitRect`).
- Fensterrechtecke: x und y in ±32768, Breite und Höhe 220 × 150 bis 16384, Monitor-ID 1 bis 32 Zeichen `[A-Za-z0-9_-]`. `windowRectOf` nimmt `lastWindow`, sonst das Rechteck des Ablegens, sonst eines neben dem Bereich. Ohne Desktop-Brücke (Entwicklungsseite im Browser) zeigt `windowsAsFloating` Fensterbereiche schwebend.
- Ohne offene Skizze ist die Palette nicht da: `visibleArrangement` lässt sie beim Zeichnen weg, die gespeicherte Anordnung bleibt. Öffnet eine Skizze, wird der Tab der Palette gezeigt.

## 37.3 Speichern

- Schlüssel `panels.layout` in `settings.sqlite` (Kapitel 36), Wert als JSON mit `"v": 2`. Version 1 (ohne `windows` und `lastWindow`) wird weiter gelesen; geschrieben wird immer Version 2. Die Grenze von 4096 Zeichen reicht auch mit zwei Fenstern (volle Anordnung rund 700 Zeichen).
- Die Prüfung der Seite (`parsePanelLayout`) und des Hauptprozesses sind dieselbe Funktion: `setting-keys.ts` hat für diesen Schlüssel eine eigene Regel (`isSettingValue(value, key)`): höchstens 4096 Zeichen und eine gültige Anordnung. Alle anderen Schlüssel bleiben bei 1 bis 1024 Zeichen. Abgelehnt werden unbekannte Felder, unbekannte oder doppelte Bereiche, Werte außerhalb der Grenzen, Nicht-Ganzzahlen und eine Anordnung ohne Browser.
- Ein nicht lesbarer gespeicherter Wert gilt als nicht da: Es gilt der Standard.
- Gesten (Trennlinie, schwebend verschieben und Größe ändern) ändern den Zustand mit `persist: false` und speichern erst mit `commit()` beim Loslassen. Ablegen, Menü und Doppelklick speichern sofort. Gleiche Werte werden nicht erneut geschrieben.
- „Anordnung zurücksetzen“ im Einstellungsdialog (Reiter „Darstellung“) ruft `reset()`: Standard und der Schlüssel wird entfernt. Eigene Fenster schließen sich dabei, weil ihr `PanelWindow` nicht mehr gezeichnet wird.

## 37.4 Ziehen, Vorschau, Tastatur

- Ziehen beginnt nach 4 px auf dem Griff (`panel-handle-<id>`) oder einem Tab, mit Pointer-Capture. Bis zum Loslassen ändert sich nichts außer der Vorschau. Esc bricht ab.
- Zonen (`hitTest`): Randband 72 px an einem freien Rand → neue Spalte; in einer Gruppe Kopfzeile oder Mitte (25 bis 75 %) → Tab, oberes/unteres Viertel → darüber/darunter; sonst schwebend. Die Symbole (38 px) liefern dieselben Zonen. Die eigene Einzelgruppe des gezogenen Bereichs hat kein Kreuz; über ihr bleibt alles, wie es ist (`none`).
- Die Vorschau berechnet das Rechteck, indem sie die Anordnung mit der Zone durchspielt (`previewRect`), die Größe darunter ist also die echte. Beim Ziehen öffnet sich kein Menü und nichts klappt auf; nur Zonen und Symbole in Zonen.
- Tastatur: Enter, Leertaste, Menütaste oder Umschalt+F10 auf dem Griff öffnet „Andocken an …“ (`menuitemradio`, aktueller Ort angehakt); danach geht der Fokus auf den Griff zurück. Trennlinie: `role="separator"`, Pfeile ±8 px, Umschalt ±32 px, Pos1/Ende, Doppelklick = Standardbreite.
- Kontrast: Paar `u23` in `theme/contrast.ts` (Rahmen der Vorschau auf ihrer Tönung über Fläche und Ansicht), dazu `tests/e2e/specs/panels-dock.spec.ts` mit gemessenen Farben.

## 37.5 Bereiche in eigenen Fenstern

- **Ein Renderer, ein React-Baum.** `PanelWindow` öffnet `window.open("about:blank", "halfcube-panel-<id>-<page>", features)` und zeichnet den Bereich mit `createPortal` hinein. Ein gleich-originiges `about:blank`-Kindfenster läuft im Renderer des Öffners und erbt dessen Origin und CSP (Electron-Doku `docs/api/window-open.md`, Quelle `lib/browser/guest-window-manager.ts` in 45.5.0). Zustand, Stores, Sprache und Einstellungen sind dieselben, es gibt keine Meldungen zwischen Fenstern. `<page>` ist eine Zufallskennung der Seite: Eine neu geladene Seite erreicht ein noch schließendes Fenster der alten Seite nie über dessen Namen.
- **Stile und Farbschema:** `mirrorDocument` kopiert `link[rel=stylesheet]` (mit absoluter Adresse), `<style>` und `meta[name=color-scheme]` und die Attribute `lang`, `dir`, `class`, `data-theme`, `data-mode` von `<html>`; MutationObserver halten sie gleich, auch beim Wechsel im Einstellungsdialog und bei Stilen, die der Dev-Server tauscht. Die Hintergrundfarbe des Fensters (`bg` in den Features) ist `--c-surface` beim Öffnen.
- **Hauptprozess** (`installPanelWindows` in `main.ts`): `setWindowOpenHandler` des Hauptfensters erlaubt nur, was `parsePanelWindowRequest` annimmt (nur `about:blank`, Name eines Bereichs mit Seitenkennung, nur die Schlüssel `popup,left,top,width,height,display,bg`, jeder höchstens einmal, ganze Zahlen in Grenzen, höchstens 200 Zeichen), `disposition` `new-window`, kein zweites Fenster desselben Bereichs und keine Anfrage, während das Hauptfenster navigiert. Alle anderen Web-Contents behalten „deny“. Optionen: `parent` = Hauptfenster (bleibt darüber, schließt mit ihm), `skipTaskbar`, nicht minimierbar, maximierbar oder Vollbild, `show: false` und `showInactive()`, `focusable: false` in den Hintergrundmodi, dieselben Web-Preferences wie das Hauptfenster (Kontext-Isolation, Sandbox, keine Node-Integration, `webSecurity`). Den Preload erbt ein `window.open`-Kind nicht (geprüft mit 45.5.0: `getLastWebPreferences().preload` leer, Brücke im Kind `undefined`).
- **Platz:** `placePanelWindow` legt das Rechteck auf den gespeicherten Monitor (in dessen Arbeitsbereich geschoben). Fehlt er, mittig auf den Hauptmonitor; in den Hintergrundmodi der Tests ist Rückfall und einzig erlaubter Monitor der des Hauptfensters, damit kein Testfenster auf den Hauptmonitor kommt. Bei gemischten Skalierungen setzt `applyRect` das Rechteck bis zu dreimal nach.
- **Meldungen:** „move“ und „resize“ werden 250 ms beruhigt und als `{kind: "bounds", id, rect}` mit `screen.getDisplayMatching(...).id` an die Seite geschickt (`setWindowRect`). „close“ (Schließknopf, Alt+F4) schickt `{kind: "closed"}`, die Seite dockt mit `closePanelWindow` am letzten Platz an, die nie angedockte Palette geht an ihren Stammplatz. Kein „closed“ beim Beenden (`before-quit`) und wenn Electron Kinder mit dem Hauptfenster schließt (`CloseImmediately` sendet kein „close“, `shell/browser/api/electron_api_browser_window.cc`): Dann bleibt der Bereich im Fenster gespeichert und öffnet beim nächsten Start wieder.
- **Neu laden:** Die Seite schließt ihre Fenster bei `pagehide`; der Hauptprozess lehnt zwischen `did-start-navigation` und `did-navigate` neue Fenster ab und räumt danach übrige Fenster ab. Ein `window.open` der alten Seite in dieser Lücke ließ den Renderer abstürzen (Electron 45.5.0, Exitcode -36861). Eine Ablehnung legt den Bereich erst nach 1 s zurück und nur, wenn die Seite noch da ist.
- **Ziehen über Fenstergrenzen:** Der Zeiger wird in Bildschirmkoordinaten gerechnet, mit dem Inhaltsrechteck des Hauptfensters aus `IPC_PANEL_MAIN_BOUNDS` (nicht mit `screenX` des Ereignisses). Außerhalb des Hauptfensters ist die Zone `window`: Linie am Rand, über den gezogen wird, und Karte `dock-window-hint` „Eigenes Fenster · B × H px“; ein Rahmen auf dem Desktop wird nicht gezeichnet. Aus dem Kindfenster zurück über das Hauptfenster gelten die Zonen und die Vorschau innerhalb des Programmfensters. Ein Bereich, der schon im Fenster ist, wird außerhalb nur verschoben (`moveTo`).
- **Menüs im Kindfenster:** `FloatingMenu` und die Popover der Bereiche (Einheiten, Masse, Durchsichtigkeit, Skizzenebene, Analysen, Zeitleiste, Ansichten) nehmen Fenster und Dokument aus `useHostWindow`; Menüs aus einem Bereich geben `windowOf(event.currentTarget)` mit. Modale Dialoge (zum Beispiel eine Löschfrage) öffnen im Hauptfenster.
- **Grenzen:** Globale Tastenkürzel hören nur auf das Hauptfenster. Ein echter zweiter Monitor und gemischte Skalierungen sind nur über `placePanelWindow` in Unit-Tests und über den Monitor des Testlaufs geprüft.## 37.6 Tests

- Unit: `tests/unit/screens/panels/panel-layout.test.ts` (Form, Prüfung, Version 1 und 2, Operationen mit Fenstern, Speicher), `dock-zones.test.ts` (Symbole, Zonen, Vorschau), `panel-window-bridge.test.ts` (Fenstername, Features, abgelehnte Anfragen), `tests/unit/engine/panel-window-place.test.ts` (Monitorwahl und Rückfall), `tests/unit/prefs/setting-keys.test.ts` und `settings-ipc.test.ts` (eigene Grenze des Schlüssels, Ablehnung im Hauptprozess).
- E2E: `tests/e2e/specs/panels-dock.spec.ts` (Herausziehen, Andocken an jeder Stelle, Esc, Tastatur, Trennlinie, Neustart, Zurücksetzen, Kontrast in Präzision und Kontrast, hell und dunkel), `panels-window.spec.ts` (Herausziehen ins eigene Fenster mit Hinweis, Menü im Fenster, Zurückziehen mit Vorschau, Farbschema und Sprache live, Schließen, Neustart mit Platz und Monitor, fehlender Monitor, Zurücksetzen; jedes Fenster ohne Fokus). Handbuchbild: `manual-screenshots-panels.spec.ts`.

# 38 App: Ringmenü (rechte Maustaste halten)

Hält man in der 3D-Ansicht die rechte Maustaste, öffnet sich ein Ring mit sechs Werkzeugen, der Mitte „Letzte Aktion wiederholen“ und einer Liste darunter. Der Code liegt in `app/src/screens/main/ring/`. Ein **kurzer** Rechtsklick bleibt unverändert: Er öffnet am Körper das Menü der Durchsichtigkeit und bricht in der Skizze ab, was nicht bestätigt ist.

## 38.1 Dateien

| Datei | Inhalt |
|---|---|
| `ring-model.ts` | rein, ohne React und DOM: die Konstanten (`RING_HOLD_MS` 300 ms, `RING_SLOP_PX` 24 px, Maße des Rings), die Zustandsmaschine `stepMachine` (Aufnahme, Strich, Ring), die Geometrie (`sectorOf`, `hitRing`, `strokeField`), die Platzierung `placeRing` (Ring und Liste im Fenster) und die Tastenfolge `stepTarget` |
| `ring-content.ts` | was Ring und Liste enthalten und was eine Wahl auslöst: `buildBodyRing` (die Werkzeuge der Werkzeugleiste über `toolViews`, die Liste des Körpermenüs) und `buildSketchRing` (die Skizzenwerkzeuge über `session.setTool`, die Liste der Skizze); `repeatEntry` für die Mitte |
| `RingMenu.tsx` | nur Darstellung: `RingMenu` (Ring als SVG, Namensschild, Liste) und `RingStroke` (Strich mit Namensschild beim schnellen Ziehen) |
| `use-ring-menu.tsx` | die Anbindung: die Hörer, die Zeitgeber, das Öffnen und Schließen, die Tastatur, der Fokus |
| `app/src/ui/glyphs/ring.ts` | die Symbole `repeat`, `focusCentered`, `circleDashed` |
| `app/src/i18n/{de,en}/main/ring.ts` | die Texte (`main.ring.*`) |

Das Fenster (`MainWindow.tsx`) setzt `useRingMenu({ area, viewport, inSketch, build, t, show })` ein; `area` ist das Element `[data-view-area]`. Die Mitte benutzt `RepeatControl` (`peek`, `run`) aus `use-repeat-last.ts`, dieselbe Entscheidung `decideRepeat` wie die Leertaste. Die Liste am Körper benutzt `BodyTransparency.targetOfView`, `openForView` und `dialogForView` (`use-body-transparency.tsx`).

## 38.2 Die Regeln für die rechte Taste

Vorher hatte die rechte Taste in der Ansicht nur das Ereignis `contextmenu`. Unter Windows kommt es beim **Loslassen**; darauf baut alles Bisherige. Der Hörer von `use-ring-menu.tsx` fasst deshalb weder das Drücken noch das `contextmenu` eines kurzen Klicks an:

| Ablauf | Wirkung |
|---|---|
| Drücken, Loslassen vor 300 ms, Weg unter 24 px | Klick: nichts von uns, `contextmenu` läuft wie bisher |
| Drücken, Weg ab 24 px, Loslassen vor 300 ms | Strich: wählt das Feld in Strichrichtung (`strokeField`), der Ring öffnet sich nicht; das folgende `contextmenu` wird verschluckt |
| Drücken, 300 ms halten | Der Ring öffnet sich am Druckpunkt (an den Fensterrand verschoben, wenn nötig) |
| Ring offen, Loslassen über Feld oder Eintrag nach einer Bewegung ab 24 px | wählt ihn |
| Ring offen, Loslassen über der Mitte, über nichts oder ohne Bewegung | der Ring bleibt offen (Klick und Tastatur); `contextmenu` wird verschluckt |

Gehört wird in der **Aufnahmephase** am Element `[data-view-area]`, ein Vorfahr von Zelle und Zeichenfläche. So läuft der Hörer vor dem der Skizze (`useSketchInput` in `SketchMode.tsx`, Aufnahmephase für `contextmenu`) und vor dem der Ansicht. Bewegen, Loslassen und Zeitgeber laufen am `window`, **ohne Zeigerfang**: Ein Fang an einem Vorfahr würde das `contextmenu` der Zeichenfläche entziehen. Das Drücken gilt nur für eine Maus (`pointerType === "mouse"`), allein mit der Taste des Ringmenüs (`mousePressOf`, Aktion `ring`, voreingestellt rechts, siehe Abschnitt 15.3; `buttons` enthält nur sie, damit das Abbrechen eines Ziehens mit der linken Taste bleibt), über einer `canvas`, bei nicht gesperrtem `#root` und ohne offenes Menü. Esc, ein Druck außerhalb, ein zweiter Druck, `blur`, die Fenstergröße und der Wechsel zwischen Körper und Skizze schließen den Ring; Esc und `blur` bei noch gehaltener Taste verschlucken auch das spätere `contextmenu` (`swallowRelease`).

**Plattformen:** Unter Linux und macOS kommt `contextmenu` schon beim Drücken. Dort ist das Verschlucken nicht gebaut; das Ringmenü ist bisher nur für Windows geprüft.

**Einstellungen:** Haltezeit und Strichlänge sind Konstanten in `ring-model.ts`, keine Einstellung. Wäre eine nötig, gehört sie in den Einstellungsdialog (`prefs/setting-keys.ts`, `desktop/src/settings/settings-ipc.ts`).

## 38.3 Tastatur und Zugänglichkeit

Der Ring ist ein `role="menu"` mit `tabIndex=-1` und bekommt beim Öffnen den Fokus; die Einträge sind `role="menuitem"` mit `aria-activedescendant`. Ein nicht nutzbarer Eintrag bleibt im Baum, trägt `aria-disabled` und im Namen den Grund (`main.ring.unavailableName`); der Grund ist derselbe Text wie im Hinweis der Werkzeugleiste (`state.unavailable`) oder der Entscheidung der Wiederholung. Ein Hörer am `document` (Aufnahmephase) bedient Esc, Tab, die Pfeile, Pos1, Ende, Enter und die Leertaste, solange der Ring offen ist. Weil der Fokus in einem `role="menu"` liegt, bleiben die Skizzentasten (`keysBelongToTarget`) und die Leertaste der Wiederholung (`menuIsOpen`) draußen. Beim Schließen geht der Fokus an das Element zurück, das ihn vor dem Öffnen hatte, sonst bleibt er auf der Seite (dann wirkt die Leertaste wieder). Die Farben sind die Token des Themes (`--c-surface`, `--c-line-strong`, `--c-primary`, `--c-primary-soft`, `--c-muted`) und folgen den Kontrastregeln von `theme/contrast.ts`.

## 38.4 Tests

- Unit: `tests/unit/screens/ring/ring-model.test.ts` (Zustandsmaschine, Geometrie, Platzierung, Tastenfolge) und `ring-content.test.ts` (Inhalte und Wirkung der Wahl beider Ringe, Gründe, die Mitte).
- E2E: `tests/e2e/specs/ring-menu.spec.ts` (Halten öffnet, kurzer Klick öffnet weiter das Körpermenü und bricht in der Skizze ab, Wahl mit Loslassen, Klick und Tastatur, Esc und Fokus, die Mitte, ausgegraute Einträge, der schnelle Strich, Kontrast in Präzision und Kontrast, hell und dunkel). Handbuchbild: `manual-screenshots-ring.spec.ts`.

# 39 App: Befehlssuche (Taste S und Feld in der Titelleiste)

Die Befehlssuche ist eine einfache Liste, die die Taste S am Mauszeiger öffnet und ein Klick in das Suchfeld der Titelleiste unter dem Feld. Sie findet Befehle der Werkzeugleiste, Einträge des Menüs Datei samt Rückgängig und Wiederholen sowie Zeilen der Einstellungen, nie Objekte des Dokuments. Der Code liegt in `app/src/screens/main/search/`.

## 39.1 Dateien

| Datei | Inhalt |
|---|---|
| `search-model.ts` | rein, ohne React und DOM: `matchName` (Wortanfang, jedes Wort der Eingabe ist der Anfang eines eigenen Worts des Namens, ohne Groß- und Kleinschreibung und ohne Akzente, mit Zurücksetzen), `markParts` (der markierte Teil des Namens), `searchList` (Gruppen und Reihenfolge), `stepSelection`, `isSearchKey` (das Tor der Taste S) und die Platzierung `placeAtPointer` und `placeAtField` |
| `search-catalog.ts` | `buildCatalog`: macht aus den Registern der Werkzeugleiste (`toolViews("body")` und `toolViews("sketch")`), den Zeichenwerkzeugen (`drawTools`), `FILE_MENU` und `SETTINGS_INDEX` die Liste der Einträge `SearchEntry` (Name, Ort „Reiter › Gruppe“, Symbol, Taste, Grund, `run`) |
| `settings-index.ts` | die Zeilen des Einstellungsdialogs: Seite, `testId` der Zeile, Name; die Grafikoptionen kommen aus `graphicsOptionRows` |
| `search-store.ts` | der Zustand (offen am Zeiger oder am Feld, Text, Auswahl) als externer Speicher |
| `CommandSearch.tsx`, `CommandSearchField.tsx` | die Darstellung: die Liste (Portal am `body`) und das Feld der Titelleiste |
| `recents-schema.ts`, `recents.ts`, `recents-runtime.ts` | die zuletzt benutzten Befehle: Schlüssel, Prüfung, Speicher |
| `app/src/ui/glyphs/search.ts`, `app/src/i18n/{de,en}/main/search.ts` | Symbole und Texte (`main.search.*`) |

Das Fenster (`MainWindow.tsx`) baut den Katalog bei jedem Öffnen frisch (`buildSearch`), damit die Gründe zum Stand von jetzt gehören, und gibt dem Ring beider Kontexte den Eintrag „Alle Befehle suchen“ (`actions.search`), der die Liste an der Stelle des Rings öffnet.

## 39.2 Eine Quelle für Ort, Symbol und Taste

Es gibt keine von Hand gepflegte zweite Liste. Der Ort „Reiter › Gruppe“, das Symbol, der Name und der Grund kommen aus derselben `ToolView` wie der Knopf der Werkzeugleiste; die Taste aus der Tastaturbelegung (`keyLabelOf`, Kapitel 41), für die Werkzeuge des Reiters Körper über das Feld `key` von `ToolView`. Ein Werkzeug der Körperleiste ist in einer offenen Skizze grau mit dem Grund „Beende zuerst die Skizze“ (`main.toolbar.finishFirst`), außer der Parameterdialog, den auch der Reiter Skizze hat. Ein Skizzenwerkzeug außerhalb einer Skizze ist grau mit „Braucht eine offene Skizze.“ Der Test `search-catalog.test.ts` stellt sicher, dass jedes Werkzeug der Leiste und jedes Zeichenwerkzeug in beiden Sprachen mit seinem Namensanfang gefunden wird; ein neues Werkzeug braucht darum nichts in der Suche.

Eine Wahl läuft wie ein Klick auf den Knopf: `state.run(anchor)` der Ansicht (schon mit `onToolStarted` für die Wiederholung umhüllt), `session.setTool(id)` für Skizzenwerkzeuge, `files.run(FILE_COMMAND[key])` für das Menü. Parametrierte Befehle der `CommandRegistry` ohne Knopf oder Menüeintrag stehen nicht in der Suche; sie haben keinen Ort und keinen Text für Menschen.

Einstellungen öffnen den Einstellungsdialog auf der Seite der Zeile (`openSettingsFor` in `MainWindow.tsx`); eine Grafikoption in der eingeklappten Gruppe klappt sie über `individualOptionsMemory` auf. `SettingsDialog` bekommt `focusRow` und markiert die Zeile 2,4 s lang mit dem Attribut `data-found` (`useFoundRow`); `SettingsRow.tsx` zeichnet Tönung und eine 3 px Linie links, innen. Der Test `settings-index.test.ts` liest die `testId`s der Dialogdateien und prüft, dass der Index genau diese Zeilen enthält.

## 39.3 Eine Abfrage, kein Lernmodell

Die Suche stellt eine Abfrage, und nichts wird zu einer zweiten selbsttätigen Abfrage verschmolzen. Gebaut ist so:

- Die Liste ist das Ergebnis **einer** Abfrage (`searchList`): Treffer des Texts im Namen in der Sprache der Oberfläche. Ob ein Eintrag jetzt nutzbar ist, **filtert und graut nur**; er ändert weder Platz noch Auswahl (der Test `search-model.test.ts` vergleicht die Reihenfolge mit und ohne grau). Eine Regel „was zum Zustand passt, steht oben“ ist nicht gebaut.
- „Zuletzt benutzt“ sind nur die Ids der zuletzt gewählten Einträge (höchstens zehn), lokal in der Einstellungsdatei unter `search.recents`, als ein Text aus Ids mit Komma. Keine Zählung, kein Modell, keine Gewichtung außer „zuletzt zuerst“. Bei leerem Feld ist das die ganze Liste, mit Text stehen sie nur in ihrer Gruppe vorn.
- Der Schlüssel steht in `prefs/setting-keys.ts` (`OTHER_KEYS`) mit eigener Regel in `VALUE_RULES` (`isRecentsText`, höchstens `MAX_RECENTS_LENGTH` Zeichen). Weil `desktop/src/settings/settings-ipc.ts` dieselben Regeln aus `setting-keys.ts` liest, braucht der Hauptprozess keine eigene Änderung. Ein beschädigter Wert wird beim Lesen ignoriert (`parseRecents`), nie repariert.

## 39.4 Taste, Fokus, Tastatur

`isSearchKey` gilt für die Taste, die die Tastaturbelegung der Suche gibt (Voreinstellung S, nach dem Zeichen, Kapitel 41), ohne weitere Modifikatoren, nicht beim Halten, nicht beim Tippen mit Eingabemethode, nicht wenn das Ereignis schon behandelt ist, nicht wenn `#root` `inert` ist (ein Dialog ist offen), nicht in Feldern und Menüs (`keysBelongToTarget`, `menuIsOpen` aus `ui/typing-target.ts`, dieselben Tore wie Leertaste und Zifferntasten). Die Liste merkt sich das Element mit dem Fokus; Esc, Tab oder eine Wahl geben den Fokus zurück. Pfeile bewegen die Auswahl reihum, Enter führt aus. Ein nicht nutzbarer Eintrag bleibt im Baum mit `aria-disabled` und dem Grund im Namen (`main.search.unavailableName`); Enter und Klick darauf tun nichts, und der Grund steht vollständig in der Zeile. Die Liste ist ein `listbox` mit `aria-activedescendant` am Eingabefeld; ein verstecktes `role="status"` meldet die Zahl der Treffer.

## 39.5 Tests

- Unit: `tests/unit/screens/search/search-model.test.ts` (Treffer, Markierung, Reihenfolge, Gruppen, nur grauen statt umordnen, Taste S, Platzierung), `search-catalog.test.ts` (jedes Werkzeug der Leiste in beiden Sprachen findbar, Orte, Tasten, Gründe, Wirkung), `settings-index.test.ts`, `recents.test.ts` (Prüfung, Grenzen, Einstellungsdatei) und `tests/unit/screens/ring/ring-content.test.ts` (der Eintrag im Ring).
- E2E: `tests/e2e/specs/command-search.spec.ts` (S am Zeiger und im Fenster gehalten, nicht in Feldern und Dialogen, das Feld der Titelleiste, Filtern und Markieren, graue Einträge ohne Wirkung, Enter öffnet den Dialog Extrudieren, Einstellungszeile, Zuletzt benutzt nach dem Neuladen, der Eintrag im Ring, Kontrast in Präzision und Kontrast, hell und dunkel; alle sieben Themen mit `HALFCUBE_CONTRAST_ALL=1`). Handbuchbild: `manual-screenshots-search.spec.ts`.

# 40 App: Linienstile (Einstellungen „Darstellung → Linien“)

Die Seite „Linien“ des Einstellungsdialogs lässt Farbe, Stärke, Strichart und Deckkraft von 26 Linienarten je Farbthema und je Hell und Dunkel ändern. Alles, was eine dieser Linien zeichnet, liest aus **einer Quelle**: dem Wert des Farbthemas, überschrieben von der Einstellung des Nutzers.

## 40.1 Dateien

| Datei | Inhalt |
|---|---|
| `app/src/prefs/line-styles-schema.ts` | ohne Importe (Preload und Hauptprozess bündeln es): die 26 Linienarten `LINE_STYLE_IDS`, ihre Fähigkeiten `LINE_CAPABILITIES` (Gruppe, Stärke ja/nein, erlaubte Stricharten, Deckkraft-Schlüssel), die Schlüssel `lines.<thema>.<modus>` (`LINE_STYLES_KEYS`, 14 Stück), die strenge Prüfung `parseLineOverrides` und `formatLineOverrides` |
| `app/src/theme/line-styles.ts` | die Quelle, rein: `lineDefaults` (Wert des Themas), `lineValues` (mit Überschreibung), `normaliseOverride` (Felder gleich dem Thema fallen weg), `themeLook` (Farben, Stärken, Strichmuster und Deckkräfte des Themas mit allen Überschreibungen), `lineCssVars` (die CSS-Variablen der geänderten Linienarten), `lineContrast` (schlechterer Wert gegen `viewport` und `viewport2`) |
| `app/src/prefs/line-styles-store.ts` | der Speicher: liest beim Start alle 14 Schlüssel, eine Änderung gilt sofort (Zuhörer), geschrieben wird nach 250 ms Ruhe oder mit `flush` |
| `app/src/theme/line-styles-runtime.ts` | der Speicher auf den Einstellungen des Programms, die Hooks `useLineOverrides`, `useViewTokens`, `useViewAreaLineVars`; schreibt die CSS-Variablen der geänderten Linienarten auf `<html>` (beim Import, also vor dem ersten Bild) |
| `app/src/screens/main/LinesSettings.tsx`, `LinesPreview.tsx`, `lines-settings-model.ts` | die Seite, ihre Beispielszenen (SVG) und ihre reinen Regeln (Gruppen, Kontrastwarnung, Farbfelder, Gründe der festen Strichart, Eingaben) |
| `app/src/i18n/{de,en}/main/lines.ts` | Texte `main.lines.*` |

## 40.2 Eine Quelle

- **Renderer:** `styleFromTheme(theme, mode, overrides?)` (`app/src/viewport/style.ts`) nimmt Farben, Stärken, Strichmuster und Deckkräfte aus `themeLook`. Davon abgeleitet folgen auch die Bänder der Skizze (aus den Farben der Skizzenlinien), die Profilfüllung (`profileFill`), der Maßtext und aus den Analysen die Kante eines geschlossenen Schnitts (Körperkante) und der Rahmen der Schnittebene (Ebene, Überfahren). `ViewportView` liest die Überschreibungen mit `useLineOverrides` und ruft bei jeder Änderung `group.setStyle`; neue Ansichten bekommen sie in `options()`.
- **HTML über der Ansicht:** Maßtexte, Abhängigkeits-Symbole, die Messebene und die Zustandsmuster der Palette lesen `var(--c-…)`. Geänderte Linienarten stehen darum als Variablen auf `<html>`. Ausnahme **Fehler**: `--c-error` ist auch die Farbe von Fehlertexten in Panels und Dialogen; die geänderte Fehlerlinie gilt deshalb nur am Element `data-view-area` (`useViewAreaLineVars` in `MainWindow.tsx`).
- **Komponenten mit eigenen Farben:** Achsen-Navigator, Beschriftung des Koordinatensystems und die Kreuzungsmarken nehmen `useViewTokens()` statt `getTheme(theme).tokens[mode]`.
- Eine eigene Farbe für „vollständig bestimmt“ gilt für beide Wahlen der Skizzen-Einstellung (Grün und Blau): `themeLook` und `lineCssVars` setzen dann auch `sketchFullBlue`.
- **Nicht über diese Quelle:** die Farben der Analysen selbst (Zebra, Krümmung, Entformung, eigene recherchierte Werte, `analysis-style.ts`) und die Strichstärke der Messebene (eigene Darstellung je Einstellung „Messen: Darstellung“, Farbe aber aus `--c-dim-line`).

## 40.3 Speicher und Prüfung

- Ein Schlüssel je Thema und Modus, `lines.<thema>.<modus>`, Wert ein JSON-Objekt nur mit den geänderten Linienarten, je Linienart nur die geänderten Felder: `c` (`#rrggbb`, klein), `w` (0,5 bis 6 im Raster 0,1), `d` (`solid`, `dashed`, `dotted`, `dashdot`, nur die für die Linienart erlaubten), `o` (Deckkraft in ganzen Prozent, nur bei Linienarten mit Füllung). Ohne Änderung wird der Schlüssel entfernt.
- `setting-keys.ts` führt die Schlüssel in `OTHER_KEYS` mit eigener Regel in `VALUE_RULES` (`isLineStylesText`, höchstens `MAX_LINE_STYLES_LENGTH` = 2048 Zeichen). `desktop/src/settings/settings-ipc.ts` prüft über `isSettingValue` dieselbe Regel; eine unbekannte Linienart, ein Feld, das die Linienart nicht nimmt, oder ein Wert außerhalb der Grenzen lehnt den ganzen Text ab. Beim Lesen wird ein ungültiger Wert ignoriert, nie repariert.
- `LINE_THEME_KEYS` ist eine Kopie von `themeKeys` (das Schema darf nichts importieren); `line-styles-schema.test.ts` vergleicht beide.

## 40.4 Strichart

Nur Linienarten, deren Strichart nichts anderes bedeutet, haben eine Wahl: verdeckte Kanten, Isokurven, Konstruktionslinie, Mittellinie, projizierte Geometrie. Skizzenlinien sind immer durchgezogen, ebenso Maßlinien und Körperkanten. Das Raster hat keine Strichart (der Shader in `three-grid.ts` kennt nur Farbe und Breite). Bei Achsen, Ebenen, Konstruktionsgeometrie, Hervorhebungen und Fehler bleibt die Strichart des Themas: „Farbsicher“ unterscheidet damit Achsen und Hervorhebungen ohne Farbe. Wählt der Nutzer die Art, die das Thema schon hat, bleibt das Muster des Themas (`dashPatternOf`), sonst gilt `DASH_PATTERNS`.

## 40.5 Der Dialog

- Der Einstellungsdialog hat eine feste Größe für alle Seiten (`Dialog size="page"`: bis 1000 × 800 px, kleiner nur im kleineren Fenster); der Inhalt einer normalen Seite rollt in einer eigenen `ScrollArea`, die Seite „Linien“ hat zwei (Liste und Einzelheiten).
- Reiter und Seiten stehen in `SETTINGS_AREAS` (`SettingsDialog.tsx`): ein Bereich mit mehr als einer Seite zeigt Unterreiter. Ein neuer Reiter ist ein Eintrag dort, sein Text und sein Wert in `settingsTabs` (`url-state.ts`). Die Seite „Linien“ ist `settings=lines`, die gewählte Linienart `line=<id>`.
- Die Befehlssuche findet die Seite und jede Linienart (`settings-index.ts`); jede Linienart hat zusätzliche Suchwörter (`main.lines.alias.*`, Feld `alias` von `SearchEntry`), damit „Kante“ auch „Körperkanten“ findet. Ein Treffer über diese Wörter markiert nichts und steht hinter den Treffern im Namen.

## 40.6 Tests

- Unit: `tests/unit/prefs/line-styles-schema.test.ts`, `line-styles-store.test.ts`, `setting-keys.test.ts`, `tests/unit/theme/line-styles.test.ts` (Quelle, Voreinstellungen ab 3 : 1, `styleFromTheme` mit Überschreibungen), `tests/unit/screens/lines-settings-model.test.ts`, `url-state.test.ts`, `search/search-model.test.ts`, `search/settings-index.test.ts`.
- E2E: `tests/e2e/specs/settings-lines.spec.ts` (Farbe und Stärke ändern die Linie in der Ansicht, Kontrastwarnung, Zurücksetzen je Linienart und alle mit Rückfrage, Hell und Dunkel getrennt, Skizzenlinien fest durchgezogen, feste Größe des Dialogs, Neustart). Handbuchbild: `manual-screenshots-settings.spec.ts` (`einstellungen-linien`).

# 41 App: Tastaturbelegung (Einstellungen „Tastatur“)

Die Seite „Tastatur“ des Einstellungsdialogs legt fest, welche Taste welchen Befehl startet. Jeder Tastengriff, der einen Befehl mit einer einzelnen Taste startet, liest aus **einer Quelle**, der Tastaturbelegung in `app/src/keys/`. Ohne Änderung verhält sich das Programm wie vorher (Vorlage „HalfCube“).

## 41.1 Dateien

| Datei | Inhalt |
|---|---|
| `app/src/keys/chord.ts` | ohne Importe: was ein Tastendruck ist (`readChord`, `chordOf`), die Textform (`parseChord`, `formatChord`, „Ctrl+Shift+S“) |
| `app/src/keys/keymap-schema.ts` | ohne Importe außer `chord.ts` (Hauptprozess und Preload bündeln es): die Schlüssel `keys.preset` und `keys.overrides`, die Vorlagen-Ids, die festen Tasten (`reservedOf`, `FIXED_CHORD`), die strenge Prüfung `parseKeyOverrides` |
| `app/src/keys/presets.ts` | die zwei Vorlagen als feste Tabellen von Befehls-Id zu Taste; „HalfCube“ enthält auch die Skizzenbuchstaben A, P, B, T, O, M, F, J |
| `app/src/keys/keymap.ts` | das reine Modell: `keyOf`, `bindingsOf`, `commandAt`, `checkKey`, `setKey`, `resolveConflict` (wegnehmen, tauschen), `resetKey`, `switchPreset`, `droppedPresetKeys`; Tasten, die für die Maus gehalten werden (`mouse`, Abschnitt 15.3), starten keinen Befehl |
| `app/src/keys/keymap-store.ts`, `keymap-runtime.ts` | der Speicher auf den Programm-Einstellungen; `keymap` (`commandOf`, `chordOf`) für die Tastengriffe, `keyLabelOf`, `useKeymap` |
| `app/src/keys/key-commands.ts` | die Liste der Befehle (`keyCommands()`, faul gebaut aus `toolbarTools()` und `drawTools`) und der festen Tasten (`FIXED_KEYS`) |
| `app/src/keys/key-recording.ts` | die Aufnahme: ein Zuhörer am `window` in der Capture-Phase, vor allen anderen (`installKeyRecording` in `main.tsx` vor dem ersten Rendern) |
| `app/src/keys/chord-label.ts`, `app/src/ui/KeyCap.tsx` | Wörter der Tasten je Sprache („Strg“, „Umschalt“), Tastenkappen, `tipWithKey` („… · Taste E“) |
| `app/src/screens/main/body-tool-keys.ts` | der Tastengriff aller Werkzeuge des Reiters Körper außer Extrudieren |
| `app/src/screens/main/KeysSettings.tsx`, `keys-settings-model.ts` | die Seite und ihre reinen Regeln (Suche nach Wortanfang und Taste, Filter, Gruppen) |
| `app/src/i18n/{de,en}/main/keys.ts` | Texte `main.keys.*` |

## 41.2 Was eine Taste ist

- **Buchstaben nach dem Zeichen** (`event.key`, groß): Die Taste heißt so, wie sie beschriftet ist. Auf der deutschen QWERTZ-Tastatur ist „Strg+Z“ darum die Taste mit dem Z (Code `KeyY`), und die Tastenkappe auf der Seite stimmt. Ä, Ö und Ü sind Tasten. Tippt die Belegung keinen lateinischen Buchstaben (kyrillisch), zählt die Lage (`KeyE` → „E“).
- **Ziffern nach der Lage** (`Digit3`, `Numpad3`): Umschalt tippt auf der deutschen Tastatur dort ein Zeichen; die gespeicherten Ansichten (`view-keys.ts`) bleiben unverändert bei `event.code`.
- **Satzzeichen nach dem Zeichen**, auch mit AltGr getippt: Chromium meldet AltGr als Strg und Alt zusammen; ein so getipptes Satzzeichen („[“ auf der deutschen Tastatur) gilt ohne Modifikatoren.
- **Modifikatoren** in fester Reihenfolge Ctrl, Shift, Alt; Meta zählt als Ctrl. Eine Taste mit Umschalt ist eine eigene Taste: In der Skizze startet Umschalt+L die Linie nicht mehr (vorher wurde Umschalt übergangen).
- Die Leertaste (`repeat-last-model.ts`), die Ziffern, AltGr gehalten (`see-through-key.ts`) und die Strg-Kürzel bleiben feste Tasten mit eigenem Code; Datei, Rückgängig und Kopieren/Einfügen vergleichen aber jetzt `chordOf` mit `FIXED_CHORD`. Strg+Umschalt+Y wiederholt darum nicht mehr (nur noch Strg+Y und Strg+Umschalt+Z).

## 41.3 Befehle und Geltungsbereiche

- Befehls-Ids: `body:<Werkzeug-Id>`, `sketch:<Werkzeug-Id>`, `select:<Aktion>`, `search:open`. Jedes gebaute Werkzeug des Reiters Körper (ohne geplante) und jedes Skizzenwerkzeug der Registrierung kann eine Taste bekommen; ein neues Werkzeug braucht dafür nichts.
- Bereiche: `body` (3D-Ansicht ohne offene Skizze), `sketch` (offene Skizze), `global` (beides). Extrudieren und die Befehlssuche sind `global` (E beendet aus der Skizze heraus die Skizze und extrudiert), die Auswahltasten `body`.
- Ein Konflikt besteht nur zwischen eigenen Befehlen mit überlappendem Bereich (`scopesOverlap`); 3D und Skizze dürfen dieselbe Taste haben. Es gibt keinen Abgleich mit anderen Programmen oder dem System und keine selbsttätige Belegung nach Menüs oder Regeln.
- Eigene Änderungen liegen über der Vorlage (`overrides`: Id → Taste, `""` = keine Taste). Eine Änderung gleich der Vorlage fällt weg. Nimmt eine eigene Änderung eine Taste, die die Vorlage einem anderen Befehl gibt, bleibt sie dort frei (`keyOf`); die Seite nennt das nach einem Vorlagenwechsel (`droppedPresetKeys`).

## 41.4 Wer die Belegung liest

| Tastengriff | Datei | Bereich |
|---|---|---|
| Extrudieren | `steps/extrude/extrude-key.ts` (`isExtrudeKey`) | `body` (die Skizze reicht E selbst weiter) |
| andere Werkzeuge des Reiters Körper | `screens/main/body-tool-keys.ts` (`useBodyToolKeys` in `MainWindow.tsx`) | `body`; startet `state.run` wie ein Klick, Anker am Mauszeiger, sonst Warnung in der Statuszeile |
| Skizzenwerkzeuge | `screens/sketch/session.ts` (`toolKey`), `tools.ts` (`sketchToolOfKey`) | `sketch` |
| Auswahl (W, Umschalt+F, Umschalt+X, [ und ]) | `screens/main/select-bar-model.ts` (`selectKeyAction`) | `body` |
| Befehlssuche | `screens/main/search/search-model.ts` (`isSearchKey`) | `body` (aus der Skizze heraus wie bisher nicht) |

Die Tasten in den Hinweisen der Werkzeugleiste (`toolbar-registry.ts`, `SketchToolbar.tsx`, `NavBar.tsx`), im Ringmenü (`ring-content.ts`) und in der Befehlssuche (`search-catalog.ts`, `CommandSearchField.tsx`) kommen aus `keyLabelOf`; `useKeymap()` zeichnet sie nach einer Änderung neu. Die Module der Skizzenwerkzeuge und `ToolbarSlot` haben kein Feld `key` mehr.

## 41.5 Aufnahme

`recordKeys(onKey)` leitet jeden Tastendruck an die Seite, bis die zurückgegebene Funktion läuft. Der Zuhörer in der Capture-Phase am `window` ruft `preventDefault` und `stopImmediatePropagation`: Kein Befehl startet, Esc schließt den Dialog nicht, die Leertaste drückt keinen Knopf, und der zugehörige `keyup` wird auch nach dem Ende der Aufnahme geschluckt. Eine feste Taste wird mit Grund abgelehnt, die Aufnahme läuft weiter; ein Modifikator allein wird übergangen; Esc bricht ab; ein Klick außerhalb beendet sie.

## 41.6 Speicher und Prüfung

- `keys.preset` (`standard` oder `fusion`) und `keys.overrides` (JSON-Objekt, sortiert, höchstens 300 Einträge; ohne Änderung wird der Schlüssel entfernt) stehen in `setting-keys.ts` (`OTHER_KEYS`, `VALUE_RULES` mit `isKeyPresetText` und `isKeyOverridesText`, höchstens `MAX_KEY_OVERRIDES_LENGTH` Zeichen). `settings-ipc.ts` prüft über `isSettingValue` dieselbe Regel; eine feste Taste, eine unbekannte Art von Id oder ein kaputter Text lehnt den ganzen Wert ab. Beim Lesen wird ein ungültiger Wert ignoriert, nie repariert.
- Die Belegung bleibt in der lokalen Einstellungsdatei. Es gibt kein Konto, keinen Server und keine Übersetzung von Tastentabellen aus dem Netz.

## 41.7 Die Vorlage „Fusion-ähnlich“

Sie ergänzt die Vorlage „HalfCube“ um H (Bohrung), Q (Drücken/Ziehen), F (Abrunden), M (Verschieben/Kopieren), I (Messen), nur für Befehle, die HalfCube hat, unter eigenen Namen. Welche Tasten Fusion wirklich ab Werk nutzt, ist **nicht aus einer Quelle geprüft**; der Inhaber bestätigt die Liste aus der normalen Nutzung, nie durch Abschreiben von Hilfeseiten. Unter der Wahl steht der Markenhinweis (`main.keys.brandNotice`). Eine neue Taste einer Vorlage ist eine Zeile in `presets.ts`; der Test `keymap.test.ts` prüft, dass jede Vorlage nur echte Befehle nennt, keine feste Taste nutzt und keinen Konflikt hat.

## 41.8 Tests

- Unit: `tests/unit/keys/chord.test.ts` (QWERTZ, AltGr, kyrillisch, Ziffern nach Lage, Modifikator allein), `keymap.test.ts` (Vorlagen, Konflikte je Bereich, wegnehmen und tauschen, Zurücksetzen mit Rückfrage, Vorlagenwechsel behält eigene Änderungen, feste Tasten), `keymap-store.test.ts`, `key-recording.test.ts`, `tests/unit/screens/keys-settings-model.test.ts` (Suche, Filter, Werkzeugtasten des Reiters Körper), `prefs/setting-keys.test.ts`, `search/settings-index.test.ts`.
- E2E: `tests/e2e/specs/settings-keys.spec.ts` (Aufnahme, Leertaste abgelehnt, Esc, wegnehmen, tauschen, Zurücksetzen je Zeile und alle mit Rückfrage, Vorlagenwechsel, neue Taste startet den Befehl und steht im Hinweis, Neustart). Handbuchbild: `manual-screenshots-settings.spec.ts` (`einstellungen-tastatur`).

# 42 App: Leistung der 3D-Ansicht

„Flüssige Ansicht“: wie die Ansicht gemessen wird, was beim Drehen und bei der Übergabe der Körper Zeit kostet und welche Regeln daraus folgen.

## 42.1 Messung (opt-in)

`tests/e2e/specs/viewport-perf.spec.ts` dreht die Referenzszenen der Demo-Seite auf einem festen Pfad (eine volle Umdrehung, die Höhe schwingt zweimal), mit WebGPU und mit dem erzwungenen WebGL2-Ersatzweg. Ohne `HALFCUBE_PERF=1` wird der Test übersprungen; er läuft immer in einem Worker, weil kein anderes Testprogramm die Grafikkarte teilen darf.

```powershell
$env:HALFCUBE_PERF = "1"
node tests/e2e/run.mjs viewport-perf --workers=1
```

| Variable | Wirkung |
|---|---|
| `HALFCUBE_PERF_FRAMES` | Bilder des Pfads, Standard 360 |
| `HALFCUBE_PERF_RUN` | Name des Ausgabeordners unter `_build/perf/` (Standard: Datum und Uhrzeit) |
| `HALFCUBE_PERF_GRAPHICS` | Grafikstufe (`standard`, `high`, `maximum`), Standard `high` wie im Programm |
| `HALFCUBE_PERF_PROFILE=1` | zusätzlich ein CPU-Profil (DevTools-Protokoll) je Drehung, Übergabe und Stilwechsel als `.cpuprofile` und die 25 Funktionen mit der meisten Eigenzeit im JSON |
| `HALFCUBE_E2E_NO_MINIFY=1` | baut die Web-Oberfläche für die Tests ohne Minifizierung (`tests/e2e/support/prepare.ts`), damit die Profile lesbare Namen haben |

**Vorschau-Rechnungen und Drehen (`preview-smooth.spec.ts`).** Eine Vorschau gehört zu ihrem Dokument: `ModelSync` verwirft sie, sobald ein anderes geladen wird. Jede Vorschau eines Schritt-Dialogs geht über `ModelSync.setPreview` in dieselbe Spur wie der Neuaufbau (`LatestOnly`, `app/src/model/latest-only.ts`): höchstens eine Anfrage läuft und eine wartet, eine neuere ersetzt die wartende, eine überholte Antwort wird verworfen, und die laufende Anfrage bricht die Engine nach `cancelAfterMs` (250 ms) ab, sobald eine neuere wartet; beim Tippen wird bewusst nicht je Tastendruck abgebrochen. Darum hat `supersedeKey` des Engine-Clients (`app/src/engine/client.ts`) in der App keinen Aufrufer und würde in dieser Spur nichts ändern: Es leben nie zwei `model.sync`-Anfragen zugleich, und ein gemeinsamer Schlüssel könnte Anfragen verschiedener Modelle an einem Client gegenseitig abbrechen. Gemessen wird mit `HALFCUBE_PERF=1 node tests/e2e/run.mjs preview-smooth --workers=1` (Platte mit einem Raster von Zylinderschnitten, Größe über `HALFCUBE_PERF_HOLES`, Standard 12 mal 12): eine Drehung der Kamera allein gegen dieselbe Drehung, während alle 30 ms eine neue Vorschau (Höhe des ersten Schritts) angefragt wird. Das Ergebnis (Bildabstände, gesendete gegen verworfene Vorschauen, Antwortzeit des letzten Wertes) steht in `_build/perf/<Lauf>/preview-smooth.json`; die Bildzeit-Grenzen gelten nur mit echter GPU.

Die Referenzszenen liegen in `app/src/dev/viewport-sample.ts` (`referenceScene`): 96 Körper in 12 farbigen Komponenten (Quader, Zylinder, Tori, Platten, Ringe), zwei durchsichtige Körper, eine zweite Flächenfarbe mit Metallanteil, die Skizzen der Demo mit allen Linienarten; zusammen 174 000 Dreiecke. `reference-heavy` fügt zwei Tori mit je 500 000 Dreiecken hinzu. Die Demo-Seite öffnet sie mit `?demo=viewport&bodies=reference` bzw. `reference-heavy`; `&gputime=1` schaltet die GPU-Zeitstempel ein, `&display=<Stil>` den Darstellungsstil, `&graphics=<Stufe>` die Grafikstufe. `window.__viewportDemo.perf` (`makePerfHandle` in `viewport-demo.tsx`) enthält die Messgriffe.

Gemessen wird je Szene, Backend und Darstellungsstil (`shadedEdges`, `shadedHidden`):

- **Arbeit je Bild:** `Viewport.perfFrames(path)` (`three-viewport.ts`) zeichnet jedes Bild des Pfads einzeln, wartet auf die GPU (`device.queue.onSubmittedWorkDone()`, unter WebGL2 ein Lesen von einem Pixel) und liefert CPU-Zeit, Zeit bis zur Rückmeldung und die GPU-Zeit der Renderpässe. „Arbeit“ ist CPU plus GPU des Bildes, ohne Überlappung; die Spalten „> 16,7 / 8,3 / 6,9 ms“ zählen die Bilder über dem Budget von 60, 120 und 144 Hz. Solange `perfFrames` läuft, zeichnet die Ansicht keine eigenen Bilder.
- **GPU-Zeit:** `ViewportOptions.gpuTiming` (nur für Tests) erzeugt den Renderer mit `trackTimestamp`; `perfFrames` liest nach jedem Bild `renderer.resolveTimestampsAsync("render")` und summiert die Werte des Bildes. WebGL2 braucht dafür `EXT_disjoint_timer_query_webgl2`; `BackendInfo.gpuTiming` sagt, ob Zeitstempel da sind.
- **Bildschirm:** derselbe Pfad, ein Schritt je `requestAnimationFrame`; Abstände und verpasste Takte (über das 1,5-Fache des Medians). Der Takt des Monitors begrenzt diese Messung (60 Hz am Entwicklungs-PC); 120 und 144 Hz kommen nur aus der Arbeit je Bild.
- **Einmalige Kosten:** Übergabe der Körper als neue Arrays (Zeit im Hauptthread, erstes Bild, bis zur Ruhe), Farbwechsel aller Komponenten, erstes Bild nach einem Stilwechsel, 200 Klicks (`pick`), Fensterauswahl in beide Richtungen, die Silhouettensuche aller Körper als reine Funktion.

Ausgabe: `_build/perf/<Lauf>/<Szene>-<Backend>.json` je Test und `summary.md` (deutsche Tabellen) sowie `summary.json` je Lauf. Jede Datei nennt das Gerät: „NVIDIA“ ist die echte Grafikkarte, „SwiftShader“, „Basic Render Driver“ oder „llvmpipe“ ist Software-Rendering und zeigt nur die Prozessorseite. Die Prüfungen im Test sind Plausibilitätsgrenzen (alle Bilder gemessen, Median unter 100 ms, keine Fehler in der Konsole); zusätzlich gilt das verbindliche Budget des Inhabers („60 Hz, 120 als Ziel“). Der Monitor bestimmt die angezeigte Bildrate; das Budget ist die Testgrenze für die Rechenzeit je Bild. Auf der Szene `reference`, in den Darstellungen „Mit Kanten“ und „Verdeckte Kanten“, mit beiden Backends und nur auf einer erkannten echten Grafikkarte (sonst werden die Werte nur aufgezeichnet) verlangt der Test: Arbeit je Bild p95 unter 16,7 ms, kein Bild über 33 ms, erstes Bild nach Farbwechsel unter 100 ms. Nur berichtet, nie fehlschlagend: das erste Bild nach einem Darstellungswechsel und nach einer Übergabe neuer Körper-Arrays (gegen 100 ms) und 120 Hz (p95 unter 8,3 ms), in `summary.md` als „Ziel erreicht / nicht erreicht“.

## 42.2 Kantenglättung der Linien

Die Linien (Kanten, Silhouetten, verdeckte Kanten: `Line2NodeMaterial` in `three-lines.ts`) glätten ihre runden Enden über Alpha-to-Coverage. Das wirkt nur, wenn in ein Ziel mit mehreren Abtastwerten gezeichnet wird: unter WebGPU setzt three.js `alphaToCoverageEnabled` nur bei `sampleCount > 1` (`WebGPUPipelineUtils.js`), unter WebGL2 `SAMPLE_ALPHA_TO_COVERAGE` nur bei `renderer.currentSamples > 0` (`WebGLState.js`). Beides ist erfüllt: Ohne Ruhebild zeichnet der Renderer in sein MSAA-4x-Zwischenziel (Farbraumumwandlung, `Renderer._getFrameBufferTarget`), mit Ruhebild in das MSAA-4x-Ziel von `RestPipeline`. Eine durchscheinende Linie (Achsen jenseits der Ursprungsebenen) wird absichtlich gemischt statt über Alpha-to-Coverage. Die Prüfung steht in `tests/e2e/specs/viewport-msaa.spec.ts` (beide Backends, mit und ohne Ruhebild; Griff `perf.coverage` der Demo, der die Zeichenaufrufe bzw. die erzeugten Pipelines beobachtet, ohne etwas zu ändern).

## 42.3 Regeln für flüssiges Drehen

- **Ein Knotengraph für alle Materialien.** three.js unterscheidet Knotenprogramme an den Ids ihrer Knoten (`Node.customCacheKey`). Ein je Material neu gebauter Graph (etwa `vec4(...)` je Körper) gibt jedem Körper ein eigenes Programm, das beim ersten Bild im Hauptthread erzeugt wird (etwa 4 ms je Objekt). Darum sind der Scheitelknoten der Tiefenschicht (`three-depth-bias.ts`, `depthSlotVertex`) und die Knoten der Silhouetten und der Deckkraft je Segment (`three-lines.ts`, `lineNodes`) einmal gebaut und von allen Materialien geteilt; die Werte je Körper liest `materialReference` vom gerade gezeichneten Material. Ein neuer Knoten an einem Material gehört genauso geteilt.
- **Derselbe Renderer-Kontext in jedem Bild.** Das Bild beim Drehen und die Ruhebilder teilen sich die Render-Objekte (Bildschirmziel und MSAA-Ziel haben dieselben Anhänge, `RenderContexts`), und ein Render-Objekt wird neu gebaut, sobald `renderer.contextNode` anders ist als beim Bau (`RenderObject.getDynamicCacheKey`). Mit Umgebungsverdeckung zeichnet `RestPipeline.renderScene` darum jeden Durchgang der Szene mit dem Verdeckungskontext, beim Drehen mit Stärke 0 und ohne GTAO zu rechnen (`RestGTAONode.updateBefore` gibt dann `false` zurück, damit ein späterer Durchgang im selben Bild die Verdeckung noch rechnet). Vorher wurden beim ersten Bild jeder Drehung und jedes Ruhebildes alle Programme neu gebaut.
- **Keine Speicherblöcke je Punkt.** Die Strichphasen der Silhouetten (`SilhouetteDashPhases`) projizieren in jedem bewegten Bild Tausende Punkte; `screenProjector` (`camera.ts`) rechnet dasselbe wie `worldToScreen` ohne Allokation, und `updateDashScales` bestimmt Kameraschlüssel, Blickpunkt und Projektor einmal je Bild für alle Körper.

## 42.4 Silhouetten-Kandidaten im Worker

`silhouetteCandidates` (`silhouette.ts`) sucht die Kanten, an denen eine Silhouette liegen kann. Seit 2026-12-12 mit Zahlen-Hashtabellen statt Textschlüsseln (gleiche Kandidaten in gleicher Reihenfolge, geprüft gegen die alte Suche in `tests/unit/viewport/silhouette-fast.test.ts`), etwa dreimal schneller.

`silhouette-jobs.ts` (`silhouetteJobs`, eine Instanz je Fenster) entscheidet, wo gesucht wird:

- Körper unter `SILHOUETTE_WORKER_FROM` (5 000 Dreiecke) sofort im Hauptthread (die Suche kostet dort höchstens etwa eine Millisekunde, der Weg über den Worker mehr).
- Größere im Modul-Worker `silhouette.worker.ts`; die Netze werden kopiert, die Ergebnisse ohne Kopie zurückgegeben. Der Körper wird sofort ohne Umriss gezeichnet, `ThreeViewport.attachSilhouette` hängt die Linien an, sobald das Ergebnis da ist, mit Stil, Darstellungsstil und Durchsichtigkeit des Körpers. Bis dahin meldet `whenIdle` nicht „fertig“ (`pendingSilhouettes`).
- Jedes Ergebnis bleibt je Netz (seine Arrays) gemerkt: Ein Körper, der mit denselben Arrays wiederkommt (neue Farbe, ein Neubau, der das Netz behalten hat), kostet nichts.
- Ohne Worker (Node, ein Worker, der nicht startet) wird im Hauptthread gesucht, ein Körper je Task, damit die Ansicht dazwischen zeichnet.

Die Sicherheitsrichtlinie (`config/security.ts`) erlaubt dafür `worker-src 'self'`: Worker nur aus den eigenen Skripten des Bündels, nie aus `blob:`- oder `data:`-Adressen. `vite.config.ts` baut Worker als ES-Module (`worker.format: "es"`).

## 42.5 Klicken und Fensterauswahl auf großen Modellen

Klicken und Hover laufen auf großen Körpern (ab 20 000 Dreiecken) über einen eigenen Hüllkörperbaum (`mesh-tree.ts`, `meshTrees`, in Zeitscheiben gebaut), siehe `pick-solid.ts`; eine Bibliothek ist dafür nicht nötig. Die Fensterauswahl (`region-targets.ts`) rastert alle sichtbaren Dreiecke in einen Software-Tiefenpuffer; sie läuft einmal je Auswahl.

## 42.6 WebGL2 im echten Programm erzwingen

Die Umgebungsvariable `HALFCUBE_RENDERER=webgl2` (gelesen in `desktop/src/main.ts`, ausgewertet in `desktop/src/renderer-choice.ts`) hängt `?renderer=webgl2` an die Adresse des Hauptfensters; `MainWindow.tsx` gibt den Wert an die Ansicht weiter. Leer oder `auto` = WebGPU, wenn verfügbar; jeder andere Wert wird ins Log geschrieben und ignoriert. Es ist bewusst keine Einstellung: Der Schalter dient der Prüfung auf fremder Hardware (AMD und Intel) und der Fehlersuche.

```powershell
$env:HALFCUBE_RENDERER = "webgl2"
.\scripts\dev.ps1
```

Welches Backend läuft, steht in Builds des Dev-Kanals im Konsolenobjekt `window.__halfcube.viewport.backend` (`backend`, `requested`).

## 42.7 Viele Körper in wenigen Zeichenaufrufen

Jeder Zeichenaufruf kostet Prozessorzeit, egal wie klein der Körper ist, und ein Körper braucht bis zu drei: Flächen, Kanten, Umriss. Ab `BATCH_FROM_BODIES` (64) Körpern fasst die Ansicht sie darum zu Blöcken zusammen. `viewport/batch.ts` hat den reinen Teil (Aufteilung und zusammengelegte Puffer), `viewport/three-batch.ts` den auf der Grafikkarte, `ThreeViewport.syncBatches` entscheidet, wer hineindarf.

- **Nur das Zeichnen kennt die Blöcke.** Klicken, Hervorheben, Schnitt und Analysen arbeiten weiter mit den Körpern. Ein Körper in einem Block behält sein eigenes Netz; es hängt so lange in `restingGroup` und wird nicht gezeichnet.
- **Gleicher Shader, Werte aus einer Tabelle.** Farbe, Rauheit, Metallanteil, Spiegelstärke und Tiefenschicht stehen in einer kleinen Textur mit einer Zeile je Material (`MaterialTable`); jeder Eckpunkt trägt die Nummer seiner Zeile. Eine neue Farbe ändert nur die Zeile.
- **Was einzeln bleibt:** Glas und andere durchsichtige Körper, Vorschauen, Körper, deren Flächen verschiedene Umgebungen spiegeln, sichtbare Kanten mit Strichmuster und blasse Linien, Körper mit einer deckenden Analyse. Körper im Schnitt haben eigene Blöcke unter der Schnittebene.
- **Verlassen sofort, beitreten später.** Passt ein Körper nicht mehr, wird sein Block im selben Bild ohne ihn neu gemacht. Einzelne neue Körper werden zuerst allein gezeichnet und kommen nach kurzer Ruhe in Scheiben dazu (`buildBatches`), nie während des Drehens. `whenIdle` wartet darauf. Kommen viele auf einmal (ab `BATCH_FROM_BODIES`: eine Datei wird geöffnet, eine Ansicht kommt dazu), werden sie zusammengelegt, bevor sie zum ersten Mal gezeichnet werden; ihre Umrisse, die nach und nach fertig werden, warten auf dieselbe Ruhe.
- **Genauigkeit:** Ein Block umfasst nur Körper aus einer Zelle von `BATCH_CELL_MM` und hat seinen eigenen Ankerpunkt, wie ein einzelner Körper fern vom Ursprung.
- **Grafikspeicher:** Ein Körper in einem Block hat auf der Grafikkarte nichts Eigenes. Was er beim einzelnen Zeichnen bekommen hat, gibt `freeResting` nach `FREE_DELAY_MS` wieder frei; beim nächsten einzelnen Zeichnen wird es neu hochgeladen. Gemessen mit 1.115 Körpern: Viele kleine Puffer belegen weit mehr Grafikspeicher als ihre Daten (rund 64 KB je Puffer), und einmal Belegtes gibt der Browser nicht sofort an das System zurück. Darum ist es wichtig, dass sie gar nicht erst entstehen.
- **Durchsicht (AltGr) und verdeckte Kanten kommen aus den Blöcken.** In der Durchsicht müssen die Körper nacheinander gezeichnet werden, von hinten nach vorn; `placePart` zeichnet ihre Flächen darum einzeln, aber aus den Puffern des Blocks (`facesOf`: Anfang und Länge). Die zwei Durchgänge für die Tiefe und die verdeckten Linien zeichnet der Block auf einmal. Damit die Striche so lang sind wie bei einer eigenen Linienebene je Körper, trägt jede Strecke den Punkt, an dem ihr Maßstab gilt (`LayerGeometry.dashFrom`).
- **Mehrere Ansichten** haben je einen eigenen Renderer und darum eigene Blöcke.
- **Bewegte Körper** (`setLivePlacements`) verlassen im Fenster ihren Block. In der Ansicht für einzelne Bilder (Videos, siehe 52.16) folgen die Blöcke ihnen (`BatchHost.follow`): `moveIn` schreibt nur die Eckpunkte der bewegten Körper neu in dieselben Puffer. Ein Bild besteht dort aus 32 Abtastungen mit je zwei Durchgängen; einmal schreiben ist weit weniger Arbeit als 64-mal ein Aufruf je Körper. Bei verdeckten Kanten und in der Durchsicht bleiben bewegte Körper auch dort einzeln.

## 42.8 Tests

- Unit: `tests/unit/viewport/silhouette-fast.test.ts` (neue gegen alte Suche, genau gleich), `silhouette-jobs.test.ts` (klein sofort, groß im Worker, gemerkt je Netz, gemeinsame Anfrage, ohne Worker und nach einem Fehler des Workers im Hauptthread), `screen-projector.test.ts` (genau wie `worldToScreen`), `batch.test.ts`, `three-batch.test.ts` (Aufteilung und zusammengelegte Puffer), `tests/unit/engine/renderer-choice.test.ts`.
- E2E: `viewport-perf.spec.ts` (opt-in, oben), `viewport-msaa.spec.ts`, `renderer-switch.spec.ts` (echtes Programm mit `HALFCUBE_RENDERER=webgl2` und ohne), `viewport-batch.spec.ts` (gleiches Bild und gleiche Treffer mit und ohne Blöcke, Freigabe des Grafikspeichers), `components-pale-themes.spec.ts` (blasse Bauteile in allen Farbschemata).

# 43 Engine: Sandbox (Windows)

Die Engine liest fremde Dateien: Projektdateien, STL- und OBJ-Netze, später STEP. Ein Fehler in einem Leser (eigener Code oder OCCT) könnte mit einer präparierten Datei ausgenutzt werden. Damit ein solcher Fehler nicht an die Dateien, Programme und das Netz des Benutzers kommt, startet das Windows-Programm die Engine in einer Sandbox. Die Engine braucht dafür nichts außer ihren Pipes: Sie öffnet keinen Pfad selbst, der Hauptprozess liest und schreibt alle Dateien und reicht die Bytes in Frames durch (Kapitel 3).

## 43.1 Aufbau

Neben `halfcube-engine.exe` liegt `halfcube-engine-sandbox.exe` (der Starter, `engine/src/platform/sandbox_main.cpp`, Regeln in `engine/src/sandbox/`). Der Hauptprozess startet den Starter statt der Engine (`desktop/src/engine-path.ts`: `resolveEngineSandbox`, `desktop/src/native-transport.ts`: Option `launcher`). Der Starter

1. sorgt für das AppContainer-Profil (`HalfCube.Engine` im installierten Programm, `HalfCube.Engine.Dev` in Entwicklung und Tests, 43.4) und das Leserecht auf den Engine-Ordner,
2. bestimmt die Stufe mit einem **Probestart** (`hc::sandbox::probe`, 43.2): die Engine läuft einmal mit stdin, stdout und stderr auf `NUL`, sieht also keine Daten des Hauptprozesses, und endet am Ende ihrer Eingabe sofort mit 0,
3. legt für den echten Start ein Job-Objekt an (Grenzen unten) und startet die Engine **genau in der geprobten Stufe** mit `STARTUPINFOEX`: nur die drei Standard-Handles werden vererbt (`PROC_THREAD_ATTRIBUTE_HANDLE_LIST`), die Engine kommt schon beim Anlegen in den Job (`PROC_THREAD_ATTRIBUTE_JOB_LIST`), ohne Konsole (`DETACHED_PROCESS`),
4. schreibt eine Zeile auf stderr: `halfcube-engine-sandbox: level <Stufe> pid <Engine-Pid> memory-mb <Grenze> probe-ms <ms>`; `NativeTransport` liest sie (`onSandbox`, `enginePid`), `EngineHost` protokolliert sie (eine Stufe unter AppContainer als Warnung) und schickt sie der Seite (`{ kind: "sandbox" }`, 43.5),
5. wartet auf die Engine und endet mit deren Exit-Code. Absturzcodes (zum Beispiel `0xC0000005`) kommen unverändert beim Hauptprozess an, Wächter und Neustart (Kapitel 2.5) arbeiten wie ohne Starter.

Die Pipes gehen direkt vom Hauptprozess zur Engine; der Starter liest und schreibt nichts darauf. Beendet der Hauptprozess den Starter (Wächter, `kill()`, Programmende), schließt Windows den Job und beendet die Engine mit (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`).

**DLL-Suche des Starters:** Der Starter übersetzt die Sandbox-Quellen selbst mit statischer C/C++-Laufzeit (`MSVC_RUNTIME_LIBRARY MultiThreaded`, `engine/CMakeLists.txt`) und ist mit `/DEPENDENTLOADFLAG:0x800` (`LOAD_LIBRARY_SEARCH_SYSTEM32`) gelinkt: Windows löst seine Importe nur aus `System32` auf, nie aus seinem eigenen Ordner. Geprüft mit `dumpbin`: `/dependents` nennt nur `ADVAPI32.dll`, `USERENV.dll`, `ole32.dll`, `KERNEL32.dll`, `/loadconfig` zeigt „0800 Dependent Load Flag“. Mit der geteilten Laufzeit ginge das nicht: Das installierte Programm bringt die VC++-Laufzeit neben der Engine mit, nicht in `System32` (`scripts/build-installer.ps1`). Die Engine selbst lädt OCCT und diese Laufzeit aus ihrem Ordner; sie und das Bildprogramm sind mit `/DEPENDENTLOADFLAG:0xA00` gelinkt und suchen nur dort und in `System32`, nie im aktuellen Ordner oder in `PATH`. Starter und Bildprogramm sind mit Control Flow Guard gebaut (`/guard:cf`). Die Engine nicht: Dieser Schutz beendet einen Prozess sofort, vorbei an den Behandlern, die einen Fehler des Kerns in eine Antwort verwandeln (Exit-Code 12) und die Absturznotiz schreiben. `tests/unit/engine/exe-hardening.test.ts` liest beides aus den fertigen Dateien.

```mermaid
flowchart LR
  M["Hauptprozess<br/>(Electron)"] -->|"startet"| L["halfcube-engine-sandbox.exe<br/>Benutzer, mittlere Integrität"]
  L -->|"CreateProcess in Job<br/>und AppContainer"| E["halfcube-engine.exe<br/>LPAC, niedrige Integrität"]
  M <-->|"stdin/stdout-Frames<br/>(vererbte Pipes)"| E
  L -.->|"Exit-Code der Engine"| M
```

*Abbildung 43.1: Starter und Engine.*

## 43.2 Stufen

Die Stufe bestimmt allein der Probestart. Er beginnt mit der stärksten Stufe und geht nur eine Stufe tiefer, wenn Windows die Engine dort nicht anlegen kann (`CreateProcess` scheitert) oder die Probe beim Laden stirbt (`0xC0000022`, `0xC0000135`, `0xC0000142`); jede verworfene Stufe steht mit Grund auf stderr. Jedes andere Ende der Probe (0 oder ein anderer Code) heißt: Windows hat die Engine in dieser Stufe geladen. Für alle Stufen zusammen wartet der Starter 60 s (`kProbeTimeoutMs`), denn beim ersten Start nach einem Neustart prüft Windows jede DLL, und das Laden dauerte gemessen bis zu 43 s; eine abgebrochene Probe würde diese Arbeit wegwerfen. Läuft die Probe dann noch, ist offen, ob die Engine dort lädt; der Starter nimmt diese Stufe, nie eine schwächere. Von den 120 s, die das Programm bis zum Handshake wartet (`ENGINE_START_LIMIT_MS`), bleibt so mindestens die Hälfte für den echten Start. Stirbt die Probe in jeder Stufe beim Laden, endet der Starter mit Code 70.

**Warum ein Probestart:** Vorher startete der Starter die echte Engine eine Stufe schwächer neu, wenn sie binnen 5 s mit einem Ladefehler endete, mit denselben Pipes. Eine Engine, die eine präparierte Datei übernommen hat, konnte das selbst auslösen: eine Zeile von stdin lesen, mit `0xC0000135` enden, und die nächste Engine las den Rest des Datenstroms eine Stufe schwächer; nach drei Runden lief sie als `job-only` mit den Rechten des Benutzers. Jetzt gilt:

- Die Probe sieht nur `NUL`, nichts, was eine Datei beeinflussen kann, bestimmt die Stufe.
- Der echte Start läuft genau in der geprobten Stufe (`launch(..., afterProbe = true)`) und wird **nie** wegen seines Exit-Codes schwächer wiederholt. Ein Ladefehler des echten Starts ist ein Absturz wie jeder andere: Der Hauptprozess meldet ihn, startet neu (wieder mit Probe) und hört nach der Grenze auf (Kapitel 2.5).
- Es gibt keinen Versuch ohne Mitigations mehr; `job-only` läuft immer mit Job, Kindprozess-Regel und Mitigations.
- Der Starter schließt seine Kopie von stdin, sobald die echte Engine läuft: Endet sie, liest niemand mehr den Rest der Eingabe.

```mermaid
sequenceDiagram
  participant M as Hauptprozess
  participant L as Starter
  participant P as Probe (stdin/stdout/stderr = NUL)
  participant E as Engine
  M->>L: startet (Pipes)
  L->>P: CreateProcess, stärkste Stufe zuerst
  P-->>L: Ende 0 (geladen) oder Ladefehler: nächste Stufe proben
  L->>E: CreateProcess genau in der geprobten Stufe
  L-->>M: stderr: level ... probe-ms ...
  M->>E: Frames
  E-->>L: Exit-Code (auch ein Ladefehler)
  L-->>M: derselbe Exit-Code, kein zweiter Start
```

*Abbildung 43.2: Probestart und echter Start.*

| Stufe | Wie | Was die Engine nicht kann |
|---|---|---|
| `lpac` | AppContainer mit „less privileged“ (`PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY`), Fähigkeit `registryRead` | Dateien des Benutzers lesen oder schreiben, Programme starten, Netz (auch Loopback), was Windows nur „ALL APPLICATION PACKAGES“ freigibt |
| `appcontainer` | AppContainer ohne Fähigkeiten | wie oben, liest aber, was Windows „ALL APPLICATION PACKAGES“ freigibt |
| `low-integrity` | `CreateRestrictedToken` (`DISABLE_MAX_PRIVILEGE`) und niedrige Integritätsstufe | schreiben, wo der Benutzer schreiben darf (fast überall), Programme starten; **liest** aber die Dateien des Benutzers |
| `job-only` | nur Job und Mitigations | Programme starten, mehr als die Speichergrenze belegen |

Alle Stufen laufen in einem Job mit denselben Grenzen. In allen Stufen gelten diese Mitigations (`PROC_THREAD_ATTRIBUTE_MITIGATION_POLICY`): ASLR (bottom-up, hohe Entropie, erzwungenes Verschieben), strenge Handle-Prüfung, keine Erweiterungspunkte (AppInit-DLLs), kein dynamischer Code, keine Fremdschriften, keine DLLs von Netzlaufwerken oder mit niedrigem Label, Heap-Abbruch bei Beschädigung. Dazu `PROCESS_CREATION_CHILD_PROCESS_RESTRICTED`.

**Warum `registryRead`:** Die OCCT-Bibliotheken (`TK*.dll`) tragen ein eingebettetes Manifest (Ressource `RT_MANIFEST` #2, `asInvoker`). In einem LPAC ohne Fähigkeit scheitert `LoadLibrary` solcher DLLs mit Fehler 5 (gemessen auf Windows 11 Build 26300, nicht von Microsoft beschrieben); ohne Manifest oder mit `registryRead` lädt sie. `registryRead` erlaubt nur das Lesen von Registry-Zweigen, die dafür freigegeben sind; Dateien und Netz bleiben zu.

## 43.3 Job-Objekt

- `JOB_OBJECT_LIMIT_ACTIVE_PROCESS` = 1: genau ein Prozess, die Engine. Zusammen mit der Kindprozess-Regel startet sie nichts.
- `JOB_OBJECT_LIMIT_PROCESS_MEMORY`: Standard drei Viertel des Arbeitsspeichers, mindestens 2 GiB (oder der ganze Speicher, wenn weniger), nie unter 256 MiB (`defaultMemoryLimit`). Eine Datei, die die Engine zum Belegen von beliebig viel Speicher bringt, bringt den Rechner so nicht zum Stillstand; die Engine endet, der Hauptprozess meldet den Absturz und startet sie neu.
- `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, `JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION` (kein Fehlerberichtsfenster).
- Alle UI-Grenzen (`JOBOBJECT_BASIC_UI_RESTRICTIONS`): kein Desktop-Wechsel, keine Anzeigeeinstellungen, kein Abmelden, keine globalen Atome, keine fremden Fenster-Handles, keine Zwischenablage, keine Systemparameter. Für die Engine ist eine Sperre von `win32k` nicht möglich, weil `TKernel.dll` `USER32` importiert. Das Bildprogramm hat sie (`mitigationFlags`): Es kann weder den Bildschirm abbilden noch Tastendrücke mithören, und keine seiner DLLs darf `USER32` oder `GDI32` importieren.

## 43.4 Ordnerrecht und AppContainer-Profil

- **Leserecht auf den Engine-Ordner:** Ein AppContainer liest nur, was ihm freigegeben ist. Der Starter gibt dem Engine-Ordner einmal das vererbte Recht „Lesen, Ausführen“ für „ALL RESTRICTED APPLICATION PACKAGES“ (`S-1-15-2-2`), wie es die DLLs in `System32` tragen. Ein Recht für die SID des Containers selbst reicht nicht: Ein Prozess mit niedriger Integrität (die Ausweichstufe) kann einen Ordner, dessen DACL eine Paket-SID nennt, ohne einen dieser beiden Einträge nicht lesen (gemessen, Build 26300). Dateien, die eigene Einträge ohne Vererbung tragen (ein Werkzeug, das eine Datei an Ort und Stelle neu schreibt, hinterlässt das), werden wieder auf Vererbung gestellt. Gilt das Recht schon, ändert der Starter nichts (`folderAccessGranted`).
- **Profil:** `CreateProcess` in einen AppContainer scheitert mit Fehler 2, solange das Profil nicht angelegt ist. Der Starter legt es beim ersten Start an (ein Registry-Eintrag und ein Ordner unter `%LOCALAPPDATA%\Packages`). Es gibt **zwei Profile**: Das installierte Programm übergibt `--installed` (`resolveEngineSandbox` bei `packaged`) und nutzt `HalfCube.Engine`; Entwicklung, Vitest, doctest und E2E übergeben nichts und nutzen `HalfCube.Engine.Dev` (`containerName(installed)`). Beim Deinstallieren löscht `installer/app/entry.cjs` im Velopack-Hook `onBeforeUninstallFastCallback` mit `halfcube-engine-sandbox.exe --delete-profile --installed` nur das Profil des installierten Programms; ein Testlauf auf demselben Konto behält seins. Das Ordnerrecht (oben) nennt keinen Container und gilt für beide Profile; das Setup selbst (`installer/setup/`) fasst weder Profil noch Ordnerrecht an.
- **`CreateAppContainerProfile` unter Last:** Starten viele Starter gleichzeitig (16 parallel nachgestellt), liefert die Funktion ab und zu fremde Fehler (`0x8007000A`, `0x80070003`, `0x8000FFFF`), auch wenn das Profil längst da ist. `ensureProfile` prüft deshalb zuerst, ob es das Profil gibt (`profileExists`), und versucht das Anlegen sonst bis zu fünfmal; der echte Start nach der Probe legt Profil und Ordnerrecht gar nicht mehr an, er leitet nur die SID ab.
- Installiert (Velopack, `%LOCALAPPDATA%\HalfCube\current\resources\engine`) gehört der Ordner dem Benutzer, das Setzen des Rechts braucht keine Administratorrechte. Nach einem Update setzt der erste Start es im neuen Ordner.

**Gemerkte Schritte und die Sandbox.** Die Engine hat keinen Dateizugriff darauf: Den Ordner `saved-steps` liest und schreibt allein der Hauptprozess (`desktop/src/steps/steps-store.ts`), die Engine bekommt und gibt nur Bytes über `model.loadSteps` und `model.saveSteps` (6.8). Eine Datei, die ein Programm des Benutzers dort ablegt, prüft die Engine darum wie jede Eingabe von außen (7.3.1).

## 43.5 Schalter

| Wo | Was |
|---|---|
| `HALFCUBE_ENGINE_SANDBOX=0` oder `off` | nur Entwicklung: Engine direkt starten (Debugger, Vergleichsmessung). Im installierten Programm ohne Wirkung |
| `HALFCUBE_ENGINE_SANDBOX=low` | nur Entwicklung: ohne AppContainer (`--no-appcontainer`, Stufe `low-integrity`) |
| `HALFCUBE_ENGINE_SANDBOX_MEMORY_MB=<MiB>` | nur Entwicklung: Speichergrenze (256 bis 1048576) |
| `--memory-mb=<MiB>`, `--no-appcontainer`, `--installed`, `--delete-profile` | Argumente des Starters; alles andere endet mit Code 64 und einer Zeile auf stderr. `--delete-profile` nur allein (Entwicklungsprofil) oder mit `--installed` |
| `HC_ENGINE_NO_SANDBOX=1` | Vitest: Engine-Tests ohne Starter |

Fehlt der Starter im installierten Programm, startet die Engine nicht; die Meldung nennt den erwarteten Pfad und rät zur Neuinstallation. In der Entwicklung startet eine Engine ohne Starter daneben direkt (Grund im Protokoll). Kann der Starter die Engine in keiner Stufe starten, endet er mit Code 70.

**Schwächere Stufe sichtbar:** Läuft die Engine schwächer als in einem AppContainer (`low-integrity`, `job-only` oder ein unbekannter Name), steht das im Protokoll des Hauptprozesses als Warnung, und das Fenster zeigt es: in der Statusleiste neben der Version der Chip „Weniger Schutz“ (`status-sandbox`, öffnet „Über HalfCube“), dort unter dem Frühphasen-Hinweis eine Erklärung, was das für die Dateien heißt und was zu tun ist (`about-sandbox-notice`), und in den technischen Angaben die Zeile „Abschottung des Kerns“ (`about-sandbox`). „Version kopieren“ nimmt die Stufe mit (`sandbox <Stufe>`). Weg: `EngineHost` → `{ kind: "sandbox", level }` auf dem Engine-Port (`app/src/engine/bridge.ts`) → `DesktopTransport` → `sandboxLevelStore` (`app/src/engine/sandbox-level.ts`, hält die schwächste Stufe des Programmlaufs: die Engine teilt stderr mit dem Starter und könnte eine stärkere Zeile nachschieben) → `app/src/about/sandbox-view.ts`. Das gilt auch in der Entwicklung (`HALFCUBE_ENGINE_SANDBOX=low` zeigt den Hinweis).

## 43.6 Linux

Noch nicht umgesetzt (`TODO(sandbox-linux)` in `sandbox_policy.hpp` und `engine/CMakeLists.txt`). Vorgesehen: eigene Namensräume (Benutzer, Mount, Netz, PID) und ein seccomp-Filter, der nur die Systemaufrufe für Pipes und Speicher erlaubt. Bis dahin startet die Engine unter Linux direkt; der Code baut dort ohne den Windows-Teil.

## 43.7 Tests

- doctest `engine/tests/unit/sandbox_test.cpp`: Argumente (auch `--installed`), Speichergrenze, beide Containernamen, Stufenfolge, Ladefehler; unter Windows mit dem Prüfprogramm `halfcube-sandbox-probe-tests.exe` jede Stufe (LPAC: Lesen, Schreiben, Starten, Verbinden verweigert; AppContainer liest nur „ALL APPLICATION PACKAGES“; niedrige Integrität schreibt und startet nicht), Job-Grenzen, Ordnerrecht, Profil anlegen und löschen, der Probestart auf `NUL`, der Starter mit der echten Engine (genau eine `level`-Zeile mit `probe-ms`).
- doctest mit der Ersatz-Engine `halfcube-sandbox-fake-engine-tests.exe` (`engine/tests/sandbox_fake_engine_main.cpp`), die der Test als `halfcube-engine.exe` neben eine Kopie des echten Starters legt: **H1** (`read-then-loader`: liest ein Byte, endet mit `0xC0000135`) ergibt genau einen Start in `lpac`, den Exit-Code `0xC0000135`, keinen zweiten Start und keinen Leser mehr für den Rest von stdin, mit `--no-appcontainer` genau einen Start in `low-integrity` und kein `job-only`; eine Stufe, deren **Probe** beim Laden stirbt (`loader-in-lpac`, `loader-in-appcontainer`), wird beim Proben übersprungen, und die echte Engine bekommt die nächste Stufe und die ganze Eingabe.
- Vitest `tests/unit/engine/sandbox-native.test.ts`: Stufe `lpac` und Prüfzeile mit der echten Engine, Absturzcodes durch den Starter, Beenden des Starters beendet die Engine, Code 64. Alle anderen Engine-Tests laufen durch den Starter, wenn er neben der Engine liegt (`launcherFor`). `engine-host.test.ts`: die Stufe erreicht die Seite; `sandbox-level.test.ts`, `desktop-transport.test.ts`: die schwächste Stufe bleibt; `engine-path.test.ts`: `--installed` nur im installierten Programm.
- E2E `tests/e2e/specs/engine-sandbox.spec.ts`: im echten Programm Prüfzeile in einem Ordner im Benutzerverzeichnis, neue Engine nach Absturz wieder in der Sandbox, kein Hinweis bei `lpac`, Hinweis in Statusleiste und „Über“ mit `HALFCUBE_ENGINE_SANDBOX=low`, Gegenprobe mit `HALFCUBE_ENGINE_SANDBOX=0`.
- Die Prüfzeile (`engine/src/sandbox/probe.hpp`) gibt nur eine Engine mit Testbefehlen aus, und nur mit `HALFCUBE_TEST_SANDBOX_PROBE`.

## 43.8 Messwerte

Windows 11 Build 26300, Release-Build, je 12 Läufe abwechselnd, Median:

| | direkt | mit Starter |
|---|---|---|
| Start bis zur ersten Antwort (`ping`) | 20,0 ms | 33,2 ms |
| `diagnostics.kernelSelftest` | 5,4 ms | 5,3 ms |
| 5 × 27 Vertragsfälle und 3 × 38 Schrittarten neu aufgebaut | 1664 ms | 1670 ms |

Der erste Start nach der Installation dauert länger (Profil anlegen, Ordnerrecht setzen; gemessen bis 143 ms).

**Kosten des Probestarts** (2026-12-12, Release-Build, Starter mit geschlossenem stdin bis zum Ende, je 40 Läufe, zwei Runden abwechselnd alt und neu, Skript im Arbeitsordner, nicht im Repository):

| | erste Messung, Median | erste Messung, 90 % | Endstand, Median | Endstand, 90 % |
|---|---|---|---|---|
| Engine direkt | 19,9 ms | – | 17,9 ms | 19,0 ms |
| Starter ohne Probe (vorher) | 33,8 / 34,0 ms | 36,4 bis 139,8 ms | 32,1 / 32,2 ms | 34,7 bis 130,9 ms |
| Starter mit Probe | 51,8 / 52,0 ms | 67,9 bis 160,0 ms | 39,7 / 39,4 ms | 42,7 bis 43,8 ms |
| `probe-ms` aus der Zeile des Starters | 20 bis 21 ms | – | 14 ms | – |

„Erste Messung“: Build `windows-sandbox`, „Endstand“: der fertige Starter mit statischer Laufzeit in `windows-release`. Ein Engine-Start kostet also etwa 7 bis 18 ms mehr (eine Engine, die alle DLLs lädt und gleich wieder endet). Der allererste Start mit einem neuen Profil dauerte 965 ms (Profil `HalfCube.Engine.Dev` angelegt, Ordnerrecht geprüft). 16 Starter gleichzeitig, 8 Runden: 128 von 128 in `lpac`, kein Fehler.
## 43.9 Exit-Codes der Engine

Jedes Ende der Engine von innen hat einen eigenen Exit-Code und hinterlässt den Grund als **letzte Zeile auf stderr**: `halfcube-engine: exits with code <N>: <Grund>`. Die Codes und das Zeilenpräfix (`kLinePrefix`) stehen in `engine/src/core/exit_code.hpp`, geschrieben wird die Zeile von `endEngine` in `engine/src/platform/main_native.cpp`. Zwei Threads können gleichzeitig dort ankommen (Eingang und Ausgang brechen zusammen, wenn der Hauptprozess geht): Der erste spricht, der andere wartet auf das Ende. Statische Destruktoren laufen nicht (`std::_Exit`), denn der Lese-Thread kann mitten in einem Lesen stecken.

| Code | Konstante | Wann |
|---|---|---|
| 0 | `kAsked` | Nach `shutdown`, oder die Eingabe endete zwischen zwei Befehlen und nichts war mehr zu tun. |
| 2 | `kBrokenFrames` | Die Eingabe ist kein gültiger Rahmenstrom. |
| 3 | – | `std::abort`: eine C++-Ausnahme, die niemand gefangen hat. `onTerminate` schreibt vorher „halfcube-engine: ended by an error nobody handled: …“; diese Zeile hat nicht das Präfix mit dem Code. |
| 10 | `kInputLost` | Die Eingabe endete mitten in einer Nachricht oder mit Befehlen, die noch liefen, oder sie ließ sich nicht lesen. Läuft ein Befehl, nennt der Grund ihn mit Id und Laufzeit. |
| 11 | `kOutputLost` | Eine Antwort ließ sich nicht an den Hauptprozess schreiben (`pipe_write.*`, siehe unten). Der Grund steht in der Zeile („writing to the parent process failed (…)“). |
| 12 | `kReaderFaulted` | Ein Leser des Kernels hatte einen Speicherfehler (50.4). Die Antwort ist vorher gesendet. |
| 13 | `kUnexpectedExit` | Eine Bibliothek rief `exit()` (`std::atexit`-Handler `onLibraryExit`). Die Engine selbst ruft es nie. |
| 64 | – | Unbekanntes Argument der Kommandozeile. |
| 70 | – | Der Starter der Sandbox konnte die Engine auf keiner Stufe starten (43.2). |

**Schreiben in die Pipe.** `FrameOutput::send` (`engine/src/platform/main_native.cpp`) schreibt Vorspann, Kopf und Payload mit `DescriptorWriter` (`engine/src/core/pipe_write.*`, `writeWhole`). Der Grund: Unter Windows meldet ein Schreiben in eine Pipe im Modus ohne Warten (`PIPE_NOWAIT`) Erfolg mit 0 Bytes, solange im Puffer weniger Platz ist als das Stück Bytes; die C-Laufzeit macht daraus „error 28, no space on device“, obwohl nichts verloren ist, denn der Hauptprozess hat nur noch nicht gelesen. Darum schreibt die Engine an der Laufzeit vorbei (`WriteFile`), stellt eine Pipe im Modus ohne Warten auf Warten zurück (`makeBlocking`; einmal eine Zeile auf stderr: „the output pipe was in non-blocking mode; set back to blocking, nothing was lost“) und schreibt in Stücken von höchstens 1 MiB (`kLargestPiece`). Nimmt die Pipe nichts, gilt sie als voll, nicht als verloren: Das Stück wird halbiert, und es wird gewartet (`waitForReader`: zuerst nur `yield`, ab dem 11. Versuch in Folge 1 ms, ab dem 201. 10 ms), ohne Ende, denn wer nicht mehr liest, schließt die Pipe. Als verloren (`Lost`) gilt nur: das andere Ende ist zu (`ERROR_BROKEN_PIPE`, `ERROR_NO_DATA`), ein anderer Fehler, oder etwas, das keine Pipe ist und nichts nimmt. Fehlen dem System Speicher oder Mittel (`Busy`), wartet die Engine höchstens `kBusyLimitMs` = 30 000 ms, ohne dass ein einziges Byte ging; dann ist es ebenfalls verloren. Nur ein verlorenes Schreiben beendet die Engine mit Code 11. Unter Linux gilt dieselbe Regel für `EAGAIN` und `O_NONBLOCK`. Test: `engine/tests/unit/pipe_write_test.cpp`.

Ein Absturz durch die Hardware (Zugriffsverletzung, Division durch null) wird nicht in eine Ausnahme verwandelt: Der Prozess endet, der Absturzvermerk (`core/crash_note.hpp`) steht vorher auf stderr, und die Zeile mit dem Code fehlt. Das Ende ändert er nicht.

**Der Hauptprozess.** `describeEnd` in `desktop/src/native-transport.ts` macht aus Code, Signal und stderr den Text der Ausmeldung (`kind: "exit"`), den `EngineHost` als „engine N ended: …“ ins Protokoll schreibt. `knownExitCodes` benennt die Codes (auch die der Windows-Abstürze); steht die letzte Zeile der Engine in stderr, hängt `describeEnd` ihren Grund an. Ein Exit-Code 0 **ohne** diese Zeile heißt: **von außen beendet**. Ein Prozess, den ein anderer beendet oder dessen Job geschlossen wird, kann nichts mehr schreiben, und Windows meldet dann den Code, der verlangt wurde, oft 0. Der Text sagt es („without saying why, so it was ended from outside“), damit es nicht wie ein geordnetes Ende aussieht.

Tests: `tests/unit/engine/exit-native.test.ts` (die echte Engine: 0, 2, 10 mit und ohne laufenden Befehl, 12, 13 und die Ausmeldung), dazu die Fälle des Starters in `tests/unit/engine/sandbox-native.test.ts`.


# 44 Netze mit Float64-Ursprung je Körper (Protokoll 10)

Ein Float32 hält etwa sieben Stellen. Bei 500 000 mm (`maxModelExtentMm`) ist sein kleinster Schritt 1/32 mm, bei 5 000 000 mm 0,5 mm. Bis Protokoll 9 schickte die Engine Netze als Float32-Modellkoordinaten; ein Körper am Rand des Modellraums lag damit bis zu 1/64 mm neben seiner Geometrie, und Picken, Messen, Silhouetten und Analysen erbten den Fehler. Seit Protokoll 10 kommt jedes Netz als Float32 relativ zu einem Float64-Ursprung.

## 44.1 Protokoll

| Feld | Gilt für |
|---|---|
| `BodyMesh.origin` | `positions` und `edgePoints` des Körpers (ein gemeinsamer Ursprung) |
| `CurvatureMesh.origin` | `positions` des Netzes von `surfaceCurvatureResult` (Flächenanalysen) |
| `CombSamples.origin` | `points` des Krümmungskamms |
| `InspectMesh.origin` | `positions` eines Überlappungskörpers (`interferenceResult`) |
| `IsocurveLines.origin` | `points` der Isolinien |
| `AccessibilityMesh.origin` | `positions` der Zugänglichkeit |
| `MeshFaceGroupsResult.labelOrigin` | `labelPoints` der Flächengruppen |

Alle Felder sind Pflicht (`Vec3`, mm). Modellkoordinate = `origin` + Wert, in 64 Bit gerechnet. Richtungen (`normals`, `labelNormals`, `directions`) und Skalare haben keinen Ursprung.

**Regel (`localOriginFreeMm` = 16 384 = 2^14).** Je Achse ist der Ursprung 0, solange alle Punkte der Menge innerhalb von ±16 384 mm liegen; dort ist ein Float32 genauer als 0,5 µm (halber Schritt 2^-11 mm). Sonst ist er die auf ganze mm gerundete Mitte der Bounding-Box der Punkte. Für ein normales Modell bleibt also alles wie vorher: Ursprung null, dieselben Bytes in der Nutzlast (die aufgenommenen Netze unter `tests/fixtures/meshes/*.bin` sind byte-gleich geblieben).

**Warum Version 10.** Die Bedeutung von `positions` ändert sich: Eine Oberfläche mit Protokoll 9 würde einen fernen Körper an die falsche Stelle zeichnen. Das Dokumentformat bleibt unverändert (`document.schema.json` ohne Änderung).

**`FacePlane.point`** ist in der Quelle neu beschrieben, wie `planeOfFace` ihn wirklich sucht (4, Tabelle der Felder): Schwerpunkt; sonst die dem Schwerpunkt nächste Zellmitte eines 32 × 32-Rasters, die auf der Fläche liegt; bei Splitterflächen ein Schritt quer von der Mitte einer Außendrahtkante.

## 44.2 Engine

`engine/src/model/local_points.hpp` (`LocalPoints`) sammelt Punkte in `double`, merkt die Bounding-Box und rundet erst beim Schreiben einmal: `relativeTo(origin)` gibt `float(p - origin)` zurück. `LocalPoints::originOf({&a, &b})` bildet einen Ursprung für mehrere Mengen (Körpernetz und Kantenpunkte). Benutzt in `model/mesh.cpp` (`encodeMesh`), `mesh/mesh_body.cpp` (`describeMeshBody`), `model/analysis.cpp` (Flächenanalysen, Kamm), `inspect/interference.cpp`, `inspect/isocurves.cpp`, `inspect/sight.cpp` mit `inspect/accessibility.cpp` und `inspect/mesh_groups.cpp`.

Gemessen (`engine/tests/unit/mesh/local_origin_test.cpp`, Abstand der gesendeten Netzknoten von der exakten Zylinderoberfläche R 40, h 30): bei 499 900 mm vorher (Float32-Modellkoordinaten) 0,0179 mm, jetzt 1,66e-6 mm; bei 5 000 000 mm vorher 0,302 mm, jetzt 1,66e-6 mm. Über `model.sync` (Scheibe R 25 bei 499 000 / -499 000) 1,06e-6 mm statt 0,0183 mm, ebenso Kanten, Krümmungsnetz, Kamm und Isolinien unter 1e-5 mm.

## 44.3 App

`app/src/viewport/render-origin.ts`:

| Name | Aufgabe |
|---|---|
| `XyzArray` | `Float32Array \| Float64Array`: xyz-Tripel in Modellkoordinaten |
| `withOrigin(local, origin)` | Ursprung null: der Float32-Puffer selbst (keine Kopie). Sonst ein `Float64Array` mit `origin + local` |
| `xyzLike(like, n)`, `xyzFor(n, reach)`, `xyzFrom(values)` | neue Puffer derselben Art bzw. der Art, die die Koordinaten brauchen (`FLOAT32_EXACT_MM` = `LOCAL_ORIGIN_FREE_MM`) |

`model/payload.ts` (`xyzWithOrigin`) liest damit Körper, `model/analysis-service.ts` die Flächenanalysen und den Kamm, die Analyse-Inhalte unter `app/src/analyses/` (Isolinien, Zugänglichkeit, Überlappung, Flächengruppen) ihre Punkte.

**Regel:** Was aus einem Körperpuffer abgeleitet wird (Kantensegmente, Schnittlinien, Silhouetten-Kandidaten, Umrisse, Hervorhebungen, Bereichsauswahl, Analyselinien), legt seinen Puffer mit `xyzLike`/`xyzFrom` an, nie mit `new Float32Array` für Modellkoordinaten. Sonst würde ein ferner Körper wieder auf das Float32-Raster gerundet.

Die CPU-Wege (Picken in `picking.ts` und `mesh-tree.ts`, Schnitt, Silhouetten, Bereichsauswahl) rechnen auf diesen 64-Bit-Koordinaten. Die GPU bekommt weiter `rebase()` (Anker nahe der Mitte, lokale Float32-Daten, kamerarelatives Zeichnen). Der Silhouetten-Worker nimmt `Float64Array` an. Gehaltene Netze (`held-meshes.ts`): gleicher Netzschlüssel heißt gleicher Ursprung; die App hält die rekonstruierten Puffer, `releaseWaste` gruppiert nach dem Puffer der Normalen (bei fernen Körpern liegen die Positionen nicht mehr in der Nutzlast).

**Nicht abgedeckt:** Die Bereiche der Skizze (`Region`-Schleifen und Dreiecke in u, v der Skizzenebene) bleiben Float32 in Ebenenkoordinaten. Ihre Umrechnung in Modellkoordinaten (`profileWorldPositions` in `viewport/profiles.ts`) ist 64-bittig und rundet nicht ein zweites Mal. Der Ursprung einer Skizzenebene ist aber der Modellursprung, lotrecht auf die Ebene gebracht (`faceSketchFrame` in `engine/src/model/sketch_plane.cpp`); ein Bereich weit von ihm in der Ebene (etwa auf der Oberseite eines fernen Körpers) behält das Float32-Raster seiner Ebenenkoordinaten. Das wäre ein eigener Protokollschritt (Ursprung je Bereich).

**Tests:** `engine/tests/unit/mesh/local_origin_test.cpp`, `tests/unit/viewport/local-origin.test.ts`, `tests/e2e/specs/far-bodies.spec.ts` (Körper bei 499 000,37 mm: Netz, Kanten, Picken und Messen exakt).

# 45 Engine: Regressionstests des Lösers

Der frühere Löser-Katalog (86 Fälle) läuft als eigenes Testprogramm gegen die Engine, nicht gegen planegcs allein. Jeder Fall geht durch den echten Weg `sketch.solve` (Protokoll, `model::solveSketch`, `sketch::solve`, `features::solveProblem`); ein unabhängiger Prüfer rechnet jede Abhängigkeit aus den gelösten Koordinaten nach und enthält keinen Löser-Code.

## 45.1 Aufbau

Alles liegt in `engine/tests/regression/` und ist ein eigenes Programm `halfcube-solver-regression-tests` (eingebunden in `engine/CMakeLists.txt` innerhalb von `HALFCUBE_BUILD_TESTS`), damit die Unit-Tests schnell bleiben.

| Datei | Inhalt |
|---|---|
| `data/solver-catalogue/` | `cases.json` und die drei großen Skizzen `large-p01-grid-50.json`, `large-p02-grid-200.json`, `large-p03-grid-1000.json`: die eigenen, löserneutralen Daten des Projekts (Wortschatz: `spikes/solvertest/CASES.md`). Das Programm hängt nicht von den ignorierten `spikes/solvertest/_deps/` ab. |
| `solver_harness.*` | `Harness` (Engine mit `hello`, `solve` liefert die Antwort und die Wanduhrzeit), `SketchBuilder`, Erzeuger für Rechteckgitter und Rechteckkopien (für die Messung). |
| `solver_run.cpp` | Wandelt einen Fall in Protokollskizzen und führt seine Schritte aus (`runCase`): fest gehaltene Elemente und die Abhängigkeit `fix` werden zu einer `fix`-Abhängigkeit am Punkt, waagerecht und senkrecht zwischen zwei Punkten zu einer Hilfslinie, `tangent_at` und `curvature` zu einer Koinzidenz mit der Abhängigkeit, ein rationaler Spline mit drei Polen zu einem Kegelschnitt. Die Hilfs-Ids (`fix/…`, `hv/…`, `…/1`) werden den Fall-Ids wieder zugeordnet. |
| `solver_check.cpp` | Der Prüfer: C++-Übertragung von `spikes/solvertest/check/` (Reste jeder Abhängigkeit, Zusatzprüfungen, Id-Mengen, Folgeschritte, weiche Erwartungen). |
| `solver_catalogue_test.cpp` | Der Katalog-Test, die Selbsttests des Prüfers (ein falsches Ergebnis muss durchfallen) und eine Sonde. Die Tabelle `kDeviations` führt jede Abweichung mit Grund. |
| `solver_performance_test.cpp` | Die Zeitprüfungen P01 bis P05. |
| `solver_large_group_test.cpp` | Die Messung großer zusammenhängender Gruppen (nur auf Anforderung). |

Die Engine löst nur mit DogLeg. Die 14 Läufe mit Levenberg-Marquardt und BFGS des Katalogs (100 Einträge, 86 Fälle) entfallen darum.

## 45.2 Ausführen

```
powershell -NoProfile -ExecutionPolicy Bypass -File engine/scripts/run-solver-regression.ps1 [-BuildName <n>] [-NoBuild] [-Large [-LargeOut <Datei>]]
```

Das Skript baut mit `build-windows.ps1 -NoTests` und startet Katalog und Zeitprüfungen; `-Large` hängt die Messung an. In einem eigenen Baufolder (`cmake -S engine -B <dir>`, Release, `-DHALFCUBE_BUILD_TESTS=ON`) führt `ctest -R solver` die beiden Einträge `solver-catalogue` und `solver-performance` aus. Das Programm selbst:

- `halfcube-solver-regression-tests -tc="*catalogue*"`: Katalog und Selbsttests des Prüfers; je Fall eine Zeile PASS, FAIL, XFAIL oder SKIP und eine Summe.
- `-tc="*performance*"`: P01 bis P05 mit gemessener Zeit und Schwelle.
- `-tc="*large group*" --no-skip`: die Messung großer Gruppen (Minuten); `HC_LARGE_OUT=<Datei>` schreibt die Tabelle, `HC_LARGE_MAX_SECONDS` (Standard 600) hört nach der ersten Größe auf, die länger gebraucht hat.
- `HC_SOLVER_DUMP=<Fall-Id>` gibt Anfrage und Antwort jedes Schritts dieses Falls auf `stderr` aus. `HC_SOLVER_SKETCH_FILE=<Datei>` mit `-tc="*probe*" --no-skip` löst die `SketchData` einer Datei und druckt die Antwort. `HC_SOLVER_RESULT_FILE=<Datei>` schreibt die Ergebnisse im Format des JS-Prüfers (`node spikes/solvertest/check/check.mjs <cases.json> <Datei>`); dessen Urteil weicht von dem des C++-Prüfers genau bei den Fällen von 45.3 ab (er kennt die Ablehnung redundanter Skizzen nicht).

## 45.3 Abweichungen vom früheren Ergebnis

Der frühere Test bestand 98 von 100 Einträgen (N11 fiel durch, B06 war nicht ausführbar). Ergebnis hier: **83 bestanden, 3 nicht ausgeführt, 0 Fehler** (86 Fälle). Der Test schlägt fehl, wenn ein Fall anders endet, als `kDeviations` es sagt, in beide Richtungen (ein behobener bekannter Fehler muss aus der Tabelle).

| Fall | Ergebnis | Grund |
|---|---|---|
| N11 | besteht | Referenzmaße werden nach dem Lösen gemessen und nie dem Löser gegeben; planegcs allein bewegte die Punkte um 0,75 mm. |
| N08 | besteht | Ein Referenzdurchmesser kommt als Durchmesser aus der Engine; der frühere Treiber musste den Wert verdoppeln. |
| T02 (Schritt 6), C05 | bestehen als Ablehnung | Die Engine löst keine Skizze mit redundanten Abhängigkeiten: Status `redundant`, die Abhängigkeit benannt, Geometrie unverändert (Prüfer: „Converged“ mit `refused`, Geometrie wird nicht geprüft). planegcs meldete „Converged“. C04 löst die Engine dagegen (die Redundanz wird in `redundant` genannt). |
| C02b | besteht gegen geänderte Erwartung | Waagerecht und senkrecht an einer freien Linie lassen sie zu einem Punkt zusammenfallen. planegcs löst das, die Engine verweigert eine zusammengefallene Kurve und meldet `conflicting` mit beiden Abhängigkeiten (dof 2). |
| C03 | besteht gegen geänderte Erwartung | Seiten 3, 4 und 10 verletzen die Dreiecksungleichung, aber die drei Zeilen sind an der gezeichneten Lage unabhängig: planegcs nennt nichts, die Engine antwortet `failed` (`sketch_unsolvable`) ohne benannte Abhängigkeit (der Katalog erwartete nur einen weichen Hinweis). Mit der zuletzt hinzugefügten Abhängigkeit als `explain` antwortet sie `conflicting` und nennt alle drei (Test in `sketch_explain_test.cpp`); eine Suche über die ganze Skizze bei jedem fehlgeschlagenen Lösen gibt es nicht. |
| C06 | besteht (behoben 2026-12-13) | Symmetrisch plus Mittelpunkt auf einer festen Achse, Start außerhalb der Lösung: die Engine antwortete `failed` / `sketch_unsolvable`. Ursache: planegcs (`GCS.cpp`, `System::solve`) prüft die Gleichungen, die seine Diagnose als redundant beiseitelegt, nach dem Lösen der Teilsysteme, aber vor `applySolution`, also an der Startlage; eine Startlage, die die beiseitegelegte Gleichung nicht erfüllt, ergibt `Converged`, obwohl die Lösung alles erfüllt. `solveSystem` (`sketch_solver.cpp`) löst ein `Converged` darum einmal aus seiner eigenen Lösung nach (die Diagnose bleibt); `Success` dort ist die Antwort, sonst gilt das erste Ergebnis. Dasselbe gilt für jeden Zugschritt. Dazu fand die Prüfung einen zweiten Fehler: Ein teilweise redundanter, gelöster Sketch ließ sich nicht ziehen, weil die Diagnose mit dem Ziel außer Reichweite einen Scheinkonflikt fand und nichts beiseitelegte; die Diagnose eines Zugs läuft jetzt mit den Zielen auf ihren Punkten (wie FreeCADs `initMove`). Test: `engine/tests/unit/sketch_solver_test.cpp` (`(C06)`). |
| B04, B05, B06 | nicht ausgeführt | `tangent_at_knot` (eine Linie berührt einen Spline an einem inneren Knoten): die Tangente des Protokolls verbindet Kurven nur an den Enden. |

## 45.4 Zeitprüfungen und Schwellen

P01 bis P03 messen je ein `sketch.solve` mit Diagnose (Lesen der Skizze, Aufbau, Lösen, Diagnose, Freiheitsanalyse, Antwort); P04 ist die Zugfolge einer Kette aus 40 Gliedern, 100 Mausschritte, je ein `sketch.solve` mit `drag`. Die Zeit ist die Wanduhrzeit des Aufrufs (Median von fünf Läufen nach einem Vorlauf, P04 insgesamt). Die Schwelle ist etwa das Dreifache der Messung auf einem schnellen Desktop-Rechner (Release, 2026-12-13), aufgerundet; sie fängt eine mehrfache Verlangsamung, keine paar Prozent. Auf einem langsameren oder belasteten Rechner können größere Werte nötig sein. In einem Bau ohne Optimierung überspringen sich die Prüfungen.

| Prüfung | Messung | Schwelle |
|---|---:|---:|
| P01 (Gitter, 48 Elemente) | 1,9 ms | 6 ms |
| P02 (Gitter, 200 Elemente) | 50 ms | 160 ms |
| P03 (Gitter, 1000 Elemente) | 225 ms | 700 ms |
| P04 (Zug, 101 Lösungen) | 535 ms (5,3 ms je Schritt) | 1600 ms |
| P05 Lösen (Anordnung, 500 Plätze eines Rechtecks) | 101 ms | 320 ms |
| P05 Zug an der letzten Kopie | 69 ms | 220 ms |

Die Schwellen stehen als `kP01` bis `kP05Drag` in `solver_performance_test.cpp`. P05 ist kein Katalogfall: ein Quellrechteck und eine rechteckige Anordnung mit der größten erlaubten Platzzahl, deren Kopien nichts hält; die Engine setzt sie nach dem Lösen (19.3), die Zeit ist im Wesentlichen das Lesen und Schreiben von 4000 Elementen. Nachmessung nach der Behebung von C06 und dem Setzen der Kopien (2026-12-13): P01 2,0 ms, P02 50 ms, P03 216 ms, P04 539 ms; die Behebung kostet nichts Messbares.

**Ziehen wie FreeCAD.** FreeCADs `Sketch::initMove` (`Sketch.cpp`) baut das System beim Beginn eines Zugs einmal auf, setzt die Zugparameter auf die Punkte, ruft `initSolution` (Diagnose) einmal und löst dann je Mausbewegung nur noch (`moveGeometries`, `solve` von der Referenzlage aus). Die Engine bleibt zustandslos zwischen zwei Befehlen (`model.cpp`, `solveSketch`); innerhalb einer Ziehanfrage arbeitet `dragSteps` schon so: ein System, eine Diagnose, dann die Teilschritte. Übernommen ist, dass die Diagnose mit den Zielen auf ihren Punkten läuft (45.3, C06). Ob ein über Anfragen gehaltenes System lohnt, zeigt die Aufteilung von P04 (3 × 100 Anfragen, je ein Teilschritt, weil kein Mausschritt länger als `maxDragStepMm` = 10 mm ist): von 4,7 ms in `solveDrag` entfallen 4,2 ms (90 %) auf das eine SQP-Lösen, 0,31 ms (6,5 %) auf die Diagnose, 0,06 ms (1,3 %) auf den Aufbau des Systems, 0,02 ms auf die Freiheitsanalyse; dazu kommen etwa 0,7 ms für Protokoll und Antwort. Ein gehaltenes System spräche höchstens Aufbau und Diagnose ein, rund 7 % je Schritt, und FreeCAD löst je Mausbewegung ebenfalls einmal. Darum ist kein Zustand zwischen Anfragen gebaut; die Zeit liegt im Lösen selbst.

## 45.5 Große zusammenhängende Gruppen und die Grenze `solverGroup`

**Ein System je Gruppe.** Ab `kGroupsApartFrom` = 200 Unbekannten (Punkte, Radien und Bogenwinkel; `PlanegcsModel` in `sketch_solver.cpp`) bekommt jede zusammenhängende Gruppe der Skizze ein eigenes planegcs-System. `connectedElements` (`engine/src/sketch/sketch_groups.*`) bildet die Gruppen mit einem Union-Find über Elemente, Punkte, treibende Abhängigkeiten und Anordnungen; feste Bezüge und feste Geometrie (Ids mit `@`) sind Konstanten des Lösers und verbinden nichts. Der Grund laut Kommentar im Code: Die Diagnose von planegcs zerlegt eine Matrix über alle Unbekannten eines Systems, ihre Zeit wächst darum mit der dritten Potenz der ganzen Skizze, obwohl die Gruppen nichts voneinander abhängen; mit einem System je Gruppe wächst sie mit der Zahl der Gruppen. planegcs löst ohnehin gruppenweise (`System::initSolution`), Unbekannte und Gleichungen behalten je Gruppe ihre Reihenfolge, die Lösung ist darum dieselbe bis aufs letzte Bit. Kleinere Skizzen bleiben ein System, der Gewinn wären Millisekunden. Gibt es Abhängigkeiten zwischen fester Geometrie allein, gehören sie zu keiner Unbekannten; dann wird die Skizze als ein System gebaut, damit sie so benannt werden wie bei planegcs. Hat eine Gruppe einen Konflikt oder eine Redundanz, wird eine Skizze mit weniger als `kNamesFromWholeBelow` = 1000 Unbekannten noch einmal als ein System diagnostiziert, weil die Wahl der genannten Abhängigkeit von der Zerlegung der ganzen Matrix abhängt; darüber gelten die Namen aus der Gruppe. `groupsApartFrom()` ändern nur Tests, die beide Wege vergleichen (`sketch_groups_test.cpp`, `solver_catalogue_test.cpp`). Ob die Messwerte unten vor oder nach dieser Aufteilung gemessen wurden, ist nicht geprüft; die Grenze `maxSolverGroupSize` zählt weiter die Größe einer Gruppe.

planegcs löst eine zusammenhängende Gruppe als ein System mit dichten Zerlegungen der ganzen Gruppe; die Zeit wächst darum steil mit der Gruppengröße, und ein einzelnes Lösen lässt sich nicht unterbrechen (der Abbruch wirkt nur zwischen den Phasen). Die Messung (`solver_large_group_test.cpp`) misst `sketch.solve` mit und ohne Diagnose sowie einen Zugschritt von 10 mm. Gemessen am 2026-12-13 auf einem schnellen Desktop-Rechner (Release); alle Skizzen sind voll bestimmt und werden gelöst. „Gitter“: Rechtecke, an einer Ecke aneinander gekoppelt, waagerecht und senkrecht, mit Breite und Höhe als Maß. „Kopien“: ein Quellrechteck und Kopien, deren Punkte durch Abstandsmaße (`distanceX`, `distanceY`) an die Quelle gebunden sind (dieselbe Matrixstruktur wie eine Anordnung, deren Kopien eine Abhängigkeit hält). „nach Zusammenlegen“: die Werte, die nach den Gleichsetzungen von planegcs übrig bleiben (unten); „Größe“: was die Grenze zählt.

| Art | Rechtecke | Unbekannte | nach Zusammenlegen | Größe | mit Diagnose | nur Lösen | Zugschritt |
|---|---:|---:|---:|---:|---:|---:|---:|
| Gitter 7×9 | 63 | 502 | 128 | 254 | 0,21 s | 0,15 s | 0,09 s |
| Gitter 5×25 | 125 | 998 | 252 | 502 | 0,27 s | 0,22 s | 0,12 s |
| Gitter 10×25 | 250 | 1998 | 502 | 1002 | 1,6 s | 1,2 s | 0,68 s |
| Gitter 20×25 | 500 | 3998 | 1002 | 2002 | 12 s | 9,1 s | 5,4 s |
| Kopien | 100 | 798 | 796 | 996 | 2,1 s | 1,7 s | 1,6 s |
| Kopien | 150 | 1198 | 1196 | 1496 | 4,5 s | 4,8 s | 4,0 s |
| Kopien | 200 | 1598 | 1596 | 1996 | 11 s | 11 s | 11 s |
| Kopien | 250 | 1998 | 1996 | 2496 | 25 s | 17 s | 21 s |

Eine Anordnung der Engine mit denselben Rechtecken, deren Kopien nichts hält, setzt ihre Kopien nach dem Lösen (19.3): 100, 200 und 300 Plätze antworten in 11, 25 und 45 ms mit Diagnose (früher 1,5 s bei 100 Plätzen; 200 und 300 lehnte die alte Grenze von 800 kopierten Werten ab).

**Warum Unbekannte allein nicht reichen.** Bei gleicher Zahl Unbekannter ist das Gitter mit 1998 Unbekannten (1,6 s) mehr als zehnmal so schnell wie die Kopien mit 1998 (25 s). planegcs setzt Werte, die eine Gleichheit verbindet (zwei koinzidente Punkte, die Enden einer waagerechten oder senkrechten Linie, konzentrische Mittelpunkte, gleiche Radien), vor dem Zerlegen gleich (`System::initSolution`, `reductionmaps` in `GCS.cpp`) und zerlegt nur, was übrig bleibt; das Gitter behält so ein Viertel seiner Werte, die Kopien fast alle. Die Diagnose arbeitet dagegen auf allen Unbekannten. Die Größe einer Gruppe ist darum **die Werte nach dem Zusammenlegen plus ein Viertel aller Unbekannten** (aufgerundet). Mit diesem Gewicht brauchen beide Arten bei gleicher Größe etwa gleich lange (1002 und 996: 1,6 und 2,1 s; 2002 und 1996: 12 und 11 s); das Gewicht ist an diese Messung angepasst, keine Herleitung.

**Die Grenze.** `maxSolverGroupSize` = **1500**: ein Lösen und ein Zugschritt bleiben bei höchstens etwa 5 s (Kopien mit Größe 1496: 4,5 s). Gezählt wird vor dem Lösen aus der Skizze, ohne die Plätze, deren Kopien nach dem Lösen gesetzt werden: `largestSolverGroup` (`sketch_solver.cpp`, Union-Find über die Unbekannten, ein zweites über die gleichgesetzten Werte), `checkSolverGroups` (mit `detachCopies`). `solve()` prüft die Skizze, die es dem Löser gibt, `solveDrag` ebenso, und `readSketch` (`document.cpp`) prüft jede Skizze eines Dokuments, sodass `model.sync` eine zu große Gruppe vor dem Neuaufbau ablehnt. Die Antwort ist `limit_exceeded` mit `limit.what` = `solverGroup`, `actual` die Größe, `allowed` die Grenze; die Meldung nennt das erste Element der Gruppe, die Werte nach dem Zusammenlegen und die Unbekannten. Das Gitter 20×25 (Größe 2002) und Kopien ab etwa 151 Rechtecken werden abgelehnt, das Gitter 10×25 und P03 (Größe 502) nicht.

In der App heißt die Grenze beim Öffnen einer Datei `files.limit.solverGroup`, mit dem Rat `files.limit.solverGroupHint` (`files/problem.ts`). Lehnt die Engine eine Änderung in der Skizze ab, weil die Gruppe zu groß würde, zeigt der Skizzenmodus die eigene Meldung `HC-SKETCH-SOLVER-GROUP` (`screens/sketch/reject-model.ts`, Schlüssel `sketch.reject.solverGroup*`, mit dem Rat der Dateimeldung); die Skizze bleibt unverändert.

Ein abbrechbares Lösen in einem eigenen Prozess ist nicht gebaut; die Grenze hält die Zeit begrenzt.

## 45.6 Hinweise

- Der Katalog ist eigenes Material des Projekts; die Quellenangaben in den Notizen von `cases.json` verweisen nur auf öffentliche Quelltexte (etwa Dateiname und Zeile), es ist kein fremder Text übernommen.
- Neue Fälle kommen in `cases.json` (der Generator liegt in `spikes/solvertest/cases/build-cases.mjs`); die Zahl 86 in `solver_catalogue_test.cpp` und jede Abweichung in `kDeviations` mitführen.
- Tests: `engine/tests/regression/`; Skript: `engine/scripts/run-solver-regression.ps1`.

# 46 Engine: Regressionssatz der Benennung und Leistungstest mit vielen Schritten

## 46.1 Der geschlossene Satz der Benennung

`engine/tests/unit/naming_regression_test.cpp` hat den Rahmen `cases()` (ein Modell vorher, dasselbe Modell nachher, dieselben Namen jeder Fläche und Kante) und dazu den **geschlossenen Satz** („Skizzenmaß ändern, Verrundung, Fase und Bohrung bleiben“). Er ist Teil des Programms `halfcube-engine-tests` und läuft damit bei jedem Engine-Bau und in der CI (`build-windows.ps1` startet es), nicht nur auf Anforderung.

Das Modell (`plateSet`): eine Platte B × T × 10 mm aus einer Skizze mit den zwei Maßen Breite und Tiefe (`f1`, `f2`); eine Skizze auf der Deckfläche mit einem Kreis bei (30, 20) (`f3`) und ein Sackloch von 6 mm Durchmesser und 4 mm Tiefe daraus (`f4`); die senkrechte Kante an der fernen Ecke mit r = 4 mm abgerundet (`f5`); die obere vordere Kante 2 mm gefast (`f6`). Danach drei Schritte, die auf dem stehen, was jene gemacht haben: eine Achse durch die Rundungsfläche (`f7`), ein Schnitt 2 mm tiefer vom Boden des Lochs (`f8`) und eine Skizze auf der Fasenfläche (`f9`).

| Fall | Erwartung |
|---|---|
| Rahmen: B und T 60 × 40 → 85 × 55, und 60 × 40 → 50 × 30 | dieselben Namen aller Flächen und Kanten, anderes Netz |
| Satz: B und T durchlaufen (80 × 40, 60 × 55, 85 × 55, 120 × 90, 50 × 30, zurück 60 × 40) | alle Schritte `ok`, kein `reference_lost`, `reference_ambiguous` oder anderes Problem; Namen unverändert; Volumen = Platte − Rundung (r² (1 − π/4) · Höhe) − Fase (d²/2 · Kantenlänge) − Loch (π r² · 6 mm), auf 1e-9 relativ; Achse der Rundung bei (B − 4, T − 4) |
| Verlust: Loch durch alles gemacht | der Schnitt vom Boden ist `reference_lost` mit Schritt und Feld; Rundung, Fase und ihre Folgeschritte bleiben `ok` |
| Verlust: Rundung unterdrückt | die Achse darauf ist `upstream_suppressed` und nennt `f5`; Fase, Loch und ihre Folgeschritte bleiben `ok` |

Jede neue Schrittart, die Bezüge speichert, ergänzt den Satz oder den Rahmen um ihren Fall (eigene Regeln je Art stehen in `engine/tests/unit/features/<art>_naming_test.cpp`). Der Nachweis durch das echte Programm ist `tests/e2e/specs/naming-survives.spec.ts` (Abrunden, Fase und Loch, Deutsch und Englisch): Skizzenmaß ändern, eine Nut davor einfügen (die Kante zerfällt in zwei Stücke, beide werden bearbeitet, `#1` und `#2`), ein Block davor, der die Kante verschluckt (der Schritt wird rot, der Dialog zeigt „Bezug verloren“, nichts anderes wird an die Stelle genommen). Die Volumen kommen aus der Engine.

## 46.2 Leistungstest mit vielen Schritten

`engine/tests/regression/model_performance_test.cpp` ist das eigene Programm `halfcube-model-performance-tests` (CTest-Eintrag `model-performance`; nicht Teil von `halfcube-engine-tests`, damit die Unit-Tests schnell bleiben, und nicht in der CI, weil Zeitschwellen auf geteilten Rechnern schwanken). Das Modell hat 262 Schritte: eine Platte 340 × 220 × 10 mm, 120 Sacklöcher (je eine Skizze auf der Deckfläche und ein Lochschritt), sechs Reihen aus je einer Skizze, einem Schnitt und einem Muster (8 Orte), vier abgerundete obere und vier gefaste untere Außenkanten. Gemessen wird die ganze Antwort auf `model.sync`.

| Messung | gemessen (schneller PC, Release, 2026-12-13, zwei Läufe) | Schwelle |
|---|---|---|
| Erster Bau (frische Engine, alle 262 Schritte) | 13,2 bis 17,4 s | 40 s |
| Spätes Ändern (Radius der Rundung am Ende; 260 Schritte aus dem Zwischenspeicher) | 1,5 bis 1,9 s | 4,5 s |
| Ändern in der Mitte (Durchmesser von Loch 60) | 10,3 bis 15,7 s | 35 s |
| Frühes Ändern (Durchmesser von Loch 1; alle Schritte danach neu) | 14,3 bis 16,6 s | 50 s |
| Zurück zum zuletzt benutzten Dokument (alle Schritte aus dem Zwischenspeicher) | 0,6 bis 1,1 s | 3,5 s |

Die Schwellen sind etwa das Dreifache des Gemessenen; sie fangen einen Umbau, der mehrfach langsamer wird oder Schritte neu baut, die aus dem Zwischenspeicher kommen müssten (das prüft der Test zusätzlich an `cached` jedes Schritts), nicht einige Prozent. Ein langsamerer oder belasteter Rechner braucht größere Werte. Ein Bau ohne Optimierung überspringt den Test. Der Test prüft außerdem, dass die Antwort nach vielen schrittweisen Änderungen (Körper, Namen, Netzschlüssel, Volumen) die einer frischen Engine für dasselbe Dokument ist. Die Zeit eines Schritts wächst mit der Zahl der Löcher, die schon in der Platte sind (ein Boolescher Vorgang an einem Körper mit vielen Flächen); darum kostet eine Änderung in der Mitte fast so viel wie ein voller Bau.

Ausführen: `engine/_build/<Bau>/bin/halfcube-model-performance-tests.exe` (etwa 2 Minuten) oder `ctest -R model-performance` im Baufolder.

Das Vernetzen auf mehreren Kernen (9.4) und die gemerkten Schritte (7.3.1) verkürzen das Öffnen großer Dokumente. Gemessene Zeiten dafür sind in diesem Handbuch nicht belegt; die Tests stehen in `tests/unit/steps-store/steps-store.test.ts` und `tests/unit/engine/engine-host-steps.test.ts`.

# 47 Größter Wert eines Schrittwerts (`model.maxValue`)

Die Dialoge von Abrunden, Fase, Schale, Formschräge, Fläche versetzen und die Verjüngung beim Extrudieren zeigen unter dem Wertfeld einen Regler und „max. 17,07 mm · Kante 3 begrenzt“. Die Zahl sucht die Engine durch Halbieren; die App fragt sie nach jeder Vorschau mit dem Dokument dieser Vorschau ab und behält die Antwort je Auswahl.

## 47.1 Protokoll

Additiv in Protokoll 10: der Befehl `model.maxValue` (`protocol/parts/model/max-value.json`), die Antwort `maxValueResult` und der Typ `MaxValueLimit` (`protocol/engine-protocol.json`).

| Feld | Bedeutung |
|---|---|
| `document`, `displayAccuracy` | wie im letzten `model.sync`; die Schritte vor dem gesuchten kommen nur aus dem Zwischenspeicher |
| `step`, `field` | der Schritt und der Pfad zu seiner Größe (`"sets[0].radius"`, `"thickness"`, `"angle"`, `"taper"`); muss eine Größe mit `value` und `unit` sein, sonst `bad_message` |
| `direction` | `up` sucht positive Werte, `down` negative (Versatz nach innen); gesucht wird der Betrag ab 0 |
| `isolate` | Pfad zu einer Liste von Kanten oder Flächen; scheitert der Schritt, wird jeder Eintrag allein versucht (höchstens 16), um die begrenzende Stelle zu finden (`limit.element`) |
| `knownValid`, `knownInvalid` | bekannte Beträge, etwa der Wert der Vorschau oder die Klammer einer unterbrochenen Suche |
| `tolerance`, `maxTries`, `timeLimitMs` | Abstand, bei dem die Suche endet; höchstens so viele Bauversuche (Standard 24); Zeitgrenze (Standard 2000 ms), auch mitten in einem Kernaufruf |

`state` der Antwort: `found` (`valid` baut, `invalid` scheitert, höchstens `tolerance` auseinander), `unbounded` (bis zur oberen Schranke `bound` scheitert nichts: Diagonale der Hüllbox aller Körper, bei Winkeln 89,9°), `none` (der Schritt scheitert unabhängig vom Wert, oder die Schritte davor sind nicht im Zwischenspeicher: dann `tries` 0), `interrupted` (ein neuerer Befehl wartet; `valid`/`invalid` sind die Klammer zum Weitermachen) und `timeLimit` (Zeit oder Versuche aufgebraucht). `limit` nennt das Problem des scheiternden Baus, den Eintrag der `isolate`-Liste, Körper, Art und Namen der Stelle und einen Punkt darauf (Mitte der Kante, Punkt in der Fläche) für die Markierung.

## 47.2 Engine

`engine/src/model/max_value.cpp`. `Model::probe` (`model.hpp`) geht die Zeitleiste bis zum gesuchten Schritt durch, nimmt jeden Schritt davor nur aus dem Zwischenspeicher (dieselben Schlüssel wie `sync`, nichts wird gebaut, gespeichert, verdrängt oder vernetzt) und ruft dann einen Rückruf mit dem `StepContext` an dieser Stelle. Darin baut `maxValue` den Schritt mit wechselnden Werten:

- Erster Versuch an der oberen Schranke (baut er, ist die Antwort `unbounded`), danach Halbieren zwischen dem größten bauenden und dem kleinsten scheiternden Betrag.
- Sprünge aus den Problemen: `offset_face_through` nennt in `values.allowed` den erlaubten Abstand, `shell_too_thick` den kleinsten Krümmungsradius in `values.radius`. Probleme, die nicht vom Wert abhängen (verlorene Bezüge, `step_crashed`, `draft_unsupported` …), beenden die Suche mit `none`.
- Abbruch: der Abbruch-Check des Befehls, die Zeitgrenze und `yield` laufen über `kernel::Interrupt` in die Kernaufrufe. `yield` ist wahr, sobald ein neuerer Befehl in der Warteschlange steht (`Engine::queued_`); dann antwortet die Suche sofort `interrupted`. Die Vorschau wartet also nie auf eine Suche.
- Der Rechenfaden läuft während der Suche mit niedrigerer Priorität (`core/thread_priority.hpp`, unter Windows `THREAD_PRIORITY_BELOW_NORMAL`, sonst nichts).
- Abstürze: Schritte vor dem gesuchten werden nie gebaut. Der gesuchte Schritt läuft in `crash_note::Scope` wie im Neuaufbau; die App fragt nicht, wenn die Vorschau `step_crashed` meldete.

Tests: `engine/tests/unit/features/max_value_test.cpp` (MV1 bis MV8: Kante eines Quaders und eines Zylinders, Schale, Stelle aus zwei Kanten, Versatz nach innen mit `allowed` und nach außen `unbounded`, Unterbrechen und Weitermachen, Zeitgrenze, Abbruch, kalter Zwischenspeicher, falsche Pfade). Jede gefundene Grenze wird nachgeprüft: der abgerundete Wert baut, `invalid` scheitert.

## 47.3 App

- `app/src/model/max-value.ts`: `MaxValueService` (im Modell als `maxValues`). Der Schlüssel einer Suche ist `modelKey` des Dokuments mit dem gesuchten Wert auf 0, dazu Feld, Liste, Richtung und Toleranz: Tippen oder Ziehen fragt nichts Neues. Eine Suche zur Zeit; eine, die niemand mehr beobachtet, wird in der Engine abgebrochen. Nach `interrupted` geht es nach 150 ms mit der Klammer weiter, bis 2 s Engine-Zeit je Auswahl verbraucht sind (`unknown`, Grund `time`).
- `app/src/steps/common/use-max-value.ts`: `maxRequestOf` baut die Anfrage erst, wenn die gezeigte Antwort die Vorschau dieses Schritts ist (`ModelSync.shownDocument()`), nie bei `step_crashed`; der Wert der Vorschau geht als `knownValid` mit. `absentUnit` setzt eine fehlende Größe (die Verjüngung 0) nur im gesuchten Schritt ein.
- `app/src/steps/common/max-value-texts.ts`: Abrunden auf die angezeigten Stellen (`shownLimit`), Zeile und Regler (`limitRow`, Feldtyp `limit` des Dialograhmens, `ui/feature-dialog/LimitField.tsx`), Prüfung beim Tippen (`limitProblem`), Toleranz ein Viertel der letzten Stelle, Regler der Bohrung ohne Maximum (`boundSlider`).
- `app/src/steps/common/use-limit-ui.tsx` und `LimitMark.tsx`: Ring, Linie und Schild an `limit.point`, solange der Wert zu groß ist, genau auf dem Maximum steht oder der Zeiger auf „Kante 3 begrenzt“ liegt.

Tests: `tests/unit/model/max-value-service.test.ts`, `tests/unit/steps/max-value-texts.test.ts`, `tests/e2e/specs/max-value.spec.ts`. Ob die Ansicht während der Suche flüssig dreht, misst derselbe Spec mit `HALFCUBE_PERF=1 node tests/e2e/run.mjs max-value --workers=1` (Ergebnis in `_build/perf/<Lauf>/max-value-smooth.json`).

## 47.4 Weitere Werte, Skizzen-Abrundung, Lücken (Rest)

**Welche Werte eine Suche haben.** Je Zahl eine eigene Suche entlang ihres Werts, die anderen Zahlen des Schritts stehen, wie sie getippt sind:

| Dialog | gesucht | Regler | `isolate` |
|---|---|---|---|
| Abrunden gleich | `sets[i].radius` | ja | `sets[i].edges` |
| Abrunden linear | der größere der beiden Endradien | nein (nur Zeile) | `sets[i].edges` |
| Abrunden Stützpunkte | Radius an den Enden und der Radius jedes Punkts (`sets[i].variable.points[k].radius`) | nein | `sets[i].edges` |
| Fase | erster Abstand (alle Arten), zweiter Abstand (`distance2`), Winkel (`angle`, Schranke 89,9°, dort ist das zweite Bein `d1 · tan(Winkel)` und wächst mit dem Winkel, also eindeutig) | nur der erste Abstand | `sets[i].edges` |
| Formschräge | `angle`, bei beidseitig `twoSided.angle2` (`down: "whenNegative"`) | nur der erste Winkel | `faces` |
| Extrudieren | `taper`, bei zwei Seiten zusätzlich `taper2` (`absentUnit: "deg"`, `down: "always"`) | nur eine Seite ohne zweite | keine |

Warum der Regler nur dort steht, wo er schon war: Der Schlüssel einer Suche ist das Dokument mit dem gesuchten Wert auf 0; die anderen Felder des Schritts gehören also zum Schlüssel. Zöge ein Regler am zweiten Wert, änderte sich bei jedem Schritt der Schlüssel aller anderen Suchen, und jede finge neu an. Darum bekommen die neuen Werte nur die Zeile (Text, „max.“ zum Anklicken). Die Folge, die auch im Handbuch steht: Das Maximum einer Zahl gilt für die anderen Zahlen, wie sie gerade stehen, und wird neu berechnet, sobald man eine andere ändert (der zweite Abstand, der zu einem ersten von 8 mm passt, ist ein anderer als der zu 2 mm). Mehrere Zahlen in einem Dialog sind eine flache Liste (`useMaxValues` mit einer Suche je Eintrag; `useFieldLimits` in `steps/common/use-limit-ui.tsx` für Dialoge mit festen Feldern), die Marke im Bild zeigt jeweils die Stelle der Zahl, über der der Zeiger oder der zu große Wert steht. Die Prüfsätze nennen die Zahl („Abstand 2: Zu groß: …“, bei Sätzen „Satz 2: …“, `namedProblem`); der Platz dafür steht in `limitReserve(…, names)`. Die Zeilen der beidseitigen Verjüngung tragen ein „Seite 1:“ / „Seite 2:“ vorne (`LimitFieldSpec.lead`).

**Verjüngung mit Flächen als Eingabe.** Gibt es nicht: Die Engine weist Verjüngung, `taper2`, `distance2` und Startversatz für eine Fläche als Eingabe ab (`engine/src/features/extrude.cpp:252`), der Dialog zeigt die Zeilen nicht. Also hat auch keine Suche etwas zu tun.

**Zeitgrenze.** `MaxRequest.budgetMs` (`app/src/model/max-value.ts`) ist ein zusätzliches Feld, das nicht zum Schlüssel gehört und nicht ins Protokoll geht: Es ersetzt für diese Anfrage die 2 s Engine-Zeit je Auswahl. Die Oberfläche nimmt es nicht; `tests/unit/model/max-value-engine.test.ts` setzt es auf 20 s, weil die Suche dort gegen die echte Engine unter der Last des vollen Testlaufs läuft und die Wanduhr-Grenze von 2 s zweimal `unknown/time` lieferte. Die Prüfung blieb dieselbe (`found`).

**Abrundung in der Skizze.** Dort rechnet nicht die Engine: `planFillets` in `app/src/model/fillet-math.ts` ist reine Geometrie in TypeScript. `largestFilletRadius` halbiert auf denselben Plänen: kleinster Probewert (verweigert ihn die Ecke, ist die Antwort `none` mit der Ecke und der Abweisung), obere Schranke 1000 mal die Ausdehnung der Kurven der Ecken (baut sie, `unbounded`), sonst Halbieren (höchstens 48 Versuche, 80 ms). `corner` ist die erste Ecke, die den größeren Wert abweist (für „Ecke 2 begrenzt“). Das Werkzeug (`screens/sketch/corner-tool.ts`, `modify/fillet.ts`) liefert das als `Tool.limit()`, die Sitzung als `SessionState.limit`, die Karte `SketchLimitCard.tsx` (Zeile und Regler unter der Hinweiszeile) schreibt per `session.setTyped` in das Feld des Werkzeugs; gesetzt wird nur auf Klick.

**Lücken unter dem Maximum.** `engine/tests/unit/features/max_value_gaps_test.cpp` (MG-Tests) tastet für Abrunden (Quader, Ring, Zylinder, L-Block), Fasen (gleich, zweiter Abstand, Winkel), Schale, Formschräge (nach innen, außen, zweiter Winkel), Versatz und Verjüngung (eine Seite, zwei Seiten, nach außen) Raster von 0,1 bis 0,5 mm ab, nahe der Grenze 0,01 mm, und weit darüber bis 75 mm. Ergebnis: **keine echte Lücke**, also kein Bereich, in dem ein kleinerer Wert scheitert, obwohl ein größerer baut. Gefunden wurden nur einzelne Werte, die an einem Zusammentreffen scheitern (Beispiel im Test: eine Platte mit Bohrung, deren Kante mit genau 1,5 mm abgerundet wird, weil der Bogen die Nachbarkante nur berührt: `result_invalid`, 1,4999 und 1,5001 bauen). Die Oberfläche sagt das ehrlich: Der Knopf heißt weiter „max.“, sein Hilfetext „größter gefundener Wert“ und nennt, dass ein kleinerer Wert an einer Sonderstelle trotzdem scheitern kann (die Vorschau nennt dann den Grund). Dieselbe Beobachtung gilt für die Abrundung in der Skizze (`tests/unit/model/fillet-largest.test.ts`: zwei Bögen, Radius gleich dem des einen Bogens).

Tests: `tests/unit/model/fillet-largest.test.ts`, `tests/unit/sketch/modify-corner-tools.test.ts` (Abschnitt „largest radius“), `tests/unit/steps/max-value-texts.test.ts`, `tests/unit/model/max-value-service.test.ts`, E2E `max-value.spec.ts`, `extrude.spec.ts` (Verjüngung), `sketch-modify-corner.spec.ts`.

# 48 Export der Geometrie: 3MF, STL, OBJ, STEP, IGES, DXF

Die Geometrieformate laufen über denselben Dialog und denselben Weg wie die Stückliste (Abschnitt 35.4). Den Inhalt baut die Engine aus ihrem letzten `model.sync` und antwortet die Bytes; die Seite gibt sie an den Hauptprozess, der sie schreibt. Die Engine öffnet keinen Pfad (Kapitel 43).

## 48.1 Protokoll

Additiv in Protokoll 10: die Befehle `export.bodies` und `export.sketch` (`protocol/parts/model/export.json`), die Antwort `exportResult`, die Typen `ExportBody` und `ExportedBody`, die Konstante `maxExportBytes` (256 MiB), die Fehler `export_failed` und `unknown_sketch` und der Grenzwert `exportBytes` von `LimitDetail.what` (`protocol/engine-protocol.json`).

| Feld | Bedeutung |
|---|---|
| `export.bodies.format` | `step`, `iges`, `stl`, `3mf`, `obj` |
| `bodies[]` | `body` (Id im letzten `model.sync`, jede höchstens einmal, oder je Stelle einmal, 52.6), `name` (höchstens 200 Zeichen, keine Steuerzeichen; leer: die Id), `color` (`#rrggbb`, sRGB), `component` (Name der Komponente), `componentId` (Id der Komponente: STEP gruppiert danach, zwei Komponenten gleichen Namens bleiben zwei Baugruppen; ohne sie nach Name). Die Engine kennt keine Namen und Farben: die App schickt, was das Dokument hält. |
| `components[]` | Optional, der Baum, in dem die Körper liegen: `id`, `name`, `parent` (Id, fehlt ganz oben), jede nach der, in der sie liegt, höchstens `maxComponentDepth` tief und `maxImportComponents` lang. Damit verschachtelt STEP die Baugruppen, 3MF macht je Komponente ein Objekt mit `components`, OBJ schreibt den Weg als Gruppe; STL und IGES nutzen ihn nicht. Ohne ihn ist die Datei wie zuvor. |
| `quality` | `coarse` (0,1 mm / 20°), `normal` (0,02 mm / 10°, Standard), `fine` (0,005 mm / 5°): absolute Sehnenabweichung und Winkel, nur für die Netzformate |
| `title` | Name der Datei (die oberste Komponente): STEP-Kopf, 3MF-Metadaten, OBJ-Kommentar |
| `export.sketch` | `format: "dxf"`, `sketch`: Id eines Skizzenschritts, der im letzten `model.sync` gelöst wurde; sonst `unknown_sketch` mit `revision` |
| `exportResult` | `file` (die Bytes im Payload), `bodies[]` mit `meshKey` (die App prüft damit, dass die Datei den gezeigten Stand hat), `skipped` (Netzkörper, die STEP und IGES auslassen), `triangleCount`, `entityCount`, `timeMs` |

Fehler: `unknown_body`, `bad_message` (leere Liste, doppelte Id, Name, Farbe), `unsuitable_body` (STEP/IGES mit nur Netzkörpern), `export_failed` (Schreiber scheiterte, Rohtext in `detail`), `limit_exceeded` mit `exportBytes` (nach jedem Körper wird die Dateigröße aus der Zahl der Punkte und Dreiecke nach unten abgeschätzt, für STL, 3MF und OBJ, so dass eine zu große Datei vor dem Bau stoppt), `cancelled`.

## 48.2 Engine

`engine/src/export/`, Namensraum `hc::exporting`; Verteilung in `core/engine.cpp`. `export.bodies` liest die Körper über `Model::inspectContext` wie die Analysen, `export.sketch` die gelöste Skizze über `Model::builtSketch` (`model.hpp`, nur aus dem letzten Durchlauf).

- **Netz** (`export_bodies.cpp`, `meshOfSolid`): auf einer Kopie (`BRepBuilderAPI_Copy`), damit die Anzeigetriangulierung des Körpers bleibt; `kernel::meshSurfaces` wie bei der Anzeige, absolut, nicht parallel, mit `kernel::Interrupt`; gleiche Punkte zusammengelegt, Dreiecke umgekehrter Flächen gedreht, entartete verworfen. Netzkörper nehmen ihre eigenen Dreiecke.
- **STL** binär, Kopf „HalfCube binary STL, units: millimetres“ (beginnt nie mit `solid`), Normalen aus dem Kreuzprodukt. **OBJ** ein `o` je Körper (mit Baum: `g` mit dem Weg seiner Komponente), ohne MTL (das Speichern-Fenster schreibt eine Datei), also ohne Farben. **3MF** (`export_mesh.cpp`) eigener Schreiber nach der 3MF-Kernspezifikation (Namensraum 2015/02, `unit="millimeter"`), je Körper ein `object` mit Name (mit Baum: je Komponente ein `object` aus `components`, nur für Komponenten, die einen Körper enthalten), Farben als `basematerials` mit `displaycolor`, gepackt mit dem ZIP-Schreiber der Engine (`file/zip_writer.hpp`). Keine neue Abhängigkeit: OCCT 8 hat keinen 3MF-Schreiber, lib3mf wäre eine ganze Bibliothek für drei XML-Dateien.
- **STEP/IGES** (`export_cad.cpp`): ein XCAF-Dokument je Datei (Länge in mm), je Körper eine Form mit `TDataStd_Name` und Flächenfarbe (`XCAFDoc_ColorSurf`, sRGB), in STEP die Körper einer Komponente unter einer Baugruppe ihres Namens, verschachtelt, wenn der Befehl den Baum nennt (`addNested`). STEP: `STEPCAFControl_Writer` mit `DESTEP_Parameters` (AP242 DIS, mm), Kopf nachträglich gesetzt (Name, leerer Autor und leere Organisation, `HalfCube` als System). IGES: `IGESCAFControl_Writer` (5.3, mm); die globale Sektion wird **vor** der Übertragung vollständig gesetzt (`igesHeader`): OCCT füllt sie aus einer Vorlage, und in einem Prozess bekam nur der erste Schreiber eine vollständige, jeder weitere eine leere mit Einheitenkennung 0, also Einheitswert 0 und `INF` als Koordinaten. Netzkörper werden ausgelassen (`skipped`).
- **Datenschutz der Köpfe:** OCCTs IGES-Vorlage trägt den Anmeldenamen des Betriebssystems als Autor ein, der STEP-Kopf „Author“/„Open CASCADE“, der AP203-Kontext Benutzername und IP. AP242 nutzt den AP203-Kontext nicht; Autor, Firma und Dateiname werden überschrieben. Die Tests prüfen, dass weder `USERNAME` noch `USER` in einer Datei steht.
- **DXF** (`export_dxf.cpp`): eigener Schreiber, R12 (`AC1009`) als Text mit CRLF. Der Kopf hat nur `$ACADVER`, `$EXTMIN` und `$EXTMAX`: R12 kennt keine Einheitenvariable (`$INSUNITS` kam erst mit R2000), die Datei ist in mm und das Handbuch sagt es dem Nutzer. Linien, Kreise, Bögen und freie Punkte exakt (`LINE`, `CIRCLE`, `ARC`, `POINT`); Ellipse, Ellipsenbogen, Spline, Kegelschnitt und Textumrisse als `POLYLINE` mit höchstens 0,01 mm Abweichung (`GCPnts_QuasiUniformDeflection` auf der Kante aus `sketchCurveEdge`, Bézier-Stücke des Texts über eine Schranke der zweiten Ableitung). Hilfsgeometrie auf dem Layer `CONSTRUCTION` (Farbe 8), projizierte Geometrie nicht. Warum kein OCCT: OCCT 8 hat keinen DXF-Schreiber; R12 ist der Stand, den Laser- und Fräsprogramme sicher lesen. Exakte Splines (`SPLINE` ab R2000) wären die nächste Stufe.

Tests: `engine/tests/unit/export/export_test.cpp` (zurückgelesen mit Lesern, die nichts mit dem Schreiber teilen: STEP mit `STEPCAFControl_Reader` (Volumen, Namen, Farben, Baugruppe, AP242, kein Anmeldename), IGES mit `IGESCAFControl_Reader` (vernähte Volumen, Farben, drei Dateien hintereinander mit vollständiger globaler Sektion), STL mit `RWStl` und dem Netzleser der Engine (Dreieckszahl, Hüllbox, geschlossen, grob < normal < fein), 3MF mit dem ZIP-Leser der Engine (Objekte, Namen, Farben, Einheit, geschlossen), OBJ mit `RWObj`, DXF als Gruppen-Code-Folge (Anzahl je Art, Layer, Bogen, Abweichung der Ellipse), Fehler, Grenze, unveränderte Anzeigetriangulierung, Schreiber auf reinen Daten).

## 48.3 App und Hauptprozess

- `app/src/files/export-types.ts`: `EXPORT_FORMATS` in der Reihenfolge des Dialogs (3MF, STL, OBJ, STEP, IGES, DXF, Stückliste), `MESH_QUALITIES`, `HC-EXPORT-007`.
- `app/src/export/engine-export.ts`: welche Körper ohne Angabe (`defaultExportBodies`: die eingeblendeten, alle, wenn alle ausgeblendet sind), die Anfrage mit Namen, Farbe (`bodyLookOf`: Darstellung des Körpers oder seines Materials) und Komponente, die Skizzen im Angebot (`exportableSketches`: Zustand `ok` oder `warning`), `buildEngineExport` mit der Prüfung der Antwort (Bytes im Payload, `meshKey` gleich dem gezeigten, sonst `model_changed`) und den Ursachen von `HC-EXPORT-007` (`no_engine`, `only_meshes`, `model_changed`, `sketch_failed`, `other`).
- `app/src/commands/builtin-export.ts`: `export.run` mit `quality` (nur Netzformate) und `sketch` (nur und Pflicht für DXF); die Engine wird über `AnalysisService.request` gefragt (Zeitgrenze der Analysen). Der Dateiname einer DXF-Datei trägt den Namen der Skizze.
- `app/src/screens/main/export-model.ts`, `ExportDialog.tsx`: Startauswahl (Geometrie: eingeblendete Körper; Stückliste: alle), Netzqualität als `Segmented`, bei DXF die Skizzenliste in derselben Zeilenart wie die Formate (`ChoiceRow`), eine Zeile zu Einheit und Inhalt bei STEP, IGES und DXF, „N Netzkörper ausgelassen“ nach dem Speichern.
- `desktop/src/files/export-ipc.ts`: `checkContent` je Format, Grenze `min(maxBytes, EXPORT_FORMATS[format].maxBytes)`.

Tests: `tests/unit/export/engine-export.test.ts`, `tests/unit/commands/export-commands.test.ts`, `tests/unit/screens/export-model.test.ts`, `tests/unit/files/export-ipc.test.ts`, `tests/unit/errors/error-catalogue.test.ts`, `tests/e2e/specs/export-geometry.spec.ts` (jedes Format aus dem echten Programm, Inhalt der Dateien geprüft).

# 49 3D-Kurven

Eine 3D-Kurve ist ein eigener Schritt der Zeitleiste: eine feste Kurve im Raum, die an ihren Quellen hängt und bei jedem Neuaufbau neu entsteht. Sie hat keinen Körper und keine eigenen Abhängigkeiten. Spätere Schritte nehmen sie ganz als Pfad (Entlang Pfad, Leitung) oder als Leitkurve (Erhebung); Teil eines Profils ist sie nie.

## 49.1 Dokument und Protokoll

Additiv in Protokoll 10, ohne neue Protokollversion; die neue Art gehört zu `documentFormat` 3 (3.14), alte Dateien brauchen keine Umwandlung. Alles steht in `protocol/parts/construction/curve3d.json`:

| Typ | Inhalt |
|---|---|
| `Curve3dFeature` | `type: "curve3d"`, `name`, `component`, `visible`, `definition` |
| `Curve3dDefinition` | Vereinigung über `kind`: `intersection` (`first`, `second`: `Curve3dSurfaceRef`), `projection` (`curves`: Skizzenkurven, `faces`: Körperflächen, `direction`: `sketch` oder `normal`), `edges` (`edges`: Kanten und Skizzenkurven in der gewählten Reihenfolge), `points` (`points`, mindestens 2; `closed` optional, dann mindestens 3) |
| `Curve3dSurfaceRef` | Ursprungsebene, Konstruktionsebene, Ebene eines Koordinatensystems, Körperfläche oder ganzer Körper |
| `Curve3dGeomRef` | `{ kind: "curve3d", step }`: die ganze Kurve als Pfad, Leitkurve oder Mittellinie, neue Variante von `GeomRef` |
| `StepStatus.curve` (`Curve3dShape`) | Stücke (`Curve3dPiece`: `name`, `points` als Polylinie in Modellkoordinaten, höchstens 2000 Punkte, 0,01 mm und 3 Grad genau), `chains`, `closed`, `length` |

Fehler und Gründe: `curve3d_empty` mit den Gründen `surfaces_miss` (Schnitt ohne Treffer) und `projection_misses` (die Kurven verfehlen jede Fläche); `reference_unsuitable` mit `curve3d_points_coincide` (zwei Punkte an einer Stelle, Werte `first`, `second`), `curve3d_pieces` (wo eine einzelne Kurve verlangt ist, hat sie mehrere Stücke) und `curve3d_separate` (in einer Kette eine Kurve aus getrennten Teilen). Zwei Ebenen als Schnitt lehnt die Engine mit `bad_document` ab, die App schon im Befehl (`definitionFrom`, Pfad `second`). Eine Quelle, die fehlt, läuft über die gewohnten defekten Bezüge (9.9 im Benutzerhandbuch); ein gescheiterter Kurvenschritt lässt spätere Schritte mit `upstream_failed` scheitern.

## 49.2 Engine

| Datei | Inhalt |
|---|---|
| `engine/src/features/curve3d.cpp` | Registrierung der Art und der Ablauf je Art |
| `engine/src/features/curve3d_ops.cpp`, `.hpp` | Schnitt (`BRepAlgoAPI_Section`), Projektion (`BRepProj_Projection` entlang der Skizzennormalen in beide Richtungen, `BRepOffsetAPI_NormalProjection` lotrecht zu den Flächen), Kette, Spline durch Punkte (`GeomAPI_Interpolate`, geschlossen periodisch), Ordnen der Stücke zu Ketten, Namen |
| `engine/src/features/curve3d_data.hpp` | die Kurve eines Schritts, wie sie spätere Schritte lesen |
| `engine/src/features/geom_ref.cpp`, `.hpp` | `Curve3dGeomRef` als Kurve und als Kette |

Namen der Stücke: Schnitt `<step>:x:<flächeA>+<flächeB>` (eine Ebene heißt `plane`), Projektion `<step>:p:<skizze>/<kurve>`, Kette `<step>:e:<glied>`, Punkte `<step>:s`; mehrere Stücke eines Namens bekommen `#1`, `#2` … nach der Lage ihrer Mitte (x, dann y, dann z). Eine offene Kette läuft von dem Ende, das nach x, y, z zuerst kommt. Wenn der Kern zu einer Schnittkante keine Ursprungsfläche nennt (etwa die Naht eines Zylinders, die in einer Ebene liegt), nimmt `ancestorName` die Fläche, die die Mitte der Kante innerhalb der Toleranz berührt (`BRepExtrema_DistShapeShape`), bei mehreren die mit dem kleinsten Namen. So bleiben die Namen der Flächen, die ein Sweep entlang der Kurve erzeugt, stabil, wenn sich davor etwas ändert.

## 49.3 App

| Datei | Inhalt |
|---|---|
| `app/src/document/kinds/curve3d.ts` | Prüfung und Bezüge der Art im Dokument |
| `app/src/steps/curve3d/` | `commands.ts` (`curve3d.create`, `curve3d.edit`, `definitionFrom`), `command.ts` (Dialogzustand: Art, Felder, Richtung, geschlossen), `fields.ts` (Felder je Art, die Leiste der Art), `pick.ts` (was ein Klick je Feld liefert), `messages.ts` (Meldungen, `HC-CURVE3D-*`), `Dialog.tsx`, `ui.tsx` (Wählen in der Ansicht, Statuszeile), `names.ts` (Schnittkurve 1, Projektion 1 …), `glyph.ts` |
| `app/src/screens/main/toolbar/curve3d.ts` | Gruppe `construct`, `rank` 68, Eintrag des Gruppenmenüs (kein Knopf: die Leiste hat bei 960 px Fensterbreite keinen Platz), wiederholbar |
| `app/src/screens/main/tree-model.ts` | Ordner `folder:curves3d` („3D-Kurven“, `CURVES_FOLDER_ID`) mit Auge; `eyeStepsOfRow` |
| `app/src/steps/common/chain-pick.ts` | `ChainRef` kennt `curve3d`; `ChainWorld.curves` (`curve3dLookup`) schaltet es ein. Entlang Pfad und Leitung nehmen die Kurve als Pfad, die Erhebung als Leitkurve (`loft/loft-pick.ts`) |
| `app/src/viewport/three-curves.ts`, `construction-pick.ts` | Zeichnen und Wählen: Linienart `curve3d`; Startpunkt und Richtungspfeil (`curveMarks`) nur bei gezeigter oder gewählter Kurve |

Die Linienart `curve3d` ist die 26. (Kapitel 40), Stärke 2,6 px; ihre Farbe je Thema ist `accent2` zu 85 % mit `text` gemischt und hat gegen `viewport` und `viewport2` mindestens 3:1 (`tests/unit/viewport/curve3d-view.test.ts`, `tests/e2e/specs/curve3d-contrast.spec.ts`).

Tiefe: Eine 3D-Kurve liegt auf den Flächen, aus denen sie entsteht, oft in der Ecke, in der eine Fläche aus einer anderen aufsteigt. Die Seiten einer breiten Linie stehen dort bis zu etwa 1 % der Tiefe vor oder hinter der Kurve (siehe `AXIS_DEPTH_SLOT`), und die aufsteigende Fläche verdeckte sonst die halbe Linie. Linie, Saum und Marken liegen darum im Tiefenfach `CURVE_DEPTH_SLOT` (−2600, `viewport/depth.ts`): um denselben Anteil zum Auge gezogen, um den die Achsen nach hinten geschoben sind. Der Preis: Eine Fläche, die weniger als 1 % der Tiefe vor der Kurve liegt, verdeckt sie nicht. Ein negatives Fach zieht; alle anderen Fächer sind 0 oder größer.

## 49.4 Tests

- Engine: `engine/tests/unit/features/curve3d_test.cpp` (jede Art, Namen, Ketten, Sweep, Leitung und Erhebung entlang einer Kurve, Fehlerfälle), `registry_test.cpp`.
- App: `tests/unit/steps/curve3d.test.ts`, `tests/unit/viewport/curve3d-view.test.ts`, `tests/unit/model/curve3d-reasons.test.ts`.
- Gegen die echte Engine: `tests/e2e/specs/curve3d.spec.ts` (Schnitt, Projektion, Kanten und Punkte, Leitung entlang einer Kurve) und `tests/e2e/specs/curve3d-contrast.spec.ts` (7 Themen, hell und dunkel).

# 50 Import: STEP, IGES, 3MF, STL, OBJ und Härtung der Leser

Eine STEP-, IGES-, 3MF-, STL- oder OBJ-Datei kommt über **Datei › Importieren…** in das Dokument: Das Fenster liest die Datei, zeigt, was darin steht, und übernimmt sie erst mit „Importieren“ (siehe 50.7). **Datei › Öffnen…** reicht eine Datei, die kein Projekt ist, an dasselbe Fenster weiter. Das Protokoll ist rein additiv gewachsen (Protokoll 10, Dokumentformat bleibt 3); für das Fenster waren keine Protokolländerung und keine Engine-Änderung nötig.

## 50.1 Wege und Dateien

- **Desktop:** `desktop/src/files/file-service.ts` erkennt eine Importdatei an der Endung des gewählten Pfads (`IMPORT_FILE_EXTENSIONS` in `app/src/files/types.ts`), liest sie ohne Token und ohne Sperre bis `maxImportBytes` und gibt `{kind: "imported", displayName, bytes}` zurück (`IMPORT_FILE_EXTENSIONS` enthält auch `stl` und `obj`). Das Öffnen-Fenster hat dafür einen zweiten Filter. Mit `importOnly: true` in der Anfrage (`FileOpenRequest`, `parseOpenRequest`, nie zusammen mit einem Token) zeigt das Fenster nur diesen Filter, und das Gewählte wird immer als Importdatei gelesen, egal welche Endung es hat; so wählt **Importieren…** (`FileFlow.pickImport`).
- **App:** `app/src/files/import.ts` erkennt das Format am **Inhalt** (`detectImportKind`, gleiche Regeln wie `format_detect.cpp`, auch für STL und OBJ; die Endung zählt nicht und führt nur zu einem Hinweis, `extensionMismatch`) und baut die Dokumente (`cadImportDocument`, `threeMfDocument`, `meshFileDocument`). Das Lesen und die Regeln des Fensters stehen in `app/src/files/import-model.ts` (50.7), das Fenster in `app/src/screens/main/ImportDialog.tsx`. `FileFlow.importFile` (aus „Öffnen“) reicht die Datei an das Fenster weiter (`importDialog`, Ziel „neues Dokument“), `FileFlow.importAsNew` ersetzt das Dokument. Fehler kommen als `HC-FILE-009` (kein Importformat) und `HC-FILE-017` (Engine lehnt ab, mit Grund oder Grenze), `HC-FILE-018` ist die Grenze aller Netzdateien zusammen.
- **Engine:** `engine/src/exchange/` – `format_detect.cpp` (Erkennung an Bytes), `cad_reader.cpp` (STEP und IGES über XCAF), `iges_check.cpp` (Spaltenprüfung vor dem IGES-Leser), `iges_source.cpp` (der IGES-Leser liest nur aus einer benannten Datei: die Bytes kommen über eine Named Pipe), `shape_file.cpp` (Formdatei und `ShapeStore`), `fault_guard.cpp`. Befehle: `cad.read` (Datei → Formdatei und Körperliste) und `shape.load` (Formdatei in die Engine, mit Prüfsumme).
- **Schrittart** `cadImport` (`protocol/parts/solid/cad-import.json`, Engine `features/cad_import.cpp`, App `document/kinds/cadImport.ts`, `steps/cadImport/index.ts`).

## 50.2 Der Basisschritt `cadImport`

Er hält `checksum` (SHA-256 der Formdatei), `source` (`step` oder `iges`) und die Liste der Körper. Die Formdatei steht im Projekt als `shapes/<Prüfsumme>.brep` (`file/project_file.cpp`, `namedFiles`), Aufbau: `HCSHAPE1`, u32 Layout 1, u32 Körperzahl, dann ein BinTools-Compound. Fehlt sie, meldet der Schritt `shape_missing`, und die App schickt sie mit `shape.load` nach. Flächen, Kanten und Ecken heißen `<Schritt>:face:<n>` usw. in der Reihenfolge von `TopExp::MapShapes`; die Flächenfarben der Datei werden zu `faceAppearances`.

Der Schritt hat **keinen Verlauf**: keine Erkennung von Formelementen, kein Nachbauen von Schritten, kein stilles Heilen. Lose Flächen (typisch IGES) werden mit `BRepBuilderAPI_Sewing` verbunden; ein geschlossener Verband wird ein Volumenkörper und trägt `sewn`, das im Bericht steht. Ein Körper, den `BRepCheck` bemängelt, bleibt unverändert und bekommt die Warnung `import_invalid`.

**Schalter für spätere Schritte.** Ob spätere Schritte an importierten Körpern arbeiten dürfen, steht an einer einzigen Stelle: `engine/src/features/imported_bodies.hpp`, `kLaterStepsWorkOnImportedBodies`. Steht er auf `false`, liefert `Rebuild::body()` (`model/model.cpp`) solche Körper nicht mehr, und `missingBodyProblem` (`features/feature.cpp`) meldet `reference_unsuitable` mit eigener Meldung. Die App hat dafür noch kein Gegenstück.

**Baugruppen** werden Komponenten (50.8). Einheiten rechnet der Leser in Millimeter um (`XCAFDoc_DocumentTool::SetLengthUnit`).

**3MF** geht über den Netzweg: `mesh/threemf_reader.cpp` auf dem eigenen `zip_reader`, `mesh.load` liefert `parts` (je Bauteileintrag eins) und, wenn ein Eintrag aus mehreren Objekten zusammengesetzt ist, `pieces` mit den `components`, in denen sie liegen; die Nummern der Stücke folgen auf die der Teile, Schritte älterer Dokumente behalten also ihre Bedeutung. Die App legt je Stück einen `meshImport`-Schritt mit `part` an, ohne Stücke je Teil (in einer Gruppe, wenn es mehrere sind). Netze bleiben reine Netze.

## 50.3 Grenzen

| Konstante | Wert | Wirkung |
|---|---|---|
| `maxCadFileBytes` | 256 MiB | Größte STEP- oder IGES-Datei, geprüft vor dem Lesen |
| `maxShapeBytes` | 256 MiB | Größte Formdatei |
| `maxImportBodies` | 2000 | Körper je Import, Teile je 3MF-Datei |
| `maxImportFaces` | 500 000 | Flächen aller Körper zusammen |
| `maxImportAssemblyDepth` | 32 | Verschachtelung von Baugruppen und 3MF-Komponenten |
| `maxImportComponents` | 10 000 | Plätze von Baugruppen und Teilen zusammen, jedes Vorkommen gezählt |
| `maxXmlDepth` | 64 | Verschachtelung im XML einer 3MF-Datei |

Der 3MF-Leser lehnt DOCTYPE, unbekannte Entitäten (auch im Text), Selbstbezüge und nicht unterstützte Pflicht-Erweiterungen ab. Der Pfadcheck des Zip-Lesers (absolute Pfade, `..`, Laufwerksbuchstaben) gilt auch für 3MF.

## 50.4 Speicherfehler im Kernel-Leser

Die Leser des Kernels (STEP, IGES, BinTools) stürzen auf manchen veränderten Dateien mit einer Zugriffsverletzung ab. Unter Windows fängt `exchange::runGuarded` (SEH) Zugriffsverletzungen, Bereichsfehler, Division durch null, Fehlausrichtung, ungültige Befehle und Stapelüberlauf und macht daraus `cad_unreadable` mit dem Detail „memory fault …“. Danach ist der Speicher nicht mehr vertrauenswürdig: Die Engine schickt die Antwort und beendet sich (`Engine::runNext` prüft `exchange::kernelFaulted()`), die Sitzung der App startet sie neu.

Ein IGES-Leser, der falsche Spalten bekommt, beschädigt den Heap, ohne dass sofort ein Fehler auftritt. Darum prüft `iges_check.cpp` vorher die feste Satzstruktur (80 Zeichen, Abschnittsbuchstabe, laufende Nummer, Zahlenfelder im Verzeichnisteil, Rückverweise der Parameterzeilen). Eine Datei, die nicht passt, ist `cad_unreadable` (`syntax`) mit Satz und Spalte; repariert wird nichts.

## 50.5 Fuzzing

`engine/tests/fuzz/fuzz_main.cpp` (Ziel `halfcube-engine-fuzz-tests`, CTest `engine-reader-fuzz` mit 150 Eingaben je Art). Deterministisch (Seed 20261214): Bits kippen, Randwerte, Abschneiden, Löschen, Wiederholen, riesige Zahlen im Text und als 4-Byte-Wert. Arten: `step`, `iges`, `iges-inplace` (nur Änderungen, die Länge und Zeilen erhalten, damit der Parser hinter der Spaltenprüfung erreicht wird), `3mf`, `stl-binary`, `stl-text`, `obj`, `project`, `shape`, `steps`, `detect`, dazu `places` und `places-inplace`: Messen, Überlappungen, Schnitte und Export mit Körpern an mehreren Stellen (`at`, 52.6), als JSON-Zeilen an eine ganze Engine geschickt; eine Antwort `internal` lässt den Lauf scheitern. Jede Eingabe hat 10 s mit Abbruch, ein Wächter beendet nach 30 s und gibt den Aufrufstapel des hängenden Threads aus (Windows). Die Datumsangaben der STEP- und IGES-Dateien, von denen der Lauf ausgeht, sind ersetzt, damit ein Seed an jedem Tag dieselben Eingaben ergibt.

Jede Art läuft in einem Kindprozess. Nach einem gefangenen Speicherfehler endet das Kind wie die Engine, und der Elternprozess macht mit der nächsten Eingabe in einem neuen Kind weiter. Ein Kind, das ohne Bericht endet (Absturz oder Hänger), lässt den Lauf scheitern. Aufruf: `halfcube-engine-fuzz-tests [Eingaben je Art] [Seed] [Art]`; `HC_FUZZ_TRACE=1` nennt jede Eingabe, `HC_FUZZ_DUMP=<Ordner>` schreibt die aktuelle Eingabe nach `<Art>-current.bin` und behält die, an der ein Kind endete, als `<Art>-<Seed>-<Nummer>.bin`.

**Zwei Hänger des STEP-Lesers, beide im Kernel und für einen Abbruch nicht erreichbar:**

- *Eine Entitätsnummer, die es zweimal gibt* (`#337=` in zwei Zeilen). Nur dann sucht der Leser (`StepData_StepReaderData::SetEntityNumbers`) ein zweites Mal, in Feldern, deren Ende er nie füllt. Was dabei geschieht, hängt davon ab, was vorher im Speicher stand: meist nichts, manchmal eine endlose Schleife oder ein Lesen außerhalb. Dieselbe Datei in einer frischen Engine zeigt nichts. `exchange/step_check.cpp` sucht solche Nummern vorher und lehnt die Datei ab (`cad_unreadable`, `syntax`, mit der Nummer); die Norm erlaubt jede Nummer einmal. Testdatei: `tests/fixtures/engine/step-number-twice.stp`.
- *Eine Kante mit kaputter Kurve in der Ebene ihrer Fläche.* `ShapeAnalysis_Curve::Project` zerlegt sie in Punkte ohne Ende. Keine Prüfung sieht das vorher. Die Zeitgrenze von `cad.read` (`CAD_READ_TIMEOUT_MS`) oder der Abbruch des Nutzers beendet die Engine, die neu startet: `EngineCrashedError` mit dem Namen des Befehls. Testdatei: `step-endless-edge.stp`, Test `tests/unit/engine/cad-read-endless.test.ts`. Ein langer Lauf kann diesen Hänger weiterhin melden.

## 50.6 Tests und offene Punkte

- Engine: `engine/tests/unit/exchange/cad_import_test.cpp` (Erkennung, Rundreise STEP und IGES über den eigenen Export, Baugruppen, Einheiten, Spaltenprüfung, Formdatei, `cad.read`/`shape.load`/`model.sync`, Grenzen, Projektdatei), `threemf_test.cpp`, `registry_test.cpp`.
- App: `tests/unit/files/import.test.ts` (Erkennung, Dokumente, Weiterreichen aus „Öffnen“, `importAsNew`), `tests/unit/files/import-model.test.ts` (Einheiten, Größe, Ziel, Inhalt, Bericht), `tests/unit/screens/import-dialog.test.ts` (das gezeichnete Fenster), `tests/unit/model/meshes-shapes.test.ts`, `tests/unit/files/file-service.test.ts` und `files-ipc.test.ts` (`importOnly`).
- E2E: `tests/e2e/specs/cad-import.spec.ts` (STEP und 3MF über den Öffnen-Weg, STEP in Zoll, STL ohne Einheit, Endung und unlesbare Datei, Ablegen auf das Fenster), `tests/e2e/specs/mesh-import.spec.ts` (Netzdateien über das Fenster); die Hilfen stehen in `tests/e2e/support/import.ts`.
- **Offen:** `iges_source.cpp` und `fault_guard.cpp` haben unter Linux nur einen einfachen Zweig (FIFO, kein Fangen von Signalen), beide ungetestet. Der STEP-Parser reagiert nicht auf Abbruch. Spätere Operationen auf einer manipulierten Formdatei können die Engine im Sandkasten noch abstürzen lassen (dann greift der Neustart). Der Basisschritt hat noch kein eigenes Symbol und keinen Dialog; ein Wiedereinlesen gibt es nicht. Mehrfach vorkommende Teile einer STEP-Datei werden Vorkommen, wenn die Gliederung bleibt (52.6); bei IGES und 3MF, bei aufgelöster Gliederung und bei zu vielen Stellen oder Ebenen werden sie einzelne Komponenten. „Öffnen“ fragt nach ungespeicherten Änderungen, bevor das Dateifenster kommt, auch wenn danach eine Importdatei gewählt wird; das Fenster fragt dann nicht noch einmal (`confirmed`).

## 50.7 Das Fenster „Importieren“

**Wege hinein.** Der Befehl `import.open` (`commands/builtin-document.ts`, Dienst `FileService.importFile`, Menüeintrag `FILE_MENU.import` über „Exportieren…“, Suche über `MENU_GLYPH`) wählt eine Datei (`FileFlow.pickImport`) und öffnet das Fenster über das Fensterereignis `OPEN_IMPORT_EVENT` (`materials/dialog-events.ts`, `showImportDialog` in `files/host.ts`). Der Host `ImportHost` hängt im Hauptfenster; er lehnt ab, solange ein Dialog, eine Skizze oder eine laufende Änderung das Dokument besetzt (`workspace.claimBlock`). `ImportDrop.tsx` hört auf Ablegen von Dateien auf das Fenster, prüft die Größe gegen die größere der beiden Dateigrenzen (`HC-FILE-002`) und ruft dasselbe. Die Startseite („Öffnen oder importieren“) nutzt den Öffnen-Weg: ein Projekt wird geöffnet, alles andere kommt mit dem Ziel „neues Dokument“ in das Fenster.

**Regeln ohne Oberfläche** (`files/import-model.ts`, in `tests/unit/files/import-model.test.ts` geprüft): `readImport` liest nach Format (STEP und IGES über `readCad`, 3MF über `readParts`, STL und OBJ über `read`) und gibt eine Vereinigung `ImportRead` zurück. `fileUnitOf` und `unitOfRead` machen aus dem Text des Lesers („INCH“, „MM“) die Einheit mit dem Faktor `MM_PER_FILE_UNIT`; eine Datei, die eine Einheit nennt, ist von der Engine schon in Millimeter umgerechnet, das Fenster zeigt nur Einheit und Faktor („Zoll, mal 25,4“) und die Größe in beiden Einheiten. Für STL und OBJ (keine Einheit in der Datei) schlägt `suggestedMeshUnit` Millimeter vor (Meter nur, wenn das Netz sonst winzig wäre, `guessUnit`), die Wahl `MESH_UNIT_CHOICES` (mm, cm, m, in) geht als `unit` in den Schritt `meshImport`; `sizeText` und `sizeWarning` (über 1000 mm oder unter 2 mm in jeder Richtung) liefern die Größenzeile. `defaultTarget` und `isEmptyUnsaved`: das offene Dokument ist das Ziel, ein leeres, nie gespeichertes Dokument wird ersetzt. `contentOf` listet die Körper, `reportOf` macht aus den Angaben der Engine die Liste „Beim Lesen gefunden“ (`ReportEntry` mit Ton, Textschlüssel und Werten; nur das, was die Engine liefert, ohne Zeilen- oder Stellenangaben), `joinedFaces` sagt, ob Flächen verbunden wurden (dann steht unter der Liste, dass nur das verändert wurde). `buildImport` baut das Dokument aus dem offenen oder aus einem leeren (die Ids kommen aus `max(doc.nextId, store.nextIdValue)`); der Schritt ist **eine** Übernahme (`store.commit`, ein Schritt zurück) oder, bei „neues Dokument“, `FileFlow.importAsNew`.

**Das Fenster** (`ImportView` zeichnet nur aus Eigenschaften, `ImportDialog` hält Zustand und Engine-Aufrufe): zwei Spalten wie das Fenster „Exportieren“ (`size="xl"`, `SectionHead`, `ChoiceRow`), links Datei, Ziel, Einheit und Größe, rechts Inhalt, Aufbau und die Liste. Alle Zeilen haben feste Höhen, damit sich beim Wechsel der Wahl nichts verschiebt. Die Prüfsumme des gelesenen Netzes wird mit `ModelMeshes.hold` gehalten, solange das Fenster offen ist. Der Schalter `MESH_IMPORT_READY` (`steps/meshImport/ready.ts`) steht auf `false`: Das Werkzeug „Netz einfügen“ und seine Gruppe „Einfügen“ sind aus der Werkzeugleiste, der Schritt `meshImport` und sein Bearbeitungsdialog bleiben. Texte: `i18n/{de,en}/import.ts` (`steps.import.*`) und `commands/import.ts`.

**Grenzen dieses Standes.** Nichts wird erkannt, repariert oder in Schritte zurückverwandelt: Der Bericht sagt nur, was die Engine gemeldet hat. Netzdateien bleiben Netzkörper.

## 50.8 Aus Baugruppen werden Komponenten

**Engine.** `cad.read` antwortet mit `components` (Name, Elternteil, `repeated`), und jeder Körper nennt die, in der er liegt (`component`); `exchange/component_tree.hpp` sammelt sie, lässt leere weg und ordnet Eltern vor Kindern. Eine Baugruppe ist eine Komponente; ein Teil in einer Baugruppe ebenso, weil andere Programme jedes Teil als eigene Datei oder Komponente führen. In einer Datei, die HalfCube selbst geschrieben hat (erkannt am Ursprungssystem im Kopf), ist ein Teil mit einem Volumenkörper ein Körper seiner Baugruppe, damit der Baum so zurückkommt, wie er war. `repeated` markiert jedes weitere Vorkommen derselben Baugruppe oder desselben Teils.

**Sicherheit.** Wenige Baugruppen, die je zweimal die nächste enthalten, sind einige Kilobyte Datei und 2^n Plätze, und der Kernel setzt beim Übersetzen jeden einzeln. `exchange/reference_count.cpp` zählt die Plätze darum vor dem Übersetzen allein aus den Verweisen, jedes Ding einmal: Produkte und abgebildete Formen in STEP, Unterfiguren und Gruppen in IGES. Mehr als `maxImportComponents` Plätze, mehr als `maxImportAssemblyDepth` Ebenen oder ein Kreis sind `limit_exceeded` (`importComponents`, `assemblyDepth`). Eine Datei, die einfach viele einzelne Formen enthält, lehnt das nicht ab.

**App.** `files/import-tree.ts` hält die Regeln ohne Oberfläche: `planComponents` macht aus dem Baum der Datei und der Wahl im Fenster (`IMPORT_LAYOUTS`: `keep`, `one`, `flat`) neue Komponenten unter dem Ziel, mit passenden Namen (unter Geschwistern eindeutig, höchstens 64 Zeichen) und zusammengelegt in die unterste mögliche Ebene, wo der Baum tiefer als `MAX_COMPONENT_DEPTH` würde; `placeBodies` legt die Körper hinein. Eine einzige oberste Baugruppe wird in einem neuen Dokument `root` selbst. `files/import.ts` baut damit das Dokument, alles in einem Rückgängig-Schritt.

Tests: `tests/unit/files/import-tree.test.ts`, die Fälle mit Baugruppen in `cad_import_test.cpp`, `threemf_test.cpp` und `export_test.cpp` sowie `tests/e2e/specs/component-exchange.spec.ts`.
## 50.9 Verweise auf andere Dateien

Eine STEP- oder IGES-Datei kann auf Teile in anderen Dateien zeigen. Die Engine liest nur die Bytes, die sie bekommt, und keine Datei daneben. `engine/src/exchange/external_references.*` zählt die Verweise für den Bericht und nimmt sie dem Kernel weg; `cad_reader.cpp` ruft die Funktionen nach dem Parsen auf und vor allem, was übersetzt.

**STEP (`dropStepReferences`).** `STEPCAFControl_Reader::Transfer` öffnet die Dateien, die eine STEP-Datei nennt, von selbst, nach dem Pfad aus der Datei (auch Netzwerkpfade), und hat dafür keinen Schalter. Der Kernel findet sie nur über `STEPConstruct_ExternRefs`, und diese Liste baut er aus zwei Arten von Einträgen auf: `PRODUCT_DEFINITION_WITH_ASSOCIATED_DOCUMENTS` und `APPLIED_DOCUMENT_REFERENCE`. Jede andere Art, eine Datei zu nennen (`DOCUMENT_FILE`, `APPLIED_EXTERNAL_IDENTIFICATION_ASSIGNMENT`, `EXTERNAL_SOURCE`, das Dokument eines anderen Produkts), wird nur von einer dieser beiden aus verfolgt. Darum nimmt die Funktion die Dokumente aus diesen beiden heraus, lässt den Kernel sein Verweisgraph neu berechnen (`ComputeGraph`) und fragt ihn dann selbst. Führt seine Liste noch zu einem Dokument, ist die Datei abgelehnt (`cad_unreadable`, `syntax`), statt übersetzt zu werden. Gezählt wird jede genannte Datei einmal, ein Name ohne Inhalt zählt nicht.

**IGES (`countIgesReferences`).** Der IGES-Leser des Kernels öffnet nichts außer der Datei, die man ihm gibt. Die Verweisarten (`IGESBasic_ExternalRefFile`, `…FileName`, `…LibName`, `…ReferenceFile`) werden nur gezählt.

**Antwort.** `cad.read` nennt die Zahl als `otherFiles` (nur wenn größer als 0, die Namen nicht). Hat die Datei keinen Körper und keine geschlossene Schale und nur Verweise, ist sie `cad_unreadable` mit dem Grund `otherFiles`. Die App macht daraus in `files/problem.ts` bei `HC-FILE-017` das Feld `onlyOtherFiles` und zeigt statt des allgemeinen Textes `textOtherFiles` von `e017`; der Bericht des Fensters hat die Zeile `otherFiles` („Verweise auf andere Dateien: N“).

Tests: `engine/tests/unit/exchange/external_references_test.cpp` (relative und absolute Pfade, `\\Server\Freigabe\Name` verbindet sich nicht, jede Datei einmal, eine Datei nur aus Verweisen, IGES).

## 50.10 Dateien, die der Kernel selbst sucht (`CSF_*`)

OCCT sucht eigene Dateien, die das Programm weder mitliefert noch braucht: Meldungstexte (`XSTEP.us`, `SHAPE.us`, in dem Ordner, den `CSF_XSMessage` und `CSF_SHMessage` nennen, sonst im aktuellen), Ressourcen- und Einheitentabellen (`CSF_<Name>Defaults`, `CSF_<Name>UserDefaults`), und wo `CSF_DEBUG_BOP` gesetzt ist, schreibt er die Formen einer fehlgeschlagenen Boolean-Operation in diesen Ordner. Die Variablen gehören jedem anderen OCCT-Programm auf dem Rechner und können überallhin zeigen, auch in ein Netz.

`hc::kernel::keepKernelFromFiles` (`engine/src/kernel/kernel_files.*`) entfernt sie beim Start aus der Umgebung des Prozesses: jede Variable, die mit `CSF_` beginnt, und `CASROOT` (Windows unterscheidet die Schreibweise nicht), im C-Laufzeitspeicher und in der Prozessumgebung. Danach trägt die Funktion die Meldungen ein, die der Kernel sonst beim Fehlen der Datei laden will (`XSTEP_1`, `ShapeFix.FixSmallSolid.MSG0`); es sind nur seine eigenen Protokollzeilen, die das Programm nirgends zeigt. Aufgerufen wird sie einmal in `main_native.cpp`, vor der ersten Benutzung des Kernels und vor weiteren Threads. Alle anderen Variablen bleiben, auch mit ähnlichem Namen.

Test: der letzte Fall in `engine/tests/unit/exchange/external_references_test.cpp` (die Variablen sind weg, andere bleiben, keine Meldungsdatei fehlt).

## 50.11 Ein Projekt als Komponente einfügen

**Datei › Importieren…** und das Ablegen nehmen auch eine `.hcube`-Datei. Das Öffnen-Fenster nennt sie nur mit `importOnly` im Filter; `IMPORT_FILE_EXTENSIONS` enthält sie nicht, sonst würde **Öffnen** ein Projekt als Importdatei lesen. `ImportDialog.tsx` liest sie mit `FileFlow.readProject` (derselbe Weg und dieselben Fehler wie beim Öffnen, ältere Formate werden angehoben) und zeigt die Teile aus `ImportProject.tsx`. Das Dokumentformat ändert sich nicht.

**Drei Schichten:**

- `document/renumber.ts`: `renumberDocument` ist eine reine Funktion. Sie geht das Dokument nach dem **Schema** durch, nicht nach dem Text: Jedes Textfeld hat eine Rolle (`fieldRole`: Id, Komponente, Material oder Darstellung, Name mit Ids darin, Formel, Text). Ein Feld ohne Rolle wirft einen Fehler, und ein Test geht über alle Textfelder des Schemas. **Eine neue Schrittart mit einem neuen Id-Feld lässt diesen Test fehlschlagen, bis das Feld in `ROLES` steht.** Vorkommen der Datei (52.5) kommen mit: Was in ihrer obersten Komponente lag, liegt danach in der neuen.
- `files/insert-project.ts`: `planInsertProject` baut das neue Dokument oder nennt den Grund, warum es nicht geht (`InsertRefusal`). Auch das ist eine reine Funktion. Ihre zwei Hälften benutzt auch das Teil aus einer Datei (52.17): `embedProject` legt den Inhalt dazu, `settledPlan` tut alles, was der Speicher bei der Übernahme täte, und prüft das Ergebnis.
- `files/insert-project-run.ts`: `insertProject` lässt die Engine das Ergebnis einmal als Vorschau bauen und übernimmt es nur, wenn sie das Dokument annimmt. Es ist **eine** Übernahme, also ein Schritt zurück.

**Marke statt höherer Zahl.** Jede Id bekommt zwischen Buchstabe und Zahl dieselbe Marke (`markOf`: eine Zahl aus `nextId` in den Buchstaben a bis y, mit `z` am Ende). Die Engine ordnet Namen als Text und nach Buchstabe und Zahl, und von der Ordnung hängen Kantennamen und Kantenrichtungen ab. Eine Marke an derselben Stelle lässt beide Ordnungen, wie sie sind, darum entstehen dieselbe Geometrie und dieselben Namen. Eine höhere Zahl täte das nicht: `f9` und `f10` tauschen als `f109` und `f110` den Platz. Maße behalten ihre Form `d<Zahl>`, weil Formeln sie so nennen, und bekommen neue Zahlen.

**Zusagen, auf die sich anderer Code verlassen darf:** Alles Eingefügte liegt unter genau **einer** neuen Komponente. Es ist geschlossen: Kein Schritt darin verweist nach außen und nichts außen verweist hinein. Beides prüfen Tests.

**Regeln.** Schritte kommen dorthin, wo ein neuer Schritt hinkäme (`insertionIndex`); steht die Zurückroll-Marke in einer Gruppe, treten sie ihr bei. Was in der Datei hinter ihrer Marke steht, kommt unterdrückt. Vergebene Parameternamen bekommen `_2`, `_3`; Formeln folgen über `renameInText`. Bei verschiedenen Längeneinheiten macht `withUnitsWritten` die Formeln unabhängig von der Dokumenteinheit: Bloße Zahlen bekommen die Einheit, und eine gerundete Länge wird zu einer gerundeten Zahl (`round(a)` zu `round(a / 1 mm) * 1 mm`), weil `round`, `floor` und `ceil` Längen in der Dokumenteinheit runden. Winkel runden immer in Grad und bleiben. Wird eine Formel dadurch länger als erlaubt, wird die Datei mit dem Namen der Formel abgelehnt. Nur benutzte Materialien und Darstellungen kommen mit, gleiche werden geteilt. Netz- und Formdateien sind nach Prüfsumme benannt und brauchen keine neuen Namen. Teile aus Dateien, die in der Datei stecken, bleiben Teile ihrer Dateien (52.17); ihr `folder` fällt weg, und ihre Materialien werden nie geteilt. Nicht übernommen werden Einstellungen, Ansichten und Analysen; Auswahlsätze nur, solange das Dokument höchstens 100 hat. Vor jeder Änderung geprüft: Tiefe, Zahl der Materialien und Darstellungen, Größe des Verlaufs, Einträge der Projektdatei, Größe der Netzdateien, die Dokumentprüfung und alle Formeln.

**Ältere Programmversionen** mit demselben Dateiformat öffnen und rechnen ein solches Dokument richtig. Dort lassen sich nur einzelne Kurven eingefügter Skizzen nicht in der Ansicht anklicken, weil die Zahl hinter der Marke nicht gelesen wird.

Tests: `tests/unit/document/renumber.test.ts`, `tests/unit/files/insert-project.test.ts`, `tests/unit/engine/insert-project-engine.test.ts` (die veröffentlichten Teile, jede Schrittart und ältere Formate in ein leeres Dokument, zweimal und in sich selbst, gegen die echte Engine), `tests/e2e/specs/insert-project.spec.ts`.


# 51 3D drucken: 3MF an den Slicer

„3D drucken“ schreibt die gewählten Körper als 3MF (die Datei des Exports, Kapitel 48, ohne den Baum der Komponenten: `nested: false`, damit jeder Körper im Slicer ein eigenes Objekt ist) in einen eigenen Zwischenspeicher und startet den gewählten Slicer mit ihr. Die Druckvorbereitung (Ausrichten, Stützen, Slicen) bleibt im Slicer. Das Dokument ändert sich nicht, keiner der Befehle macht einen Undo-Schritt.

## 51.1 Weg und Grenzen der Verantwortung

1. Die Seite fragt den Hauptprozess nach dem Stand (`print.state`): gefundene Slicer, gewählter, Zwischenspeicher. Beim ersten Mal sucht der Hauptprozess dabei einmal nach Slicern.
2. Ist keiner gewählt, fragt die Seite (Dialog „Welcher Slicer?“ oder „Kein Slicer gefunden“), bevor etwas gebaut wird.
3. `print.run` baut die Datei mit `buildEngineExport({ format: "3mf" })` (dieselbe Prüfung von `meshKey` wie beim Export) und gibt die Bytes mit dem Dokumentnamen an `print.send`.
4. Der Hauptprozess macht daraus den Dateinamen, schreibt atomar (`writeFileAtomically`) in `userData/print-cache` und startet das Programm mit dem Pfad als einzigem Argument.

Die Seite nennt **nie** ein Programm oder einen Pfad: Ein Slicer ist eine Id (`bambu`, `orca`, `prusa`, `custom`). Einen Pfad hat nur, was der Hauptprozess selbst gefunden hat oder was der Nutzer im nativen Dateidialog des Hauptprozesses gewählt hat. Gemerkt wird das in `userData/print-slicer.json` (`print-store.ts`, Version 1, streng geprüft), nicht in den Einstellungen, die die Seite schreiben kann. Die Seite speichert nur die Netzqualität (`settings.printQuality`, Standard `normal`).

## 51.2 Erkennung der Slicer (`desktop/src/print/slicer-detect.ts`)

- **Einmal suchen, dann merken.** Erneut gesucht wird nur, solange die letzte Suche nichts fand und kein eigenes Programm gewählt ist, oder auf „Erneut suchen“ (`print.rescan`).
- **Windows:** die Uninstall-Einträge (`HKLM`, `HKLM\…\WOW6432Node`, `HKCU`) über `%SystemRoot%\System32\reg.exe query <Wurzel> /s` (`execFile`, ohne Shell, Argumente als Array, Zeitgrenze 15 s). Passt `DisplayName` (`^bambu\s*studio`, `^orca\s*slicer`, `^prusa\s*slicer`), werden `InstallLocation` und die Ordner von `DisplayIcon` und `UninstallString` nach der Programmdatei abgesucht. Danach die Standardordner (`ProgramW6432`, `ProgramFiles`, `ProgramFiles(x86)`, `%LOCALAPPDATA%\Programs`) mit den üblichen Unterordnern. Gefunden ist ein Slicer nur, wenn die Programmdatei existiert.
- **Programmdateien:** `bambu-studio.exe`, `orca-slicer.exe`, `prusa-slicer.exe` (die `OUTPUT_NAME` der Slicer-Quellen; OrcaSlicers CPack-Einstellungen nennen auch den Ordner `OrcaSlicer` und den Uninstall-Schlüssel). Die Installer von Bambu Studio und PrusaSlicer liegen nicht in deren Quellen; ihre Ordner kommen deshalb aus dem Uninstall-Eintrag, die Standardordner sind nur Rückfall.
- **Linux und macOS:** keine Suche (`detection: false` im Stand, die Seite sagt es). TODO beim Ausbau dieser Plattformen: AppImage, Flatpak und `/usr/bin` unter Linux, `.app`-Pakete unter macOS (dort Start über `open -a`, nicht als Datei). „Anderes Programm wählen…“ geht überall.
- `reg.exe` schreibt in der OEM-Codepage: Pfade mit Zeichen außerhalb davon kommen verfälscht an, die Prüfung `isFile` schlägt dann fehl, und der Slicer wird über die Standardordner gesucht.

## 51.3 Start des Programms (`desktop/src/print/launcher.ts`)

`spawn(program, [file], { shell: false, detached: true, stdio: "ignore", cwd: dirname(program), windowsHide: false })`, nach dem Ereignis `spawn` `unref()`; die Antwort kommt, sobald der Prozess existiert oder das System ablehnt (`error`, auch ein synchroner Wurf). Die Umgebung verliert `ELECTRON_*` und `NODE_OPTIONS` (`ELECTRON_RUN_AS_NODE` ließe ein anderes Electron-Programm als Node laufen). Nichts holt das Fenster des Slicers nach vorn, nichts wartet auf sein Ende. Ein eigenes Programm muss unter Windows ein absoluter Pfad auf eine `.exe` sein (`isProgramPath`): `.bat`/`.cmd` bräuchten eine Shell. Der Dokumentname geht nie als Argument durch, nur der daraus gemachte Dateiname im eigenen Ordner.

## 51.4 Zwischenspeicher (`desktop/src/print/print-cache.ts`)

- **Dateiname** (`printFileName`): Dokumentname ohne `.hcube`, Steuer- und Richtungszeichen und die unter Windows verbotenen Zeichen werden `_`, Leerraum zusammengefasst, höchstens 100 Zeichen, kein Punkt, Strich oder Leerzeichen am Anfang (ein Programm könnte `-x.3mf` als Option lesen), kein Punkt oder Leerzeichen am Ende, Gerätenamen (`CON`, `LPT1` …) mit `_`, Rückfall `HalfCube`. `isPrintFileName` prüft einen Namen, den die Seite zum Zeigen schickt.
- **Aufräumen** beim Start (`removeOldFiles`, älter als 30 Tage) und „Leeren“ (`removeAllFiles`): nur gewöhnliche Dateien direkt im Ordner, per `lstat` (nie einem Link oder einer Junction folgen), nichts, wenn der Ordner selbst kein echter Ordner ist.

## 51.6 Gemerkte Schritte: Ablage (`desktop/src/steps/steps-store.ts`, `steps-main.ts`)

Leitet sich vom Zwischenspeicher oben ab (`removeAllFiles` wird geteilt). Die Seite nennt der Ablage nie eine Datei.

- **Ort:** Ordner `saved-steps` unter dem Ordner für Sitzungsdaten von Electron (`SAVED_STEPS_FOLDER`; installiert `%LOCALAPPDATA%\HalfCube\session\saved-steps`, siehe `sessionDataDir` in `engine-path.ts`). Eine Datei je Dokument und Darstellungsgenauigkeit, Endung `.steps`.
- **Name:** HMAC-SHA-256 über Genauigkeit und Dokument-Id mit dem Schlüssel des Ordners, 40 Hexzeichen. Kein Name eines Dokuments oder Ordners ist sichtbar.
- **Schutz:** Jede Datei ist mit AES-256-GCM verschlüsselt und versiegelt. Der Schlüssel (32 Zufallsbytes, Datei `key`, Rechte 0600) entsteht einmal je Ordner. Mitversiegelt sind Name und eine Kennung der Engine (SHA-256 über das Programm und die Bibliotheken daneben nach Name, Größe und Zeit). Eine abgeschnittene, geänderte, umbenannte, von einem anderen Rechner kopierte oder von einer anderen Engine geschriebene Datei öffnet nicht, wird gelöscht, und das Dokument wird wie immer gerechnet. Ein Programm, das den Schlüssel mitliest, könnte eine eigene Datei schreiben; darum prüft die Engine alles noch einmal (7.3.1) und läuft in der Sandbox (43).
- **Schreiben:** Nie auf etwas, das schon da ist (`open` mit `wx`, Rechte 0600), zuerst `.tmp`, `sync`, dann Umbenennen. Verschlüsselt wird in Stücken zu 8 MiB mit einer Pause dazwischen. Nicht geschrieben wird, wenn die Bytes leer oder größer als `maxSavedStepsBytes` sind, wenn nach dem Schreiben weniger als 2 GiB frei blieben oder wenn der Ordner ein Link ist (`lstat`; auch eine Junction).
- **Lesen:** Die Datei wird beiseite genommen (`.open`), gelesen und geprüft; nimmt die Engine die Bytes, kommt sie zurück (`done(true)`), sonst wird sie gelöscht. So bekommt die Engine eine Datei, an der sie sich verschluckt hat, nie ein zweites Mal.
- **Grenzen:** zusammen höchstens 2 GiB (`STEPS_FOLDER_LIMIT`; was am längsten nicht benutzt wurde, geht zuerst); beim Programmstart (`tidy`) gehen Dateien, die 90 Tage nicht benutzt wurden, und halbfertige (`.tmp`, `.open`) nach einer Stunde.
- **Seite und Host:** Vor dem ersten Neuaufbau eines Dokuments sagt die App `loadSteps` (`bridge.ts`), der Host (`desktop/src/engine-host.ts`) gibt der Engine die Bytes vor allem, was die Seite danach schickt. `saveSteps` sagt die App (`ModelSync.planSaving`), wenn die Berechnungen seit dem letzten Mal zusammen mindestens `SAVE_STEPS_AFTER_MS` = 1500 gekostet haben und `SAVE_STEPS_IDLE_MS` = 3000 nichts von der Engine kam, nur bei einem festgeschriebenen Stand. Ist die Engine zu beschäftigt, fragt der Host nach 3 s noch einmal. Die Seite sieht die Bytes nie.
- **Einstellung:** Zeile „Gemerkte Berechnungen“ auf dem Reiter Grafik (`SavedStepsRow.tsx`; IPC `IPC_STEPS_STATE` und `IPC_STEPS_CLEAR`, nur vom eigenen Fenster). „Leeren“ löscht alles samt Schlüssel (`clear`) und zählt die Löschungen, damit nichts, was davor angefragt war, danach geschrieben wird. Scheitert das, erscheint `HC-STEPS-001` („Die gemerkten Berechnungen konnten nicht ganz gelöscht werden“) mit Systemcode und -text; die Dokumente sind nicht betroffen.
- **Deinstallieren:** Der Ordner wird bei jeder Deinstallation entfernt, unabhängig vom Kästchen aus 36.7, denn alles darin lässt sich neu berechnen. Velopacks Haken in `installer/app/entry.cjs` ruft `remove-saved-steps.cjs` auf; er läuft beim Deinstallieren über das Setup und über „Apps“ in Windows. Das Setup räumt danach mit `SessionCleanup.cs` nach. Beide löschen nur die Dateinamen des Speichers und folgen keiner Verknüpfung; ein Fehler hält die Deinstallation nicht auf. Ein Update löscht nichts. Geprüft in Temp-Ordnern, nicht mit einer echten Deinstallation.

## 51.5 IPC (`desktop/src/print/print-ipc.ts`, `app/src/print/print-types.ts`)

Sieben Kanäle, jeder nur aus dem Hauptframe der eigenen Seite (`isTrustedFrame`), jedes Argument im Hauptprozess erneut geprüft wie in `files-ipc.ts` (`refuseUnknownKeys`, `parseText`):

| Kanal | Argument | Antwort |
|---|---|---|
| `print-state` | keins | `PrintState` (`detection`, `slicers` mit Id, Name, Pfad zur Anzeige, `chosen`, `cacheDir`) |
| `print-choose` | `{ slicer }` (bekannte Id, sonst `TypeError`) | `PrintState` |
| `print-pick` | `{ labels }` oder nichts | `picked`, `cancelled` oder `refused` (keine `.exe`, Datei fehlt) |
| `print-rescan` | keins | `PrintState` |
| `print-send` | `{ bytes, documentName, slicer? }`: `Uint8Array`, nicht leer, höchstens 256 MiB, beginnt mit `PK\x03\x04`; Name höchstens 200 Zeichen | `sent`, `choose`, `none` oder `error` mit `PrintError` |
| `print-reveal` | `{ target: "folder" }` oder `{ target: "file", fileName }` | `ok` oder Meldung; der Name muss `isPrintFileName` bestehen und im Ordner liegen |
| `print-clear` | keins | `cleared` mit Anzahl oder `error` |

Ein zweites `print-send` desselben Fensters während des ersten wird abgelehnt.

## 51.6 Fehlercodes

| Code | Fall |
|---|---|
| `HC-PRINT-001` bis `-005` | Schreiben in den Zwischenspeicher: kein Platz, keine Rechte, Pfad ungültig, Datei in Benutzung, anderer Grund (abgebildet von `HC-FILE-010` bis `-014` aus `classifyWriteError`; hält der Slicer die letzte Datei offen, ist das „in Benutzung“) |
| `HC-PRINT-006` | Start fehlgeschlagen (Programmdatei fehlt: `ENOENT`, oder `spawn` lehnt ab); die Datei ist geschrieben, die Meldung nennt beide Pfade |
| `HC-PRINT-007` | Datei nicht gebaut (Engine, `meshKey`, zu groß) oder nicht übergeben |
| `HC-PRINT-008` | „Leeren“ konnte nicht alles löschen |

Texte: `app/src/print/print-model.ts` (`printFailureText`), `i18n/{de,en}/print.ts` (`steps.print.error.e00N`).

## 51.7 Seite

- `app/src/commands/builtin-print.ts`: `print.open` (Fensterereignis, Dialog „Körper und Qualität“), `print.run` (`bodies?`, `quality?`, `slicer?`, `documentName?`; ohne gewählten Slicer `{ sent: false, reason: "choose" | "none" }`, ohne dass gebaut wird).
- `app/src/print/PrintButton.tsx`: Teilknopf rechts in der Reiterzeile der Werkzeugleiste (`Toolbar` → `tabRowEnd`, nimmt der Werkzeugzeile keine Breite); Menü am Pfeil mit „Öffnen in“, „Anderes Programm wählen…“, „Körper und Qualität…“, „Einstellungen…“. Symbol: Tabler „printer“ (`ui/glyphs/print.ts`).
- `app/src/print/PrintHost.tsx`: Fensterereignis `<slug>:print` (`print-events.ts`), die drei Dialoge, die Meldungen unten rechts (nach dem Senden mit den ausgeblendeten, ausgelassenen Körpern und bei Bambu Studio dem Hinweis auf die Farbzuordnung; Fehler mit `ErrorNotice`). „3MF speichern…“ ist `export.run` mit `format: "3mf"`.
- `app/src/print/PrintSettings.tsx`: Reiter „Drucken“ (`settingsTabs`: `print`).
- `app/src/print/print-runtime.ts`: der zuletzt bekannte Stand für Knopf, Menü, Dialoge und Einstellungen.
- Datei-Menü: Eintrag `print` → `print.open` (`files/menu-model.ts`), damit auch in der Befehlssuche.

Bewusst nicht: keine Liste je Objekt mit Zuordnung zu Programmen, keine Zuordnung von Düsen oder AMS-Fächern, eine Farbe je Körper, keine Druckvorbereitung.

## 51.8 Tests

`tests/unit/print/slicer-detect.test.ts` (falsche Registry und falsches Dateisystem), `print-cache.test.ts` (Dateiname, Aufräumen nur im eigenen Ordner, Links und Unterordner bleiben), `print-service.test.ts` (einmal suchen, erstes Senden fragt, Schreib- und Startfehler mit Codes, eigenes Programm, Zeigen, Leeren), `print-ipc.test.ts` (fremde Frames, unbekannte Felder, kein Pfad, ZIP-Prüfung; Start mit einer Attrappe von `spawn`: ohne Shell, Argumente als Array, losgelöst), `print-commands.test.ts`; `tests/e2e/specs/print.spec.ts` (960 px, DE und EN). **Kein Test startet einen echten Slicer:** Jeder E2E-Start setzt `HALFCUBE_PRINT_PROGRAMS_DIR` (gesucht wird nur dort, nie in der Registry) und `HALFCUBE_PRINT_SPAWN_LOG` (statt eines Starts eine JSON-Zeile mit Programm, Argumenten und Optionen); beide gelten nur in nicht gepackten Builds und nur mit absolutem Pfad.

Offen: ein Durchlauf mit echtem Bambu Studio, OrcaSlicer und PrusaSlicer (Ordner der Installer, Verhalten mit der übergebenen Datei); die Programmdatei von PrusaSlicer 3.0 ist nicht geprüft.

# 52 Komponenten

Eine Komponente ist ein Ort, an dem Körper und Schritte liegen. Komponenten bilden einen Baum, oben steht `root`. Sie ändern nie die Geometrie und nie die Reihenfolge der Schritte: Es gibt eine Zeitleiste für das ganze Dokument. Eine Komponente kann an mehreren Stellen liegen (Vorkommen, 52.5); im Programm ist das noch nicht zu bedienen. Gelenke gibt es nicht.

## 52.1 Datenmodell

`HalfCubeDocument.components` ist eine flache Liste, `root` steht vorn. Ids beginnen mit `h`. Alle neuen Felder sind optional; ihr Fehlen ist der Normalfall.

| Feld | Bedeutung |
|---|---|
| `Component.parent` | Id der Komponente, in der sie liegt. Fehlt: direkt unter `root`. `root` hat keine, eine Komponente mit Vorkommen auch nicht (52.5). |
| `Component.color` | Nummer der Farbe in der Farbreihe des Themas (0 bis 63 im Schema, 12 Farben in der App). Fehlt: automatisch. Im Dokument stehen nie Farbwerte. |
| `Component.hidden` | `true`: Das Auge der Komponente ist aus. Es verdeckt alles in ihr und unter ihr; die Augen darin bleiben, wie sie sind. |
| `Body.place` | Platz des Körpers unter den Körpern seines Schritts, ab 0 (52.2). |
| `Feature.component` | Komponente des Schritts. Das Feld gibt es seit Version 1; bis Version 3 stand dort immer `root`. |

Die Regeln prüfen `componentProblems` (`app/src/document/components.ts`) und `checkComponentTree` mit `checkBodyPlaces` (`engine/src/model/document.cpp`): bekannte Eltern, kein Kreis, höchstens `maxComponentDepth` (32) Ebenen unter `root`, jeder Schritt in einer bekannten Komponente, vollständige Plätze. Gleiche Namen unter Geschwistern lehnen nur die Befehle ab, nicht die Prüfung der Datei.

`app/src/document/components.ts` beantwortet alle Fragen an den Baum: `parentOf`, `childrenOf`, `componentPath`, `subtreeIds`, `bodiesInSubtree`, `stepsInSubtree`, `componentOfBody`, `hiddenComponentIds`, `hiddenBodyIds`, `componentColors`. `component-steps.ts` daneben sagt, welche Komponenten ein Schritt berührt (`componentsOfStep`) und für welche Körper er da ist (`servedBodies`).

**Ziel „Komponente“ heißt der ganze Teilbaum.** Durchsichtigkeit, Material, Auge der Körper, Isolieren, Kopieren, Entfernen und die Analysen meinen mit einer Komponente sie selbst und alles unter ihr; `root` ist damit das ganze Dokument. Ob ein Körper sichtbar ist, sagt immer `hiddenBodyIds`, nie `Body.visible` allein.

## 52.2 Die Reihenfolge der Körper eines Schritts

Ein Schritt mit mehreren Körpern (Anordnung, Spiegeln, Kopien, Teilen) gibt sein k-tes Ergebnis dem k-ten Körper. Liegen alle in einer Komponente, sagt deren Liste, welcher der k-te ist. Liegen sie in mehreren, sagt es keine Liste mehr; dann trägt jeder von ihnen `place`. Ohne diese Regel bekäme ein Körper nach dem Verschieben still die Form eines anderen.

- **`bodiesOfStep(components, stepId)`** liefert die Körper eines Schritts in der richtigen Reihenfolge. Nie die Listen selbst durchsuchen.
- **`settleBodyPlaces`** läuft bei jedem `commit` des Speichers (`store.ts`, nach `settleStepGroups`): Es vergibt Plätze, sobald die Körper eines Schritts verteilt liegen, schließt Lücken und nimmt die Plätze weg, sobald alle wieder zusammen liegen.
- **`replaceStepBodies`** (`kinds/reconcile.ts`) lässt vorhandene Körper in ihrer Komponente; neue kommen in die des Schritts, nicht in die aktive.

## 52.3 Was die Engine bekommt

`withoutComponents` macht aus dem Dokument das, was die Engine baut: eine Komponente `root` mit allen Körpern, geordnet nach Schritt und Platz, und alle Schritte darin. `forEngine` (`engine-input.ts`) wendet es auf `model.sync` und `model.maxValue` an, und `model-sync.ts` vergleicht dieselbe Fassung. Anlegen, Umbenennen, Einordnen, Färben, Ausblenden und Verschieben ergeben deshalb dieselbe Eingabe, und es geht keine Anfrage hinaus. Die Projektdatei enthält das ganze Dokument mit dem Baum; den Baum einer geöffneten Datei prüft die App (`documentProblems`). Bekommt die Engine selbst ein Dokument mit mehreren Komponenten, verlangt sie die Körper eines Schritts in der Reihenfolge ihrer Plätze und lehnt jede andere mit `bad_document` ab, statt Formen zu vertauschen.

## 52.4 Aktive Komponente und Befehle

Die aktive Komponente gehört zum Fenster, nicht zum Dokument: `DocumentStore.activeComponent`, `activateComponent(id)`, `subscribeActive`. Nach dem Laden ist es `root`, ebenso wenn die aktive Komponente verschwindet. Ein neuer Schritt nimmt sie über `newStepBase(store)` (`model/doc-edit.ts`); `withBody` legt einen neuen Körper in die Komponente des Schritts, der ihn erzeugt. `tests/unit/document/active-component-scan.test.ts` lässt `ROOT_COMPONENT` nur in wenigen Dateien zu.

Die Befehle stehen in `commands/builtin-component.ts`, die Regeln als reine Funktionen in `model/component-edit.ts`. Jeder Befehl ist genau ein Rückgängig-Schritt, außer `component.activate` (keiner).

| Befehl | Was er tut |
|---|---|
| `component.create` | Legt eine Komponente in `parent` an (ohne Angabe: in der aktiven), gibt ihr die nächste freie Farbe, nimmt auf Wunsch Körper mit (`bodies`) und aktiviert sie. |
| `component.rename` | Neuer Name, auch für `root`; unter Geschwistern eindeutig, höchstens 64 Zeichen. |
| `component.setParent` | Ordnet sie samt Teilbaum in eine andere ein. `parentRefusal` sagt vorher, ob es geht. |
| `component.setVisible`, `component.setColor` | Auge und Farbe (`null`: automatisch; `root` hat keine). |
| `component.moveBodies` | Verschiebt Körper. Schritte und Skizzen der Quellkomponente, die nur diesen Körpern dienen, gehen mit; gemeinsam genutzte bleiben. Die Antwort nennt beide (`steps`, `sharedSteps`). |
| `component.fromGroup` | Macht aus einer Gruppe der Zeitleiste eine Komponente; die Gruppe entfällt, der Name bleibt. |
| `component.dissolve` | Löst sie auf: Körper, Schritte und Unterkomponenten gehen eine Ebene höher. Doppelte Namen bekommen eine Nummer (`renamed`). |
| `component.delete` | Löscht sie samt Inhalt und allem, was darauf aufbaut, auch in anderen Komponenten (`foreignSteps`, `foreignBodies`). `planDeleteComponent` liefert dieselbe Auskunft vorher für die Rückfrage. |

Löscht man eine Komponente mit einer einzelnen Kopie aus einer Anordnung, die auch Körper außerhalb macht, bleibt die Anordnung; die Kopie kehrt in deren Komponente zurück (`returnedBodies`).

**„Als neue Komponente“ in den Dialogen.** Kästchen und Name sind ein Feld des Rahmens (`NewComponentRow` in `ui/feature-dialog/fields.tsx`), das der Rahmen selbst unter das Ergebnis setzt. Den Zustand hält `steps/common/use-new-component.ts`; der Editor übernimmt mit `commitStep` (`model/new-component.ts`), das `withNewComponent` (`model/component-edit.ts`) auf das fertige Dokument anwendet. So sind Schritt, nur von ihm gebrauchte Skizzen, Körper und Komponente ein Rückgängig-Schritt. Die Befehle `*.create` nehmen dasselbe als wahlfreien Parameter `newComponent`. Ein Schritt ohne neuen Körper und ein bearbeiteter Schritt werden abgelehnt. Beim Teilen gehen nur die abgetrennten Stücke mit. `tests/unit/engine/new-component-engine.test.ts` prüft es für jede Art, die Körper macht.

Ablehnungen tragen `code: "refused"` und in `details.reason` den Grund: `root`, `name_empty`, `name_tooLong`, `name_control`, `name_duplicate`, `cycle`, `too_deep`, `placed` (die Komponente hat Vorkommen), `formula_in_use`. Unbekannte Ids sind `not_found`.

## 52.5 Vorkommen: eine Komponente an mehreren Stellen

Ohne Vorkommen liegt eine Komponente einmal im Raum der Komponente um sie und teilt deren Koordinatensystem. Mit dem ersten Vorkommen bekommt sie einen **eigenen Raum**, den alles unter ihr teilt: Ihre Geometrie wird einmal gerechnet, in ihren eigenen Koordinaten, und steht an jeder Stelle. Die Typen stehen in `protocol/parts/document/occurrences.json`.

| Feld von `Occurrence` | Bedeutung |
|---|---|
| `id` | Beginnt mit `i`; ohne `/` und `@`, weil eine Stelle als Weg geschrieben wird. |
| `component` | Die Komponente, die hier liegt. Nie `root`; sie hat dann keinen `parent`. |
| `in` | Die Komponente, in der sie hier liegt. Eine Komponente, kein Vorkommen: Was in einer zweimal eingesetzten Baugruppe liegt, steht in beiden. |
| `place` | Lage in `in`: `move` (mm) und `turn` (Quaternion der Länge 1). Ein Punkt p liegt bei `move + turn · p`. Fehlt: weder verschoben noch gedreht. |
| `name` | Fehlt: Name der Komponente mit Nummer, „Halter:1“, „Halter:2“, in der Reihenfolge der Liste. |
| `hidden`, `fixed` | Auge aus; steht fest. Nur mit `true`. |
| `explode` | Handversatz der Explosionsansicht (52.13): `{x, y, z}` in mm, im Raum von `in`. Fehlt: keiner. |

`app/src/document/occurrences.ts` ist die eine Stelle dafür, nur reine Funktionen: `hasOwnSpace`, `spaceOf` und `spacesOf`; `expandPlaces` (jede Stelle mit Weg „i7/i3“ und Lage im Dokument, gerechnet mit `assembly/placement.ts`) und `countPlaces` (dieselbe Zahl, ohne sie auszubreiten); `occurrenceNames`; `closednessOf`; und die Änderungen `giveOwnSpace`, `takeOwnSpace`, `addOccurrence`, `removeOccurrence`, `changeOccurrence`, die ein neues Dokument oder den Grund einer Ablehnung geben. Im Baum (`components.ts`) steht eine Komponente mit Vorkommen einmal, an ihrem ersten (`parentOf`); Tiefe, Kreise und Löschen zählen alle (`containersOf`, `containmentOf`, `isWithin`, `goneWith`).

**Kein Schritt verbindet zwei Räume.** Einen eigenen Raum bekommt nur eine **abgeschlossene** Komponente: Kein Schritt in ihr benutzt etwas außerhalb, keiner außerhalb etwas in ihr. `closednessOf` nennt die Schritte, die sie halten (`holding`), und die kleinste Menge von Komponenten, die zusammen abgeschlossen ist (`together`; `null`, wenn `root` dazugehören müsste). Formeln und Parameter sind Zahlen und gelten im ganzen Dokument. Eine Lage ist kein Schritt der Zeitleiste, und kein Schritt sieht, was sie verschiebt.

**Regeln der Prüfung.** `occurrenceProblems` (`app/src/document/occurrence-rules.ts`) und `checkOccurrences` (`engine/src/model/occurrences.cpp`) prüfen dasselbe mit denselben Sätzen: bekannte Komponenten, nie `root`, kein `parent`, Länge der Drehung 1 (auf 10⁻⁶), Verschiebung in den Grenzen des Modells (`limit_exceeded`), kein Kreis, höchstens `maxComponentDepth` Ebenen auf dem längsten Weg, höchstens `maxOccurrencePlaces` (10.000) Stellen und ebenso viele gezeigte Körper, und jeder Schritt mit allem, was er braucht und macht, in einem Raum. Dafür fragt die Prüfung jede Schrittart nach ihren Abhängigkeiten (`stepNeeds`, `FeatureKind::needs`); eine neue Art braucht nichts Eigenes. Gezählt wird ohne auszubreiten und mit Obergrenze, gelaufen wird mit Listen statt Aufrufen: Dreißig Ebenen mit je drei Vorkommen sind sofort abgelehnt. Weil der Dokumentspeicher jeden `commit` prüft, gilt die Raumregel auch für jeden neuen Schritt.

**Beide Prüfungen lesen eine Liste:** `tests/fixtures/engine/occurrence-cases.json` (Grunddokument, je Fall eine Änderung und der erwartete Satz). Eine neue Regel bekommt dort ihre Fälle.

Vorkommen sind keine Eingabe der Engine: `withoutComponents` nimmt sie weg und setzt `format` auf 4, also ändert keine ihrer Änderungen einen Schlüssel oder löst eine Anfrage aus. Beim Löschen einer Komponente gehen ihre Vorkommen und die in ihr mit; was auch woanders liegt, bleibt dort. Auflösen geht nur mit genau einem Vorkommen, das weder verschoben noch gedreht ist, weil der Inhalt sonst woanders läge.

**In der 3D-Ansicht** (`app/src/viewport/`) wird alles an jeder Stelle seines Raums gezeigt.

| Datei | Aufgabe |
|---|---|
| `screens/main/scene-places.ts` | `scenePlaces(doc)`: an welchen Stellen ein Körper, ein Schritt oder eine Komponente gezeigt wird, in welchem Raum er liegt und welche Augen aus sind (das eines Vorkommens blendet seine Stelle aus, das einer Komponente alle). Auch die Stellen, die eine Isolierung übrig lässt. |
| `viewport/scene-id.ts` | Die Kennung in der Ansicht: `b12@i7/i3`, oder nur `b12` im Raum des Dokuments. `SceneId` ist für den Compiler keine Zeichenkette, also gelangt keine in einen Schritt, einen Befehl oder die Engine. Nur diese Datei setzt Kennung und Pfad zusammen oder trennt sie. |
| `viewport/document-view.ts` | `DocumentView`, die Ansicht in den Kennungen des Dokuments: was hineingeht, geht an jede Stelle (`placed-content.ts`), was herauskommt, heißt ohne seine Stelle, mit Punkten in den Koordinaten seines Raums. Schritte und Analysen benutzen sie; die Auswahl des Fensters benutzt die Ansicht darunter (`scene`) und weiß so, welche Stelle angeklickt wurde. |
| `viewport/placed-frame.ts` | Die Sicht auf ein platziertes Teil: Strahl, Kamera, Schnittebene und Betrachter gehen in die Koordinaten des Teils, Treffer kommen zurück. |
| `viewport/three-mesh-share.ts` | `SharedMeshes`: Körper mit genau denselben Arrays zeichnen dieselben Puffer; der letzte gibt sie frei. Kanten und Umrisse teilen ihre genauso (`LineLayer.sharing`). |

- **Ein Netz, eine Platzierung je Stelle.** `BodyData.at` sagt, wo die Arrays in der Welt liegen. Picken, Auswahlrahmen, Fangpunkte, der Schnitt und seine Deckflächen, der Umriss und die Hervorhebungen rechnen in den Koordinaten des Teils; die Punkte eines Netzes dreht niemand. Ausnahmen sind nur drei: ein Block (42.7), dessen Körper einen Puffer teilen, die Anzeigen einer Analyse und die Kurven von Skizzen und Konstruktionsgeometrie, die klein sind.
- **Was seine Stelle schon nennt, bleibt dort.** Was die Prüfungen für eine Stelle zeichnen, kommt unter der Szenen-Id und in den Koordinaten des Dokuments; `placesOf` (`screens/main/scene-places.ts`) gibt dafür genau eine Stelle ohne Lage zurück, auch während ein Befehl in einem anderen eigenen Raum arbeitet, und blendet es mit seiner Stelle aus.
- **Bewegen ohne das Dokument.** `DocumentView.showMoved(Stellen nach Pfad)` oder `Viewport.setLivePlacements(Platzierungen nach Szenenkennung)` zeichnen Stellen für den Moment woanders, mit allem, was in ihnen liegt; `null` stellt sie zurück. Solange das dauert, wird kein Eckpunkt- und kein Indexpuffer geschrieben. Ein Teil in einem Block verlässt ihn beim ersten Schritt, wodurch dieser Block einmal neu entsteht, und kommt in Ruhe wieder hinein. `Viewport.setLiveFades(Anteile nach Kennung)` zeichnet ebenso Körper für den Moment schwächer: Der Anteil (0 bis 1) gilt für Flächen und Linien und wird mit der eigenen Durchsichtigkeit multipliziert; bei 0 ist der Körper weg, auch für Schatten und Auswahl. `null` und `setBodies` nehmen beides zurück.
- **Was ein Schritt nimmt, liegt in seinem eigenen Raum.** Die Regel steht an zwei Stellen, einer je Quelle: `DocumentView.setRoom` für alles, was in der Ansicht gepickt wird (das Fenster setzt es, solange ein Schritt, eine Skizze oder die Wahl einer Ebene läuft; die Ansicht hebt dann nichts anderes hervor und pickt nichts anderes), und `bodiesBefore(doc, featureId, newIn)` in `document/extrude-input.ts` für alles, was aus dem Dokument gewählt wird, in Dialogen und in Befehlen. `newIn` ist die Komponente, in die ein neuer Schritt kommt; Dialoge bekommen sie von `useNewStepComponent`. Was beim Start einer Funktion ausgewählt ist, geht durch `withinSpaceOf` (`useSelectionForSteps`). Die Ursprungsebenen gehören zum Raum des Dokuments.

## 52.6 Rechnen und Dateien mit Stellen

Alles, was mit mehr als einem Körper rechnet, nimmt **einen Körper an einer Stelle**: `PlacedBody` in `app/src/assembly/placed-bodies.ts`, also die Id, der Weg und die Lage. `placesOfTarget` gibt die eines Analyse-Eintrags, `placesOfBodies` die von Körpern (mit oder ohne die ausgeblendeten, oder nur die in einer Komponente), `placedKey` den Namen `b1@i7/i3`, `placedName` den für Menschen („Platte (Halter:2)“). Ohne Vorkommen ist jeder Körper einmal ohne Stelle da, und jeder Befehl, jeder Schlüssel und jede Datei ist wie bisher.

**Befehle.** `inspect.measure` hat `aAt` und `bAt`, `inspect.interference` und `inspect.sectionProperties` haben `at`, eine Stelle je Eintrag von `bodies`; ein Körper darf dann je Stelle einmal genannt werden. `interferenceResult` nennt die Einträge eines Paars (`aEntry`, `bEntry`). Eine Stelle hat die Form von `Occurrence.place`; `engine/src/model/placement.cpp` (`locationsOf`) prüft sie, und die Engine gibt der Form nur eine andere Lage (`Moved`), sodass nichts neu berechnet wird. Derselbe Körper zweimal an genau derselben Stelle überlappt mit seinem ganzen Volumen. Die Grenze der Paare zählt Einträge.

- **Überlappungen** (`analyses/interference`): jede Stelle gegen jede andere, auch desselben Teils. Der Schlüssel der Anfrage enthält die Stellen, darum gilt eine Antwort nach einem Verschieben nicht mehr.
- **Schnitt:** Die Flächen nennen den Körper an seiner Stelle. Ein Schnitt durch alles lässt nichts aus, was auch immer später eingeblendet wird.
- **Schwerpunkt:** keine Anfrage. `placedPart` (`model/mass-combine.ts`) verschiebt den Schwerpunkt eines Teils und dreht seinen Tensor, R · I · Rᵀ.
- **Messwerkzeug:** Eine Auswahl merkt sich ihren Weg; Geometrie in Koordinaten (eine Achse, eine Skizzenlinie) verschiebt die App, einen Körper die Engine. Im Dokument steht davon nichts.
- `assembly/scene-adapter.ts` ist die einzige Datei, die weiß, wie die Ansicht eine Stelle nennt (52.5): die Id, unter der etwas gezeichnet wird, die Markierung an einer Stelle, die Stelle eines Klicks.

**Export.** `ExportBody.at` setzt einen Körper an seine Stelle, `ExportComponent.at` eine Komponente in die, in der sie liegt. `ExportComponent.of` sagt, wovon sie eine Stelle ist: Einträge mit demselben Text und demselben Inhalt sind ein Teil. `placeName` ist der Name der Stelle.

| Format | Was in der Datei steht |
|---|---|
| STEP | Jedes Teil und jede Baugruppe einmal, je Stelle ein `NEXT_ASSEMBLY_USAGE_OCCURRENCE` mit Lage und Name |
| 3MF | Jedes Objekt einmal, je Stelle ein `transform` in `component` oder `item`; auch für den Slicer, bei dem nichts verschachtelt ist |
| STL, OBJ, IGES | Je Stelle eine verschobene Kopie; die Gruppen in OBJ heißen wie die Stelle |
| DXF | Die Skizze in ihren eigenen Koordinaten, eine Stelle ändert also nichts |

In die Datei kommen die Stellen, die zu sehen sind; ein Körper, der nirgends zu sehen ist und trotzdem gewählt wurde, kommt an allen hinein. Höchstens `maxOccurrencePlaces` Einträge. `triangleCount` zählt ein 3MF-Objekt einmal, in STL und OBJ jede Kopie.

**Import von STEP.** `cad.read` mit `places: true` liest ein Teil, das es mehrmals gibt, einmal: `components` hat es einmal ohne `parent`, `occurrences` seine Stellen, `spaces` je Teil mit Stellen eine Formdatei und eine für den Rest. Eine gespiegelte oder skalierte Stelle ist keine Lage und kommt wie bisher als eigener Körper. `withPlaces` (`files/import-model.ts`) fragt danach, wenn die Datei Teile wiederholt und ihre Gliederung bleibt; der Import macht dann je Teil einen Basisschritt, alle in einer Gruppe. Ein Dokument, das zu viele Stellen oder Ebenen hätte, kommt ohne Vorkommen herein.

**Ablehnungen.** `screens/main/occurrence-text.ts` hat für jede `OccurrenceRefusal` einen Satz mit dem, was der Nutzer tun kann (`steps.occurrence.*`, sechs Sprachen).

Tests: `tests/unit/assembly/placed-bodies.test.ts`, `tests/unit/engine/placed-engine.test.ts` (gegen die echte Engine, darin ein gedrehtes Teil neben demselben, das ein Schritt wirklich dreht, und zwanzig Stellen durch eine STEP-Datei und zurück), `engine/tests/unit/inspect/placed_bodies_test.cpp`, `engine/tests/unit/export/placed_export_test.cpp`, `tests/unit/screens/occurrence-text.test.ts`.

## 52.7 Tests

`tests/unit/document/components.test.ts` (Baum, Prüfung, Plätze, Fassung für die Engine, Farben), `tests/unit/commands/component.test.ts` (Befehle, Ablehnungen, je ein Rückgängig-Schritt), `engine/tests/unit/features/components_test.cpp` (Prüfung der Engine) und `tests/unit/engine/component-bodies-engine.test.ts`: Anordnung, Spiegeln, Verschieben mit Kopie und Teilen mit Körpern in zwei Komponenten gegen die echte Engine. Nach jeder Änderung hat jeder Körper noch seinen Namen, sein Volumen und seinen Ort. Vorkommen: `tests/unit/document/occurrences.test.ts`, `tests/unit/model/occurrences-edit.test.ts`, `engine/tests/unit/occurrences_test.cpp` und `tests/unit/engine/occurrences-engine.test.ts` (600 zufällig geänderte Dokumente, App und echte Engine sagen dasselbe). In der Ansicht: `tests/unit/viewport/{scene-id,placed-frame,placed-picks,document-view,mesh-share}.test.ts` und `tests/unit/screens/scene-places.test.ts`; E2E `viewport-placed.spec.ts` (Bild, Picken und Rahmen gegen dieselben Teile mit verschobenen Punkten, Uploads während einer Bewegung) und `component-places.spec.ts` (im ganzen Programm).

## 52.8 Gelenke lösen

Ein Gelenk ist ein Koordinatensystem auf jedem von zwei Teilen und eine Art, die sagt, was sich dazwischen bewegen darf: starr, Drehgelenk, Schiebegelenk, zylindrisch, Stift in Nut, eben, Kugel. Die Lage von B folgt aus der von A: Lage A · System A · Umdrehen · (Versatz und Winkel, oder die gemerkte Lage) · Bewegung(Werte) · System B umgekehrt. Dieser Abschnitt beschreibt die Rechnung; wie Gelenke im Dokument stehen, steht in 52.10.

**Wer rechnet.** `solveAssembly` in `app/src/assembly/solve.ts` ist die eine Stelle. Bilden die Gelenke keine Schleife, setzt `solveTree` (`tree.ts`) die Teile der Reihe nach, sofort und ohne Engine. Jede Gruppe mit einer Schleife, und die Gruppe, in der gezogen wird, geht als `assembly.solve` an die Engine (`solve-request.ts`); eine Gruppe endet an Teilen, die stillstehen. Das Ergebnis `AssemblyAnswer` ist in beiden Fällen dasselbe: Lagen, Werte, angeschlagene Grenzen, Freiheitsgrade und der Zustand.

| `status` | Bedeutung |
|---|---|
| `solved` | Alles hält, jeder verlangte Wert ist erreicht. |
| `redundant` | Dasselbe, die Schleifen haben aber mehr Gleichungen als nötig, ohne sich zu widersprechen. Kein Fehler: jedes flache Gelenkviereck ist so. |
| `unreachable` | Alles hält, ein verlangter Wert geht nicht; `unreached` nennt, wie weit er kam. |
| `contradictory` | `conflicting` nennt Gelenke, die nicht zusammenpassen. Lässt man eines davon weg, passen die übrigen. Die Teile dieser Gruppe bleiben, wo sie waren. |
| `unfinished` | Die Grenze der Rechenschritte kam zuerst. Die Lagen sind gültig oder die der Anfrage. |

**Die Rechnung** (`engine/src/assembly/`, nur Eigen). Jedes nicht feste Teil hat sechs Unbekannte, jedes Gelenk bringt seine Gleichungen mit, auch das starre seine sechs. Längen werden durch die Größe der Gruppe geteilt, damit Millimeter und Radiant gleich viel zählen, und jede Gruppe rechnet in der Nähe ihrer Teile, nicht im Ursprung des Dokuments.

| Datei | Aufgabe |
|---|---|
| `request.cpp` | Prüft die Anfrage und ordnet sie nach Ids. Darum ändert die Reihenfolge der Listen kein einziges Bit. |
| `loops.cpp` | Welche Gelenke in Schleifen liegen, und welche Schleifen voneinander unabhängig sind (Blöcke). |
| `joint_equations.cpp` | Die Gleichungen der sieben Arten, ihre Ableitungen, die Grenzen und das Ablesen der Werte. |
| `block_cholesky.cpp` | Löst das dünn besetzte Gleichungssystem in Blöcken von 6 × 6. |
| `group_solver.cpp` | `fit` (Levenberg-Marquardt), `drive` (Werte in kleinen Schritten verändern), `drag` (ein Punkt folgt einem Ziel). |
| `rank_check.cpp` | Zählt unabhängige Gleichungen und die übrigen Bewegungen. |
| `solve.cpp` | Der Ablauf, die Suche nach dem Widerspruch, die Freiheitsgrade, die Antwort. |

- **Start und Zweig.** Es beginnt bei den jetzigen Lagen, und jeder Schritt ist die kleinste Bewegung, die genügt. `drive` dreht höchstens 0,1 rad je Schritt und geht in der Richtung des letzten weiter; weicht das Ergebnis davon ab, gilt der Schritt nicht und wird geviertelt. So springt ein Gelenkviereck nicht in seine andere Stellung. Steht es beim Start genau dort, wo sich beide Stellungen treffen, legen die Gelenke die Richtung nicht fest.
- **Ziehen.** Der Punkt kommt dem Ziel so nahe, wie die Gelenke es lassen; nach jedem Schritt halten sie wieder. Ein Anschlag hält die Bewegung auf oder lässt sie an sich entlanggleiten. Beim Ziehen `diagnose: false` schicken und `supersedeKey` setzen.
- **Was nicht in einer Schleife liegt,** behält seine Werte und geht mit. Lagen, die schon stimmen, kommen mit denselben Zahlen zurück.
- **Grenzen.** `maxAssemblyParts` (500) und `maxAssemblyJoints` (1000) je Anfrage, 20 000 Schritte, jederzeit abbrechbar. Über 200 Teile in einem einzigen Block werden die Freiheitsgrade nicht gezählt.

**Eine neue Gelenkart** braucht auf beiden Seiten einen Eintrag: `joint-types.ts` und `joint-motion.ts` in der App, `infoOf` in `joint_equations.cpp`, und das Protokoll (`AssemblyJoint.type`). Die Tests gehen alle Arten durch.

Tests: `engine/tests/unit/assembly/` (Gelenkviereck, Schubkurbel, Parallelogramm und Bennett-Getriebe gegen ihre Formeln; Ableitungen gegen Differenzen; Widersprüche, Grenzen, Ziehen, Zufall), `tests/unit/assembly/solve.test.ts` (wer rechnet) und `tests/unit/engine/assembly-engine.test.ts` (Bäume auf beiden Wegen gleich).

## 52.9 Ein Teil an seiner Stelle bearbeiten

Die aktive Komponente kann an einer ihrer Stellen aktiv sein: `activePlace` im Store des Dokuments (`document/active-place.ts`), ein Weg wie „i3/i4“. Er ist Zustand des Fensters, nie Teil des Dokuments, und kein Schritt für Rückgängig. Passt der Weg nach einer Änderung nicht mehr (Stelle gelöscht, Komponente aufgelöst), gilt die erste Stelle des Raums oder die Baugruppe.

**Die Ansicht rechnet in den Koordinaten des Teils.** `ScenePlaces.view` (`screens/main/scene-places.ts`) nennt den Weg, die Lage `at` und ihre Umkehrung. Alles andere wird relativ dazu gezeichnet (`placed-content.ts`), der Ursprung gehört dem Raum der Ansicht. Dadurch stimmen Skizze, Projektion, Vorschauen, Griffe, Maße, Fangpunkte, Konstruktionsgeometrie und 3D-Kurven, ohne dass ein Schritt eine Lage kennt: Sie rechnen in den Koordinaten ihres Raums, und das sind die der Ansicht.

- **Kein Sprung.** `DocumentView.setPlaces` ruft `changeFrame(at, sky)` der Ansicht: Kamera, Drehpunkt, Startrichtung und der Verlauf der Ansichten werden umgerechnet (`viewport/view-frame.ts`: `viewIn`, `poseIn`, `startDirectionIn`), sodass das Bild steht. Eine Lage ohne Drehung ändert die Winkel nicht, auch nicht in der letzten Stelle.
- **Licht.** `setSky(turn)` dreht Himmel und Umgebung mit, das Licht kommt weiter von oben im Dokument. Bei gedrehter Lage liegt der Boden unter den nicht blassen Körpern.
- **Koordinaten des Dokuments.** Was im Dokument steht oder über Teile hinweg gilt, geht über `inDocument(viewport)`: gespeicherte Ansichten, Startansicht, Kamerabrücke, Messen, Schnittebene (eine im Teil gewählte Ursprungsebene wird als freie Ebene gespeichert), Überlappungen, die Anzeigen der Analysen. Die Kamera vor einer Skizze (`viewBeforeSketch`) steht ebenfalls in Koordinaten des Dokuments.
- **Größe der Konstruktionsgeometrie.** `constructionPickablesOf` misst Ebenen, Achsen und Koordinatensysteme nur an den Körpern ihres eigenen Raums; ein weit entfernt platziertes Teil macht sie nicht riesig.
- **Blass** ist, was nicht unter der aktiven Stelle liegt. Wird ein Schritt eines anderen Raums bearbeitet, gilt solange dessen Raum (`roomOf = editingFeature?.component ?? stepIn`).
- **Picken.** `setRoom` lässt nur den eigenen Raum zu (`liesInRoom(ref, room, places)`) und, wenn das der Raum der Ansicht ist, nur die aktive Stelle: Dasselbe Teil an seinen anderen Stellen ist blass wie jedes andere. `pickAnywhere(x, y)` nennt auch, was die Regel ausschließt: `{ ref, path, shown, foreign }`. Es ist nur zum Ansehen da, nie für einen Schritt.

**Kopie aus einem anderen Teil.** `model/sketch-foreign.ts`: `withForeignCurves(doc, source, frame)` baut ein Probedokument mit drei Schritten an der Stelle der Skizze, die nie gespeichert werden: eine Kopie des Körpers, verschoben mit einer freien Matrix, sodass die Skizzenebene XY wird; die Skizze mit der Projektion; das Entfernen der Kopie. Die Kurven kommen als eigene, feste Geometrie in die Skizze (`SketchEditor.copyForeign`), ohne Verweis auf die Quelle. Rationale Kurven lehnt sie mit `copyRational` ab, wie das Lösen einer Verknüpfung. Nur das Werkzeug **Projizieren** bietet andere Teile an, ganze Körper nicht.

**Grenzen.** Richtungen der Formschräge und der Zugänglichkeit werden nicht zwischen Räumen umgerechnet. Zebra und Umgebungsbild können beim Wechsel der Lage wandern. Nach freiem Drehen in einem schrägen Teil kann die Baugruppe danach schräg erscheinen; die Startansicht richtet sie gerade.

Tests: `tests/unit/viewport/view-frame.test.ts`, `tests/unit/viewport/document-view.test.ts`, `tests/unit/screens/scene-places.test.ts`, `tests/unit/sketch/foreign-copy-engine.test.ts` (gegen die echte Engine: die Kopie bleibt, wenn sich die Quelle ändert), `tests/e2e/specs/edit-at-place.spec.ts` (Wechsel ohne Sprung, Skizze in einer gedrehten Stelle gegen eine gerechnete Lage, Kopie) und `tests/e2e/specs/edit-at-place-kinds.spec.ts` (jede Schrittart in einer gedrehten Stelle gegen dasselbe Dokument ohne Stellen; andere Teile sind in keinem Dialog wählbar), beide auf beiden Grafikwegen.

## 52.10 Verbindungen im Dokument

Eine Verbindung (`Joint`) ist ein Gelenk aus 52.8, das im Dokument steht: zwei Seiten auf zwei verschiedenen Teilen eines Raums, eine Art, die Seite, die sich bewegt, und die Werte, in denen sie gerade steht. Die Typen stehen in `protocol/parts/document/joints.json`; die Liste ist `HalfCubeDocument.joints` (höchstens `maxDocumentJoints`, 10.000). Mit ihr hat das Dokument Format 6 (3.14).

| Feld von `Joint` | Bedeutung |
|---|---|
| `id`, `name` | Id mit `j` aus `nextId`; Name der Verbindung, im Ordner „Verbindungen“ einer Komponente eindeutig (wie Schritte, ohne Groß- und Kleinschreibung). |
| `in` | Die Komponente, in deren Ordner die Verbindung steht. Sie wirkt im Raum dieser Komponente (`spaceOf`); jede Komponente darf es sein. |
| `kind` | `rigid`, `revolute`, `slider`, `cylindrical`, `pinSlot`, `planar`, `ball`, wie `AssemblyJoint.type`. Starr wird genauso gelöst wie jede andere Art. |
| `a`, `b` | Die Seiten (`JointSide`): `path`, die Vorkommen vom Raum der Verbindung bis zum Teil (leer: die eigene Geometrie des Raums, die stillsteht), `ref`, ein `GeomRef` auf diesem Teil in dessen eigenen Koordinaten, und wahlfrei `x`, die Richtung X des Systems, damit es sich später nicht um seine Achse dreht. |
| `moves` | `a` oder `b`: welches Teil beim Anlegen springt. Danach gilt die Richtung nur noch, wenn keine Seite feststeht. |
| `flip`, `offset`, `angle` | Die zweite Lage (Z-Achsen gegeneinander, Taste Tab), Versatz längs Z in mm und Winkel um Z in Grad. |
| `asBuilt` | So, wie es liegt: die Lage von System B in System A beim Anlegen (Form von `Occurrence.place`). Schließt `offset` und `angle` aus. |
| `values` | Der Stand der Bewegung, so viele Werte, wie die Art hat (0, 1, 1, 2, 2, 3, 3), Längen in mm, Winkel in Grad; bei der Kugel die Drehung als Achse mal Winkel in Grad. |

**Ein Bezug nie auf ein Teil an seiner ersten Stelle.** Eine Seite nennt Geometrie nur über ihren Weg: das Teil, auf dem sie liegt, und darin die Geometrie in dessen Koordinaten. Was ein Bezug auf einen anderen Raum wäre, ist kein Bezug, sondern „Bezug fehlt“ (siehe unten). So liest keine Verbindung je ein anderes Teil dort, wo es zuerst gebaut wurde.

**Regeln der Prüfung.** `jointProblems` (`app/src/document/joint-rules.ts`) und `checkJoints` (`engine/src/model/joints.cpp`) prüfen dasselbe mit denselben Sätzen: Format 6, höchstens 10.000 Einträge, nicht leere Id, die Zahl der Werte je Art, endliche Zahlen, `asBuilt` nicht zusammen mit `offset` oder `angle`, Drehung der Länge 1, `x` nicht null, Längen in den Grenzen des Modells (`limit_exceeded`), bekannte Komponente in `in`, Weg höchstens `maxComponentDepth` lang, jedes Vorkommen des Wegs liegt im Raum davor, und beide Seiten auf verschiedenen Teilen (auch nicht beide auf der Geometrie des Raums). Ob die Geometrie da ist, prüft keine der beiden: Das hängt vom letzten Neuaufbau ab. Beide lesen `tests/fixtures/engine/joint-cases.json`.

Verbindungen sind keine Eingabe der Engine: `withoutComponents` nimmt sie weg, also ändert keine ihrer Änderungen einen Schlüssel des Neuaufbaus.

**Was mit ihnen geschieht** (`app/src/document/joints.ts`):

| Änderung | Verbindungen |
|---|---|
| Ein Vorkommen oder eine Komponente geht | Jede Verbindung, deren Weg oder Ordner danach ins Leere zeigt, geht mit (`settleJoints`, in `withOccurrences` und bei jedem `commit` des Speichers). |
| Eigener Raum geben / zurücknehmen | `jointsWithOwnSpace` setzt das neue Vorkommen in jeden Weg, der hineinführt; eine Verbindung mit beiden Seiten darin zieht in den neuen Raum. `jointsWithoutOwnSpace` nimmt es wieder heraus. Nichts bewegt sich. |
| Komponente auflösen | Ihr Ordner geht an die Komponente darüber (`withJointsMoved`). |
| Projekt einfügen | Die Verbindungen kommen mit, neu nummeriert (`renumber.ts`: `path` ist eine Liste von Ids). |
| Teil kopieren | Nur Verbindungen ganz in der Kopie kommen mit; eine zu etwas außerhalb bleibt beim Original. Ein weiteres Vorkommen (Strg + V) teilt die Verbindungen in ihm von selbst. |

**Vom Bezug zum System** (`app/src/assembly/joint-frames.ts`). `lookUpSide` geht den Weg und liest die Geometrie aus dem letzten Neuaufbau in den Koordinaten ihres Raums: Ursprung, Konstruktionsschritt (`StepStatus.datum`), Koordinatensystem (`StepStatus.frame`), ebene Fläche (`FacePlane`), gerade Kante (Mitte und Richtung), Ecke, Punkt und Kurve einer Skizze (Linie als Achse, Kreis, Bogen und Ellipse im Mittelpunkt um die Normale der Skizze). Mittelpunkt und Achse einer gekrümmten Fläche oder einer Kreiskante fragt `resolveJointFrames` bei der Engine (`inspect.measure`), einmal je Körper, `meshKey` und Name (`ExactCache`). Die Vorkommen hinter dem ersten tragen das System in die Koordinaten des Teils. `doc-vectors.ts` wandelt `{x, y, z}` und Tupel.

Ein Bezug ohne System ist `lost` mit Grund: `missing` (nicht im Neuaufbau), `ambiguous`, `otherSpace`, `unsuitable` (3D-Kurve, Freiformfläche, Netzkörper) oder `path`. Seine Verbindung wird nicht angewandt, ihre Teile bleiben, wo sie sind; geraten wird nichts.

**Anwenden** (`app/src/assembly/apply-joints.ts`). `applyJoints` macht je Raum eine Baugruppe: die Vorkommen des Raums und seine eigene Geometrie als festes Teil mit der Id der Komponente des Raums. Ein festes Vorkommen ist Anker. Grad werden hier und nur hier zu Radiant. Jede Baugruppe geht durch `solveAssembly` (52.8): Bäume rechnet die App, Schleifen die Engine. Außerhalb einer Schleife steht eine Verbindung immer auf ihren Werten; in einer Schleife gibt die Schleife sie, ausgehend von den jetzigen Lagen, weil die gespeicherten Werte einer Schleife nur so weit zusammenpassen, wie das letzte Lösen sie ließ. Nur eine gerade angelegte oder geänderte Verbindung mit angegebenen Werten wird dorthin getrieben (`drive`). Die Antwort nennt je Verbindung `applied` (mit Werten), `lostReference` (mit Seite und Grund), `conflicting` oder `skipped`; `withJointResults` schreibt neue Lagen und, nur für Schleifen, neue Werte. Die gespeicherte Lage eines geführten Teils ist nur die letzte; `followJoints` (`model/joint-edit.ts`) rechnet sie nach einem Neuaufbau neu, sodass ein geändertes Maß die Teile mitnimmt.

**Ändern** (`app/src/model/joint-edit.ts`). `addJoint`, `changeJoint`, `renameJoint` und `removeJoints` sind je ein Schritt für Rückgängig. Anlegen und Ändern bewegen das Teil im selben Schritt; sie warten auf die Systeme und schreiben nur, wenn sich das Dokument dabei nicht geändert hat (`changed`). Eine Seite ohne System lehnt eine neue Verbindung ab (`lost`). „So, wie es liegt“ (`asBuilt`) speichert `asBuiltResidual` der jetzigen Lagen; nichts springt. Eine Seite ohne `x` bekommt beim Anlegen das ihres jetzigen Systems. Befehle, Fehlertexte, der Ordner im Baum und die Zeichen in der Ansicht stehen in 52.11.

Tests: `tests/unit/document/joints.test.ts` (Fälle, Format, Rundreise, Räume, Löschen, Einfügen, Kopieren), `tests/unit/assembly/joint-frames.test.ts` (jede Bezugsart, Wege, genaue Geometrie, verlorene Bezüge), `tests/unit/assembly/apply-joints.test.ts` (Schranktür an zwei Scharnieren, Schublade an zwei Auszügen, geändertes Maß, fehlender Bezug, Rückgängig), `engine/tests/unit/joints_test.cpp` und `tests/unit/engine/joints-engine.test.ts` (400 zufällig geänderte Dokumente, Projektdatei, die Schleifen der Schranktür in der echten Engine).

## 52.11 Die Oberfläche der Verbindungen

Das Werkzeug **Verbinden** (Gruppe „Baugruppe“, Symbol `fnJoint`) ist ein Befehl ohne Art eines Schritts, wie Messen: `app/src/steps/joint/ui.tsx` meldet ihn mit `defineStepUi` an, `screens/main/toolbar/joint.ts` stellt den Knopf. Feste Regeln: Eine Verbindung entsteht nur durch zwei Klicks und „Verbinden“, nie von selbst; die Vorschau zeigt genau eine Lage, Tab wechselt zur anderen; starre Verbindungen werden wie alle anderen gelöst, Teile werden nie zusammengelegt; es gibt keine Farben je starrer Gruppe.

| Datei | Aufgabe |
|---|---|
| `steps/joint/pick.ts` | `jointPick`: ein Klick als Seite (`JointSide`) im Raum der aktiven Komponente. Ebene und runde Flächen, gerade und runde Kanten, Ecken; Freiformflächen, 3D-Kurven und Netzkörper sind `unsuitable`, was außerhalb liegt `outside`. `pairOf`: Der erste Punkt bewegt sich; ist sein Teil fest, kommt das andere (`moves: "a"`). |
| `steps/joint/session.ts` | Zustand des Fensters (`JointToolSession`): Art, zwei Punkte, Lage, „Wie gebaut“, Vorschau. `requestOf` macht daraus `NewJoint` (a = Punkt, an den es kommt, b = Punkt am bewegten Teil). |
| `steps/joint/JointWindow.tsx` | Das kleine Fenster mit Ecken-Reiter: Art (drei groß, vier unter „Mehr“ mit je einem Satz), zwei Schritte, eine Zeile für Hinweise und Gründe (zwei Zeilen Platz, damit nichts springt), Knöpfe. |
| `steps/joint/texts.ts` | Die Gründe von `JointRefusal`, `LostReason` und `NameError` in Worten. |
| `commands/builtin-joint.ts` | `joint.create`, `joint.rename`, `joint.delete`; `uniqueName` hängt eine Zahl an einen vergebenen Namen. Die Ablehnungen kommen als `fail` mit `details.refusal`. |
| `model/joint-edit.ts` | `previewJoint` rechnet die Lage ohne Schritt; `modelJointSolver` gibt dem Befehl die Engine. |
| `screens/main/use-joints.ts` | `useJointsInView`: nach jedem fertigen Neuaufbau `followJoints`, ohne Schritt für Rückgängig; die Ansicht zeichnet die Teile an diesen Lagen, die Zustände gehen in den Baum, die Systeme an die Zeichen. |
| `screens/main/tree-model.ts`, `TreeDocumentRow.tsx`, `JointsNode.tsx`, `use-joint-rows.tsx` | Der Ordner `folder:joints` je Komponente nach ihren Teilen (zugeklappt mit Anzahl), Zeilen `joint:<id>` mit Symbol der Art, Fehler („Bezug fehlt“, „Passt nicht“) oder Wert (52.12), Kontextmenü, F2, Entf mit Rückfrage. |
| `screens/main/joint-signs.ts`, `JointSigns.tsx` | Die Zeichen in der Ansicht: am Punkt der Seite a (fehlt sie, der Seite b), in Bildschirmlängen. Ruhig: Ring, Punkt und kurze Achse; deutlich bei Zeiger oder Auswahl: Karte mit Symbol, ganze Achse, Bogen oder Pfeile. Ein Klick wählt die Zeile. |

Das Anlegen ist ein Schritt für Rückgängig (Verbindung und Sprung zusammen). Esc, Rechtsklick und „Abbrechen“ beenden das Werkzeug, die Vorschau (`viewport.showMoved`) geht weg. Enter verbindet, auch wenn der Fokus auf „Andere Lage“ oder „Wie gebaut“ steht; Leertaste schaltet diese beiden. Fehlercode: `HC-MAIN-053`.

Tests: `tests/unit/steps/joint-tool.test.ts` (Klick, Paar, Schritte, Anfrage, Vorschau, Name, Ordner, Zeichen), `tests/e2e/specs/joints.spec.ts` (Tür mit Drehen, Tab, Rückgängig, Schublade mit „Wie gebaut“, Abbrechen, „Mehr“, „Bezug fehlt“, Umbenennen, Löschen, Speichern und Öffnen; beide Grafikpfade), Handbuchbilder `tests/e2e/specs/manual-screenshots-joints.spec.ts` mit dem Nachttisch aus `tests/e2e/support/manual-device.ts`.

## 52.12 Teile bewegen

Eine gewählte Verbindung (Zeile im Browser, Zeichen in der Ansicht oder ein Teil, das sie bewegt) bekommt oben links eine Leiste und in der Ansicht ihren Weg mit zwei Rauten für die Grenzen. Feste Regeln wie in 52.11: rein geometrisch (keine Masse, keine Kraft), genau eine Lage, an einer Grenze bleibt das Teil stehen; nichts entsteht von selbst.

**Dokument** (`protocol/parts/document/joints.json`, Format 6): `Joint.limits?: JointLimit[]` je Wert `{min?, max?, rest?}` in mm oder Grad wie `values`, `suppressed?: true`, `hidden?: true` (nur das Zeichen), `link?: {joint, ratio}` (folgt einer anderen Verbindung, `ratio` ≠ 0). Regeln in `document/joint-rules.ts` und gleich in `engine/src/model/joints.cpp` (`checkLinks`): Grenzen nur bei Arten mit Werten, `min ≤ max`, `rest` zwischen den Grenzen, Längen höchstens so groß wie das Modell (`model-limits.ts`); eine Verknüpfung nur zwischen Verbindungen mit einem Wert (Drehen, Schieben), ohne Ketten und ohne sich selbst. `withoutLostLinks` löst Verknüpfungen auf gelöschte Verbindungen. Gemeinsame Fälle: `tests/fixtures/engine/joint-cases.json`. Eine unterdrückte Verbindung hält nichts (`JointState` `suppressed`), ihre Teile bleiben, wo sie stehen.

| Datei | Aufgabe |
|---|---|
| `assembly/joint-drive.ts` | Die Rechnung ohne Oberfläche: `rangeOf`, `clampToLimits`, `restValuesOf`, `atRest`, `movable`; Verknüpfung: `leaderOf`, `followersOf`, `linkable`, `reachableRange` (Grenzen der Gruppe zusammen), `drivenValues`; `tidyValue` rundet auf 1e-6; `shownRange` (der Bereich des Reglers ohne Grenzen); `storedLimits`. |
| `model/joint-edit.ts` | `moveJoint`, `restJoints`, `setJointLimits`, `setJointsSuppressed`, `setJointsVisible`, `linkJoint`: je ein `commit`, also ein Schritt für Rückgängig, die Folgenden im selben Schritt; `previewValues` rechnet eine Lage ohne Schritt. |
| `model/motion-check.ts` | `checkMotion`: fährt eine Verbindung von Grenze zu Grenze (`stepCount`: Drehen alle 2°, Schieben in 60 Schritten, 8 bis 120), fragt je Schritt `inspect.interference` und sammelt Strecken je Paar. Es zählen nur Paare, deren Lage zueinander sich ändert. Abbrechbar, das Dokument bleibt unverändert. |
| `commands/builtin-joint.ts` | `joint.move` (`values`), `joint.toRest` (`ids`), `joint.setLimits` (`limits`, je Wert oder `null`), `joint.setSuppressed`, `joint.setVisible`, `joint.link` (`follows` oder `null`, `ratio`, Vorgabe 1). Ohne Engine `unavailable`. |
| `screens/main/use-joint-motion.ts` | Zustand der Leiste: Vorschau beim Ziehen (immer nur eine Anfrage zugleich), Schreiben beim Loslassen oder Enter, Esc setzt zurück, Prüfen, Abspielen (Hin und Zurück, nur Vorschau, `requestAnimationFrame`). |
| `screens/main/JointBar.tsx` | Die Leiste (`joint-bar`): Regler und Feld je Wert, Ruhelage, Bewegung prüfen, Abspielen mit Von, Bis und Dauer (0,5 bis 60 s), Fortschritt mit Abbrechen, eine Zeile für Meldungen. |
| `screens/main/joint-motion-marks.ts`, `JointLimitMarks.tsx` | Bogen oder Schiene im Raum der Seite a, Halbmesser bis zur fernsten Ecke des bewegten Teils; Rauten zum Ziehen und Tippen, hohl und gestrichelt ohne Grenze. `jointOfPart`: welche Verbindung ein Klick auf ein Teil zeigt (Seite b zuerst). |
| `screens/main/joint-motion-text.ts` | Zahlen mit Einheit und Dezimalzeichen der Sprache, `readNumber`. |
| `screens/main/JointLinkDialog.tsx` | Das Fenster „Verknüpfen“: Liste der möglichen Verbindungen und Verhältnis. |

Im Browser zeigt die Zeile einer Verbindung statt der Art den Wert, wenn sie nicht in der Ruhelage steht, dazu einen Knopf **Ruhelage** und ein Auge (`hidden`); das Kontextmenü hat **Unterdrücken**/**Einschalten** und **Verknüpfen …**/**Verknüpfung lösen**. Fehlercodes: `HC-MAIN-053` (eine Änderung schlug fehl), `HC-MAIN-054` (Bewegung prüfen schlug fehl).

Tests: `tests/unit/assembly/joint-motion.test.ts` (Grenzen, Ruhelage, Verknüpfung, Unterdrücken, Auge, Runden, Vorschau, Prüfen mit einer nachgebauten Engine, Abbrechen), `tests/e2e/specs/joint-motion.spec.ts` (Tür öffnet mit positiven Werten nach vorn, Regler, Feld und Grenzen, Bewegung prüfen findet, wo sie an die Seite stößt, Ruhelage, Abspielen, Schublade mit Bewegung prüfen; beide Grafikpfade; Auge, Unterdrücken, Speichern und Öffnen; dunkles Bild), Handbuchbilder in `manual-screenshots-joints.spec.ts`.

## 52.13 Explosionsansicht

Der Knopf **Explosion** der Ansichtsleiste zieht alles auseinander, was die aktive Komponente enthält: Teile und Körper. Es ist eine reine Ansicht. Verschoben werden nur die Matrizen der gezeichneten Körper; Netze, Dokument und Engine bleiben unberührt. Der Regler (0 bis 1, `t`) ist Zustand des Fensters und kein Schritt für Rückgängig.

**Der Plan** (`assembly/explode.ts`, ohne Oberfläche, einmal je Dokumentstand): Jedes Ding hat einen Mittelpunkt, halbe Kantenlängen, ein Elternding und ist frei oder fest. Auf jeder Ebene gilt:

- **Ohne Verbindung:** 0,6 × (Mittelpunkt − Mittelpunkt der Ebene). Der Mittelpunkt der Ebene ist der der festen Teile, sonst der aller. Was denselben Mittelpunkt hat, wird entlang +Z aufgereiht; das feste oder größte bleibt.
- **Mit Verbindung:** weg vom Partner um 0,6 × (halbe Diagonale des Teils + die des Partners); ein Ding, das selbst auseinandergeht, zählt dabei 1,6-fach. Ketten addieren sich.
- **Richtung einer Verbindung:** Schieben, Zylinder und Fest entlang Z des Verbindungskreuzes, Stift-Nut entlang X, Eben und Kugel vom Mittelpunkt des Partners weg.
- **Drehen:** Die Achse zählt nur, wenn der Abstand des Teilemittelpunkts von ihr höchstens `TURN_AXIS_SHARE` = 0,5 mal so groß ist wie die Reichweite des Teils quer zur Achse. Ein Bolzen oder Rad liegt bei etwa 0, eine Tür am Scharnier bei etwa 1; 0,5 ist die Mitte dazwischen. Sonst geht das Teil quer zur Achse von seinem Partner weg.
- **Klein auf groß** (`carriersOf`): Was keine Verbindung hat und nicht fest ist, gehört zu einem großen Ding derselben Ebene, wenn sein Volumen höchstens `SMALL_VOLUME` = 1/10 davon ist, seine mittlere Kantenlänge höchstens `SMALL_WIDTH` = 0,4 mal so groß (ein dünnes Brett hat wenig Volumen, ist aber nicht klein), sein Mittelpunkt entlang genau einer Achse außerhalb von dessen Kasten liegt und die Lücke höchstens so groß ist wie seine eigene Länge. Mehrere: das nächste, dann das größte, dann nach Kennung. Es macht dessen Bewegung mit (`partner`) und geht dazu entlang dieser Achse weg, um die Überlappung der Kästen plus den Weg, den eine Verbindung den beiden gäbe. Für den Mittelpunkt der Ebene zählt es nicht, die übrigen Dinge gehen also so auseinander, als gäbe es den Griff nicht.
- **Fest:** bleibt stehen, seine Körper gehen trotzdem auseinander. Ein Kind macht die Bewegung seines Elterndings mit.

Ob etwas verdeckt oder im Weg ist, wird nirgends geprüft; eine Reihenfolge oder Stufen gibt es nicht. Alles bewegt sich gleichzeitig und linear mit `t`.

**Dokument** (Format 7): `Occurrence.explode?` und `Body.explode?`, je `{x, y, z}` in mm für `t` = 1, im Raum der Komponente, in der das Ding liegt. Ein festes Vorkommen darf keinen Versatz haben. Regeln in `document/explode-offsets.ts` und gleich in `engine/src/model/document.cpp` und `joints.cpp`; gemeinsame Fälle in `tests/fixtures/engine/occurrence-cases.json`. Eine Komponente ohne eigene Lage speichert nichts selbst; ihr Versatz geht an jedes Ding in ihr. Ein Körper hat einen Versatz für alle Stellen seiner Komponente.

| Datei | Aufgabe |
|---|---|
| `assembly/explode.ts` | `planExplosion`, `displacementsAt` (Regler), `guideLinesOf`, `hangingOn` (was mitgeht), `jointExplodeAxis`. |
| `assembly/explode-scene.ts` | `explodeSceneOf`: Dokument, Lagen und Kästen der Körper → Plan; `depth` „one“ (erste Ebene mit mehreren Dingen) oder „all“; `draggedOffsets` rechnet einen Zug in den gespeicherten Versatz um. |
| `model/explode-edit.ts` | `setExplodeOffsets`, `resetExplodeOffsets`: je ein `commit`. |
| `commands/builtin-explode.ts` | `explode.setOffsets` (`occurrences`, `bodies`, je `offset` oder `null`) und `explode.reset`. Der Regler ist kein Befehl. |
| `screens/main/explode-view.ts` | `ExplodeView`: Zustand außerhalb von React, damit der Regler nicht das Fenster neu zeichnet; Gleiten (entfällt bei reduzierter Bewegung), `collapse` schließt sofort. |
| `screens/main/ExplodePanel.tsx`, `ExplodeHandles.tsx`, `ExplodeStatus.tsx`, `use-explode.ts` | Das Feld über der Leiste, die Pfeile (nur schieben) mit Wert, die Statuszeile, die Verdrahtung. |
| `viewport/three-guide-lines.ts` | `setGuideLines`: alle gestrichelten Linien als eine Ebene, eine Übertragung je Bewegung. |

**Echte Lagen:** Alles, was mit Lagen rechnet, arbeitet mit dem Dokument, nie mit der Ansicht. `buildKeyOf` erkennt Änderungen an Schritten, Parametern, Verbindungen und Lagen und schließt die Ansicht, ebenso jede Funktion (auch Messen), eine offene Skizze, das Wählen einer Ebene, eine laufende Bewegung und der Wechsel der aktiven Komponente. Analysen, Schnitt, Skizzen, Konstruktion, Verbindungszeichen und Grenzen sind solange aus, Einfügen ist gesperrt. Der Ursprung ist aus, solange der Regler über 0 steht (`isApart`, `use-origin-eyes.ts`); die Augen im Dokument bleiben. **Alles zeigen** nimmt die Körper, wie sie gezeichnet sind.

Tests: `tests/unit/assembly/explode.test.ts` (Bolzen, Rad, Tür, Schublade, Griffe, Körper, feste Teile, Mitnehmen, 300 Körper), `explode-scene.test.ts`, `tests/unit/screens/explode-view.test.ts`, `tests/unit/model/explode-edit.test.ts`, `tests/e2e/specs/explosion.spec.ts` (beide Grafikpfade, 300 Körper ohne neues Modell, dunkles Bild). Handbuchbilder in `manual-screenshots-joints.spec.ts`.

## 52.14 Animationen

Eine Animation ist eine benannte Liste von Bewegungen in der Zeit. Sie ändert das Modell nie: Gespeichert ist je Bewegung nur, was sich bewegt, wann, wie lange und wo es am Ende ist. Sie geht von dem aus, was bei ihrem Beginn gilt. Dieser Abschnitt beschreibt das Dokument und die Befehle, 52.15 das Berechnen und Abspielen.

**Dokument** (`protocol/parts/document/animations.json`, Format 8): `HalfCubeDocument.animations?: Animation[]` mit `{id, name, startView?, moves}`. Jede Bewegung hat `id`, `kind`, `start` und `duration` in ganzen Millisekunden und `even?: true` (gleichmäßig; ohne das Feld sanft). Ids tragen den Buchstaben `z`, Animationen und Bewegungen teilen den Zähler `nextId`.

| `kind` | Felder | Bewegt |
|---|---|---|
| `joint` | `joint`, `index`, `unit` (`mm` oder `deg`), `to` | einen Wert einer Verbindung |
| `place` | `part` (Vorkommen oder Körper), `offset`, `turn` (Einheitsquaternion) | ein Teil, das keine Verbindung führt |
| `explode` | `to`, `from?` (0 bis 1) | die Explosionsansicht |
| `fade` | `target` (Vorkommen oder Körper), `hidden` | ein Teil oder Körper verschwindet oder erscheint |
| `view` | `view` (gespeicherte Ansicht) | die Kamera |
| `turntable` | `by` in Grad | die Kamera rundherum |
| `text` | `text` | einen Text unten im Bild |

**Regeln der Prüfung.** `animationProblems` (`app/src/document/animations.ts`) und `checkAnimations` (`engine/src/model/animations.cpp`) prüfen dasselbe mit denselben Sätzen, nur Form und Grenzen: Format 8, höchstens 100 Animationen und 1000 Bewegungen je Animation, Dauer 0,1 bis 60 s, Ende spätestens nach 600 s, Name 1 bis 80 und Text 1 bis 200 Zeichen (Unicode-Zeichen, nicht Bytes), Drehung der Länge 1, Versatz im Modellraum, eine brauchbare Startansicht. Gemeinsame Fälle: `tests/fixtures/engine/animation-cases.json`, gelesen von `tests/unit/document/animations.test.ts` und `engine/tests/unit/animations_test.cpp`.

**Kein Fehler** sind ein fehlendes Ziel, Überschneidungen und Werte über den Anschlag einer Verbindung hinaus: Eine spätere Änderung am Modell kann sie jederzeit bringen. Eine Bewegung ohne Ziel bleibt gespeichert und gilt als verloren (`lostMoves`); eine unterdrückte Verbindung ist noch da. `settleJoints` räumt keine Bewegungen auf, und nichts sucht von selbst ein neues Ziel. Deshalb steht `unit` in der Bewegung: Auch ohne ihre Verbindung ist klar, ob ein Winkel oder ein Weg gemeint war, und wird eine Verbindung zu einer anderen Art, gilt die Bewegung als verloren, statt Millimeter als Grad zu lesen. `moveTargetKey` sagt, welche Bewegungen dasselbe Ziel haben; verknüpfte Verbindungen sind eines.

**Startansicht.** Die erste Bewegung mit Kamera (`view`, `turntable`) merkt sich die Kamera dieses Augenblicks in `startView`, danach bleibt sie. Mit der letzten geht sie wieder.

**Kein neues Modell.** `animations` steht in `MODEL_FREE_FIELDS` (`model/model-sync.ts`), und `withoutComponents` nimmt das Feld aus dem, was die Engine bekommt.

| Befehl | Wirkung (je ein Undo-Schritt) |
|---|---|
| `animation.create` | `name?`, `moves?`, `startView?`: eine Animation, leer oder mit ihren ersten Bewegungen. |
| `animation.rename`, `.duplicate`, `.delete` | `id`, dazu `name`. Die Kopie steht hinter dem Original und hat eigene Ids. |
| `animation.setStartView` | `id`, `startView?`: die gegebene Kamera, sonst die jetzige. |
| `animation.addMoves` | `id`, `moves`: eine oder mehrere Bewegungen hinten an die Liste. |
| `animation.editMoves` | `id`, `add?`, `ends?`: neue Bewegungen und neue Endwerte vorhandener Bewegungen zusammen, für das, was im selben Augenblick geschieht (Ruhelage). |
| `animation.changeMove` | `move` und die Felder, die anders werden. |
| `animation.deleteMove` | `move` |
| `animation.retargetMove` | `move`, `target`, `index?`: ein Ziel derselben Art, bei Verbindungen mit derselben Einheit. |

Die Arbeit macht `model/animation-edit.ts`: Jede Funktion prüft vor dem `commit` und nennt einen Grund (`AnimationRefusal`), wenn etwas nicht geht; ändert sich nichts, entsteht kein Undo-Schritt. Beim Einfügen eines Projekts bleiben seine Animationen zurück (`InsertFacts.animations`), der Bericht sagt es in einer Zeile. Beim Kopieren von Teilen gehen keine Bewegungen mit.

Tests: außer den genannten `tests/unit/commands/animation-commands.test.ts` (Undo-Schritte, Ablehnungen, Startansicht, keine Anfrage an die Engine) und `tests/unit/engine/animations-engine.test.ts` (gleiche Urteile bei 400 veränderten Dokumenten, Speichern und Öffnen, gleiche Bytes ohne Animation).

## 52.15 Animationen berechnen und abspielen

`app/src/animation/` rechnet aus einer Animation das Bild zu jeder Zeit und spielt sie ab, ohne React und ohne in das Dokument zu schreiben. Alles steht in den Koordinaten des Dokuments.

| Datei | Aufgabe |
|---|---|
| `stage.ts` | `stageOf({doc, frames, boxOf})`: was sich beim Abspielen nicht ändert (Plätze, Körper, Verbindungen je Raum, Explosionsplan). Einmal je Dokumentstand. `holdOf(teil)` sagt, warum ein Teil nicht frei ist: `fixed`, `joint` oder `null`. |
| `motion.ts` | `motionOf(stage, animation, doc?)`: die Animation mit allen Anfangswerten und den Hinweisen je Bewegung (`marks`). `frameAt(motion, zeit)`: nur Zahlen. |
| `picture.ts` | `pictureOf(motion, frame, loops?)`: Lage und Sichtbarkeit jedes Körpers, die wirklichen Werte der Verbindungen, Kamera und Text. |
| `track.ts`, `camera.ts` | Der Wert eines Ziels über der Zeit; die Kamera aus Ansichten und Drehteller. |
| `loops.ts` | Verbindungen in Schleifen vorrechnen (`loopTasksOf`, `computeLoop`, `LoopCourse`). |
| `player.ts`, `target.ts` | `AnimationPlayer` und die 3D-Ansicht als sein Ziel (`animationTargetOf(documentView)`). |

**Reihenfolge je Bild:** freie Lagen, Verbindungen, Explosion, Ausblenden, Kamera, Text. Freie Lagen zuerst, weil an einem freien Teil andere hängen können.

**Regeln**

- Eine Bewegung startet von dem Wert, der bei ihrem Beginn gilt. Überschneiden sich zwei desselben Ziels, gilt die später beginnende; beide tragen `overlap`. Vor der ersten Bewegung gilt das Modell.
- Verknüpfte Verbindungen sind ein Ziel und laufen in der Einheit der führenden (`driveGroup` in `assembly/joint-drive.ts`). Ein Wert über der Grenze bleibt an ihr stehen (`limit`), die nächste Bewegung startet von dort. Der gespeicherte Wert bleibt.
- Ein freies Teil: Seine Mitte läuft gerade, und es dreht sich auf dem kürzesten Weg um sie. Ist es fest oder führt es eine Verbindung, wirkt die Bewegung nicht (`fixed`, `jointed`).
- `from` der Explosion zählt nur bei der Bewegung, die zuerst beginnt, und gilt ab 0. Der Versatz kommt auf die bewegte Lage; was in einem Teil liegt, fährt in der Richtung heraus, in die das Teil gerade gedreht ist.
- Ausblenden in Teil und Körper und die eigene Durchsichtigkeit werden multipliziert.
- Ein Drehteller addiert seine Grade zu dem, was die Ansichten tun. Eine Fahrt zu einer Ansicht beginnt dort, wo die Kamera gerade steht, und endet genau in der Ansicht.
- Verlorene Bewegungen (`lost`), unterdrückte Verbindungen (`suppressed`) und solche ohne Bezug (`noReference`) wirken nicht und halten nichts auf.

**Schleifen.** Nur die Engine weiß, wo ihre Teile liegen, und ihre Antwort hängt davon ab, wo sie eben noch lagen. Darum wird vorgerechnet: 30 Stützstellen je Sekunde und an jedem Beginn und Ende einer Bewegung, nur solange sich eine Verbindung der Schleife bewegt, jede vom Ergebnis davor aus. Dazwischen wird gemischt. So ist das Bild einer Zeit vorwärts, rückwärts und im Video dasselbe. Eine Verbindung, die schon steht, wird gehalten, solange die Schleife es zulässt; sonst führt nur, was sich gerade bewegt. Kommt die Schleife nicht weiter, bleibt sie stehen, und die Bewegung trägt `reached` mit dem erreichten Wert. `LoopTask.key` ändert sich nur mit dem, was die Schleife bewegt; ein neuer Text rechnet nichts neu.

**Player.** `update(eingabe)` bei jeder Änderung und nach jedem `setBodies` (neue Körper kommen an ihrem Platz im Modell), dazu `play`, `pause`, `toggle`, `seek`, `toStart`, `toEnd`, `setRepeat`, `dispose`. `subscribe`/`get` melden den Zustand (`playing`, `waiting`, `computing`, `failed`, `cameraFree`, `marks` …), `onTime` jedes gezeichnete Bild, für Abspielkopf, Uhr und Text direkt im DOM. Die Zeit kommt von der Uhr: Reicht die Leistung nicht, fallen Bilder aus, die Zeit läuft richtig weiter. `play` wartet, bis die Schleifen gerechnet sind. Die Kamera gehört dem Nutzer bis zum ersten Abspielen oder Setzen des Kopfes und wieder, sobald er die Ansicht dreht. `animation: null` stellt alles zurück, die Kamera bleibt. `AnimationInput` nimmt ein Dokument, nie den Store; ein Test prüft, dass hier nichts den Store oder einen Befehl einbindet.

**Offen gelassen.** Skizzen und Konstruktionsgeometrie gehen nicht mit bewegten Teilen mit, wie in der Explosionsansicht.

Tests: `tests/unit/animation/picture.test.ts` (jede Regel), `loops.test.ts` (Viergelenk mit der echten Engine), `player.test.ts` (Uhr, Kamera, Store bleibt unberührt), `tests/e2e/specs/viewport-fades.spec.ts` (Ausblenden in der echten Ansicht, Zeit je Bild).

## 52.16 Video ausgeben

Der Knopf „Video ausgeben“ macht aus Animationen eine MP4-Datei (H.264, ohne Ton). Gerechnet wird Bild für Bild und nicht in Echtzeit: Ein langsamer Computer braucht länger, das Video ist genauso flüssig.

| Datei | Aufgabe |
|---|---|
| `screens/main/animation/VideoButton.tsx`, `VideoHost.tsx`, `video-model.ts` | Knopf, Fenster und was es ausrechnet: mögliche Auswahl, geschätzte Größe, Fortschritt mit Restzeit. |
| `screens/main/animation/video-export.ts` | `takeVideoSource(controller, ansicht)` hält Dokument und Ansicht beim Klick fest, `exportVideo` macht daraus das Video. |
| `animation/film.ts` | `filmOf(teile, bilderJeSekunde)`: welchen Moment jedes Bild zeigt. |
| `viewport/picture-view.ts` | `openPictureView`: die unsichtbare zweite 3D-Ansicht. |
| `screens/main/animation/text-painter.ts` | Zeichnet den Text ins Bild, im Aussehen von `text-look.ts`, das auch die Ansicht nimmt. |
| `video/` | Kodierer der Grafikkarte, sonst Software (`run.ts`, `webcodecs.ts`), eigener MP4-Schreiber (`mp4.ts`), Formate (`format.ts`). |
| `files/video-file.ts`, `desktop/src/files/video-main.ts` | Zieldatei: Speichern-Dialog, Schreiben in Stücken neben die Datei, erst am Ende an ihren Platz. |

**Die Bilder.** Bild i steht genau bei i / Bilder je Sekunde, nie hochgezählt. Das Ende einer Animation bekommt ein eigenes Bild, weil ein Abspieler das letzte Bild stehen lässt: Ohne es bliebe eine Tür einen Spalt offen. Es entfällt, wenn das nächste gezeigte Bild gleich aussieht (Beginn der nächsten Animation, nach der letzten der Beginn des Videos), damit ein Drehteller beim Wiederholen nicht stockt. 10 s bei 30 Bildern sind 301 Bilder, als geschlossene Runde 300.

**Die Ansicht.** `createPictureViewport` startet eine 3D-Ansicht ohne Platz im Fenster. Sie zeichnet nur, wenn `drawPicture` sie ruft, ohne `requestAnimationFrame` und ohne Zeitgeber, also auch bei minimiertem Fenster. `ViewGroup.shownContent()` liefert, was die sichtbare Ansicht zeigt: Stil, Himmel, Darstellung, Körper, Aussehen, Durchsichtigkeit, Skizzen, Gewinde. Raster, Ursprung, Auswahl, Griffe, Konstruktionsgeometrie, Analysen und Bewegungsspur fehlen. Jedes Bild ist das fertige Standbild mit allen Abtastungen, Pixel für Pixel wie im Fenster; ab 64 Körpern legen sich an Kreuzungen von Linien einzelne Pixel anders übereinander. Die Abtastungen unterscheiden sich nur in ihrer Verschiebung: `prepareFrame` läuft einmal je Bild, `drawPrepared` je Abtastung, und auf die Leinwand kommt nur die letzte. Umgebungsverdeckung und Spiegelungen rechnet jede Abtastung neu (`EVERY_SAMPLE` in `three-quality.ts`): Die Voreinstellung von three.js zählt die Animationsbilder des Browsers, und zwischen zweien davon entstehen hier viele Abtastungen. Die Ansicht ist immer 1280 × 720 CSS-Pixel groß und wird nur feiner gezeichnet, höchstens mit 3840 × 2160 Pixeln; Linien und Texte haben so in jeder Größe denselben Anteil am Bild. Von oben nach unten sieht man so viel wie in der sichtbaren Ansicht, die Seiten ergeben sich aus 16:9. Führt keine Bewegung die Kamera, gilt die beim Klick.

**Aufräumen.** `exportVideo` gibt am Ende immer Ansicht, Player und Zieldatei frei, auch nach Abbruch und Fehler. Der WebGL-Kontext wird sofort zurückgegeben, weil der Browser nur wenige zulässt und sonst die sichtbare Ansicht verlöre. Geht die Grafikkarte verloren, endet das Video mit einem Fehler: Anders als die sichtbare Ansicht baut sich diese nicht neu auf.

| Code | Wann |
|---|---|
| `HC-VIDEO-001` bis `-008` | Die Datei: Platz, Rechte, Pfad, in Benutzung, anderer Grund, zu groß, Kanal abgelehnt, vor dem Ende beendet (Texte in `files/video-failure.ts`) |
| `HC-VIDEO-009` | Größe, Bildrate oder Länge gehen nicht |
| `HC-VIDEO-010` | kein H.264-Kodierer für das Format |
| `HC-VIDEO-011` | auch der Kodierer ohne Grafikkarte ist ausgefallen |
| `HC-VIDEO-012` | ein Bild ließ sich nicht zeichnen, oder die zweite Ansicht startet nicht |
| `HC-VIDEO-013` | die Grafikkarte ging verloren |
| `HC-VIDEO-014` | die Engine hat die Bewegung einer Schleife nicht berechnet |

Tests: `tests/unit/animation/film.test.ts`, `video-model.test.ts`, `tests/unit/viewport/picture-view.test.ts`, `tests/unit/video/`, `tests/e2e/specs/animation-video.spec.ts` (Bilder der fertigen Datei neben dem Programm, Abbruch, verlorene Grafikkarte, Änderung am Dokument; `HALFCUBE_ANIMATION_SHOTS=<Ordner>` legt die Bilder ab). `tests/e2e/support/video.ts` liest die Datei ohne den eigenen Schreiber.

## 52.17 Teil aus einer Datei

Eine Komponente kann das Teil einer anderen Projektdatei bleiben („Teil aus Datei“). Ihr ganzer Inhalt ist eingebettet; das Dokument öffnet, rechnet und exportiert ohne die Datei. Geändert wird sie nur in ihrer Datei: Hier ist ihr Inhalt gesperrt. Im Code heißt das **link** und **linked part**; `JointLink` (verknüpfte Verbindungen, 52.10) ist etwas anderes.

**Stand:** Einsetzen als „Teil aus Datei“, „Neuen Stand holen“ und „Von der Datei trennen“ sind gebaut. Ob eine Datei einen neuen Stand hat und was im Dokument über ihren Ort steht, sagt 52.18.

**Dokument** (`protocol/parts/document/links.json`, Format 9): `HalfCubeDocument.links?: FileLink[]`.

| Feld | Inhalt |
|---|---|
| `component` | Die Komponente des Teils. Sie hat einen eigenen Raum (mindestens ein Vorkommen). |
| `document` | `documentId` der Datei. Daran wird sie wiedererkannt, nicht am Namen. |
| `digest` | `historyDigest` aus dem Manifest des eingebetteten Standes, 64 kleine Hexzeichen. |
| `file` | Dateiname mit Endung, nie ein Pfad. |
| `folder` | Ordner relativ zu diesem Projekt, mit `/`, höchstens zweimal `..` und nur am Anfang. Fehlt er, ist es derselbe Ordner. |
| `counter` | `nextId` der Datei in diesem Stand: Ein kleinerer Wert heißt älter oder ein anderer Weg. |

**Was zum Teil gehört, sagen die Ids.** Beim Einfügen bekommt alles eine Marke aus der Nummer der neuen Komponente (50.11): `h12` macht `mz`, sein Schritt 3 heißt `fmz3`. Die Marke wird nicht gespeichert, `partMark` rechnet sie aus. Darum hat dasselbe Ding der Datei nach jedem neuen Stand wieder dieselbe Id, und Verbindungen, Bewegungen und Auswahlsätze finden es wieder. Ein Teil in einem Teil trägt beide Marken (`hmz4`, `fmzez3`). `linkedParts(doc)` in `document/links.ts` antwortet: `owner(id)` das innerste Teil, `outer(id)` das äußerste, `home(komponente)` das Teil, in dem ihr Inhalt liegt.

**Regeln der Prüfung.** `linkProblems` (`app/src/document/links.ts`) und `checkLinks` (`engine/src/model/links.cpp`) prüfen dasselbe mit denselben Sätzen: Format 9, höchstens 1000 Links, je Komponente einer und nie die oberste, brauchbare Werte, kein Pfad und kein Gerätename in `file`, `folder` nur an Links des Dokuments selbst. Dazu: Alles mit der Marke eines Teils liegt in ihm, nichts anderes liegt darin, und keine Seite benutzt ein Material oder eine Darstellung der anderen. Gemeinsame Fälle: `tests/fixtures/engine/link-cases.json`, gelesen von `tests/unit/document/links.test.ts`, `tests/unit/engine/links-engine.test.ts` und `engine/tests/unit/links_test.cpp`. Kein Fehler sind zwei Teile aus derselben Datei. Einen Kreis (eine Datei, die sich selbst enthält) kann erst das Einsetzen erkennen.

### Die Sperre

`DocumentStore.commit` ruft bei jeder Änderung `linkedChange(vorher, nachher)` (`document/link-lock.ts`). Das ist die **eine** Stelle, die entscheidet; sie gilt für Befehle, Werkzeuge und Dialoge, auch wenn sie nicht gefragt haben. Bei einem Verstoß wirft sie `LinkedPartLocked` mit einem `LinkedRefusal`, und das Dokument bleibt, wie es war.

| Frei | Gesperrt |
|---|---|
| Name, Farbe, Auge und Elternkomponente des Teils | jeder Schritt, jede Skizze, jeder Körper, jeder Parameter und jede Gruppe darin |
| seine Vorkommen: einsetzen, bewegen, benennen, festhalten, löschen | Komponenten, Vorkommen und Verbindungen darin |
| Auge, Durchsichtigkeit und Handversatz von allem darin | seine Materialien und Darstellungen, auch ihre Benutzung an anderen Körpern |
| Verbindungen, Animationen, Auswahlsätze und Analysen des Dokuments, die auf das Teil zeigen | etwas hineinlegen; Schritte umordnen oder dazwischenschieben |
| das Teil als Ganzes löschen, der Link geht mit | die Rückschritt-Marke zwischen seine Schritte |
| eine unabhängige Kopie (`occurrence.copy`, `.makeIndependent`), sie hat keinen Link | seine Parameter und Maße in Formeln des Dokuments |

- **Rundung sperrt nicht.** Jede Übernahme rechnet alle Formeln neu. Weicht eine Zahl des Teils nur um Rundung ab (1e-9 relativ), setzt `linkedChange` die gespeicherte zurück, und die Änderung geht durch.
- **Rückgängig, Wiederholen und Laden** gehen nicht durch die Sperre: Sie bringen einen Stand zurück, der erlaubt war.
- **Die Erlaubnis.** Wer ein Teil absichtlich ändert (neuer Stand, Trennen), gibt `commit(doc, linkPermit(komponente))` mit. Sie gilt für eine Übernahme und dieses eine Teil. Ein Test führt die Liste der Dateien, die `linkPermit` benutzen dürfen.
- **Gelöste Verbindungen** schreiben ihr Ergebnis mit `withStoredJointResults`, das Lagen und Werte im Teil auslässt. Die Ansicht nimmt weiter `withJointResults`, damit Verbindungen darin sich bewegen lassen, ohne gespeichert zu werden.

**Vorher fragen.** Menüs, Tasten und Dialoge sollen nicht erst scheitern:

| Frage | Aufruf |
|---|---|
| Darf dieser Befehl mit diesen Parametern laufen? | `commands.linkedRefusal(id, params)` |
| Gehört das zu einem Teil aus einer Datei? | `lockedPart(doc, id)` |
| Nähme der Speicher dieses fertige Dokument an? | `linkedRefusal(vorher, nachher)` |
| Der Satz dazu | `linkedText(t, refusal)`, Texte in `main.linked.*` |

Die Registry fragt vor jedem Befehl `commands/linked-policy.ts`. Dort steht, welche Befehle ein Teil nennen dürfen. **Ein neuer Befehl ist gesperrt, sobald seine Parameter ein Teil oder etwas darin nennen, bis er in `ALLOWED` steht**, und `tests/fixtures/links/linked-commands.ts` muss ihn aufführen, sonst schlägt der Test fehl. Die Antwort eines gesperrten Befehls ist `refused` mit `details.reason: "linked"` und `details.linked`; `commandErrorText` übersetzt sie.

**Materialien** eines Teils sind nie geteilt. Wählt der Benutzer eines für einen anderen Körper, legt `materials/own-look.ts` eine gleiche Kopie für das Dokument an und nimmt sie beim nächsten Mal wieder.

### Die drei Aktionen

Jede Aktion hat wie das Einfügen (50.11) zwei Hälften: einen Plan als reine Funktion (`files/link-project.ts`) und eine Ausführung (`files/link-project-run.ts`), die die Engine das Ergebnis als Vorschau bauen lässt und es dann in **einem** Undo-Schritt übernimmt. Trennen ändert nichts an der Geometrie und braucht keine Vorschau. Die Typen stehen in `files/link-types.ts`, die Befehle in `commands/builtin-link.ts`.

| Aktion | Befehl | Plan | Ergebnis |
|---|---|---|---|
| Einsetzen | `linkedPart.insert` | `PlanLink` | `LinkPlan`: Dokument, Komponente, Vorkommen, `notes` (schon da, anderer Stand) |
| Neuen Stand holen | `linkedPart.takeOver` | `PlanTakeOver` | `TakeOverPlan`, danach `TakeOverStep` mit `report`, `accept()` und `cancel()` |
| Von der Datei trennen | `linkedPart.detach` | `PlanDetach` | `DetachPlan`: Dokument und die Teile darin, die Teile ihrer Dateien bleiben |

- **`TakeOverReport`** ist die Liste vor dem Übernehmen: geänderte, neue und entfallene Körper, mitgeänderte innere Teile, `losses` und Schritte, die neu rot sind. `losses` nennt, was sein Ziel verliert: Seite einer Verbindung, gelöschte Verbindung, Kopplung an eine andere Verbindung (`jointLink`), Bewegungen, Auswahlsatz, Analyse (`deleted`: Sie geht mit). Leer heißt: Jeder Bezug hält. `doubts` (fehlt, wenn leer) nennt Bezüge, die ihr Ziel behalten, aber **zu prüfen** sind (siehe „Dieselbe Nummer, ein anderes Ding“). Ob sich eine Schleife aus Verbindungen mit den neuen Maßen noch schließt, sagt die Liste nicht.
- **`SourceState`** sagt, wie die Datei zum eingebetteten Stand steht: `newer`, `same`, `sameContent`, `older` (Warnung), `otherProject` (neue Komponente und Marke, die Vorkommen ziehen um).
- **`LinkRefusal`** sind die Gründe des Einfügens und `itself`, `circle`, `unsafe_name`, `too_many_links`, `marker`, `not_linked`, `step_failed`.
- **Einsetzen als Teil aus Datei** macht alle Formeln unabhängig von der Dokumenteinheit (`withUnitsWritten`, 50.11), lässt die Verbindungen der Datei genau so im Teil, auch solche auf den Ursprung oder mit fehlendem Bezug, teilt keine Materialien mit dem Dokument und lässt die Auswahlsätze der Datei zurück. Sonst könnte das Dokument das Teil doch ändern.

**Neuen Stand holen, der Plan.** `planTakeOver` nimmt den alten Inhalt heraus und legt den neuen mit **derselben** Komponente an dieselben Stellen der Listen und der Zeitleiste. So entstehen dieselbe Marke und dieselben Ids.

| Bleibt | Kommt aus der Datei |
|---|---|
| Name, Farbe, Auge des Teils und seine Vorkommen | Schritte, Skizzen, Parameter, Formeln, Körper |
| Auge, Durchsichtigkeit und Handversatz der Dinge, die es noch gibt (`FREE` in `link-lock.ts`) | Komponenten, Vorkommen und Verbindungen darin |
| hier vergebene Namen (`Breite_2`) und Maßzahlen, nach Id | Materialien und Darstellungen |

- **Anderes Projekt** (`otherProject`): Dieselbe Zahl meint dort etwas anderes. Darum gibt es eine neue Komponente mit neuer Marke; alles, was auf den alten Inhalt zeigte, zeigt ins Leere statt zufällig auf etwas anderes. Nur die Vorkommen ziehen um. Ein Bezug auf den Ursprung eines Vorkommens gehört dem Dokument und hält weiter.
- **Dieselbe Nummer, ein anderes Ding** (`files/link-identity.ts`): Zwei Kopien, die getrennt weitergeführt wurden, geben dieselben Nummern an verschiedene Dinge. Dateien alter Versionen taten das nach einem Rückgängig auch.
  - **Bewiesen** (`otherThings`): Alle Dinge teilen einen Zähler. Ist eine Nummer im einen Stand ein Quader und im anderen eine Skizze, ein Körper eines anderen Schritts oder eine Linie einer anderen Skizze, trennten sich die Stände davor, denn keine Bearbeitung ändert das. Dann ist **alles ab dieser Nummer** etwas anderes, je Marke gezählt. Jeder Bezug darauf bekommt eine Nummer, die es nie geben wird, steht in `losses`, und kein späterer Stand belebt ihn wieder.
  - **Zu prüfen** (`doubtsBetween`): gleiche Art, aber Name **und** Inhalt anders, oder der Schritt steht auf etwas ganz anderem, oder das Ziel war weg und ist wieder da. Der Bezug bleibt und steht in `doubts`. Nur umbenannt oder nur andere Maße löst nichts aus.
  - **Nicht erkennbar:** gleiche Art, gleicher Name, gleiche Grundlage und kein Widerspruch davor. Das sieht aus wie eine Änderung der Maße.
- **Nur die Prüfsumme** (`sameContent`): Ist alles Eingebettete gleich, ändert der Plan nur den Link, und es wird nichts gebaut.
- **Kreis:** Enthält die gewählte Datei dieses Projekt, direkt oder in einer weiteren, lehnen Einsetzen und Holen ab. `through` nennt die Dateien dazwischen.
- **Marke der Zeitleiste vor dem Teil:** Dahinter wird nichts gebaut, also könnte niemand sagen, was verloren geht. Der Plan lehnt mit `marker` ab.
- **Teil in einem Teil:** Es kommt mit dem äußeren und ändert sich nur mit ihm. Nach dem Trennen des äußeren ist es ein eigenes Teil aus seiner Datei und behält seine doppelte Marke.

**Neuen Stand holen, die Ausführung.** `takeOver` baut den Plan als Vorschau und vergleicht in `files/link-report.ts` beide Dokumente samt dem, was die Engine daraus gebaut hat. Ein Verlust ist, was vorher hielt und nachher nicht; was schon gelöst war, wird nicht noch einmal genannt. Die Antwort `ready` steht, bis `accept()` oder `cancel()` gerufen wird, und **eines von beiden muss kommen**. `accept()` antwortet `changed` und übernimmt nichts, wenn das Dokument sich inzwischen geändert hat.

**Ein roter Schritt** des neuen Standes ist eines von zweien. Um es zu wissen, baut `takeOver` die Datei einmal für sich: Ist er dort auch rot, steht er in `failing`, und der Stand lässt sich übernehmen. Ist er dort gebaut, wäre das Teil nicht das der Datei, und die Antwort ist `step_failed`. Rot mit `mesh_missing` oder `shape_missing` zählt nicht: Die Engine hatte das Netz verdrängt, also wird es noch einmal geschickt und neu gebaut (höchstens dreimal, danach `failed`).

**Befehle.** `linkedPart.insert` und `linkedPart.takeOver` lassen den Benutzer die Datei wählen (`FileService.pickProject`); ein Aufrufer nennt nie einen Pfad. `takeOver` antwortet mit dem `TakeOverStep`, auch bei einer Ablehnung; `insert` und `detach` antworten dann `refused` mit `details.refusal`. Mit der Quelle `ui` belegt das Fenster die Vorschau selbst (`claimDialog`), für alle anderen tut es der Befehl.

**Tests:** `tests/unit/files/link-project.test.ts` (die Pläne), `link-identity.test.ts` (Nummern mit anderer Bedeutung, auch als Zufallstest), `embedded-formulas.test.ts` (gleiche Werte in jeder Einheit), `used-numbers.test.ts` (Zähler beim Speichern), `tests/unit/engine/link-meshes-engine.test.ts` (verdrängtes Netz), `tests/unit/commands/link-commands.test.ts` (die Befehle), `tests/unit/engine/link-project-engine.test.ts` (vier Verbindungen halten einen neuen Stand aus, jeder Verlust steht vorher in der Liste), `tests/unit/document/link-lock.test.ts` (die Sperre im Speicher), `tests/unit/commands/linked-part.test.ts` (jeder Befehl des Programms gegen ein Teil aus einer Datei), `linked-part-lock.test.ts` (dieselben Befehle ohne die Frage vorher), `tests/unit/engine/links-engine.test.ts` (gleiche Urteile bei 400 veränderten Dokumenten, Speichern und Öffnen, gleiche Bytes ohne Links). Das Dokument dafür baut `tests/fixtures/links/linked-document.ts`.

## 52.18 Wo die Datei eines Teils liegt

Das Dokument eines Teils aus einer Datei (52.17) kennt höchstens den Dateinamen und einen Ordner in der Nähe. Den vollen Ort kennt nur der Hauptprozess dieses PCs. Die Seite nennt und erfährt ihn nie: Sie nennt eine Datei mit den Feldern des Links oder mit einem **Schlüssel** (32 Hexzeichen, je Fenster), den ihr der Hauptprozess für eine gerade gesehene Datei gibt. Ein Schlüssel steht für **einen** gesehenen Stand mit Größe und Zeit.

**Stand:** Hauptprozess, Brücke und die Logik der Seite sind gebaut: Das Programm merkt sich den Ort jeder Projektdatei, die im Dialog gewählt und zur Datei eines Teils wurde, schreibt `folder` ins Dokument und sieht von selbst nach. Die Oberfläche zeigt das an (`screens/main/linked-part-model.ts`, `use-linked-parts.tsx`): Zeichen am Teil und ruhige Zeile unten nur bei „newer“, „onlineOnly“ und „missing“; jeden Zustand nennt ein eigener Satz in den Eigenschaften und im Doppelklick-Fenster, und das Importfenster sagt vor dem Verbinden, was nach `writtenPlace` im Projekt stehen wird. In der Demo ist `links` null.

| Datei (`desktop/src/files/`) | Aufgabe |
|---|---|
| `source-path.ts` | Pfade nur als Text: was ein Projekt nennt, prüfen (`nearPlace`), und was hineingeschrieben werden darf (`folderFor`) |
| `source-memory.ts` | Das Gedächtnis: `linked-files.json` bei den Sitzungsdaten, also im lokalen Ordner und nie im wandernden Profil. Jede Deinstallation entfernt `linked-files.json` samt Resten eines abgebrochenen Schreibens, weil darin volle Pfade stehen (`remove-saved-steps.cjs`, `SessionCleanup.cs`); der Ordner `session` bleibt |
| `source-probe.ts` | Nachsehen: jeden Abschnitt des Pfads, Größe und Zeit, dann höchstens den Dateianfang |
| `source-files.ts` | Setzt die drei zusammen und beantwortet die Anfragen |
| `user-input.ts` | Die letzte Eingabe des Benutzers je Fenster, wie der Hauptprozess sie selbst sieht |
| `node-ports.ts` | `nodeProbeFs` und `nodeDrives` (Art der Laufwerke, Ordner der Cloud-Dienste) |

**Die Anfragen** (`app/src/files/source-types.ts`, `files.sources` der Brücke; in der Demo fehlt sie):

| Aufruf | Antwort |
|---|---|
| `look({ token, links, asked })` | je Link ein `SourceLook`. `asked: true` nur als direkte Folge eines Klicks. |
| `remember({ source, document, digest })` | merkt sich Ort und Stand. Nur rufen, wenn das Manifest der Datei genau dieses `document` nennt. |
| `folders({ token, from?, files })` | je Datei, was in `FileLink.folder` gehört. Berührt kein Laufwerk. |
| `read(source)` | die ganze Datei. Nur nach einem Klick. |
| `open(source)` | öffnet die Datei als Projekt des Fensters, mit Schlüssel und Sperrdatei wie nach dem Dialog. Nur nach einem Klick. |

**Ohne Klick** wird nur eine Datei angesehen, für die alles gilt: an diesem PC gewählt oder bestätigt; der gemerkte Ort passt zu dem, was der Link über den Ordner sagt; ein eigenes Laufwerk; kein Ordner eines Cloud-Dienstes; kein Link des Dateisystems auf dem Weg. Sonst kommt `notLooked` mit dem Grund. Einen Ort, den nur das Projekt nennt, berührt das Programm ohne Klick **nie**. Wurde ein Projekt samt seinen Dateien kopiert, passt der gemerkte Ort nicht mehr, und es fragt lieber, statt über die alte Datei zu berichten.

**Nach einem Klick** gilt der Reihe nach: der gemerkte Ort, der vom Projekt genannte, ein anderer gemerkter Ort dieser Datei. Durch einen Link des Dateisystems geht es auch dann nur, wenn schon die Auswahl im Dialog durch ihn führte.

**Was als Klick zählt.** `asked: true`, `read` und `open` sagt die Seite, und eine übernommene Seite kann alles sagen. Darum zählt nur eine Eingabe, die der Hauptprozess selbst sieht (`user-input.ts`: `input-event` des Fensters und seiner Bereichsfenster, dazu eine Auswahl im Dialog des Systems). `element.click()` aus einem Skript erzeugt keines. Taste oder Maustaste gelten 10 s (`JUST_NOW_MS`). Sonst wird aus `asked: true` ein Nachsehen ohne Klick, und `read` und `open` antworten HC-FILE-001 mit `ECANCELED`.

| Je Eingabe | Grenze |
|---|---|
| Nachsehen mit `asked` | 3 Anfragen (`LOOKS_PER_INPUT`) |
| `open` | 1 Datei |
| `read` mit einem Schlüssel aus einem Nachsehen mit Klick oder aus dem Dialog | jeder Schlüssel einmal, bis 10 min nach der letzten Eingabe (`PRESENT_MS`). So holt ein Klick alle neuen Stände: `takeOverAll` sieht zuerst für alle nach. |
| `read` mit einem anderen Schlüssel | 1 Datei |

**Wie weit ein Projekt führt.** Ein Ort, den nur ein Projekt nennt, liegt höchstens zwei Ordner über ihm (`surroundings`). Wird ein Projekt von dort geöffnet, gilt für alles, was es nennt, weiter dieselbe Grenze (`Observation.within`), sonst käme man Schritt für Schritt über das ganze Laufwerk. Die Grenze steht auch im Gedächtnis (`within`) und in der Sicherung (`originalWithin`). Wählt der Benutzer die Datei im Dialog, fällt sie weg.

**Was bleibt:** Der Hauptprozess sieht, dass geklickt wurde, nicht worauf. Eine übernommene Seite kann einen echten Klick für eine Datei in dieser Umgebung nutzen. Löst ein Hilfsprogramm einen Knopf ohne Taste und Maus aus, sieht das Programm nur so nach wie ohne Klick; „Datei auswählen“ geht immer.

**Zwei Stufen.** Stimmen Größe und Zeit mit dem Gedächtnis überein, wird nichts gelesen (`unchanged`, mit der Prüfsumme von damals). Sonst kommt der Anfang der Datei (`head`, 66 KiB). Darin steht immer das ganze `manifest.json`: Es ist der erste Eintrag und nicht gepackt. Gelesen wird es in der Seite, nicht im Hauptprozess.

**Was ein Projekt nennen darf** (`nearPlace`): höchstens zwei Ordner nach oben, dann nur hinunter, nie über die Wurzel hinaus, Endung `.hcube`. Jeder Name wird mit `fileNameFault` geprüft, dazu `CONIN$` und `CONOUT$`. Pfade zerlegt `placeOf` nach Zeichen, nicht `node:path`: `path.win32.isAbsolute("C:x.hcube")` sagt `false`, und `resolve` landet trotzdem anderswo.

**Was ins Projekt geschrieben wird** (`folderFor`): nur ein Weg innerhalb eines gemeinsamen Ordners. Nicht, wenn nur das Laufwerk oder die Freigabe gemeinsam ist, wenn der gemeinsame Ordner der Benutzerordner oder einer darüber ist, oder wenn ein Name des Weges den Benutzer- oder Rechnernamen enthält (auch als Teil eines Wortes) oder eine Kurzform wie `ANNAMU~1` ist. Dann steht nur der Dateiname im Projekt. **Der Dateiname selbst wird nicht geprüft**: Wer eine Datei nach sich benennt, gibt diesen Namen weiter.

**Laufwerke, die nicht antworten.** Node führt Dateizugriffe auf wenigen gemeinsamen Threads aus, und ein hängender Aufruf gibt seinen erst zurück, wenn das System aufgibt. Darum: höchstens zwei Dateien zugleich; nach 2 s heißt es `unreachable`; solange ein Aufruf auf einem Laufwerk hängt, startet dort kein zweiter. Hängen beide Plätze, heißt es für alle übrigen `busy`.

**Laufwerksart und Cloud.** Node zeigt ein Netzlaufwerk mit Buchstaben erst am aufgelösten Pfad, also nach dem Berühren. `nodeDrives` fragt darum Windows über einen kurzen PowerShell-Aufruf (`GetDriveType`) und liest dabei die Ordner der Cloud-Dienste aus `SyncRootManager`. Die Antwort gilt zehn Minuten. Kommt keine, sieht das Programm nur auf Klick nach; das gilt immer außerhalb von Windows. Eine Datei, deren Inhalt nur online liegt, wird am belegten Platz erkannt (0 bei mehr als 4 KiB Größe, im Cloud-Ordner auch weniger als die Größe) und beim Nachsehen nicht gelesen (`onlineOnly`): Schon ein Byte kann die ganze Datei herunterladen.

**Tausch zwischen Prüfen und Lesen.** Nach dem Öffnen müssen Art, Größe, Zeit und Kennung der Datei die geprüften sein, sonst beginnt das Nachsehen einmal neu. Auf Servern zählt die Kennung nicht.

**Protokoll und Fehlerberichte** nennen weder Ordner noch Dateinamen: Meldungen tragen nur den Systemcode, `read` antwortet mit leerem `path`, und die Prüfung der Anfragen wiederholt keinen Wert.

**Die Auswahl der Datei.** `FileFlow.pickProject` ruft `files.open({ projectOnly: true })`. Der Dialog zeigt nur Projektdateien; eine andere, dort eingetippte Datei wird ungelesen mit HC-FILE-003 abgelehnt. Größe und Zeit werden **vor** dem Lesen genommen, damit eine Änderung währenddessen später auffällt. Gemerkt wird der Ort erst, wenn die Datei die eines Teils ist: `linkProject` und `takeOver` rufen dann `SourceFile.isFileOf(component)`. Eine Datei, die nur im Importfenster angesehen oder als Kopie eingefügt wurde, merkt sich das Programm nicht.

**Gleicher Name, anderer Ort.** Ohne `folder` sagt der Link nicht, wo die Datei liegt: neben dem Projekt, auf einem anderen Laufwerk oder auf einem Server. Eine Sicherungskopie auf `D:` sähe im Projekt genauso aus. Darum zählt eine gelesene Datei nur dann für ein Teil, wenn der Ort feststeht: Sie wurde mit dem Schlüssel gelesen, den das Nachsehen für dieses Teil bekam, sie wurde für dieses Teil gewählt (`isFileOf`), oder der Link nennt einen Ordner und `folders` nennt für sie denselben. Zwei Teile, deren Links in Dokument, Datei und Ordner gleich sind, haben einen gemeinsamen Eintrag; für beide gilt der zuletzt gemerkte Ort.

### Der Ordner im Dokument

`FileLink.folder` ist nur ein Hinweis für den Fall, dass ein Projekt samt seinen Dateien umzieht. Ohne ihn geht alles genauso.

| Wann | Was geschieht |
|---|---|
| Datei gelesen (`FileFlow.readProject`) | `SourceFile.place` sagt, was im Projekt stehen wird. `writtenPlace(source)` (`files/link-place.ts`) macht daraus Dateiname, Ordner und Grund für die Anzeige **vor** dem Verbinden. |
| Verbinden, neuer Stand | Der Plan nimmt `place` gleich in den Link auf. |
| erstes Speichern, „Speichern unter“ | Der Ort des Projekts ist erst nach dem Dialog bekannt. Darum fragt `doSave` nach dem Schreiben `folders({ token: neu, from: alt })`, noch bevor der alte Schlüssel freigegeben wird. Gefragt wird nach den Links **aller Stände**, auch derer, die nur Rückgängig oder Wiederholen zurückbringt, höchstens 1000 je Anfrage. Nur wenn sich ein Ordner ändert, wird die Datei **ein zweites Mal** geschrieben. Weiß der PC den Ort nicht, fällt `folder` weg. |
| Klick auf „Nachsehen“ | Für gefundene Dateien wird `folder` im Dokument berichtigt. In die Datei kommt es mit dem nächsten Speichern. |

`DocumentStore.settleLinkFolders` schreibt die Ordner. Es kann nur `folder` an Links des Dokuments selbst ändern und braucht darum keine Erlaubnis der Sperre (52.17). Es macht keinen Undo-Schritt, gilt für jeden Stand in Rückgängig und Wiederholen, und ein gespeichertes Dokument bleibt gespeichert. Für Zuhörer ist es ein `join`. Schlägt das zweite Schreiben fehl, liegt trotzdem ein ganzes Projekt auf der Platte; das Dokument gilt dann als geändert, und das nächste Speichern holt es nach.

### Nachsehen

`LinkWatch` (`app/src/files/link-watch.ts`) weiß, wie die Dateien der Teile stehen. `getFileServices(...).links` hält ihn, `useLinkWatch` liest ihn; in der Demo ist er `null`. Er merkt sich, **was in einer Datei gesehen wurde**, nicht ob ein Teil aktuell ist. Das folgt aus dem Dokument: Rückgängig nach einem neuen Stand bringt den Hinweis zurück, ohne noch einmal nachzusehen.

- **Von selbst:** wenn das Modell des geöffneten Dokuments gerechnet und gezeichnet ist (`whenShown` in `files/host.ts`), und wenn das Fenster den Fokus bekommt, höchstens alle 30 s. Kein Dateiwächter. Ohne Teile aus Dateien fragt er nie. Gemessen im echten Programm mit zehn Teilen aus Dateien, je zehnmal: Bild nach 497 ms mit und 493 ms ohne Nachsehen (Median).
- **Auf Klick:** `look()` oder der Befehl `linkedPart.look`, für alle Teile gemeinsam. Der Klick bestätigt die Orte, die das Projekt nennt.
- **Anderes Dokument geöffnet:** Eine späte Antwort zählt nicht mehr.

| `state` | Bedeutung |
|---|---|
| `unseen` | nichts bekannt; `why` nennt den Grund (`notYet` oder einer aus `NotLooked`) |
| `current`, `newer` | derselbe Stand wie im Teil, ein anderer |
| `onlineOnly` | geändert, der Inhalt liegt nur in der Cloud |
| `missing`, `unreachable`, `unreadable`, `refused` | keine Datei, keine Antwort des Laufwerks, kein Leserecht, abgelehnter Ort |
| `damaged`, `otherProject` | kein Projekt, ein anderes Projekt unter diesem Namen |

**Den Dateianfang** liest `readSourceHead` (`files/source-head.ts`). Es nimmt nur genau die Form an, die das Programm schreibt: erster Eintrag `manifest.json`, ungepackt, unverschlüsselt, höchstens 64 KiB, richtige Prüfsumme, gültiges UTF-8 und JSON. Weiter gehen nur `documentId` und `historyDigest`. Ein gefälschter Anfang kann höchstens einen falschen Hinweis auslösen, denn vor dem Übernehmen liest die Engine die ganze Datei.

**Neuen Stand holen ohne Dialog:** `linkedPart.takeOver` mit `known: true` liest die Datei, die der Link nennt, und antwortet wie sonst, oder mit `noFile` und dem Zustand des Teils. Ohne `known` wählt der Benutzer die Datei; das ist auch der Weg für „Datei suchen“. Hat eine gefundene Datei denselben Stand, aber einen anderen Namen oder Ordner, ändert sich nur der Link (`sameContent`).

**Die Datei eines Teils öffnen:** `linkedPart.openFile` (`LinkWatch.openFile`, `FileFlow.openSource`) öffnet sie anstelle des offenen Dokuments und antwortet mit `OpenFileStep`. Zuerst wird nachgesehen: Fehlt die Datei oder liegt etwas anderes dort, kommt `noFile` mit dem Zustand des Teils, noch vor der Frage nach dem Speichern. Danach läuft es wie „Öffnen“: Frage, Sperrdatei, Lesen. Geht es dann doch nicht, wird noch einmal nachgesehen, und das offene Dokument bleibt. Im Hauptprozess (`FileService.openSource`) prüft jedes Lesen dieser Datei den Weg Name für Name, auch nach „Trotzdem öffnen“, und wo sonst der volle Pfad steht, steht nur der Dateiname, auch nach dem Speichern. In der Demo gibt es den Befehl nicht.

**Alle neuen Stände:** `takeOverAll(decide, stopped)` geht die Teile nacheinander durch. `decide` zeigt die Liste eines Teils und antwortet `accept`, `leave` oder `stop`. Jedes Teil ist ein eigener Undo-Schritt. Hat sich am Teil nichts geändert, wird ohne Frage nur die Prüfsumme nachgeführt. Mehrere Teile aus einer Datei lesen sie einmal. `stopped` sagt, ob der Benutzer den Lauf beendet hat, auch wenn gerade keine Liste offen ist. Gefragt wird vor und nach jedem Teil und nach dem Lesen seiner Datei; das Teil, an dem der Lauf dann ist, bleibt, wie es ist, und steht in `left`, und das Ergebnis meldet `stopped: "user"`.

**Tests der Seite:** `link-watch.test.ts` mit `link-world.ts` (Dateifluss, Befehle und Hauptprozess echt, Laufwerke gedacht), `source-head.test.ts` (jeder falsche Anfang), `tests/e2e/specs/linked-watch.spec.ts` (im echten Programm).

**Tests des Hauptprozesses** (`tests/unit/files/`): `source-path.test.ts` (jeder Weg hinaus, erzeugte Pfade, kein Benutzername), `source-probe.test.ts` (Reihenfolge, Links, Tausch, hängende Laufwerke), `source-files.test.ts` (ohne und nach Klick, Gedächtnis, keine Orte in Antworten und Protokoll), `source-disk.test.ts` (echte Platte, Junction, echtes Projekt), `files-ipc.test.ts` (Prüfung der Anfragen). Den gedachten PC dafür baut `source-helpers.ts`.

# 53 Handbuch und Hilfe im Programm

Das Handbuch für die Benutzer gibt es drei Mal: als PDF, als HTML-Seite zum Offline-Lesen und als Hilfe im Programm, die dieselbe HTML-Seite in einem Bereich neben der 3D-Ansicht zeigt. Alle drei kommen aus denselben zwei Markdown-Dateien. Dieses Kapitel beschreibt den Bau, die Auslieferung und die Hilfe im Programm; was im Handbuch stehen soll, regelt dieses Handbuch nicht.

## 53.1 Überblick

```mermaid
flowchart LR
  MD["Markdown, Bilder, Clips<br/>docs/handbuch/de und en"] --> PDF["PDF<br/>scripts/docs-pdf"]
  MD --> HTML["HTML-Handbuch<br/>scripts/docs-html/build.mjs"]
  HTML --> DEV["_build/handbuch-html/de und en"]
  HTML --> INS["resources/handbuch/de und en<br/>im installierten Programm"]
  DEV --> SERVE["Hauptprozess<br/>app://halfcube/handbuch/sprache/"]
  INS --> SERVE
  SERVE --> FRAME["Bereich neben der 3D-Ansicht<br/>app/src/help/HelpPanel.tsx"]
  SERVE --> CARD["Karten an den Werkzeugen<br/>holen die Clips"]
```

*Abbildung 53.1: Vom Markdown zur Hilfe im Programm.*

| Teil | Ort | Aufgabe |
|---|---|---|
| Quelle | `docs/handbuch/de/HANDBUCH.md`, `docs/handbuch/en/HANDBOOK.md`, daneben `bilder/` und `clips/` | Text, Bilder und die Clips der Werkzeuge. Beide Sprachen nummern ihre Abschnitte gleich. |
| HTML bauen | `scripts/docs-html/` | `build.mjs`, `anchors.mjs`, `check-anchors.mjs`, `clip-figures.mjs`, `clips.mjs`, `cross-refs.mjs`, `page.mjs`, `README.md` (53.2 bis 53.4). |
| Ausliefern | `desktop/src/manual-serve.ts`, `desktop/src/manual-path.ts`, `serveManual` in `desktop/src/main.ts`, das Plug-in `manualFiles` in `vite.config.ts`, `manualResponseHeaders` in `config/security.ts` | Der Hauptprozess und der Entwicklungsserver geben das Handbuch aus dem Programm heraus (53.5). |
| Hilfe | `app/src/help/` | Bereich, Karten an den Werkzeugen, Einführung und Hinweise (53.6). |
| Tests | `tests/unit/docs/`, `tests/unit/help/`, `tests/e2e/specs/help-panel.spec.ts`, `live-helper.spec.ts`, `manual-clips.spec.ts` | 53.8. |

## 53.2 Das HTML-Handbuch bauen

| Befehl | Wirkung |
|---|---|
| `npm run build:manual` | `node scripts/docs-html/build.mjs`: schreibt `_build/handbuch-html/<de\|en>/`. Optionen: `--out-dir`, `--lang de\|en`, `--channel`, `--version-id` (fünf Zahlen), `--version-file`. |
| `npm run build:clips` | `node scripts/docs-html/clips.mjs`: macht aus den Rohaufnahmen die Clips (53.4). |
| `npm run check:manual-anchors` | `node scripts/docs-html/check-anchors.mjs`: prüft die Abschnittskennungen (53.3). |
| `npm run check:manual` | `node scripts/docs-pdf/check-manual.mjs`: prüft das Benutzerhandbuch vor dem Rendern (Bilder da, beide Sprachen gleich, Abbildungsverweise tragen die Nummer, nichts Internes im öffentlichen Text). |

`build.mjs` nimmt dieselbe Markdown-Datei und denselben Renderer wie das PDF (`renderBody` und `parseFrontMatter` aus `scripts/docs-pdf/render.mjs`); Version und Datum kommen wie dort aus `version.txt`. Ergebnis je Sprache, ein Ordner, der ohne Server von der Platte (`file://`) läuft:

| Datei | Inhalt |
|---|---|
| `index.html` | das ganze Handbuch auf einer Seite, mit Navigation an der Seite, hell und dunkel |
| `anchors.json` | jede Kennung einer Überschrift: `{ format, lang, version, anchors: [{ id, depth, number, title }] }` |
| `manual.css`, `manual.js` | Stil und ein kleines Skript (Kontrastmodus, geöffnetes Kapitel der Navigation, die Clips) |
| `fonts/`, `assets/` | Geist und Geist Mono mit `OFL-LICENSE.txt`, die Wortmarke in beiden Farbsätzen |
| `bilder/` | die Bilder, wie sie sind; Breite und Höhe der PNG stehen als Attribute im HTML (Aufnahme mit Skalierung 2, gezeigt in halber Größe; der Titel `1x` im Markdown kennzeichnet ein Bild mit Skalierung 1) |
| `clips/` | `docs/handbuch/<sprache>/clips/<id>.webm`, nur Dateien, die `CLIP_NAME` erlaubt (`^[A-Za-z0-9][A-Za-z0-9-]*\.webm$`) |

Außerdem schreibt der Lauf `manifest.json` (Sprachen, Zahl der Kennungen und Bilder). Das Skript bricht ab, wenn die Seite etwas von außerhalb ihres Ordners laden würde (`verifyPage`: Verweise nach außen, CSS aus dem Netz, doppelte oder fehlende Kennungen), wenn ein Bild ein Netzverweis ist oder außerhalb des Handbuch-Ordners liegt, wenn ein Mermaid-Diagramm im Text steht (der HTML-Bau hat kein Skript dafür) und wenn eine Clip-Marke keine Datei hat. Die Seite trägt ihre eigene Content-Security-Policy (`CONTENT_SECURITY_POLICY` in `page.mjs`: nur der eigene Ordner, kein `unsafe-inline`), deshalb kommt alles aus `manual.css` und `manual.js`, nichts inline.

**Querverweise.** Verweise im Text wie „Abschnitt 7.12“, „Abschnitte 7.3 und 7.4“ oder „Kapitel 9“ (englisch „section 7.12“, „sections 7.3 and 7.4“, „chapter 9“) macht `cross-refs.mjs` (`linkCrossReferences`) im HTML zu Links auf `#s-7-12`. Nur die Nummern sind der Link (`<a class="xref">`), und nur im Text: nicht in Code, vorformatierten Blöcken, Überschriften, vorhandenen Links und Zitaten in Anführungszeichen („Abschnitt 2 hinzugefügt“ ist eine Meldung des Programms, kein Verweis). Der Schritt läuft in `renderManual` hinter `renderBody`; das PDF kennt ihn nicht und bleibt unverändert. Nennt ein Verweis einen Abschnitt, den das Handbuch nicht hat, bricht der Bau ab und nennt die Stelle: Das Markdown ist dann falsch, nicht der Link. Im Rahmen des Bereichs gilt `<a href="#s-7-12">` ohne weiteres: Die Adresse ändert sich nur im Rahmen, und `HelpPanel.tsx` erfährt den neuen Abschnitt über `hashchange` (`reportShown`). Geprüft in `tests/unit/docs/manual-cross-refs.test.ts`.

**Anzeige.** `index.html?theme=light` und `?theme=dark` erzwingen eine Farbe, sonst gilt die Einstellung des Systems. Mit `?embed=1` zeigt die Seite sich für den Bereich im Programm: keine Seitennavigation (das Programm setzt `data-toc` am Wurzelelement, wenn der Leser das Inhaltsverzeichnis will), engere Schrift.

**Im Installer.** `scripts/build-installer.ps1` ruft `build.mjs --out-dir <…>/handbuch --channel <Kanal>` (und `--version-id`, wenn gesetzt), prüft, dass je Sprache `index.html` und `anchors.json` da sind, und packt den Ordner mit `--extra-resource` nach `resources\handbuch\de` und `resources\handbuch\en` des Programmordners; danach prüft es, dass `resources\handbuch\<sprache>\index.html` im verpackten Ordner steht. `docs\handbuch`, `scripts\docs-html`, die Schriften, `render.mjs` und `theme.json` des PDF-Baus und die Wortmarke gehen in den Stempel des Programmordners ein.

## 53.3 Abschnittskennungen und die Tabelle des Programms

Dieselbe Regel für beide Sprachen, in `scripts/docs-html/anchors.mjs`:

| Überschrift | Kennung |
|---|---|
| `# 7 …` | `s-7` |
| `## 7.12 …` | `s-7-12` |
| `### Titel` ohne Nummer unter 7.12 | `s-7-12--titel` (Schlagwort des Textes, sprachabhängig; Code verweist nie darauf) |

Doppelte Schlagwörter unter einem Abschnitt bekommen `-2`, `-3` …; eine Nummer, die in einem Handbuch zweimal vorkommt, ist ein Fehler. Eine Kennung ändert sich, wenn ein Abschnitt eine andere Nummer bekommt.

`app/src/help/manual-anchors.ts` ist die einzige Tabelle, die Hilfethemen auf Kennungen abbildet (`MANUAL_ANCHORS`, `manualAnchor(topic)`). Code nennt ein Thema, nie eine Nummer. Die Datei muss reine Daten bleiben (kein Import), weil `check-anchors.mjs` sie unmittelbar lädt. `npm run check:manual-anchors` (und `tests/unit/docs/manual-anchors.test.ts`) schlägt fehl, wenn eine Kennung der Tabelle in einem der beiden Handbücher fehlt oder wenn die nummerierten Kennungen beider Sprachen nicht dieselben sind. Ein Handbuch umzunummerieren heißt also: die Tabelle anpassen; die Prüfung zeigt, was.

`app/src/help/help-context.ts` sagt, welches Thema zum Augenblick gehört (`helpTopicFor`): ein offenes Fenster zuerst (Einstellungen, Parameter, Import, Export), dann ein laufender Befehl, dann das Skizzenwerkzeug, dann die Skizze, sonst das Hauptfenster. `COMMAND_TOPIC` bildet die Befehle der Körper-Werkzeuge ab (ein Befehl ohne Eintrag zeigt die Übersicht der Gruppe, `bodyFunctions`), `SKETCH_TOOL_TOPIC` die Skizzenwerkzeuge (ein Werkzeug ohne Eintrag zeigt „Zeichnen“, `drawing`). `help-context.ts` rechnet rein; das Hauptfenster gibt die Tatsachen hinein.

`app/src/help/tool-topics.ts` (`furtherToolTopic`) kennt die Abschnitte der übrigen Werkzeuge der Werkzeugleiste: der Gruppenmenüs, der Konstruktionsgeometrie (Präfixe `constructionPlane-`, `constructionAxis-`, `constructionPoint-`) und des Knopfs „3D drucken“. Mehrere Werkzeuge dürfen sich einen Abschnitt teilen (Quader, Zylinder, Kugel und Torus in 9.21). `toolHelpTopic` fragt erst `help-context.ts`, dann diese Tabelle; was F1 bei einem laufenden Befehl zeigt, ändert sich dadurch nicht.

## 53.4 Clips der Werkzeuge

Jedes Werkzeug mit Karte kann einen kurzen Clip haben: `docs/handbuch/<sprache>/clips/<id>.webm`. Er wird aus dem echten Programm aufgenommen, nie gezeichnet.

**Aufnehmen.** `tests/e2e/specs/manual-clips.spec.ts` startet das gebaute Programm in einem festen Fenster von 1280 × 800, macht die Schritte des Werkzeugs auf erfundenen Daten mit einem sichtbaren Zeiger (Hilfen in `tests/e2e/support/manual-clips.ts`: `openClipWindow`, `glide`, `tap`, `typeSlowly`, `hold`, `recordClip`, `crop16x9`) und nimmt das Fenster auf. Es prüft auch das Ergebnis (Skizzenlinien, Volumen des Teils) und, dass keine Karte und kein Dialog vom Ausschnitt halb abgeschnitten wird (`expectNothingCut`). Der Test läuft nur, wenn `HALFCUBE_MANUAL_CLIPS` gesetzt ist (`1` schreibt nach `_build/clips-raw/<sprache>/`); `HALFCUBE_CLIPS=line,extrude` begrenzt auf einige Clips. Die Rohaufnahme hat je Clip eine `<id>.webm` und eine `<id>.json` (Ausschnitt in CSS-Pixeln, zu überspringende und zu behaltende Sekunden, Bildrate).

**Kodieren.** `npm run build:clips` (`clips.mjs`) schneidet und kodiert nach `docs/handbuch/<sprache>/clips/`: VP9 in WebM, ohne Ton, 640 × 360, 25 oder 15 Bilder je Sekunde. Ziel sind etwa 50 kB je Clip, Grenze 120 kB (`CLIP.aim`, `CLIP.limit`): Der Kodierer erhöht `crf` stufenweise von 34 bis 44, und der Lauf scheitert, wenn ein Clip darüber bleibt. Der Ausschnitt muss 16:9 sein. `ffmpeg` kommt aus Playwrights Registry (`npx playwright install ffmpeg`), aus `HALFCUBE_FFMPEG` oder von `--ffmpeg`; es ist nur ein Bauwerkzeug und wird nie mitgeliefert. Gleiche Eingabe gibt gleiche Datei (keine Kodiererversion, kein Datum im Container). `clips.json` im Quellordner listet jeden Clip mit Größe, Länge, Bildrate und `crf`; nur die `.webm`-Dateien gehen ins Handbuch. `npm run build:clips -- --check` prüft Größe, Index und dass beide Sprachen dieselben Clips haben, ohne `ffmpeg`.

**Im Text.** Im Markdown steht eine Marke allein in ihrer Zeile, mit Leerzeile davor und danach, meist gleich unter der Überschrift des Werkzeugs: `<!--clip:line-->`. Das PDF druckt den Kommentar nicht. `clip-figures.mjs` macht daraus im HTML eine Abbildung mit dem Clip und der Unterschrift „Kurzer Clip: …“ beziehungsweise „Short clip: …“. Der Platz ist von Anfang an 16:9 reserviert (nichts springt); das Video ist stumm, wiederholt sich, hat `playsinline` und `preload="none"`, nie `autoplay`. `manual.js` lädt das erste Bild, sobald der Clip 600 px vor dem Bildschirm ist, spielt ihn nur, solange mindestens 40 % sichtbar sind, und hält ihn sonst an; mit der Systemeinstellung „Bewegung reduzieren“ startet nichts von selbst. Ohne Skript ist es ein einfaches Video mit den Bedienelementen des Browsers. Beim Drucken sind die Clips ausgeblendet. Eine Marke ohne Datei und eine Marke, die nicht allein in ihrer Zeile steht, halten den Bau an.

Pro Clip gehören drei Dinge zusammen: die Marke in beiden Handbüchern, der Name in `CLIP_TITLES` (deutsch und englisch, `clip-figures.mjs`) und die Id in `SKETCH_CLIPS` oder `BODY_CLIPS` (Skizzen-Abschnitte in den Kapiteln 4 bis 8 nehmen die erste Liste, Kapitel 9 die zweite; `tests/unit/docs/manual-clip-figures.test.ts` prüft es). Der Name ist die Id des Werkzeugs, wie die Werkzeugleiste sie kennt; wo ein Skizzen- und ein Körperwerkzeug dieselbe Id haben (`fillet`, `mirror`), behält das Körperwerkzeug sie, das Skizzenwerkzeug heißt `sketch-fillet` beziehungsweise `sketch-mirror` (`clipFileOf` in `app/src/help/tool-help.ts`). Die Bögen über Mittelpunkt und über Tangente haben eine Karte und keinen Clip.

## 53.5 Wie das Programm das Handbuch ausliefert

Die Seite des Programms hat eine strenge Content-Security-Policy (`config/security.ts`, `default-src 'self'`): Ein Rahmen und ein Video dürfen nur vom eigenen Ursprung kommen. Deshalb liest der Bereich das Handbuch nicht von `file://`, sondern vom eigenen Schema: `app://halfcube/handbuch/<sprache>/<datei>` (der Host ist `branding.slug`).

- **`desktop/src/manual-serve.ts`** (rein, ohne Electron getestet in `tests/unit/docs/manual-serve.test.ts`): `parseManualRequest(pfad)` erkennt `/handbuch/<sprache>/…`; die Sprache ist `de` oder `en`; die Datei ist relativ zum Ordner, ohne `..`, ohne absoluten Pfad oder Laufwerk, ohne Rückwärtsschrägstrich, Doppelpunkt und Steuerzeichen, ohne Teil, das mit Leerzeichen oder Punkt beginnt oder endet. `manualContentType` lässt nur zu, woraus das Handbuch besteht (`MANUAL_CONTENT_TYPES`: `.html`, `.css`, `.js`, `.json`, `.svg`, `.png`, `.woff2`, `.webm`, `.txt`). `manualFilePath` prüft den Pfad und `isInsideFolder` den echten Pfad nach dem Auflösen von Verknüpfungen. `parseByteRange` liest `Range: bytes=…` (ein Bereich, vom Ende `-N`; mehrere Bereiche und andere Einheiten bekommen die ganze Datei; ein nicht erfüllbarer Bereich ist `invalid`, Antwort 416). `clipsIndexOf` macht die Liste der Clips.
- **`desktop/src/manual-path.ts`** (rein): `resolveManualFolder` findet den Ordner. Im verpackten Programm nur `process.resourcesPath/handbuch/<sprache>`, sonst `HALFCUBE_MANUAL_DIR/<sprache>` (die Ordner, die die Sprachordner enthalten), sonst `_build/handbuch-html/<sprache>` des Repositorys. Fehlt `index.html`, kommt eine Meldung mit dem Befehl zum Bauen (oder, im Programm, mit dem Hinweis auf die Neuinstallation). `manualUrl` baut die `file://`-Adresse für den Systembrowser mit geprüfter Kennung und Farbe; `isManualAnchor` und `MANUAL_ANCHOR_PATTERN` sind dieselbe Regel wie in `anchors.mjs`; `parseOpenManualRequest` prüft, was die Seite schickt (Sprache `de`/`en`, Kennung, Farbe `light`/`dark`).
- **`serveManual`** in `desktop/src/main.ts`: Eine Anfrage, die `parseManualRequest` erkennt, bekommt die Datei aus dem Ordner der Sprache; alles andere unter `/handbuch/` ist 404 und wird nie im Web-Build gesucht. Die Antwort trägt `Cache-Control: no-store`, `Accept-Ranges: bytes` und `manualResponseHeaders` (die Header des Programms, nur mit `frame-ancestors 'self'` statt `'none'`, damit das Hauptfenster das Handbuch in einem Rahmen zeigen darf). Ein Video fragt Teile seiner Datei an (Abspielen, Wiederholen): `Range` wird mit 206 und `Content-Range` beantwortet, ein unerfüllbarer Bereich mit 416, `HEAD` mit `Content-Length`. Die Datei `clips/index.json` gibt es nicht auf der Platte: Der Hauptprozess macht sie aus dem Ordner `clips/` und liefert sie immer, ohne Handbuch oder Clips als leere Liste, damit die Frage der Karten nie mit einem Fehler endet.
- **Das Schema `app` und `stream`.** `protocol.registerSchemesAsPrivileged` in `main.ts` gibt dem Schema `app` die Rechte `standard`, `secure`, `supportFetchAPI` und `stream`. Das Recht `stream` steht dort, weil ein Video-Element ohne es von diesem Schema nur Dateien bis 64 KiB abspielen kann (eine größere endet in einem Formatfehler). So steht es im Kommentar an der Stelle im Code; ein Lauf ohne `stream` wurde für dieses Handbuch nicht gemacht. Das Recht ist nötig, weil die Clips über dieses Schema laufen.
- **Der Entwicklungsserver** (`vite.config.ts`, Plug-in `manualFiles`): dieselben Funktionen aus `manual-serve.ts` und `manual-path.ts`, dieselbe Liste `clips/index.json`, dieselben Header, `Range`, 416 und `HEAD`, unter `/handbuch/<sprache>/` seines eigenen Ursprungs. Der Ordner ist der Build (`npm run build:manual`) oder `HALFCUBE_MANUAL_DIR`; ist er leer, antwortet der Server 404, und der Bereich zeigt die Meldung `HC-HELP-001`.
- **Im Systembrowser.** Der IPC-Kanal `IPC_OPEN_MANUAL` (`desktop/src/external-ipc.ts`) öffnet `index.html` des Programms als `file://`-Adresse mit `shell.openExternal`. Er antwortet nur dem Hauptframe der eigenen Seite, prüft die Anfrage mit `parseOpenManualRequest` und baut die Adresse allein aus dem eigenen Handbuch-Ordner, der Kennung und der Farbe; die Seite nennt nie eine Datei. Die Brücke heißt `openManual` (`app/src/platform.ts`).

## 53.6 Die Hilfe im Programm (`app/src/help/`)

Es gibt drei Teile: den Bereich mit dem Handbuch, die Karten an den Werkzeugen und den Live-Helfer (Einführung und Hinweise).

### Der Bereich neben der 3D-Ansicht

- **Zustand** (`help-store.ts`, ein Speicher je Fenster in `help-runtime.ts`): offen oder zu, der Abschnitt, den der Bereich zuletzt zeigen sollte (`anchor`), der Abschnitt, den das Handbuch jetzt zeigt (`shown`), ein Zähler `jump` für „noch einmal dorthin“ und die Breite. Das Buch in der Titelleiste und F1 rufen `press(kontextKennung)`: zu → öffnet am Abschnitt des Augenblicks; offen und woanders → springt dorthin; offen und schon dort → schließt. Eine Karte ruft `openAt`. **Der Bereich folgt dem Programm nie von selbst**; wer liest, wird nicht auf eine andere Seite geworfen.
- **Adresse und Breite.** Der offene Bereich und sein Abschnitt stehen in der Adresse des Fensters (`?help=s-4-6`, `help` in `screens/main/url-state.ts`, geprüft mit `helpPattern`), damit F5 ihn so lässt. Die Breite ist die Einstellung `help.width` (`HELP_WIDTH_KEY`, 320 bis 720 px, Vorgabe 400, ohne gültigen Wert die Vorgabe); das Fenster nimmt zurück, was die 3D-Ansicht braucht (`panelWidthFor`, mindestens 480 px bleiben ihr).
- **`HelpPanel.tsx`** zeichnet den Bereich an einem Platz in der Anordnung des Fensters (die Ansicht wird schmaler, nichts liegt über dem Modell), aber außerhalb des Wurzelelements der Seite, damit ein modales Fenster, das die Seite dahinter sperrt, das Handbuch nicht sperrt, das es erklärt. Die Seite steckt in einem `iframe` desselben Ursprungs (`manualFrameAddress`: `/handbuch/<sprache>/index.html?embed=1&theme=<hell|dunkel>#<kennung>`). Ein Rahmen ist der eine Weg, eine Seite mit eigenen Stilen, Skripten und Kennungen unter der strengen Policy zu zeigen. Weil er denselben Ursprung hat, liest der Bereich die Adresse im Rahmen (der Abschnitt des Lesers, `reportShown`), schaltet Farbe und Inhaltsverzeichnis, reicht F1 weiter und Esc schließt, und öffnet Links ins Netz mit der Brücke `openExternal` im Systembrowser statt im Rahmen. Hat die geladene Seite kein Element `#content` (404, fehlender Ordner), zeigt der Bereich `HC-HELP-001`; scheitert das Öffnen im Systembrowser, `HC-HELP-002`. Die Breite lässt sich am linken Rand ziehen, mit den Pfeiltasten (Umschalt: größerer Schritt, Pos1 und Ende: kleinste und größte), und mit Doppelklick auf die Vorgabe zurücksetzen.

### Karten an den Werkzeugen

Zeigt man eine Weile auf ein Werkzeug (oder geht mit der Tastatur hin), erscheint unter der Werkzeugzeile eine Karte: Name, Taste, ein oder zwei Sätze und der Link „Mehr im Handbuch“; etwas später rollt sich ein kurzer Clip des Werkzeugs aus, wenn es einen gibt. Die Karte liegt über der Ansicht, nie in der Werkzeugleiste, und nimmt keinen Platz.

- `tool-help.ts` listet die Werkzeuge mit Karte (`TOOL_HELP_IDS`, je Reiter `body` und `sketch`), gibt den Schlüssel des Textes (`main.helpTools.<reiter>.<id>`), das Thema für den Link (`toolHelpTopic`, aus `help-context.ts`) und den Dateinamen des Clips (`clipFileOf`).
- **Werkzeuge im Gruppenmenü und „3D drucken“.** Jedes Werkzeug des Katalogs der Werkzeugleiste hat eine Karte: die Knöpfe, die Einträge der Gruppenmenüs (`ToolMenuItem` in `Toolbar.tsx`; `MenuItem` nimmt dafür `help`, die Zeigerereignisse und `aria-describedby` der Karte) und die kleinen Knöpfe der Abhängigkeiten (`CompactTool`). Der Knopf „3D drucken“ (`print/PrintButton.tsx`) hat die Id `print` im Reiter `body` und ist kein Werkzeug des Katalogs (`OUTSIDE_THE_CATALOGUE` im Test). Die Karte eines Menüeintrags steht **neben dem ganzen Menü** auf der Höhe des Eintrags (`card-place.ts`: `placeBesideMenu` setzt sie rechts vom Menü, sonst links, im Abstand `MENU_GAP`; `placeBelowRow` ist die Stelle unter der Werkzeugzeile) und deckt so weder den Eintrag noch einen Nachbarn zu. In einem Fenster, in dem keine Seite 280 px Platz hat (ein Menü mit drei Spalten im kleinsten Fenster), steht sie am Fensterrand, der vom Eintrag weiter weg ist, und deckt die Spalte dort. Ein Eintrag, der nicht benutzbar ist, hat keine Karte; sein Grund steht im Menü. Die Karte neben einem Menü liegt bei `z-[91]` über dem Menü (`z-[90]`), die unter der Zeile bei `z-[55]`.
- **Esc und Menü.** `ToolHelpHost` nimmt ein Esc, das in einem Menü (`[role="menu"]`) getippt wird, nie: Es schließt nur die Karte und lässt die Taste durch, das Menü (`FloatingMenu`) schließt mit demselben Druck. Verschwindet der Eintrag (das Menü schließt), ruft `useMenuToolHelp` beim Abbau `CardController.release(key)` auf: Die Karte geht sofort, außer der Zeiger ruht auf ihr (ein Druck auf „Mehr im Handbuch“ schließt das Menü als Druck außerhalb, und die Karte darf davor nicht verschwinden).
- **Der Weg zur Karte.** Auf dem Weg zum Link „Mehr im Handbuch“ quert der Zeiger oft Nachbareinträge. Für die Einträge eines Menüs (`hold` in `CardRules`) bleibt die gezeigte Karte deshalb `HOLD_SWITCH_MS` (260 ms) stehen, wenn der Zeiger den nächsten Eintrag berührt; erst wenn er dort ruht, ersetzt dessen Karte sie ohne Lücke, und kommt der Zeiger vorher auf die Karte, bleibt sie.
- `ToolHelp.tsx` (`ToolHelpHost`, `useToolHelp`, `useMenuToolHelp`) bindet die Werkzeug-Knöpfe an die Karte; ein Werkzeug, das nicht benutzbar ist, behält seinen kleinen Tooltip, der sagt, warum. `Toolbar.tsx` übergibt `help={{ tab, id, key }}` an jeden Werkzeug-Knopf, der Rest ergibt sich aus der Liste. Die Clips der Sprache fragt die Karte einmal ab: `clips/index.json` (`clipIndexAddress`), ein Clip wird nur gezeigt, wenn seine Datei dort steht (`clipAddress`).
- `card-timing.ts` ist ein Zustandsautomat ohne DOM, der mit einer falschen Uhr getestet wird: Die Karte erscheint nach `CARD_DELAY_MS` (600 ms) Ruhe auf dem Werkzeug, nach einer Karte, die eben erst verschwand (`FAST_WITHIN_MS` 800), schon nach `FAST_DELAY_MS` (120). Nach `CLIP_DELAY_MS` (1400) rollt sich der Clip aus. Beim Verlassen bleibt die Karte `LEAVE_GRACE_MS` (260), damit der Zeiger zur Karte hinübergehen kann; Esc und ein Druck auf das Werkzeug schließen sie, bis der Zeiger gegangen und wiedergekommen ist.
- Die Einstellungen `helpCards` („Hilfe-Karten an Werkzeugen“, Vorgabe an) und `helpClips` (Vorgabe an, wirkt nur bei `helpCards` an) stehen im Einstellungsdialog und sind in `prefs/settings.ts` als `settings.<schlüssel>` gespeichert. Mit reduzierter Bewegung (`prefers-reduced-motion`) startet ein Clip nicht von selbst.

### Einführung und Hinweise (der Live-Helfer)

- **Einführung** (`IntroDialog.tsx`, `IntroArt.tsx`): ein Dialog fester Größe mit sechs Schritten (`INTRO_STEPS`; `INTRO_CONTENT`: `welcome`, `sketch`, `draw`, `extrude`, `view`, `help`). Er kommt einmal von selbst beim ersten Start; der letzte Schritt bietet „Hinweise zeigen“ an. Die Wörter stehen in `main.liveHelper.intro.steps.<name>` (`i18n/de/main/liveHelper.ts` und `en`).
- **Hinweise** (`HintsLayer.tsx`, `hint-place.ts`): Die Seite wird abgedunkelt, ein dünner scharfer Rahmen steht um das echte Bedienelement, und eine ruhige Karte mit Titel, ein oder zwei Sätzen, „Schritt x von y“, „Weiter“ und „Überspringen“ sagt, was es tut. Die Ebene liegt über dem ganzen Hauptfenster, auch über dem Bereich der Hilfe, und behält die Tastatur (Tab bleibt auf der Karte, Esc beendet, die Pfeiltasten gehen weiter und zurück). Die Bedienelemente erkennt sie an `data-hint="<id>"`; ein Element, das gerade nicht auf der Seite ist, wird übersprungen, ein Hinweis zeigt also nie ins Leere. Der Rahmen folgt dem Element, solange das Fenster seine Größe ändert oder etwas scrollt (jede Bildfolge eine Messung, nur solange die Hinweise offen sind). Die letzte Karte hat den Knopf „Handbuch öffnen“.
- **Welche Hinweise es gibt** (`live-helper-model.ts`): zwei Ansichten (`HINT_VIEWS`: `main`, `sketch`). `HINT_ORDER.main` ist `start`, `tools`, `browser`, `timeline`, `search`, `help`; `HINT_ORDER.sketch` ist `draw`, `palette`, `browser`, `navigator`, `finish`, `timeline`, `help`. Die Wörter stehen in `main.liveHelper.hints.<ansicht>.<id>`.
- **Die Marken `data-hint`** sitzen an: `start` am Werkzeug „Skizze“ (`Toolbar.tsx`, `ToolButton`), `tools` an der Werkzeugzeile (außerhalb der Skizze), `draw` an der Gruppe „Erzeugen“ des Skizzen-Reiters (`Group`, Eigenschaft `hint`), `finish` am Knopf „Skizze beenden“, `browser` am Baum (`BrowserTree.tsx`), `timeline` an der Zeitleiste (`Timeline.tsx`), `search` am Suchfeld (`CommandSearchField.tsx`), `help` an der Gruppe aus Buch und Fragezeichen in der Titelleiste (`TitleBar.tsx`), `palette` an der Skizzen-Palette (`SketchPalette.tsx`) und `navigator` am Achsen-Navigator (`viewport/AxisNavigator.tsx`). `tests/unit/help/hint-marks.test.ts` prüft, dass jede Id in `HINT_ORDER` irgendwo in `app/src/screens` oder `app/src/viewport` als Marke (oder als Eigenschaft `hint`) vorkommt.
- **Wann etwas von selbst öffnet** (`LiveHelperHost.tsx`, `autoStart` und `isFree` in `live-helper-model.ts`): Die Einführung beim ersten Start, die Hinweise der Skizzen-Ansicht bei ihrem ersten Besuch, die des Hauptfensters nie von selbst (sie werden am Ende der Einführung angeboten und stehen hinter dem Fragezeichen). Nichts öffnet, solange etwas den Bildschirm besitzt: Lade- und Willkommensbild, ein Dialog (auch „Was ist neu“), ein laufender Funktionsbefehl, ein eingeschaltetes Skizzenwerkzeug (außer „Auswählen“). Danach wartet der Helfer noch `SETTLE_MS` (450 ms), damit das Fenster davor wirklich weg ist. Eine offene Hinweisfolge wird versteckt, solange ein Dialog offen ist; wechselt die Ansicht unter einer Folge, endet sie.
- **Was schon gesehen wurde: die Einstellung `help.seen`** (`HELP_SEEN_KEY` in `prefs/setting-keys.ts`, `live-helper-store.ts`, `parseSeen` und `formatSeen`). Der Wert ist eine Liste von Namen mit Komma: `intro`, `main`, `sketch` (zulässig `^[a-z]+(,[a-z]+)*$`, höchstens 30 Zeichen). Ein Name gilt in dem Augenblick als gesehen, in dem das Ding gezeigt wird (nicht erst am Ende): Schließt ein Absturz, ein Fehler oder ein Neuladen den Helfer, kommt er nicht von selbst wieder. Beim Zeigen der Einführung zählen `intro` und `main` zusammen als gesehen. Unbekannte Wörter werden beim Lesen weggelassen. Ist nichts gesehen, wird der Schlüssel entfernt. Das Fragezeichen der Titelleiste (und der Suchbefehl „Hinweise zeigen“) zeigt die Hinweise der aktuellen Ansicht noch einmal und ändert nichts an `help.seen`; der Knopf unter Einstellungen → Hilfe (`HelperRestart.tsx`, `restartAll`) löscht den Schlüssel und fragt die Einführung an, sodass auch jede Ansicht ihre Hinweise wieder von selbst zeigt.
- **Wie die Ende-zu-Ende-Läufe den Helfer abschalten.** Auf einem frischen Datenordner kämen Einführung und Hinweise über jedes Hauptfenster und stünden jedem anderen Test im Weg. Deshalb schreibt der Start des Testprogramms `help.seen` = `intro,main,sketch` (`HELP_ALL_SEEN` in `tests/e2e/support/electron-app.ts`, `markHelpSeen`) in die Einstellungsdatei, bevor das Programm startet, sofern die Datei noch keinen Wert hat. Und die Fixture setzt die Einstellungen vor jedem Test zurück und schreibt `help.seen` = `HELP_ALL_SEEN` wieder (`tests/e2e/support/fixtures.ts`, `app.open(suche, { settings … })`). Ein Test, der den Helfer prüft, bringt seinen eigenen Wert mit: `app.open(suche, { "help.seen": "none" })` (der Name `none` ist keiner, also ist nichts gesehen; `tests/e2e/specs/live-helper.spec.ts`).

## 53.7 Was du tust, wenn du ein Werkzeug anlegst

Ein neues Werkzeug (Körper- oder Skizzenwerkzeug; für die Art selbst gilt Kapitel 17) braucht diese Stellen, in dieser Reihenfolge:

1. **Handbuch, beide Sprachen.** Ein Abschnitt in `docs/handbuch/de/HANDBUCH.md` und `docs/handbuch/en/HANDBOOK.md` mit derselben Nummer; Bilder aus dem Aufnahmeskript, nie von Hand. `npm run check:manual` und `npm run check:manual-anchors` zeigen, was nicht stimmt.
2. **Kennung.** Jedes Werkzeug der Werkzeugleiste braucht einen Abschnitt für den Link der Karte: ein Thema in `MANUAL_ANCHORS` (`app/src/help/manual-anchors.ts`) mit der Kennung des Abschnitts, dann entweder ein Eintrag in `tool-topics.ts` (`furtherToolTopic`) oder, wenn auch F1 bei dem laufenden Werkzeug dorthin springen soll, ein Eintrag in `COMMAND_TOPIC` (Körperwerkzeug, Schlüssel ist der Befehl) oder in `SKETCH_TOOL_TOPIC` (Skizzenwerkzeug, Schlüssel ist die Id) in `help-context.ts`. Ohne Eintrag zeigt F1 die Übersicht der Gruppe beziehungsweise „Zeichnen“.
3. **Karte.** Die Id in `TOOL_HELP_IDS` (`tool-help.ts`, im Reiter des Werkzeugs) und der Text unter `main.helpTools.<reiter>.<id>` in `app/src/i18n/de/main/helpTools.ts` und `en/main/helpTools.ts`: ein oder zwei Sätze, 20 bis 220 Zeichen (`tests/unit/help/tool-help.test.ts`). Das gilt für jedes Werkzeug der Werkzeugleiste, auch eines, das nur im Gruppenmenü steht: `tests/unit/help/tool-catalogue.test.ts` geht den ganzen Katalog durch (Knöpfe und Menüeinträge beider Reiter) und schlägt fehl, wenn ein Werkzeug keinen Text in beiden Sprachen oder keinen Abschnitt hat, der in beiden Handbüchern steht. Bei gleicher Id in beiden Reitern (`fillet`, `mirror`, `move`, `scale`) bekommt der Clip des Skizzenwerkzeugs den Vorsatz `sketch-` (`SKETCH_CLIP_PREFIXED`).
4. **Clip (wahlfrei).** Eine Szene in `tests/e2e/specs/manual-clips.spec.ts` unter der Id des Werkzeugs (bei gleicher Id von Skizzen- und Körperwerkzeug mit dem Vorsatz `sketch-`), dann Aufnehmen und `npm run build:clips` (53.4). Dazu die Marke `<!--clip:id-->` in beiden Handbüchern, die Namen in `CLIP_TITLES` und die Id in `SKETCH_CLIPS` oder `BODY_CLIPS`. Jede Clip-Datei gehört genau einem Werkzeug mit Karte (`tests/unit/help/clip-map.test.ts`); jedes Werkzeug mit Karte muss in der Werkzeugleiste seines Reiters stehen.
5. **Hinweis (selten).** Die zehn Hinweise gehören zu Bedienelementen der Ansicht, nicht zu einzelnen Werkzeugen. Ein neuer Hinweis braucht die Id in `HintId` und `HINT_ORDER` (`live-helper-model.ts`), die Marke `data-hint` am Element, die Wörter unter `main.liveHelper.hints.<ansicht>.<id>` in beiden Sprachen und, wenn der Hinweis die Einführung berührt, den passenden Schritt in `main.liveHelper.intro.steps`.
6. **Dokumentation der Funktion.** `docs/funktionen/funktionen.json`, dann `npm run features` (Kapitel 17, Punkt 11).

## 53.8 Tests

- `tests/unit/docs/manual-anchors.test.ts` (Kennungen, Tabelle des Programms, HTML-Bau), `manual-clip-figures.test.ts` (Marken, gleiche Marken in beiden Sprachen, jede Clip-Datei genau einmal benutzt, das PDF ist mit und ohne Marken dasselbe), `manual-clips-build.test.ts` (`copyClips`), `manual-cross-refs.test.ts` (Querverweise werden Links, nicht in Code und Überschriften, ein fehlender Abschnitt bricht ab), `manual-path.test.ts` und `manual-serve.test.ts` (Pfade, Bereiche, Header, Anfrage zum Öffnen im Browser).
- `tests/unit/help/`: `card-timing.test.ts`, `clip-map.test.ts`, `help-context.test.ts`, `help-store.test.ts`, `hint-marks.test.ts`, `hint-place.test.ts`, `live-helper-contrast.test.ts`, `live-helper-model.test.ts`, `live-helper-store.test.ts`, `tool-help.test.ts`, `card-place.test.ts`, `tool-catalogue.test.ts`.
- Ende zu Ende: `help-panel.spec.ts` (baut das Handbuch in einen eigenen Ordner je Prozess und setzt `HALFCUBE_MANUAL_DIR`, weil das Testprogramm kein Repository neben sich hat; F1, Breite, Karten), `live-helper.spec.ts` (Einführung, Hinweise, Fragezeichen, ein fehlendes Element, Warten während eines Dialogs), `manual-clips.spec.ts` (nimmt nur auf, wenn `HALFCUBE_MANUAL_CLIPS` gesetzt ist), `help-menu-cards.spec.ts` (Karten an Menüeinträgen und am Knopf „3D drucken“: neben dem Menü, ein Esc schließt Menü und Karte, der Link öffnet den Abschnitt, ein Querverweis im Bereich springt).

# 54 npm-Skripte im Überblick

Die Skripte stehen in `package.json`. Die Spalte „Was es tut“ folgt dem Befehl und dem Kopf des Skripts.

| Skript | Befehl | Was es tut |
|---|---|---|
| `typecheck` | `tsc -p tsconfig.app.json && tsc -p tsconfig.desktop.json && tsc -p tsconfig.node.json` | Prüft die Typen der App (`tsconfig.app.json`), des Desktop-Teils (`tsconfig.desktop.json`) und der Werkzeug-Dateien (`tsconfig.node.json`: `config`, `tests`, `scripts/notices`, `scripts/features`, `scripts/ci` und die Konfigurationen von Vite, Vitest und Playwright). |
| `lint` | `oxlint --type-aware --deny-warnings …` über `app`, `desktop`, `config`, `scripts`, `tests` und die Konfigurationsdateien | Jede Warnung ist ein Fehler. |
| `test` | `vitest run` | Alle Unit-Tests (`tests/unit/`). |
| `test:e2e` | `node tests/e2e/run.mjs` | Die Ende-zu-Ende-Läufe gegen das echte Programm (Electron mit der nativen Engine) auf diesem Rechner; baut die Bündel einmal. Weitere Argumente gehen an `playwright test`. Umgebung: `HALFCUBE_E2E_SKIP_BUILD=1` (Bündel des vorigen Laufs), `HALFCUBE_E2E_ENGINE_EXE=<Pfad>` (andere Engine, Kapitel 17 Punkt 12), `HALFCUBE_E2E_FORCE_DPR=<Faktor>` (Skalierung der Fenster, Vorgabe 1). Die Fenster öffnen inaktiv und nehmen den Fokus nicht. |
| `build:demo`, `serve:demo`, `test:demo` | `vite build --config vite.demo.config.ts`, `node config/demo/serve.ts`, `playwright test --config playwright.demo.config.ts` | Baut die Browser-Demo, zeigt sie auf diesem Rechner, prüft sie im Browser ohne Fenster (Kapitel 65). |
| `check:protocol` | `node protocol/generate.mjs --check` | Schlägt fehl, wenn die erzeugten Dateien (TypeScript, C++, Schemas) nicht zu `protocol/engine-protocol.json` und `protocol/parts/` passen (6.1). Ohne `--check` schreibt das Skript sie. |
| `ci:checks` | `typecheck`, `lint`, `test`, `check:protocol` nacheinander | Der Satz, den ein Beitrag besteht (Kapitel 17 Punkt 12). |
| `notices`, `check:notices` | `node scripts/notices/generate.ts [--check]` | Schreibt oder prüft die Liste der Drittbausteine der Info-Ansicht (`app/src/about/third-party.generated.ts`, `app/public/licenses/*.txt`). Exitcodes: 0 in Ordnung, 1 erzeugte Dateien weichen ab, 2 eine Eingabe fehlt oder ist unstimmig. |
| `check:notices-bundle` | `node scripts/notices/verify-bundle.ts` | Baut die Seite einmal in einen temporären Ordner und prüft, dass jedes Paket, das darin landet, zu einem Eintrag in `third_party/notices.sources.json` gehört. |
| `features`, `check:features` | `node scripts/features/generate.ts [--check]` | Schreibt oder prüft die Funktionsübersicht `docs/funktionen/FUNKTIONEN.md` und `FEATURES.md` aus `app/src/features/data.ts`. |
| `check:manual` | `node scripts/docs-pdf/check-manual.mjs` | Prüft das Benutzerhandbuch beider Sprachen (53.2). |
| `check:manual-anchors` | `node scripts/docs-html/check-anchors.mjs` | Prüft die Kennungen, auf die das Programm verweist (53.3). |
| `build:manual` | `node scripts/docs-html/build.mjs` | Baut das HTML-Handbuch nach `_build/handbuch-html/` (53.2). |
| `build:clips` | `node scripts/docs-html/clips.mjs` | Kodiert die Rohaufnahmen zu den Clips (53.4). |
| `dev:web`, `build:web` | `vite --config vite.config.ts`, `vite build --config vite.config.ts` | Entwicklungsserver und Build der Seite (`app/`). Der Entwicklungsserver gibt das Handbuch unter `/handbuch/` aus (53.5). |
| `build:desktop` | `vite build --config vite.desktop.config.ts` | Baut den Hauptprozess und das Vorladeskript nach `_build/desktop/` (`main.cjs`, `preload.cjs`, `icon.png`). |
| `start:desktop` | `electron .` | Startet das Programm aus `_build/desktop/main.cjs`. |
| `make:icons` | `node scripts/make-icons.mjs` | Macht aus dem quadratischen Logo (`branding/source/logo-square.png`) die Symbole und `icon.ico`; das Logo wird nur verkleinert, nie umgezeichnet. |
| `make:theme-css` | `node tests/unit/theme/generate-css.ts` | Schreibt `app/src/theme/themes.generated.css` aus den Themendaten. |

Die PDFs der vier Handbücher (Benutzerhandbuch und dieses Handbuch, je Deutsch und Englisch) sind kein npm-Skript: `node scripts/docs-pdf/build-docs.mjs [--out-dir <Ordner>] [--channel <Name>]` schreibt sie neben ihre Markdown-Dateien; die Liste steht in `scripts/docs-pdf/documents.json`. Einzelne Seiten als Bild zum Ansehen macht `node scripts/docs-pdf/preview.mjs <Datei.pdf> <Ordner> [Seiten] [Maßstab]`. Einzelheiten stehen in `scripts/docs-pdf/README.md`.


# 55 Überblick: Hauptprozess, Seite und Engine

HalfCube läuft als Windows-Programm aus drei Teilen, die in getrennten Prozessen stecken. Dieses Kapitel zeigt, wer was tut und wie die Teile miteinander sprechen. Die Einzelheiten stehen in den Kapiteln, auf die es verweist.

## 55.1 Die drei Teile

```mermaid
flowchart LR
  P["Seite (Renderer-Prozess)<br/>app/src: React, three.js"] <-->|"MessagePort<br/>Engine-Rahmen"| M["Hauptprozess<br/>desktop/src/main.ts"]
  P -->|"IPC über preload.cjs<br/>window.desktopBridge"| M
  M <-->|"stdin und stdout<br/>anonyme Pipes"| S["Sandbox-Starter<br/>halfcube-engine-sandbox.exe"]
  S <--> E["Engine<br/>halfcube-engine.exe<br/>OCCT, planegcs"]
```

*Abbildung 55.1: Die drei Teile und ihre Verbindungen.*

| Teil | Ort | Aufgabe |
|---|---|---|
| Seite | `app/src/`, Einstieg `app/src/main.tsx`, `app/src/App.tsx` | Die ganze Oberfläche (React) und die 3D-Ansicht (three.js, Kapitel 63). Sie hält das Dokument und entscheidet, was berechnet wird. Sie rechnet keine Geometrie. |
| Hauptprozess | `desktop/src/main.ts` und die Dateien daneben | Besitzt das Fenster, die Dateien, die Einstellungen, die Updates und den Engine-Prozess. Alles, was das Fenster verlässt, läuft hier durch und wird hier erneut geprüft (Kapitel 64). |
| Vorladeskript | `desktop/src/preload.ts`, gebaut zu `_build/desktop/preload.cjs` | Legt genau ein Objekt `window.desktopBridge` in die Seite (Typ `DesktopBridge` in `app/src/platform.ts`). Es enthält feste Tatsachen und schmale Aufrufe, keinen allgemeinen IPC-Zugang. |
| Engine | `engine/src/`, Programm `halfcube-engine.exe` | Ein eigenes C++-Programm: Geometrie mit OCCT, Skizzenlöser planegcs, Dateicontainer, Export und Import (Kapitel 3 bis 9 und 22 bis 51). |
| Sandbox-Starter | `engine/src/sandbox/`, `engine/src/platform/sandbox_main.cpp` | Nur Windows. Startet die Engine in einer abgeschotteten Umgebung (Kapitel 43). |

Die Seite kennt weder Dateipfade noch Prozesse. Sie bittet den Hauptprozess um etwas und bekommt ein Ergebnis oder eine Fehlermeldung zurück. Auf diese Weise kann kein Teil der Seite eine Datei, ein Programm oder eine Adresse wählen, die der Hauptprozess nicht selbst freigibt.

## 55.2 Wie die Teile sprechen

Es gibt zwei Wege, und sie sind getrennt:

1. **Aufrufe der Seite an den Hauptprozess** laufen als IPC (Electrons Nachrichtenweg zwischen Seite und Hauptprozess) über das Vorladeskript. Die Kanalnamen stehen in den Vertragsdateien der App, zum Beispiel `app/src/engine/bridge.ts`, `app/src/files/types.ts`, `app/src/updates/types.ts` und `app/src/prefs/settings-bridge.ts`; sie beginnen mit dem Kurznamen des Produkts aus `branding/branding.json`. Der Hauptprozess antwortet nur, wenn die Anfrage aus dem obersten Rahmen der eigenen Seite kommt (`isTrustedFrame` in `main.ts`).
2. **Engine-Nachrichten** laufen nicht durch das Vorladeskript. Der Hauptprozess legt je Fenster einen `MessageChannelMain` an und reicht der Seite ein Ende als `MessagePort` (`desktop/src/engine-ipc.ts`). Das Vorladeskript leitet den Port nur weiter (`IPC_ENGINE_PORT`, dann `window.postMessage`), es liest keine Nachricht mit.

Der Ablauf, bis die Seite mit der Engine spricht:

1. Die Seite ruft `startEngine()` auf (`IPC_START_ENGINE`).
2. `installEngineIpc` prüft den Absender, legt für das Fenster einen `EngineHost` an (`desktop/src/engine-host.ts`) und ruft `host.start()`.
3. Der Host sucht das Programm (`resolveEngineExecutable` in `desktop/src/engine-path.ts`), startet es als Kindprozess (`desktop/src/native-transport.ts`) und reicht der Seite den Port mit einer Zählnummer, der Generation.
4. Die Seite wartet in `app/src/engine/transports/desktop-transport.ts` auf den Port dieser Generation. Sie nimmt nur Ports an, die aus ihrem eigenen Fenster kommen (`event.source === window`).
5. Ab jetzt reisen Rahmen: Der Host schreibt, was die Seite sendet, auf stdin der Engine und leitet, was die Engine auf stdout schreibt, an den Port.

**Der Rahmen** (`app/src/engine/frame.ts`, festgelegt in `protocol/engine-protocol.json`): ein Vorspann von 16 Byte (vier 32-Bit-Zahlen, Little-Endian: Kennung, Länge des Kopfes, Länge der Nutzdaten, reserviert), ein JSON-Kopf und eine binäre Nutzlast. Die Grenzen sind `MAX_HEADER_BYTES` (256 MiB) und `MAX_PAYLOAD_BYTES` (1 GiB); eine größere Nachricht wird gar nicht erst geschrieben (`FrameTooLargeError`). Die Nachrichten selbst, ihre Teile und die Erzeugung der Typen beschreibt Kapitel 6.

**Anfragen und Antworten:** `app/src/engine/client.ts` ist die einzige Stelle der Seite, die mit der Engine spricht. Er ordnet Antworten den Anfragen zu, bricht ab, verwirft überholte Antworten und setzt Zeitgrenzen je Befehl. Die Nummern der Seite zählen von 1 aufwärts, die Pings des Hauptprozesses von `MAX_REQUEST_ID` abwärts (`app/src/engine/ids.ts`), damit sie sich nie treffen.

## 55.3 Start des Programms

Reihenfolge in `desktop/src/main.ts`:

1. Umgebungsvariablen lesen und prüfen (`HALFCUBE_WINDOW`, `HALFCUBE_WINDOW_DISPLAY`, `HALFCUBE_DEV_URL`, `HALFCUBE_RENDERER`, `HALFCUBE_USER_DATA`, weitere im Kopf der Datei). Ein falscher Wert beendet das Programm, bei `HALFCUBE_RENDERER` wird er nur ignoriert.
2. Datenordner und Sitzungsordner setzen, das Schema `app://` als privilegiert eintragen, `app.enableSandbox()`.
3. Genau eine Instanz je Datenordner (`requestSingleInstanceLock`). Ein zweiter Start bringt das laufende Fenster nach vorn, außer er läuft im Hintergrund.
4. Wenn Electron bereit ist: den `app://`-Handler eintragen, Berechtigungen und Netzwerkzugriff einschränken, dann der Reihe nach die Einstellungen (vor dem Fenster, weil die Seite sie beim Laden synchron liest, Kapitel 36), die gespeicherten Schritte, die Engine-Anbindung, die externen Aufrufe, die Updates (Kapitel 2), Dateien, Export, 3D-Druck, Tabellen und die Wiederherstellung (Kapitel 3).
5. Das Fenster anlegen (`createWindow`), dann Oberflächengröße, Dateidienste und die Fenster der Bereiche (Kapitel 37) anbinden.

Auf der Seite startet `useEngineSession` (`app/src/App.tsx`, `app/src/engine/session.ts`) die Engine und meldet den Fortschritt dem Ladebild: Engine starten, Selbsttest des Geometriekerns, Selbsttest des Skizzenlösers, bereit. Erst wenn die Übergabe vom Ladebild an das Hauptfenster fertig ist (`startupDone`), erscheint das Willkommensbild (Kapitel 62).

**Wenn der Start lange dauert.** Bevor die Engine ihren ersten Befehl ausführt, prüft Windows alle ihre Dateien, die es noch nicht kennt: nach einem Neustart des PCs, nach einem Update und nach der Installation. Mit nie gesehenen Dateien waren das auf einem schnellen PC 43 Sekunden, danach unter 0,1 Sekunden. Darum gilt:

- Vom Start des Prozesses bis zum beantworteten Handschlag hat die Engine `ENGINE_START_LIMIT_MS` (120 Sekunden, `app/src/engine/bridge.ts`). Der Host beendet sie danach und meldet, wie weit sie kam. Eine kürzere Grenze hält einen langsamen Start für ein Hängen. Jeder Selbsttest hat 60 Sekunden.
- Ein Schritt, der länger als 5 Sekunden läuft, gilt als langsam (`slow` in `StartupStep`). Das Ladebild sagt das unter dem Schritt und nennt den üblichen Grund.
- Das Protokoll auf stderr nennt die Dauer jedes Schritts und nach 5, 15, 30, 60 und 120 Sekunden den Schritt, auf den der Start noch wartet (`desktop/src/start-log.ts`, Zeilen mit `start:`). Die Seite meldet ihre Schritte über `startStep` (`app/src/ui/loading/start-log.ts`).
- `HALFCUBE_ENGINE_SLOW_START_MS` (nur ungepackt) lässt die Engine scheinbar so spät antworten; `slow-start.spec.ts` prüft damit den langsamen Start. Die End-to-End-Tests starten die Engine vor dem ersten Test einmal allein, damit die Prüfung durch Windows nicht in einen Test fällt.

## 55.4 Wenn die Engine endet oder hängt

- **Überwachung:** Der Host schickt der Engine jede Sekunde einen Ping (`PING_INTERVAL_MS`) und erwartet binnen fünf Sekunden den Pong (`PING_TIMEOUT_MS`). Die Engine beantwortet Pings in einem eigenen Lesethread, auch während sie rechnet; eine lange Berechnung löst den Alarm also nicht aus, eine eingefrorene Engine schon.
- **Abbruch durch den Benutzer:** Die Seite meldet zuerst `watchCancel` und schickt dann den Abbruch. Antwortet die Engine nicht binnen `CANCEL_GRACE_MS` (3 Sekunden) nach „läuft noch“, hält der Host sie an und meldet ein Hängen mit dem Auslöser.
- **Neustart:** Der Host startet nie von selbst neu, denn die Seite muss ihren Handschlag wiederholen und entscheiden, was sie erneut sendet. Nach einem Absturz oder Hängen bekommt die Seite eine Austrittsmeldung, der Port schließt, und `EngineSession` fordert über `startEngine()` eine neue Engine an. Es sind höchstens 3 Neustarts je 60 Sekunden erlaubt (`restartLimit` in `session.ts`); danach erscheint eine Meldung statt einer Schleife. Arbeit, die die Engine zwei Mal angehalten hat, sendet die Seite nicht mehr (`app/src/engine/hang-guard.ts`).
- **Austrittscodes** und die Stufe der Sandbox liest `native-transport.ts` aus Austrittscode und stderr.

Die vollständige Beschreibung der Überwachung steht im Kopf von `desktop/src/engine-host.ts`.

## 55.5 Plattformen

- **Windows (x64):** das einzige Ziel, das ausgeliefert wird. Engine, Sandbox-Starter, Programm und Installer.
- **Linux:** die Engine wird nur übersetzt (Prüfung, ob der Code auch dort baut), ohne Test und ohne Paket. Das Programm startet die Engine dort ohne Sandbox.
- **WebAssembly:** die Engine der Browser-Demo, eines eigenen Baus (Kapitel 65). Das Programm selbst enthält kein WebAssembly-Modul, und seine Inhaltsrichtlinie erlaubt keins (Kapitel 64).

# 56 Aufbau der Verzeichnisse

Oberste Ebene des Repositorys:

| Ordner oder Datei | Inhalt |
|---|---|
| `app/` | Die Oberfläche. `index.html`, `public/` (Lizenztexte der Info-Ansicht, vom Skript erzeugt) und `src/`. |
| `desktop/src/` | Der Hauptprozess und das Vorladeskript (Electron). |
| `engine/` | Die C++-Engine: `src/`, `tests/`, `scripts/`, `cmake/`, `docker/`, `third_party_shims/`. |
| `protocol/` | Die Nachrichten der Engine als eine Quelle: `engine-protocol.json`, die Teile in `parts/`, das Schema des Dokuments, `generate.mjs` (Kapitel 6). |
| `installer/` | Der Installer: `setup/` (Setup-Fenster in .NET) und `app/` (Einstieg des gepackten Programms). Siehe `installer/README.md`. |
| `branding/` | Name, Slogan, Logo und Symbole (`branding.json`, `icons/`, `source/`, `wordmark/`). Der Produktname steht nur hier. |
| `config/` | `build-info.ts` (Version und Kanal), `dev-ports.json`, `security.ts` (Kapitel 64). |
| `scripts/` | Hilfsskripte: `dev.ps1`, `build-installer.ps1`, `docs-pdf/`, `docs-html/`, `features/`, `notices/`, `ci/`, `git-hooks/`. |
| `tests/` | `unit/` (Vitest), `e2e/` (Playwright), `fixtures/` (Eingaben für Tests). |
| `docs/` | `handbuch/` (Benutzerhandbuch), `entwickler/` (dieses Handbuch), `funktionen/` (Funktionsübersicht). |
| `third_party/` | `manifest.json` (Bausteine der Engine mit Version, Lizenz und Quelle), `notices.sources.json`, Lizenztexte und Schriften. |
| `spikes/` | Wegwerf-Versuche und Messungen aus der Entwurfszeit. Nichts davon gehört zum Produkt. |
| `version.txt` | Zeile 1 die kurze Version, Zeile 2 die volle fünfteilige Kennung. |

Erzeugt und nicht eingecheckt (`.gitignore`): `_build/` (Bündel, Lauf- und Testausgaben), `engine/_build/` (Engine-Bau und OCCT), `engine/_deps/` (geladene Quellen der Drittbausteine), `node_modules/`.

## 56.1 Die Seite (`app/src/`)

| Ordner | Inhalt |
|---|---|
| `engine/` | Client, Sitzung, Transport, Rahmen, Überwachung; `generated/protocol.ts` ist erzeugt. |
| `document/`, `model/`, `steps/`, `commands/` | Das Dokument, sein Modell und die Schrittarten mit je einem Ordner (Kapitel 10, 17); das Befehlsregister. |
| `screens/` | Fenster und Bildschirme: `main/` (Hauptfenster mit Bereichen, Dialogen, Statuszeile), `sketch/`, `welcome/`, `crash/`. |
| `viewport/` | Die 3D-Ansicht auf three.js (Kapitel 63, 42). |
| `theme/`, `ui/` | Farben und Themen (Kapitel 59); gemeinsame Bausteine der Oberfläche (Knöpfe, Dialoge, Felder, Symbole). |
| `i18n/` | Texte und Übersetzung (Kapitel 60). |
| `prefs/` | Einstellungen und ihr Speicher (Kapitel 36, 63). |
| `files/`, `export/`, `print/`, `clipboard/` | Dateien, Wiederherstellung, Export, 3D-Druck, Zwischenablage. |
| `about/`, `features/` | Info-Fenster und Funktionsübersicht (Kapitel 61). |
| `help/` | Hilfe im Programm (Kapitel 53). |
| `updates/` | Oberfläche der Update-Funktion (Kapitel 2). |
| `keys/` | Tastaturbelegung (Kapitel 41). |
| `dev/` | Nur für Entwickler: Demo-Szenen und Dev-Parameter. Sie wirken nur im Kanal `dev` (`app/src/dev/params.ts`). |
| `version.ts`, `branding.ts`, `platform.ts`, `setup-choices.ts` | Version und Kanal, Produktname aus `branding.json`, die Brücke zum Desktop-Teil, die Wahl des Installers. |

## 56.2 Der Hauptprozess (`desktop/src/`)

| Datei oder Ordner | Aufgabe |
|---|---|
| `main.ts` | Einstieg, Fenster, Schema `app://`, Berechtigungen (Kapitel 55, 64). |
| `preload.ts` | Die Brücke (55.1). |
| `engine-ipc.ts`, `engine-host.ts`, `native-transport.ts`, `engine-path.ts` | Die Engine starten, überwachen und finden (55.2, 55.4, 43). |
| `settings/`, `files/`, `recovery/`, `steps/`, `print/`, `updates/` | Dienste des Hauptprozesses mit je eigener IPC-Datei. |
| `external-ipc.ts` | Adressen und Dateien außerhalb des Fensters öffnen (64.3). |
| `manual-path.ts`, `manual-serve.ts` | Das HTML-Handbuch ausliefern (Kapitel 53). |
| `display-choice.ts`, `renderer-choice.ts`, `interface-scale.ts`, `panel-windows.ts`, `panel-window-place.ts`, `native-window.ts` | Anzeige, Renderer, Größe der Oberfläche, Fenster der Bereiche (Kapitel 63, 37). |
| `setup-choices-file.ts` | Die Datei des Installers für den ersten Start lesen (Kapitel 62). |

## 56.3 Die Engine (`engine/src/`)

| Ordner | Aufgabe |
|---|---|
| `core/` | Hauptschleife, Rahmen, Fehler, Threads (`engine.cpp`, `frame.cpp`, `workers.cpp`). |
| `platform/` | Die Einstiegspunkte: `main_native.cpp`, `main_wasm.cpp`, `sandbox_main.cpp`. |
| `model/`, `features/`, `naming/` | Das Modell, die Schrittarten und die Benennung (Kapitel 7, 8, 30). |
| `sketch/`, `sketch_ops/` | Skizze, Löser und die Werkzeuge zum Ändern (Kapitel 19, 22, 27). |
| `kernel/`, `mesh/`, `cache/` | OCCT-Anbindung, Netze, Zwischenspeicher. |
| `file/`, `exchange/`, `export/` | Der Container `.hcube`, Import fremder Formate, Export (Kapitel 3, 48, 50). |
| `inspect/` | Messen und Analysen (Kapitel 34). |
| `assembly/` | Teile mit Gelenken setzen (52.8). |
| `sandbox/` | Regeln und Windows-Mechanik der Sandbox (Kapitel 43). |
| `diagnostics/` | Die Testbefehle `diagnostics.crash` und `diagnostics.hang`, nur in Testbauten (57.2). |
| `generated/` | `protocol.hpp` und `branding.hpp`, erzeugt. |

# 57 Bauen und Entwicklungsumgebung

## 57.1 Voraussetzungen

- Node.js ab Version 24 (`engines` in `package.json`) und die Pakete aus `package-lock.json` mit `npm ci`.
- Für die Engine unter Windows: Visual Studio 2022 oder die Build Tools mit der C++-Arbeitslast (`vswhere` findet sie, `engine/scripts/vsenv.ps1`), CMake ab 3.24, Ninja und git.
- Für das Windows-Programm als Paket: das .NET-Werkzeug `vpk`, das als lokales Werkzeug in `.config/dotnet-tools.json` steht (`dotnet tool restore`, nichts wird global installiert).

## 57.2 Die Engine bauen

Es gibt keine CMake-Presets. Die Varianten wählen die Skripte über Schalter und Namen der Bauordner.

```mermaid
flowchart LR
  F["fetch-deps.ps1<br/>pinnt Quellen nach engine/_deps"] --> B["build-windows.ps1"]
  B --> O["OCCT aus engine/_deps/occt-src<br/>einmal nach engine/_build/occt-windows-install"]
  O --> C["CMake + Ninja, Release<br/>engine/_build/windows-release"]
  C --> T["halfcube-engine-tests.exe<br/>läuft am Ende"]
  C --> X["bin/: halfcube-engine.exe, halfcube-engine-sandbox.exe, TK*.dll"]
```

*Abbildung 57.1: Von den geladenen Quellen zur Engine.*

| Schritt | Befehl |
|---|---|
| Quellen der Drittbausteine laden | `powershell -File engine/scripts/fetch-deps.ps1 [-Skip occt] [-Only eigen,boost]`, unter Linux `sh engine/scripts/fetch-deps.sh` |
| Windows bauen und C++-Tests laufen lassen | `powershell -File engine/scripts/build-windows.ps1 [Optionen]` |
| Linux übersetzen (Prüfung) | `bash engine/scripts/build-linux.sh [--test] [--test-commands] [--occt-dir <Ordner>] [--fetch]` |
| WebAssembly übersetzen (in Docker; Probe, mit `-Demo` die Engine der Browser-Demo, Kapitel 65) | `powershell -File engine/scripts/build-wasm.ps1 [-Demo] [-TestCommands]` |
| Lösertests (Kapitel 45) | `powershell -File engine/scripts/run-solver-regression.ps1` |

**Die Quellen** der Bausteine stehen mit festem Commit oder SHA-256 in `third_party/manifest.json` (Kapitel 61.2): OCCT 8.0.2, planegcs aus FreeCAD 1.1.4, Eigen, Boost, nlohmann-json, doctest. `fetch-deps` lädt sie nach `engine/_deps/` und bricht ab, wenn ein Ordner nicht beim gepinnten Stand steht. Ein Ordner mit passender Marke `.halfcube-pin` bleibt unverändert.

**OCCT** wird einmal aus den Quellen gebaut (etwa 10 Minuten) und danach wiederverwendet: Eine Marke (`.halfcube-occt` im Installationsordner) hält Quellstand und Optionen fest; stimmt sie, wird nichts neu gebaut. Das Skript baut nur die Module, die die Engine braucht, ohne FreeType, OpenGL und andere Anbindungen (Liste `$occtOptions` im Skript). Mit `-OcctDir <Ordner>` oder `HALFCUBE_OCCT_DIR` nimmt es eine vorhandene Installation.

**Schalter von `build-windows.ps1`:**

| Schalter | Wirkung |
|---|---|
| `-TestCommands` | Baut mit den Testbefehlen `diagnostics.crash` und `diagnostics.hang` in den Ordner `windows-release-testing`. Ein Release-Bau lehnt sie mit `test_commands_disabled` ab. |
| `-BuildName <Name>` | Anderer Bauordner unter `engine/_build/`, damit mehrere Arbeiten sich nicht einen Ordner teilen. |
| `-Clean` | Löscht den Bauordner der Engine vorher. |
| `-NoTests` | Lässt die C++-Tests aus. |
| `-Jobs <n>` | Zahl der parallelen Übersetzungen. |

Das Skript erkennt einen verschobenen Projektordner (die CMake-Zwischenspeicher tragen absolute Pfade) und baut dann neu. Das Ergebnis liegt in `engine/_build/windows-release[-testing]/bin/`: `halfcube-engine.exe`, `halfcube-engine-sandbox.exe`, die OCCT-DLLs (`TK*.dll`) und die Testprogramme. Die CMake-Optionen heißen `HALFCUBE_TEST_COMMANDS`, `HALFCUBE_BUILD_TESTS` und `HALFCUBE_WARNINGS_AS_ERRORS` (Vorgabe: an); eigene Warnungen sind Fehler, Warnungen der Drittbausteine werden nicht gezeigt.

Version und Bauumgebung gehen als `build_info.hpp` in die Engine ein (aus `version.txt`); `engine/src/generated/branding.hpp` stammt aus `branding.json`.

## 57.3 Die App bauen

Die Seite und der Hauptprozess sind zwei getrennte Vite-Bauten:

| Befehl | Konfiguration | Ergebnis |
|---|---|---|
| `npm run build:web` | `vite.config.ts` | `_build/web/`: die Seite, die Lizenztexte aus `app/public/` und die Änderungsliste des Kanals. Ziel `es2023`. |
| `npm run build:desktop` | `vite.desktop.config.ts` | `_build/desktop/`: `main.cjs`, `preload.cjs` und `icon.png`. CommonJS, Ziel `node24`. |

Das Vorladeskript ist ein eigener Bau, weil ein Vorladeskript mit Sandbox nur `electron` und wenige eingebaute Module laden darf und kein Modul neben sich. `velopack` bleibt außen vor: Es ist ein natives Paket und wird zur Laufzeit aus dem gepackten Programm geladen. Der Kanal (`dev`, `nightly`, `beta`, `release`) kommt aus der Umgebungsvariable `HALFCUBE_CHANNEL`, die Versionskennung aus `version.txt` Zeile 2 (`config/build-info.ts`); beides wird als `__BUILD_INFO__` eingebaut.

Das Paket mit Installer baut `scripts/build-installer.ps1` (Kopf der Datei, `installer/README.md`): Bündel, Engine mit der Laufzeit von Visual C++, Packen mit `@electron/packager`, Setzen der Electron-Fuses (64.5), `vpk pack`, das Setup-Fenster. Offizielle Nightly-, Beta- und Release-Pakete baut die CI mit `-Ci`.

## 57.4 Die Entwicklungsumgebung starten

```
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1 [start|stop|restart|status|logs] [-Neubau] [-NurDesktop] [-Ausweichport] [-ImHintergrund] [-Zweitmonitor]
```

`dev.ps1` startet den Vite-Entwicklungsserver (die Seite mit Hot Reload) und das Electron-Fenster, das ihn lädt, und baut vorher, was fehlt oder veraltet ist:

- Der Server lauscht nur auf `127.0.0.1`, mit festem Port aus `config/dev-ports.json` (`web-dev`; `e2e-cdp` ist für die Tests), und läuft mit `--force`, damit Vite seine Abhängigkeiten neu sucht.
- Das Fenster startet mit `HALFCUBE_DEV_URL` (nur ungepackt und nur `http://127.0.0.1:<Port>/` erlaubt) und mit eigenem Datenordner `_build/dev-data` (`HALFCUBE_USER_DATA`).
- Der Hauptprozess wird nicht live nachgeladen: Nach einer Änderung in `desktop/src` startet `dev.ps1 restart` ihn neu (er wird dann neu gebaut).
- Die Engine ist **nicht** Teil von `dev.ps1`. Sie muss nach 57.2 gebaut sein; der Hauptprozess findet sie in dieser Reihenfolge: `HALFCUBE_ENGINE_EXE`, `engine/_build/windows-release/bin/`, dann `windows-release-testing`. Fehlt sie, zeigt das Ladebild den Grund.
- `-NurDesktop` lädt das gebaute Bündel statt des Servers, `-ImHintergrund` startet das Fenster minimiert und ohne Fokus, `-Zweitmonitor` auf dem zweiten Monitor, `-Ausweichport` nimmt den nächsten freien Port, wenn ein fremdes Programm den eigenen belegt.
- Außerdem verdrahtet das Skript die Git-Hooks (`core.hooksPath = scripts/git-hooks`). Sie liegen in `scripts/git-hooks/`.
- `dev.ps1 status` zeigt, was läuft; `logs` die Enden der Protokolle in `_build/run/`.

Ein reiner Browser-Tab genügt nicht: Ohne Vorladeskript gibt es keine Engine, und die Seite meldet im Ladebild, dass die Brücke fehlt (`MissingBridgeTransport` in `app/src/engine/create.ts`). Im Kanal `dev` lassen sich mit Adressparametern Zustände ansehen: `?theme=graphit&mode=dark&lang=en&demo=<Name>` (`app/src/dev/params.ts`, Szenen in `app/src/dev/demos.tsx`).

# 58 Teststufen im Ganzen

| Stufe | Werkzeug und Ort | Was sie prüft | Aufruf |
|---|---|---|---|
| 1 Typen und Stil | `tsc`, `oxlint` | Typen der App, des Desktop-Teils und der Werkzeuge; jede Lint-Warnung ist ein Fehler | `npm run typecheck`, `npm run lint` |
| 2 C++-Einheitentests | doctest, `engine/tests/unit/` (`main.cpp` mit `DOCTEST_CONFIG_IMPLEMENT_WITH_MAIN`) | Engine ohne Seite: Modell, Benennung, Löser, Dateien, Export, Netze | läuft am Ende von `build-windows.ps1`; einzeln siehe 58.1 |
| 3 Vitest | `tests/unit/` | Die Seite, der Hauptprozess (ohne Electron), die Skripte, die Dokumentation; dazu Verträge gegen die echte Engine | `npm test` |
| 4 Engine über die Schnittstelle | `engine/tests/drive-engine.mjs` | Das fertige Programm antwortet auf jede Nachricht schemagerecht | `node engine/tests/drive-engine.mjs --native <Engine> --out a.json` |
| 5 Playwright auf Electron | `tests/e2e/specs/` | Das echte Programm: Fenster, Engine-Prozess, Bedienung, Farben und Kontrast, Layout | `npm run test:e2e` |
| 6 Prüfungen der Erzeugnisse | Skripte in `package.json` | Erzeugte Dateien und Dokumente sind aktuell | `npm run check:…`, 58.5 |

## 58.1 C++: doctest und die Ergänzungen

CMake baut in `engine/_build/<Name>/bin/`:

| Programm | Quelle | Zweck |
|---|---|---|
| `halfcube-engine-tests` | `engine/tests/unit/` | Die Einheitentests; CTest-Eintrag `engine-unit-tests`. |
| `halfcube-engine-fuzz-tests` | `engine/tests/fuzz/fuzz_main.cpp` | Zufällige und beschädigte Eingaben für die Leser; CTest-Eintrag `engine-reader-fuzz` (Wiederholungszahl 150). |
| `halfcube-solver-regression-tests` | `engine/tests/regression/` | Löser-Katalog und Zeittests (Kapitel 45); CTest-Einträge `solver-catalogue` und `solver-performance`. |
| `halfcube-sandbox-probe-tests`, `halfcube-sandbox-fake-engine-tests` | `engine/tests/sandbox_probe_main.cpp`, `engine/tests/sandbox_fake_engine_main.cpp` | Die Sandbox unter Windows (Kapitel 43). |

Ein einzelner Test: `halfcube-engine-tests.exe -tc="Name*"` wählt Testfälle nach Namen (doctest-Option `-tc`). Im Bauordner wählt `ctest -R <Muster>` die CTest-Einträge. Die Netz-Vergleichsdateien in `tests/fixtures/meshes/` schreibt `HC_WRITE_MESH_FIXTURES=<Ordner> halfcube-engine-tests -tc="mesh fixtures*"` neu (`engine/README.md`).

## 58.2 Vitest

Konfiguration in `vitest.config.ts`: Dateien `tests/unit/**/*.test.ts`, Umgebung `node`, fester Bau-Wert (`__BUILD_INFO__`, Kanal `dev`), Vorbereitung `tests/unit/setup/language.ts` (setzt die Startsprache auf Deutsch, unabhängig vom Rechner). Die Ordner folgen dem Code: `tests/unit/theme`, `i18n`, `engine`, `steps`, `files`, `docs` und weitere.

- **Zwei Gruppen nacheinander:** `code` läuft auf allen Prozessoren. Danach kommt `programs` mit höchstens acht Dateien gleichzeitig: Tests, die ein echtes Programm starten (an ihren Importen erkannt), und Tests mit Zeitgrenze (Liste `TIMED`). Neben voll belegten Prozessoren liefen sie sonst ohne Fehler im Code in ihr Zeitlimit.
- **Einzeln:** `npx vitest run tests/unit/theme/themes.test.ts`, einen Fall mit `-t "Teil des Namens"`.
- **Tests gegen die echte Engine** (`tests/unit/engine/`, zum Beispiel `native.test.ts`) brauchen die Bauten `windows-release` und `windows-release-testing` (57.2). Fehlt ein Bau, wird der Test mit dem Grund im Namen **übersprungen** (`tests/unit/engine/helpers/builds.ts`: `describeUnless`), ein frischer Checkout ist also grün. Andere Pfade: `HC_ENGINE_TESTING_EXE`, `HC_ENGINE_RELEASE_EXE`; `HC_ENGINE_NO_SANDBOX` startet ohne Sandbox-Starter.
- **Verträge:** `tests/unit/engine/helpers/contract.ts` hält fest, was jeder Engine-Bau einhalten muss (Handschlag, Abstürze, Abbruch), und prüft es am echten Engine-Prozess; `model-contract.ts` tut dasselbe für das Modell. Aufgezeichnete Antworten liegen in `tests/fixtures/engine/`.
- Auch Dokumente und Erzeugnisse haben Tests: `tests/unit/docs/` (Handbuch-Auslieferung und Kennungen), `tests/unit/notices/`, `tests/unit/features/`, `tests/unit/ci/`.

## 58.3 Playwright auf Electron

`npm run test:e2e` ruft `tests/e2e/run.mjs`, das `playwright test` mit allen weiteren Argumenten startet (zum Beispiel `npm run test:e2e -- welcome`). Eine Spezifikation = eine Datei in `tests/e2e/specs/`.

- Es gibt ein Projekt, `electron`. Jede Spezifikation läuft gegen das **echte Programm** mit dem echten Engine-Prozess, nicht gegen eine Seite im Browser (`playwright.config.ts`). Zwei Arbeiter, 60 Sekunden je Test, Ausgaben unter `_build/e2e/`.
- Die Vorbereitung (`tests/e2e/support/global-setup.ts`, `prepare.ts`) baut einmal Seite, Hauptprozess und eine Prüfseite für die Engine nach `_build/e2e/`, im Kanal `dev` (nur dort gibt es die Demo-Szenen). `HALFCUBE_E2E_SKIP_BUILD=1` nimmt die Bündel des vorigen Laufs.
- `tests/e2e/support/electron-app.ts` startet Electron mit `HALFCUBE_WINDOW=inactive` und `HALFCUBE_WINDOW_DISPLAY=secondary` (Fenster nehmen nie den Fokus), mit eigenem leerem Datenordner, einer Datei für den ersten Start und der Einstellung `help.seen`, damit die Einführung nicht stört. Nach dem Lauf prüft sie, dass kein Engine-Prozess zurückbleibt. Eingaben gehen über das DevTools-Protokoll, nie über den Fokus des Systems.
- **Testfenster verschieben:** Die Fenster eines Laufs lassen sich an der Titelleiste verschieben und an den Rändern in der Größe ziehen, ohne je den Fokus zu nehmen. Der Test merkt davon nichts: Die Seite behält ihre Größe und wird nur passend zum Fenster skaliert gezeichnet; Mauspositionen und Bildschirmfotos bleiben die der unskalierten Seite. Die Lage wird beim Loslassen in `_build/e2e-window/place.json` gespeichert, das nächste Testfenster öffnet genau dort (gleichzeitig offene leicht versetzt; ohne die Datei wieder auf dem Zweitmonitor). `owner-window-main.cjs` läuft dafür im Hauptprozess (`electron -r`), `owner-window.ts` im Testprozess; das Programm selbst weiß nichts davon. `owner-window.ts` greift auf innere Objekte von Playwright zu und ist bei jedem Playwright-Wechsel mit `owner-window.spec.ts` zu prüfen.
- Die Engine wählt der Lauf aus `HALFCUBE_E2E_ENGINE_EXE`, sonst `windows-release`, sonst `windows-release-testing`.
- `HALFCUBE_E2E_FORCE_DPR` legt die Skalierung der Fenster fest (Vorgabe 1, damit Pixelprüfungen auf jedem Monitor gleich ausfallen). `HALFCUBE_SOAK=1` schaltet den langen Dauertest ein.
- Hilfen in `tests/e2e/support/` lesen und schreiben die Einstellungen der laufenden Instanz (`settings.ts`), messen Farben und Linien im echten Fenster (`contrast.ts`, `line-ink.ts`, `png.ts`) und bauen Dokumente auf (`hand-build.ts`, `project-file.ts`).

## 58.4 Was zusammen gehört

Dieselbe Eigenschaft wird oft auf zwei Stufen geprüft: die Zahlen in Vitest (zum Beispiel die Kontrastpaare, 59.3), das echte Bild im Fenster in Playwright (`contrast.spec.ts`, `cvd-shots.spec.ts`). Ein Test in Vitest ist schneller; ein Playwright-Test nur dort, wo das echte Fenster, die echte Engine oder echte Pixel nötig sind.

## 58.5 Prüfungen der Erzeugnisse

| Skript | Prüft |
|---|---|
| `check:protocol` | Erzeugte Protokolldateien passen zu `protocol/` (6.1) |
| `check:notices` | Liste der Drittbausteine und Lizenztexte aktuell (61.2); braucht die geladenen Quellen der Engine |
| `check:notices-bundle` | Jedes Paket im Bündel gehört zu einem Eintrag der Liste (61.2) |
| `check:features` | Funktionsübersicht aktuell (61.3) |
| `check:manual` | Benutzerhandbuch beider Sprachen: Bilder, gleiche Gliederung, Bildverweise, nichts Internes (53.2) |
| `check:manual-anchors` | Kennungen, auf die das Programm verweist (53.3) |
| `ci:checks` | `typecheck`, `lint`, `test`, `check:protocol` nacheinander |

Die CI (`.github/workflows/ci.yml`) führt bei jedem Push auf `main`, bei jedem Pull Request und bei jedem Tag `v*` den Job `windows` (Typen, Lint, Vitest, Protokoll, Engine bauen, C++-Tests, Engine-Ansteuerung) und den Job `web` (Seite bauen, `check:notices-bundle`) aus. Die Jobs `linux` und `engine-wasm` laufen nur auf Handstart. Die Ende-zu-Ende-Läufe gehören nicht zur CI; sie laufen auf dem Entwicklungsrechner.

# 59 Farben und Themen

Alle Farben der Oberfläche und der 3D-Ansicht kommen aus einer Tabelle. Ein Baustein trägt nie eine eigene Farbe, er benutzt einen Namen aus dieser Tabelle.

## 59.1 Die Daten

`app/src/theme/themes.ts` hält die Tabelle:

- **Sieben Themen** (`themeKeys`): `praezision` (Vorgabe, „Präzision“), `skizze` („Skizze → Körper“), `graphit`, `blaupause`, `kontrast` („Hoher Kontrast“), `farbsicher`, `daemmerung` („Dämmerung“); jedes in **hell und dunkel** (`Mode`). Das sind 14 Farbwelten.
- **Farbnamen** (`colourTokenNames`): 56 benannte Werte als `#rrggbb`, zum Beispiel `bg`, `surface`, `text`, `primary`, `viewport`, `sketchFull`, `selection`, `error`. Jedes Thema führt jeden Namen in beiden Modi.
- **Linienarten** (`lineTypeNames`) mit Stärke und Strichmuster je Thema, **Deckkraftwerte** (`opacityNames`) und die Maße der 3D-Ansicht (`viewportDesign`: Punkte, Hüllen, Achsen, Griffe) und ihre Beleuchtung je Modus.
- Zwei Marken eines Themas: `highContrast` (strengere Ziele, 59.3) und `colourSafe` (blau und orange statt rot und grün für gepaarte Zustände).
- Feste Farben außerhalb der Themen: die Wortmarke (`wordmarkColours`, je Modus) und die Farben der Symbole der Palette (`symbolColours`).

Die Linienstile, die der Benutzer selbst setzt, liegen darüber (Kapitel 40); weitere Farbquellen sind `component-colours.ts`, `group-colours.ts`, `analysis-colours.ts` und `analysis-scales.ts` im selben Ordner.

## 59.2 Vom Wert zum Pixel

```mermaid
flowchart LR
  T["themes.ts<br/>Tabelle"] --> G["css.ts<br/>buildThemeCss"]
  G --> C["themes.generated.css<br/>--c-…, --w-…, --d-…, --o-…"]
  C --> TW["index.css<br/>Tailwind-Namen: bg-surface, text-fg …"]
  S["store.ts<br/>Thema und Modus"] -->|"data-theme, data-mode<br/>auf html"| C
```

*Abbildung 59.1: Die Themen vom Wert zur Oberfläche.*

1. `app/src/theme/css.ts` macht aus der Tabelle Stylesheet-Blöcke: `:root[data-theme="…"][data-mode="…"] { --c-surface-2: …; }`. Der Name wird in Bindestrich-Schreibweise gewandelt (`surface2` wird `--c-surface-2`, `kebab` in `css.ts`); Linien bekommen `--w-` (Stärke) und `--d-` (Strich), Deckkräfte `--o-`.
2. Das Ergebnis ist **eingecheckt** als `app/src/theme/themes.generated.css`, weil die Sicherheitsrichtlinie keine eingebetteten Stile erlaubt (Kapitel 64). `npm run make:theme-css` schreibt es neu; ein Test (`tests/unit/theme/themes.test.ts`, „is up to date“) schlägt fehl, wenn es nicht zur Tabelle passt.
3. `app/src/index.css` bindet die Variablen an Tailwind (`@theme inline`): `--color-surface: var(--c-surface)` und so weiter. Die Standardfarben und Standardradien von Tailwind sind entfernt; ein Baustein kann nur Namen aus der Tabelle benutzen (`bg-surface`, `text-fg`, `text-muted`, `border-line`, `bg-primary`, …).
4. `app/src/theme/store.ts` hält Thema und Modus und schreibt sie als `data-theme` und `data-mode` auf das Wurzelelement; `runtime.ts` ist der Speicher des laufenden Programms (`useTheme`). Die Wahl liegt in den Einstellungen unter `theme.key` und `theme.mode`.
5. Hell oder dunkel folgt **beim allerersten Start einmal** der Wahl des Installers, sonst dem System (`prefers-color-scheme`), und wird dann gespeichert. Ein „System“ gibt es danach nicht mehr. Vor dem ersten Skript gilt der Rückfall im Stylesheet: Vorgabethema, hell oder dunkel nach dem System.
6. Die 3D-Ansicht liest ihre Farben, Stärken und Maße aus demselben Thema (`styleFromTheme` in `app/src/viewport/style.ts`); sie hat keine eigenen.

**Eine neue Farbe anlegen:**

1. Namen in `colourTokenNames` aufnehmen und in `themes.ts` für alle sieben Themen in beiden Modi einen Wert eintragen (der Typ `ColourTokens` und der Test „has every token“ erzwingen es).
2. In `index.css` die Tailwind-Zeile ergänzen (der Test „maps every colour token to a Tailwind colour“ prüft es).
3. `npm run make:theme-css`.
4. Wo die Farbe vor einem Grund steht, das Paar in `contrastPairs` aufnehmen (59.3).

## 59.3 Die Kontrastprüfung

`app/src/theme/contrast.ts` rechnet nach WCAG 2.x (`luminance`, `contrastRatio`) und führt die Liste `contrastPairs`: je Paar eine Vordergrundfarbe auf einer oder mehreren Hintergrundfarben, mit Art und Nummer (`t…` Text, `u…` Bedienelemente, `l…` Linien der 3D-Ansicht).

| Art | Mindestverhältnis normal | Hoher Kontrast |
|---|---|---|
| Text (`text`) und Markenfarbe (`brand`) | 4,5 : 1 | 7 : 1 |
| Bedienelement (`ui`) und Linie (`line`) | 3 : 1 | 4,5 : 1 |

Die Werte stehen in `contrastTargets`. Zum Hintergrund eines Paares gehören auch **abgeleitete Farben**, die das Stylesheet mischt und die in keinem Thema stehen (`fieldTint`, `fieldTintError`, `progressTrack`, `dockTint`, `usageMark`; ihre Anteile als Konstanten wie `FIELD_TINT_SHARE` müssen zu `index.css` passen). `evaluatePairs(theme, mode)` gibt je Paar das schlechteste Verhältnis über seine Hintergründe zurück. Ein Test je Thema und Modus (`themes.test.ts`, „contrast of every theme in both modes“) fordert, dass kein Paar unter dem Ziel liegt; das Thema `kontrast` hat das strengere Ziel (`highContrast`).

Weitere Prüfungen, jeweils in `tests/unit/theme/`: das Thema „Farbsicher“ für Farbfehlsichtigkeit (`cvd-pairs.test.ts`, Simulation und Farbabstand CIEDE2000 in `tests/e2e/support/cvd.ts`), die drei Skizzenzustände (`sketch-states.test.ts`), die Farben der Bauteile (`component-colours.test.ts`) und die der Symbole. In Playwright misst `contrast.spec.ts` und weitere Spezifikationen mit `contrast` im Namen dieselben Verhältnisse am echten Fenster.

Gilt ein Paar nur mit einer begründeten Ausnahme, steht sie im Test mit dem Grund, und ein weiterer Test stellt sicher, dass die Ausnahme verschwindet, sobald sie unnötig ist (`themes.test.ts`, Ecklasche).

# 60 Texte und Übersetzungen

Deutsch ist die Quelle aller Texte, Englisch der Ersatz für alles, was einer Sprache fehlt. Beide stehen als getippter Code im Projekt. Jede weitere Sprache ist ein Ordner mit Datendateien (60.4), den auch jemand ohne Programmierkenntnisse pflegen kann. Angelegt sind Italienisch, Spanisch, Französisch und Russisch; wählbar wird eine Sprache erst, wenn sie vollständig ist und die Prüfung besteht (60.6).

## 60.1 Aufbau

- **Kern:** `app/src/i18n/de.ts` und `en.ts`. Deutsch legt die Form fest (`typeof de`), Englisch ist gegen sie getippt (`CoreMessages` in `types.ts`): Ein Schlüssel, der nur in einer Sprache steht, lässt sich nicht übersetzen.
- **Stücke je Paket:** Wer eine Schrittart oder ein Werkzeug anlegt, bringt eigene Dateien mit, statt `de.ts` zu ändern. `core.ts` findet sie mit `import.meta.glob`:

| Ordner (je `de/` und `en/`) | Landet in | Inhalt |
|---|---|---|
| `de/<art>.ts` | `steps.<art>.*` | Texte einer Schrittart; der Dateiname ist die Art |
| `de/sketch/<name>.ts` | `sketch.*` | Skizzenwerkzeuge und -formen |
| `de/main/<name>.ts` | `main.*` | Hauptfenster |
| `de/commands/<name>.ts` | `commands.*` | Titel der Befehle (Befehlssuche, Kapitel 39) |
| `de/problem/<art>.ts` | `model.problem.*` | Worte zu den Problemcodes der Engine |

- **Zusammenführen:** `mergeTexts` setzt Gruppen zusammen. Ein Schlüssel, den zwei Dateien (oder eine Datei und der Kern) setzen, ist ein Fehler im Code und wirft beim Laden, mit Namen von Datei und Schlüssel. Die Reihenfolge der Dateien ändert das Ergebnis nicht.
- **Typen:** Jede deutsche Datei trägt ihre Form in eine Schnittstelle ein (`declare module "../types.ts" { interface StepMessages { … } }`, ebenso `SketchMessages`, `MainMessages`, `CommandMessages`, `ProblemMessages`); die englische Datei wird gegen sie getippt (`MainTexts<K>` und die Verwandten). `MessageKey` ist die Vereinigung aller Pfade und wird beim Übersetzen geprüft.
- **Produktname:** In Texten steht `{product}`; `bindProduct` ersetzt es einmal beim Laden durch den Namen aus `branding/branding.json`. Der Test `tests/unit/branding-literals.test.ts` verbietet den Namen als Wortlaut im Code.

## 60.2 Laufzeit

`app/src/i18n/runtime.ts` ist der Speicher des Programms: `i18n` (`createI18nStore`) und die Haken `useI18n()` (Sprache, `decimalComma` und `t`) und `useT()`.

- `t(key, params)` schlägt den Schlüssel nach und füllt `{name}`-Platzhalter (`formatMessage`). Ein Platzhalter ohne Wert bleibt sichtbar, ein unbekannter Schlüssel wirft (`lookup`).
- **Startsprache:** die gespeicherte Wahl (Einstellung `language`); gibt es keine, die Wahl des Installers (Kapitel 62), sonst die erste Systemsprache, wenn das Programm sie anbietet, sonst Englisch (`resolveInitialLanguage`). Die Wahl wird einmal gespeichert; später gilt nur noch die des Benutzers. Eine gespeicherte Sprache, die diese Fassung nicht anbietet, zeigt Englisch und bleibt gespeichert. `document.documentElement.lang` folgt.
- **Laden:** Deutsch und Englisch sind immer da. Jede andere Sprache ist ein eigenes Stück des Bündels (`app/src/i18n/files/<kürzel>.ts`) und wird beim ersten Gebrauch aus den Dateien des Programms gelesen, nie aus dem Netz. `main.tsx` zeichnet erst nach `i18n.ready`; so blitzt beim Start keine andere Sprache auf. Beim Umschalten bleibt das Fenster in der alten Sprache, bis die neue da ist; die letzte Wahl gilt. Lässt sich eine Sprache nicht lesen, bleibt das Fenster, wie es ist (beim Start: Englisch), und der Fehler steht im Protokoll.
- **Fenster:** Abgelöste Bereichsfenster gehören zum selben Baum und wechseln mit. Der Hauptprozess hat keine Texte; die Beschriftung seiner Dialoge schickt die Seite mit.
- Im Kanal `dev` erzwingt `?lang=<kürzel>` eine Sprache für einen Seitenaufruf, ohne zu speichern, auch eine unfertige. `?lang=pseudo` verlängert jeden deutschen Text (60.7).
- **Zahlen und Daten:** `localeOf(language)` gibt die Kennung für `Intl`, `usesDecimalComma(language)` oder `decimalComma` aus `useI18n()` das Dezimalzeichen, `formatTimestamp` den Zeitstempel. Nie `language === "de"` abfragen, um etwas über Zahlen zu erfahren. Eingabefelder lesen in jeder Sprache Komma und Punkt; Formeln und Dokumente ändern sich durch die Sprache nicht.
- **Nur auf Deutsch und Englisch** gibt es Handbuch, Clips, Änderungsprotokoll, Funktionsübersicht, Angaben zu Drittbausteinen und die Kopfzeile der Parametertabelle (CSV). `contentLanguage(language)` sagt, welche der beiden eine Sprache dort bekommt: Deutsch nur für Deutsch, sonst Englisch. Abschnitte und Sprungmarken des Handbuchs bleiben dadurch dieselben.

## 60.3 Einen Text anlegen

1. Passende Stelle wählen: gehört der Text zu einer Schrittart, ihre Datei `de/<art>.ts`; zu einem Skizzenwerkzeug `de/sketch/<name>.ts`; zum Hauptfenster `de/main/<name>.ts`; sonst den Kern `de.ts`.
2. Den deutschen Schlüssel mit Text eintragen. Platzhalter als `{name}`. Den Produktnamen als `{product}`, nie als Wort.
3. Dieselbe Stelle in `en/…` mit demselben Schlüssel und denselben Platzhaltern eintragen. Der Übersetzer ist der Compiler: Es lässt sich sonst nicht bauen.
4. Im Code `t("…")` mit dem vollen Pfad benutzen.
5. `npx vitest run tests/unit/i18n` prüfen lassen.

Die Tests in `tests/unit/i18n/i18n.test.ts` stellen zur Laufzeit sicher: gleiche Schlüssel und gleiche Platzhalter in beiden Sprachen, kein leerer Text (bis auf eine genannte Ausnahme), im Deutschen Anrede mit „du“, kein deutscher Text, der unübersetzt im Englischen steht. Weitere Dateien halten festgenagelte Formulierungen und Namensräume (`ui-texts.test.ts`, `text-namespaces.test.ts`, `step-texts.test.ts`, `sketch-texts.test.ts`, `problem-texts.test.ts`).

Die Texte der Engine-Probleme kommen nicht als Text aus der Engine: Sie schickt einen Code mit Werten, die Seite macht den Satz (`model.problem.*`). Das Benutzerhandbuch und die Hilfe sind kein Teil dieses Systems (Kapitel 53).

Ein neuer oder geänderter Text macht eine fertige Übersetzung unvollständig: `npm run check:translations` nennt den fehlenden Schlüssel, und der Test `translation-check.test.ts` schlägt an. Ändert sich nur der deutsche Wortlaut, merkt die Prüfung das nicht; dann die Übersetzungen von Hand mitziehen.

## 60.4 Weitere Sprachen: die Dateien

| Datei | Inhalt |
|---|---|
| `translations/languages.json` | Alle bekannten Sprachen: Kürzel, eigener Name, Kennung für Zahlen und Daten. Programm und Installationsprogramm lesen dieselbe Liste. |
| `translations/offered.generated.json` | Die wählbaren Sprachen; schreibt nur `npm run check:translations -- --write`. |
| `translations/<kürzel>/language.json` | `{ "complete": false }`, bis die Übersetzung fertig ist. |
| `translations/<kürzel>/<bereich>.json` | Die Texte eines Bereichs: `common.json`, `sketch.json`, `steps/<art>.json`, `main/<gruppe>.json` … (`fileOfKey` in `scripts/i18n/source.ts`). |
| `translations/<kürzel>/setup.json` | Die Texte des Installationsprogramms (Schlüssel `setup.*`). |
| `translations/<kürzel>/library.json` | Namen der mitgelieferten Materialien und Aussehen (`library.*`). |
| `docs/uebersetzung/` | Anleitung für Übersetzer und ein Glossar je Sprache. |

Es gibt bewusst eine Datei je Bereich statt einer je Sprache: Mehrere Menschen oder Agenten können gleichzeitig arbeiten, ohne dieselbe Datei anzufassen. Jede Datei trägt ihre Texte unter dem vollen Schlüssel, versteht sich also für sich allein, und `putFiles` legt sie einfach übereinander. `overlay` (`merge.ts`) legt das Ergebnis über Englisch: Ein fehlender, leerer oder falsch geformter Eintrag bleibt Englisch, ein unbekannter wird übergangen.

**Mehrzahl** (`plural.ts`): Deutsch und Englisch haben für „eins“ einen eigenen Schlüssel (`…One`). Eine Sprache mit mehr Formen schreibt statt des Textes `{ "$plural": "count", "one": …, "few": …, "many": …, "other": … }`; die Form wählt `Intl.PluralRules`. Im Code ändert sich nichts, solange die Zahl als Parameter übergeben wird. Das Installationsprogramm kennt keine Formen.

**Eine Sprache hinzufügen:** Zeile in `languages.json`, Ordner mit `language.json`, `app/src/i18n/files/<kürzel>.ts` nach dem Muster der anderen, Eintrag in `loaders` (`core.ts`; der Compiler verlangt ihn), dann `npm run translations:glossary`.

## 60.5 Übersetzen

| Befehl | Tut |
|---|---|
| `npm run translations:glossary` | Schreibt `docs/uebersetzung/glossar.<kürzel>.md` neu: Deutsch und Englisch aus der Oberfläche, ausgefüllte Spalten bleiben. Die Begriffe stehen in `scripts/i18n/glossary-terms.ts`. |
| `npm run translations:work -- --lang it --area steps/hole` | Schreibt die offenen Texte eines Bereichs als flache Liste nach `_build/i18n/work/`. |
| `npm run translations:apply -- --lang it <datei>` | Ordnet eine flache Liste `{ "<schlüssel>": "<text>" }` in die Dateien ein, in der Reihenfolge der Quelle. |
| `npm run check:translations` | Tabelle aller Sprachen; mit `--lang`, `--area` und `--hints` die Einzelheiten. |

## 60.6 Die Prüfung

`scripts/i18n/rules.ts` kennt Fehler und Hinweise. **Fehler** halten eine Sprache aus dem Programm: fehlender oder überzähliger Text, falsche Platzhalter, ausgeschriebener Produktname, fehlende oder unbekannte Mehrzahlformen, unveränderter englischer oder deutscher Text (außer unter `"$same"` genannt), veränderte Fehlercodes und Formelwörter, Zeichen, die der Schrift fehlen, falsche Leerzeichen, doppelte Schlüssel, Text in der falschen Datei. **Hinweise** sind Ausreißer in der Länge gegenüber dem Deutschen, ein anderes Satzende, ein Zahlwort ohne Formen und eine Abweichung vom Glossar.

Wählbar ist eine Sprache, wenn `language.json` sie fertig nennt **und** kein Fehler bleibt. Der Test `tests/unit/i18n/translation-check.test.ts` vergleicht die Liste der wählbaren Sprachen mit diesem Ergebnis und verlangt ein aktuelles Glossar.

Die Schrift Geist enthält alle Buchstaben der angelegten Sprachen, auch das kyrillische Alphabet. Es fehlt das schmale geschützte Leerzeichen U+202F, das `Intl` im Französischen zwischen Tausendern setzt; es kommt aus der Systemschrift und ist unsichtbar.

## 60.7 Platz für längere Texte

`npm run check:text-room` öffnet Ladebild, Willkommensbild, Hauptfenster, Einstellungen und alle Funktionsdialoge der Galerie in einem Edge ohne Fenster bei 960 und 1280 Pixeln Breite, einmal auf Deutsch und einmal mit verlängerten Texten, und nennt jeden Text, der nur verlängert abgeschnitten wird. Mit `--lang it` prüft es eine Übersetzung, mit `--shots` legt es Bilder nach `_build/i18n/text-room/`. Es läuft ohne Engine: Was nur mit einem Modell erscheint, sieht es nicht. `npm run check:setup-layout` baut das Installationsprogramm und prüft jede seiner Seiten in jeder Sprache, die Texte dafür hat.

**Auswahlleisten bei langen Wörtern.** `Segmented` (`app/src/ui/Segmented.tsx`) ist die verbundene Leiste für eine Wahl. Mit `orientation="auto"` (Voreinstellung) bleibt sie eine Reihe, solange die Wörter in den Platz passen, und wird sonst dieselbe Leiste als senkrechte Liste, ohne dass etwas abgeschnitten, versteckt oder seitlich gescrollt wird. Gemessen wird vor dem ersten Zeichnen: Die Breite der Reihe wird gemerkt, solange sie eine Reihe ist, und neu gemessen, wenn sich die Wörter ändern, die Schrift geladen ist oder der Platz wechselt (`ResizeObserver`). Nur Wörter und Platz entscheiden, nie der gewählte Wert, die Form wechselt also nicht während der Arbeit. Den Platz bestimmt der Elternknoten abzüglich der Geschwister in derselben Zeile; `BarRoom` nennt ein anderes Element, wenn die Leiste dessen Breite nutzen darf. `onOrientation` meldet den Wechsel. `"horizontal"` und `"vertical"` erzwingen eine Form. `LanguageChoice.tsx` erzwingt die Liste ab mehr als drei Sprachen.

# 61 Info-Fenster, Drittbausteine und Funktionsübersicht

## 61.1 Das Info-Fenster

„Über HalfCube“ (`app/src/about/`) ist ein Dialog mit einem dunklen Markenstreifen links (Logo, Wortmarke, Version mit Kanalzeichen, Marken „Frühphase“ und Kanal, Urheberzeile) und zwei Reitern rechts, „Info“ und „Lizenzen“.

| Datei | Aufgabe |
|---|---|
| `AboutDialog.tsx`, `AboutInfo.tsx`, `AboutLicences.tsx`, `about.css` | Dialog, die beiden Reiter. |
| `state.ts` | Der Zustand liegt in der Adresse: `?about=info` oder `?about=licenses&item=<id>`, `aboutStore.open(...)`. Ein Neuladen (F5) behält die Ansicht. Eine Quelle für das ganze Fenster: Titelleiste, Statuszeile und Willkommensbild rufen nur `open`, der eine Dialog in `App.tsx` liest. |
| `catalogue.ts` | Die Liste der Lizenzen: eigene Texte (`selfItems`: die Lizenz des Programms, PolyForm Shield 1.0.0, und die Datei `NOTICE`) und die erzeugten Drittbausteine, gruppiert und durchsucht. `EARLY_ACCESS` schaltet die Marke „Frühphase“. |
| `licences-data.ts` | Die einzige Stelle, die `third-party.generated.ts` einliest und gegen den Typ `ThirdPartyEntry` prüft. |
| `licence-text.ts` | Lädt eine Lizenz als Textdatei der Seite (`licenses/<id>.txt`), nur Pfade der Form `licenses/<name>.txt`. |
| `external-url.ts` | Welche Adressen das Programm an den Browser gibt (nur einfache https-Adressen, 64.3). |
| `sandbox-view.ts`, `version-report.ts` | Die Stufe der Sandbox der Engine in den technischen Einzelheiten; der Text von „Version kopieren“ (Produkt, Version, Electron, OCCT, Stufe). |

## 61.2 Die Liste der Drittbausteine

Die Liste im Reiter „Lizenzen“ wird erzeugt, nie von Hand geschrieben: `npm run notices` (`scripts/notices/generate.ts`, Bausteine in `notices.ts`). Eingaben, alle gelesen und nichts erfunden:

| Eingabe | Gibt |
|---|---|
| `third_party/manifest.json` | Bausteine der Engine: Version, SPDX-Lizenz, Quelle, Lizenzdateien, wo gepinnt geladen |
| `package.json`, `package-lock.json`, `node_modules/` | Baum der Pakete der Seite, ihre Versionen, Lizenzen und Texte |
| `engine/_deps/` | Lizenzdateien und Kopfzeilen der Quellen der Engine (nach `fetch-deps`) |
| `third_party/licenses/` | Eingelegte Texte, wo ein Baustein keinen mitbringt (durch SHA-256 festgelegt) |
| `third_party/notices.sources.json` | Von Hand: Gruppen (`engine`, `ui`, `shell`), Zwecke und Anzeigenamen, die wenigen Tatsachen, die keine Datei hält (mit Gegenprüfung); Electron, Velopack und die Laufzeit von Visual C++ müssen bei neuer Version bestätigt werden |
| `LICENSE`, `NOTICE`, Schriften | Eigene Texte |

Ausgabe: `app/src/about/third-party.generated.ts` (die Einträge) und `app/public/licenses/<id>.txt` (die Texte, im Bündel unter `licenses/`). Ein fehlender oder widersprüchlicher Eintrag erzeugt nie ein Teilergebnis: Alle Probleme werden gesammelt gemeldet (Ausgang 2). `--check` meldet Abweichung mit Ausgang 1. Veraltete Texte von Bausteinen, die es nicht mehr gibt, löscht das Schreiben.

`npm run check:notices-bundle` (`verify-bundle.ts`) baut die Seite in einen temporären Ordner und prüft, dass jedes Paket im Bündel zu einem Eintrag gehört, keines der als „nicht gebündelt“ geführten darin steckt und jede genannte Textdatei im Bau liegt; außerdem importieren Hauptprozess und Vorladeskript nichts außer `electron`.

Wer ein Paket in `package.json` aufnimmt oder eine Bibliothek in die Engine, muss es in `notices.sources.json` oder `manifest.json` eintragen und `npm run notices` ausführen, sonst schlagen die Prüfungen an.

## 61.3 Die Funktionsübersicht

„Was kann HalfCube?“ zeigt, was die aktuelle Fassung wirklich kann (nichts Geplantes). Die **eine Quelle** ist `docs/funktionen/funktionen.json`.

- Form: Bereiche (`featureAreaIds`: `sketch`, `body`, `view`, `ui`, `install`, `general`, in dieser Reihenfolge wie im Änderungsprotokoll), je mit Titel und einer kurzen Zeile für die Karte des Willkommensbildes, und Einträge mit Titel, Anmerkung und Taste, Unterpunkte eine Ebene tief. Alle Texte stehen in beiden Sprachen. Tasten stehen sprachneutral (`Ctrl+Z`), das Programm schreibt sie in der Sprache der Oberfläche.
- `app/src/features/data.ts` liest die Datei und prüft die Form beim Laden; ein Test (`tests/unit/features/data.test.ts`) prüft die echte Datei. Ein verformter Eintrag fällt in der CI auf, nicht beim Benutzer.
- Der Dialog (`FeaturesDialog.tsx`, `FeatureEntries.tsx`, `search.ts`, `state.ts`) liegt wie das Info-Fenster in der Adresse (`?features=<Bereich>`), hat links die Bereiche mit Trefferzahl und rechts die Einträge, und eine Suche.
- `npm run features` (`scripts/features/generate.ts`, `render.ts`) schreibt daraus die öffentlichen Dateien `docs/funktionen/FUNKTIONEN.md` und `FEATURES.md`; `check:features` prüft sie.

Eine sichtbare Funktion verlangt also zwei Änderungen: einen Eintrag in `funktionen.json` und danach `npm run features`.

# 62 Willkommensbild und Einrichtung

Zwei Dinge hängen am ersten Start: die Wahl, die der Installer trifft, und das Willkommensbild des Programms.

## 62.1 Die Wahl des Installers

Das Setup-Fenster (`installer/setup/`, Seiten Willkommen, Lizenz, Ort, Installieren, Fertig) schreibt am Ende `setup-choices.json` in den Datenordner des Benutzers (`%APPDATA%\HalfCube`): genau die Felder `version` (1), `language` (das Kürzel einer angebotenen Sprache, 60.4) und `colorMode` (`light` oder `dark`).

1. Der Hauptprozess liest die Datei beim Start (`readSetupChoices` in `desktop/src/setup-choices-file.ts`). Sie darf höchstens 4096 Byte groß sein, wird als JSON gelesen (eine Byte-Order-Marke am Anfang, wie sie PowerShell schreibt, wird abgeschnitten) und streng geprüft (`parseSetupChoices` in `app/src/setup-choices.ts`: genau diese drei Schlüssel, Version 1, nur die erlaubten Worte). Alles andere gilt als „keine Datei“ und wird mit einer Zeile ins Protokoll vermerkt. Ein fehlendes Dokument ist der Normalfall.
2. Das Vorladeskript fragt den Hauptprozess **synchron** (`ipcRenderer.sendSync(IPC_SETUP_CHOICES)`), weil die Seite die Wahl vor ihrem ersten Bild braucht. Der Hauptprozess antwortet nur dem eigenen obersten Rahmen. Die Seite liest `window.desktopBridge.setupChoices`.
3. Die Wahl wirkt **nur beim ersten Start**: `language` bestimmt die Startsprache (60.2), `colorMode` hell oder dunkel (59.2). Danach gelten die gespeicherten Einstellungen.
4. Entwicklung und Tests (ungepackt) können eine andere Datei angeben: `HALFCUBE_SETUP_CHOICES_FILE`. Im gepackten Programm wirkt die Variable nicht.

Die Seite „Sprache“ gibt es im Programm selbst nicht; die Sprache wählt der Installer (Kommentar in `Welcome.tsx`). Das Setup-Fenster und das Entfernen beschreibt `installer/README.md`.

## 62.2 Das Willkommensbild

`app/src/screens/welcome/Welcome.tsx` ist ein Dialog mit drei Seiten, links eine Schrittleiste:

| Seite | Inhalt |
|---|---|
| 1 | Der Leitsatz (`branding.slogan`, auch in der deutschen Fassung englisch, mit `lang="en"` für Vorlesegeräte), die Zeile zu Preis und Konto, der Hinweis zur Frühphase und das Bild: ein Modell, halb in der 3D-Ansicht, halb gerendert. |
| 2 | „Das ist schon drin“: eine Karte je Bereich der Funktionsübersicht (`FeaturesPage.tsx`); eine Karte öffnet „Was kann HalfCube?“ bei diesem Bereich (61.3). |
| 3 | „Womit möchtest du anfangen?“: Neues Projekt, Projekt öffnen, Kurze Tour. |

**Das Bild** (`pictures/light.webp`, `pictures/dark.webp`) ist ein CSS-Hintergrund, damit nur die Fassung des gewählten Modus geladen wird, und Schmuck (`aria-hidden`). Rund um das Modell ist es durchsichtig. `scripts/render/welcome-picture.ts` erzeugt es aus einer Projektdatei: `welcome-model.ts` lässt die Engine das Modell rechnen, `welcome-view.ts` öffnet die Datei im gebauten Programm und fotografiert dessen 3D-Ansicht, das Bildprogramm rechnet die andere Hälfte mit derselben Kamera, `welcome-compose.ts` schneidet beide im 45-Grad-Winkel zusammen. Die Ansicht wird einmal auf Schwarz und einmal auf Weiß fotografiert; aus dem Unterschied ergibt sich, wo sie durchsichtig ist. Das Modell stammt auch im dunklen Bild aus der hellen Ansicht, weil deren dunkle Kanten auf dem weißen Gehäuse gut zu sehen sind; das Raster hat die Farben des jeweiligen Modus. Die gerechnete Hälfte entsteht wie im Arbeitsbereich Rendern, nur hängt unter dem Deckel zusätzlich eine Lampe. Im dunklen Bild ist das Licht um 40 Grad gedreht, sonst spiegelt sich eine Lampe als harter Streifen in den Scheiben, und kühler gestellt, damit die Seite des Gehäuses neutral bleibt.

Die Seitenfolge ist in `steps.ts` als reine Funktionen (`nextPage`, `previousPage`, `stepState`) und damit einzeln zu testen.

**Wann es erscheint:** `App.tsx` öffnet es, wenn die Einstellung `welcome.hidden` nicht `1` ist **und** die Adresse nicht `screen=main` trägt, und zeigt es erst, wenn das Ladebild an das Hauptfenster übergeben hat (`welcomeOpen && startupDone`). Es kommt also bei jedem Start, bis der Benutzer „Beim nächsten Start nicht mehr anzeigen“ ankreuzt (`preference.ts`, `welcomeHiddenKey`).

**Was es auslöst:**

- **Neues Projekt:** `files.flow.newDocument()`; gibt es ungespeicherte Änderungen, fragt der Dateiablauf zuerst. Bricht der Benutzer ab, bleibt das Willkommensbild offen. Ohne Dateidienst (Demo-Szenen) wird ein leeres Dokument angelegt.
- **Projekt öffnen:** `files.flow.open()` mit dem Dialog des Systems.
- **Kurze Tour:** schließt das Willkommensbild und fordert die Einführung des lebendigen Helfers an (`helperStore.requestIntro()`, Kapitel 53.6).
- Jede Schließung (Esc, Knopf, „Später“) setzt die Adresse auf `screen=main`, damit ein Neuladen gleich im Hauptfenster landet.

Solange das Willkommensbild offen ist, warten drei Dinge: die Wiederherstellung nach einem Absturz (`checkRecovery`), die Meldung über beschädigte Einstellungen (`useSettingsProblems`) und die Hinweise des Helfers (`helperReady`). Das Info-Fenster und die Funktionsübersicht liegen über dem Willkommensbild; ihr Zustand steht in der Adresse.

# 63 Anzeige, Renderer und Skalierung

## 63.1 Der Renderer der 3D-Ansicht

`app/src/viewport/three-viewport.ts` benutzt `THREE.WebGPURenderer` aus `three/webgpu`. Dieser Renderer nimmt **WebGPU**, wenn es vorhanden ist, sonst einen **WebGL-2-Zweig** derselben Bibliothek. Beide zeichnen mit vierfacher Kantenglättung (MSAA 4x) und mit umgekehrtem Float-Tiefenpuffer (`reversedDepthBuffer`, Kapitel 42); ohne die Erweiterung `EXT_clip_control` fällt der WebGL-Zweig auf den normalen Tiefenpuffer zurück, und `BackendInfo.reversedDepth` meldet es.

- `createRenderer` legt den Renderer an, ruft `renderer.init()` und liest zurück, womit er wirklich läuft (`BackendInfo`: `backend` `"WebGPU"` oder `"WebGL2"`, `forcedWebGL2`, Adapter oder `webglRenderer`, `msaaSamples`, `reversedDepth`, `initMs`). Das geht in die Meldungen und in „Über HalfCube“.
- `createViewport` (`app/src/viewport/index.ts`) lädt three.js erst bei Bedarf und meldet einen Fehler, wenn weder WebGPU noch WebGL 2 anspringt.
- **Erzwungenes WebGL 2:** Die Umgebungsvariable `HALFCUBE_RENDERER=webgl2` (auch im installierten Programm) ist für Tests und zur Diagnose auf einer bestimmten Grafikkarte. Es ist **keine Einstellung des Benutzers**. `desktop/src/renderer-choice.ts` hängt `renderer=webgl2` an die Adresse des Fensters (`addressWithRenderer`); `MainWindow.tsx` liest es einmal beim Öffnen, `ViewportView.tsx` gibt es als `renderer` weiter. Ein anderer Wert als `webgl2` oder `auto` wird im Protokoll vermerkt und ignoriert.
- **Wenn die Ansicht nicht startet:** `app/src/viewport/unavailable.ts` macht aus der Messung (`GraphicsProbe`: gibt es WebGPU, gibt es WebGL 2) einen Text mit Code. `HC-VIEW-001`: keine Grafikschnittstelle. `HC-VIEW-002`: eine ist da, der Start scheiterte. `HC-VIEW-003`: Grafikgerät verloren und nicht wiederherzustellen. `HC-VIEW-004`: ein Programmteil der Ansicht ließ sich nicht laden. Die rohe Fehlermeldung der Bibliothek ist nie der Text, sie steht nur in den Einzelheiten.

**Grafikoptionen:** `app/src/viewport/graphics.ts` kennt drei Stufen (`standard`, `high`, `maximum`, Vorgabe `high`) und Einzeloptionen (Tonwertkurve, Umgebungslicht, Bodenschatten, Größe der Schattenkarte, Auflösung, Ruhebild mit 0, 16, 32 oder 64 Bildern, Umgebungsverdeckung, Spiegelungen). `app/src/prefs/graphics-settings.ts` speichert die Wahl: die Stufe oder `custom`; die eigenen Werte bleiben beim Wechsel der Stufe erhalten. Eine neue Option braucht ihren Eintrag in `graphicsOptionSpecs`, eine Beschreibung in `app/src/screens/main/graphics-options.ts` und Texte; ein Test fällt, solange eine Option der Ansicht fehlt.

## 63.2 Wahl des Monitors

Nur wenn `HALFCUBE_WINDOW_DISPLAY` gesetzt ist (`primary` oder `secondary`), wählt das Programm den Monitor; sonst entscheidet das System. Der Hauptprozess (`planPlacement`, `placeOnDisplay` in `main.ts`) benutzt die reinen Funktionen in `desktop/src/display-choice.ts`:

- `chooseDisplay`: „primary“ ist der Hauptmonitor. „secondary“: unter den anderen zuerst Querformat, dann die größte Fläche in echten Pixeln, dann der nächste zum Hauptmonitor, dann die kleinste Kennung. Mit nur einem Monitor bleibt es der Hauptmonitor.
- `windowRectOn`: das Fenster zentriert im Arbeitsbereich, in Standardgröße 1440 × 900 oder, wenn es nicht passt, Arbeitsbereich minus 6 % Rand je Seite.
- Weil Windows bei gemischten Skalierungen Größe und Lage falsch umrechnet, setzt `placeOnDisplay` das Rechteck bis zu dreimal neu und schreibt das Ergebnis ins Protokoll.

`HALFCUBE_WINDOW` (`inactive` oder `minimized`) startet das Fenster, ohne den Fokus zu nehmen; das Fenster ist dann nicht aktivierbar (`focusable: false`) und die Fenster der Bereiche bleiben auf dem Monitor des Hauptfensters (`panel-windows.ts`, Kapitel 37). Das minimierte Zeigen läuft über `native-window.ts` (Windows: `SW_SHOWMINNOACTIVE`), weil `minimize()` das nächste Fenster aktivieren würde. Beide Variablen sind für Tests und den Start im Hintergrund durch `dev.ps1` da (57.4).

## 63.3 Größe der Oberfläche

Einstellung „Größe der Oberfläche“ (Reiter „Darstellung“), gespeichert als `settings.interfaceScale`. Die Stufen stehen in `app/src/prefs/interface-scale.ts`: `90`, `100` (Vorgabe), `110`, `125`, `150` Prozent.

- Die Größe ist der **Zoomfaktor der Fenster** (`webContents.setZoomFactor`, `desktop/src/interface-scale.ts`). Die Seite zeichnet weiter in CSS-Pixeln, Schrift, Symbole, Knöpfe, Abstände und Dialoge wachsen zusammen, die Zeichenfläche der 3D-Ansicht bleibt scharf (ihre Gerätepixel folgen dem Pixelverhältnis der Seite) und zeigt denselben Teil des Modells auf derselben körperlichen Fläche.
- Der Hauptprozess liest den Wert beim Laden der Einstellungen und bei jedem Schreiben (`onLoaded` und `onWritten` in `main.ts`) und wendet ihn nach jedem Laden eines Fensters erneut an, weil eine neu geladene Seite bei 100 % beginnt.
- **Wenn das Fenster zu klein ist:** Eine Stufe gilt nur, solange der Inhaltsbereich mindestens `MIN_PAGE` (940 × 550) mal Stufe groß ist (`effectiveInterfaceScale`); sonst gilt die nächstkleinere, die passt. So bleibt nichts unerreichbar, und ein größeres Fenster bringt die gewählte Stufe zurück. Die Stufen unter 100 % passen überall, wo 100 % passt.
- Die Fenster der Bereiche folgen immer dem Faktor des Hauptfensters (`attachPanel`), damit ein Bereich überall gleich aussieht.
- Sonst ändert nichts den Zoom: Das Programm hat kein Menü, also tun Strg + Plus, Strg + Minus und Strg + 0 nichts.

# 64 Sicherheit im Überblick

Dieses Kapitel fasst zusammen, was das Programm gegen Fehlgebrauch schützt, und nennt für jede Maßnahme die Stelle. Es ersetzt nicht die Kapitel zu einzelnen Bereichen (Sandbox, Kapitel 43; Leser, Kapitel 50; Updates, Kapitel 2).

## 64.1 Das Fenster (Electron)

In `desktop/src/main.ts` (`createWindow` und die Anmeldungen darum):

| Maßnahme | Stelle |
|---|---|
| Kontextisolation an, keine Node-Integration (auch nicht in Arbeitern), Sandbox, Websicherheit an, keine unsicheren Inhalte, kein `webview`-Tag | `webPreferences` in `createWindow`, `app.enableSandbox()` |
| Entwicklerwerkzeuge nur im ungepackten Programm | `devTools: !app.isPackaged` |
| Genau eine Instanz je Datenordner | `requestSingleInstanceLock` |
| Keine Navigation weg von der eigenen Seite, auch kein Umleiten | `will-navigate`, `will-redirect` mit `isOwnUrl` |
| Keine neuen Fenster, außer den Fenstern der Bereiche (`about:blank`, geprüfte Merkmale) | `setWindowOpenHandler` mit `deny`; `panel-windows.ts` erlaubt genau diese |
| Kein `webview` | `will-attach-webview` wird verhindert |
| Nur eine Berechtigung: Schreiben in die Zwischenablage | `setPermissionRequestHandler`, `setPermissionCheckHandler` |
| Kein Netzzugriff der Seite außer der eigenen Herkunft (und dem Entwicklungsserver) | `webRequest.onBeforeRequest`: erlaubt sind `app://<Name>/`, `blob:`, `data:`, im ungepackten Programm `devtools://` und der Entwicklungsserver |
| Der Entwicklungsserver nur auf `127.0.0.1`, nur ungepackt | `readDevUrl` |
| Eine andere Engine und andere Dateien für den ersten Start nur ungepackt | `engine-path.ts` |

Das Schema `app://<Name>/` liefert `serveApp` aus dem Ordner `_build/web` (im installierten Programm im Paket): nur `GET` und `HEAD`, der Pfad wird normalisiert und muss im Bündelordner liegen, Dateitypen aus einer festen Tabelle. Das Handbuch kommt aus einem eigenen Ordner mit denselben Prüfungen und zusätzlich einer Prüfung der echten Pfade (Kapitel 53.5).

## 64.2 Kopfzeilen und Inhaltsrichtlinie

`config/security.ts` ist die eine Quelle für den `app://`-Handler und den Entwicklungsserver (`vite.config.ts`, `isolationHeaders`):

- **Isolation:** `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`, `Cross-Origin-Resource-Policy: same-origin`. Andere Herkünfte können Ressourcen weder einbetten noch die Browsing-Gruppe teilen; das Programm hängt von der Isolation nicht ab.
- **Inhaltsrichtlinie (CSP):** `default-src 'self'`, `script-src 'self'`, `style-src 'self'` (keine eingebetteten Skripte und Stile, daher das eingecheckte Stylesheet der Themen, 59.2), `img-src 'self' data: blob:`, `font-src 'self'`, `worker-src 'self'` (Arbeiter nur aus dem Bündel, nie aus `blob:` oder `data:`), `connect-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`, `form-action 'none'`. Es gibt **kein** `wasm-unsafe-eval`: Die Seite lädt kein WebAssembly.
- Dazu `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` und eine `Permissions-Policy`, die Kamera, Mikrofon, Ortung, USB, seriell, HID und Bluetooth sperrt.
- **Handbuch:** `manualResponseHeaders` sind dieselben, aber mit `frame-ancestors 'self'`, damit das Fenster das Handbuch in einem Rahmen zeigen darf. Die Seiten des Handbuchs tragen eine eigene, noch strengere Richtlinie (`scripts/docs-html/page.mjs`).

Die E2E-Spezifikation `csp-workers.spec.ts` prüft, dass der Arbeiter der Silhouetten unter der Richtlinie läuft; `main-window-navigation.spec.ts` die Sperre der Navigation.

## 64.3 Der Weg nach draußen und die Brücke

- **Kein allgemeiner IPC-Zugang.** Das Vorladeskript legt nur benannte, schmale Aufrufe in die Seite (`bridge` in `preload.ts`). Engine-Nachrichten laufen am Vorladeskript vorbei über den Port (55.2).
- **Jeder Handler prüft den Absender** mit `isTrustedFrame` (oberster Rahmen, eigene Adresse) und die Argumente noch einmal. Die Seite wird nie als vertrauenswürdig behandelt.
- **Nach draußen** geht nur: eine einfache https-Adresse (`parseExternalUrl`: kein Benutzername, kein Kennwort, höchstens 2048 Zeichen), die Lizenzdatei von Chromium, die neben der ausführbaren Datei liegt, und das Handbuch an einem geprüften Abschnitt (`desktop/src/external-ipc.ts`). Die Seite nennt nie einen Dateipfad.
- **Ins Netz** gehen nur zwei Dinge, beide aus dem Hauptprozess: die Suche nach Updates (Kapitel 2) und ein Fehlerbericht, nachdem der Benutzer auf „Senden“ geklickt hat (Kapitel 66).
- **Dateien und Programme** wählt der Benutzer im Dialog des Systems; ein Pfad, den die Seite liefert, wird nicht benutzt. „3D drucken“ startet nie ein Programm, das die Seite nennt (`desktop/src/print/`, Kapitel 51). Dasselbe gilt für Tabellen und Export.
- **Fenster der Bereiche** bekommen die Einstellungen des Hauptfensters ohne Vorladeskript: ohne Brücke, mit Sandbox, und es wird nie etwas in sie geladen (`panel-windows.ts`).

## 64.4 Die Engine

- **Eigener Prozess**, verbunden nur über anonyme Pipes (`native-transport.ts`): kein Port, kein Name, den ein anderer Prozess öffnen könnte.
- **Sandbox unter Windows:** AppContainer-Profil mit Job-Objekt, mit Stufen von LPAC bis „nur Job“; im installierten Programm lässt sich der Starter nicht abschalten, ein fehlender Starter ist eine beschädigte Installation (Kapitel 43). Die Stufe geht an die Seite und erscheint bei einer schwächeren Stufe in der Statuszeile und in „Über HalfCube“.
- **Eingaben der Engine sind Eingaben von außen:** die Leser fremder Formate sind gehärtet und werden mit zufälligen und beschädigten Dateien getestet (Kapitel 50, `halfcube-engine-fuzz-tests` in 58.1); Rahmen haben feste Grenzen (55.2).
- **Absturz und Hängen** gefährden die Seite nicht: Der Host überwacht und meldet, die Seite entscheidet über den Neustart und setzt eine Grenze (55.4).

## 64.5 Das gepackte Programm

Beim Packen setzt `scripts/ci/electron-fuses-lib.ts` fünf Fuses der Electron-Datei und liest sie zurück (`scripts/ci/electron-fuses.ts`, von `build-installer.ps1` gerufen):

| Fuse | Zustand | Wirkung |
|---|---|---|
| `RunAsNode` | aus | `ELECTRON_RUN_AS_NODE=1` macht das Programm nicht zum Node-Interpreter |
| `EnableNodeOptionsEnvironmentVariable` | aus | `NODE_OPTIONS` wird nicht gelesen |
| `EnableNodeCliInspectArguments` | aus | `--inspect` öffnet keinen Debugger-Port |
| `OnlyLoadAppFromAsar` | an | nur `resources\app.asar` wird geladen, nie ein loser Ordner daneben |
| `EnableEmbeddedAsarIntegrityValidation` | an | `app.asar` muss zum eingebetteten Hashwert passen |

Die Fuses gelten nur für die gepackte Kopie; das Electron aus `node_modules`, das `dev.ps1` und die E2E-Läufe starten, behält seine Voreinstellung. Der Schutz vor dem Verändern der Dateien wirkt erst, wenn der Installationsordner für andere Programme nicht beschreibbar oder die Datei signiert ist; **ob das Programm signiert wird, ist in den Quellen nicht festgelegt** und hier nicht geprüft. Den Test der Fuses enthält `tests/unit/ci/electron-fuses.test.ts`.

## 64.6 Eigene Sicherheitsregeln beim Ändern

- Neuer IPC-Aufruf: Kanalname im Vertrag der App, Handler mit `isTrustedFrame` und Prüfung der Argumente, schmaler Aufruf im Vorladeskript, einschließlich Test.
- Neue Seite oder neue Quelle von Inhalten: sie muss unter der Inhaltsrichtlinie von 64.2 laufen; wer sie lockern will, ändert `config/security.ts` an der einen Stelle und begründet es dort.
- Neue Datei, die das Programm öffnet oder schreibt: über einen Dialog des Systems, nie über einen Pfad der Seite.
- Windows-Programme (`attrib.exe`, `reg.exe`, `powershell.exe` …) startet der Hauptprozess nur über `desktop/src/system-program.ts` mit vollem Pfad, Installer und Deinstallation ebenso mit vollem Pfad: Einen bloßen Namen sucht Windows zuerst im aktuellen Ordner. `tests/unit/system-programs.test.ts` prüft das am Quelltext.

# 65 Die Browser-Demo

Die Demo ist ein Ordner mit statischen Dateien: die Oberfläche des Programms und die Engine als WebAssembly-Modul. Alles rechnet im Browser des Besuchers; der Server liefert nur Dateien aus. Sie ist ein eigener Bau. Das Windows-Programm enthält davon nur die kleine Weiche in `app/src/platform-limits.ts`.

## 65.1 Bauen und ansehen

| Schritt | Befehl | Ergebnis |
|---|---|---|
| Engine | `powershell -File engine/scripts/build-wasm.ps1 -Demo` | `engine/_build/wasm-demo/`: `halfcube-engine.mjs`, `halfcube-engine.wasm` und `licenses/` mit den Texten der Laufzeit (Emscripten, musl, LLVM). Braucht Docker. |
| Engine für die Tests | dasselbe mit `-TestCommands` | `engine/_build/wasm-demo-testing/` mit den Befehlen, die die Engine abstürzen oder hängen lassen. |
| Seite | `npm run build:demo` | `_build/demo/` |
| Ansehen | `npm run serve:demo` | Ein kleiner Server auf `127.0.0.1` mit den richtigen Kopfzeilen; er nennt die Adresse. `HALFCUBE_DEMO_PORT` legt den Port fest. |

`-Demo` setzt `HALFCUBE_FILE_EXCHANGE=OFF`: Die Leser und Schreiber fremder Formate (STEP, IGES, STL, OBJ, 3MF, DXF) werden nicht übersetzt, und die OCCT-Teile, die nur sie brauchen, nicht gelinkt. Ihre Befehle beantwortet `engine/src/platform/without_exchange.cpp` mit `unknown_command`. Das Modul ist dadurch ein Viertel kleiner (23,4 statt 31,5 MB). Dazu gelten höchstens 2 GB Speicher (`HALFCUBE_WASM_MAX_MEMORY`) und `-sDYNAMIC_EXECUTION=0`: kein Code aus Zeichenketten.

`vite.demo.config.ts` baut `app/demo.html`, legt die zwei Dateien der Engine mit einer Prüfsumme im Namen in `engine/`, schreibt die Lizenzseiten und legt neben jede große Datei eine gepackte Fassung (`.br`, `.gz`). Umgebungsvariablen: `HALFCUBE_DEMO_ENGINE` (anderer Engine-Ordner), `HALFCUBE_DEMO_OUT` (anderer Ausgabeordner), `HALFCUBE_DEMO_QUICK=1` (schnell statt klein packen).

## 65.2 Was offen und was gesperrt ist

**Die Liste steht in einer Datei:** `app/src/demo/open-tools.ts`. Sie nennt die offenen Werkzeuge des Körper- und des Skizzenreiters und die offenen Einträge des Menüs „Datei“. Alles andere bleibt sichtbar, ausgegraut, mit dem Grund „Nur im Programm möglich“. Ein Werkzeug öffnen oder sperren heißt: seine Id dort eintragen oder entfernen. `tests/unit/demo/page.test.ts` prüft, dass es jede Id gibt und dass die Beispiele nur offene Werkzeuge brauchen.

**Die Weiche.** `app/src/platform-limits.ts` kennt nur `lockedReason(bereich, id)`. Die Werkzeugleiste, die Befehlssuche, das Ringmenü, das Menü „Datei“, die Tastenkürzel und die Einstellungen fragen dort. Das Programm setzt nichts und sperrt darum nichts; die Demo setzt ihre Regeln (`app/src/demo/limits.ts`), bevor das Fenster gezeichnet wird. Eine neue Stelle, die ein Werkzeug startet, ohne die Werkzeugleiste zu fragen, muss `lockedReason` selbst fragen.

## 65.3 Aufbau der Seite

| Datei in `app/src/demo/` | Aufgabe |
|---|---|
| `main.tsx`, `setup.ts` | Einstieg. `setup.ts` ist der erste Import: Es setzt `window.desktopBridge` mit `kind: "browser"`, denn Einstellungen, Sprache und Thema lesen die Brücke schon beim Laden. Was der Brücke fehlt (Updates, Export, Drucken, Tabellen), behandelt das Programm als nicht vorhanden. |
| `engine-download.ts` | Lädt und übersetzt das Modul und zeigt den wirklichen Anteil als ersten Schritt des Ladebilds. Ein Neustart der Engine lädt nichts noch einmal. |
| `engine-host.ts` | Gegenstück zu `desktop/src/engine-host.ts`: startet den Worker, gibt der Seite einen `MessagePort` und überwacht. |
| `engine-worker.ts`, `engine-worker-core.ts` | Der Worker: Speicher belegen, `_hc_handle` rufen, Antworten weitergeben, Absturz melden. |
| `files.ts`, `ExamplePicker.tsx`, `examples.ts`, `examples/` | „Öffnen“ bietet die Beispiele an, „Speichern unter“ lädt die Projektdatei herunter. Die Beispiele sind lesbare Dokumente mit deutschen Namen; `examples.ts` übersetzt die Namen, auch in Formeln. |
| `settings.ts` | Einstellungen im `sessionStorage` des Tabs. Die Demo setzt keine Cookies. |
| `DemoBar.tsx`, `ScreenGate.tsx`, `texts.ts` | Die Zeile über dem Programm; der Hinweis für Telefone und Fenster unter 960 Pixel Breite (vorher wird nichts von der Engine geladen); die Texte der Demo. |

**Ein Faden.** Die Engine liest nichts, während sie rechnet. Darum wartet die Schlange der Befehle im Host: Er gibt der Engine einen Befehl nach dem anderen, beantwortet `ping` selbst und nimmt einen abgebrochenen Befehl aus der Schlange. Der laufende lässt sich nicht unterbrechen. Bricht ihn der Benutzer ab, hat er `CANCEL_GRACE_MS` Zeit; eine Engine mit Arbeit, die 180 Sekunden (`SILENCE_MS`) weder antwortet noch einen Fortschritt meldet, gilt als hängend. In beiden Fällen endet der Worker, und die Seite startet einen neuen, wie nach einem Absturz (55.4). `SharedArrayBuffer` wird nicht gebraucht.

## 65.4 Ausliefern

- **Ordner:** `_build/demo/` vollständig unter einen eigenen Pfad. Alle Adressen sind relativ, der Pfad ist frei.
- **Als eigene Seite verlinken,** nicht in einem Rahmen: Die Richtlinie verbietet Rahmen (`frame-ancestors 'none'`).
- **Auf einer Website:** Die Seiten unter `website/` nehmen den fertigen Ordner beim Bauen unter `/demo/` auf (Schalter `demo` in `website/config/site.json`, Beschreibung in `website/demo/README.md`). Die Kopfzeilen für den Pfad schreibt der Bau aus `config/demo/headers.ts` in die `_headers` der Website und `node website/tools/hosting.mjs` in das Caddy-Beispiel; die Seiten der Website behalten ihre strenge Richtlinie. Die Links geben Sprache und Ansicht mit (`?lang=de&mode=dark`). Veröffentlicht wird nie der Dev-Bau: `HALFCUBE_CHANNEL=release npm run build:demo`; `npm run check:website` meldet einen Dev-Bau als Fehler.
- **Kopfzeilen** für jede Datei des Pfads, auch für das Skript des Workers: `demoHeaders` in `config/demo/headers.ts`. Das sind die des Programms (64.2) mit einer Ergänzung, `script-src 'self' 'wasm-unsafe-eval'`. Schickt der Server für denselben Pfad eine zweite `Content-Security-Policy`, gelten beide zusammen, und die strengere sperrt WebAssembly: Die Richtlinie der übrigen Website muss für diesen Pfad ersetzt werden.
- **Typen:** `.wasm` als `application/wasm`, `.mjs` als `text/javascript` (`CONTENT_TYPES`).
- **Packen:** die `.br`- oder `.gz`-Dateien mit `Content-Encoding` ausliefern oder den Server packen lassen. Dateien in `assets/` und `engine/` ändern ihren Inhalt nie und dürfen ein Jahr zwischengespeichert werden, die HTML-Seiten nicht.

## 65.5 Lizenzen und Austausch der Bibliotheken

OCCT und planegcs stehen unter der LGPL und sind hier fest in das Modul gebunden, anders als im Windows-Programm, wo OCCT aus eigenen DLLs kommt. Die Demo liefert darum mit:

- die Seiten `notices-de.html` und `notices-en.html` (`config/demo/notices.ts`), von jeder Ansicht aus über „Lizenzen und Quellcode“ erreichbar: alle Bestandteile mit Version, Lizenztext und Quelle, dazu den Hinweis auf OCCT;
- den Verweis auf den Quellcode von Oberfläche und Engine;
- die Anleitung, die Engine mit geänderten Bibliotheken zu bauen: Quellen mit `fetch-deps.ps1` laden, in `engine/_deps/` ändern, `build-wasm.ps1 -Demo -FreshOcct`, `npm run build:demo`. `-FreshOcct` ist nötig, weil sonst das schon gebaute OCCT benutzt wird.

Die zwei Dateien in `engine/` lassen sich auch einzeln tauschen, solange Namen und Protokoll gleich bleiben. Wird eine ausgelieferte Fassung veröffentlicht, muss der Quellcode genau dieser Version öffentlich sein.

## 65.6 Tests

- `tests/unit/demo/`: Host, Worker-Logik, Download, Dateien, Einstellungen, Liste, Lizenzen und Kopfzeilen; `wasm-engine.test.ts` lädt das echte Modul in einem Node-Worker, rechnet jedes Beispiel in beiden Sprachen und vergleicht es mit der nativen Engine. Fehlt ein Bau, wird die Gruppe mit dem Grund im Namen übersprungen.
- `npm run test:demo`: Playwright mit dem installierten Microsoft Edge, ohne Fenster (`playwright.demo.config.ts`, `tests/demo/`, Ausgabe in `_build/demo-e2e/`). Jeder Test schlägt fehl, wenn die Seite eine fremde Adresse anfragt, einen Cookie setzt oder einen Fehler in die Konsole schreibt. `HALFCUBE_DEMO_SKIP_BUILD=1` nimmt den vorigen Bau.

# 66 Fehler melden

Ein Fehlerbericht ist ein Text, den das Programm zusammenstellt, der Benutzer vorher vollständig sieht und ein kleiner Vermittler in ein Discord-Forum legt. Das Fenster gibt es zweimal: in der Oberfläche und, ohne ihre Teile, auf der Absturzseite.

## 66.1 Die Teile

| Datei | Aufgabe |
|---|---|
| `app/src/report/wire.ts` | Der Vertrag zwischen Programm und Vermittler: Arten, Längen, Prüfung, Antworten, Berichtsnummer. Beide Seiten benutzen dieselbe Datei. |
| `app/src/report/report-text.ts`, `texts.ts` | Der Text des Berichts und seine Prüfungen |
| `app/src/report/scrub.ts`, `known-names.ts` | Entfernt Pfade, Dateinamen, Adressen und Namen aus technischen Texten |
| `app/src/report/recent-codes.ts` | Merkt sich die letzten Fehlercodes seit dem Start; `ErrorNotice` trägt sie ein |
| `app/src/report/session.ts`, `ReportDialog.tsx`, `ReportButton.tsx` | Zustand, Fenster und Knopf |
| `app/src/screens/crash/CrashReport.tsx` | Dasselbe Fenster für die Absturzseite: eigenes Markup, eigenes CSS, englische Texte direkt aus `i18n/en/main/report.ts` |
| `desktop/src/report/` | Systemangaben, Namen des Kontos und des Rechners, Senden, Speichern |
| `services/report-relay/` | Der Vermittler (Cloudflare Worker) mit einer Anleitung zum Einrichten |

## 66.2 Was im Bericht steht

- **Was der Benutzer schreibt, bleibt unverändert.** Nur unsichtbare Zeichen fallen weg (`cleanText`).
- **Alle technischen Texte werden bereinigt,** bevor der Benutzer sie sieht: zuerst auf der Seite (Pfade, Dateinamen, Adressen, Namen aus dem offenen Dokument), dann im Hauptprozess (Konto, Rechner, Domäne). Antwortet der Hauptprozess nicht, steht nur der Fehlercode im Bericht.
- **Jede Systemangabe** hat ein eigenes Kästchen. Die Vorschau ist Zeichen für Zeichen der Text in `ReportPayload.text`; es gibt kein Feld, das nebenher mitgeht.
- Das Bereinigen ist ein Muster-Abgleich. Einen Namen, der weder im Dokument noch im System vorkommt und wie ein gewöhnliches Wort aussieht, erkennt es nicht. Darum die Vorschau.

## 66.3 Senden

`RelayClient` (`desktop/src/report/relay-client.ts`) schickt ein `POST` mit JSON an **eine** Adresse. Die Seite kann sie weder nennen noch erfahren. Nur https, keine Weiterleitung, eine Zeitgrenze, höchstens 64 KiB, immer nur eine Sendung zugleich. Die Anfrage läuft in einer eigenen Sitzung, die nur im Speicher liegt, ohne Cookies, mit einem neutralen User-Agent und einer Sperre für jede andere Adresse. Die Antwort wird mit `parseAnswer` geprüft; alles Unerwartete ist ein Fehler.

| Code | Bedeutung |
|---|---|
| `HC-REPORT-001` | keine Verbindung |
| `HC-REPORT-002` | keine Antwort in der Zeit; der Bericht kann angekommen sein |
| `HC-REPORT-003` | zu viele Berichte |
| `HC-REPORT-004` | abgelehnt oder unerwartete Antwort |
| `HC-REPORT-005` | zu groß |
| `HC-REPORT-006` | der Dienst nimmt keine Berichte an |
| `HC-REPORT-007` | nicht als Datei gespeichert |
| `HC-REPORT-008` | Fehler im Programm selbst |

## 66.4 Die Adresse eintragen

`config/report-relay.json` enthält die Adresse (`endpoint`); der Bau backt sie ein. Leer heißt: Es wird nichts gesendet, das Fenster bietet statt „Senden“ Kopieren und Speichern an, und die Website sagt nichts über das Senden. Mit einer Adresse erscheint „Senden“, und die Datenschutzseite der Website beschreibt es beim nächsten Bau von selbst. Eine ungültige Adresse gilt im Programm als leer (eine Zeile im Protokoll); der Bau der Website bricht damit ab.

Die Adresse ist kein Geheimnis. Geheim ist nur die Adresse des Webhooks, und sie steht nur beim Vermittler.

Im ungepackten Programm lenkt `HALFCUBE_REPORT_URL=http://127.0.0.1:<Port>/<Pfad>` das Senden auf einen Testdienst auf demselben Rechner um. Andere Adressen werden abgelehnt, das installierte Programm liest die Variable nicht.

## 66.5 Der Vermittler

Er prüft jede Anfrage vollständig neu und vertraut dem Programm nicht: Methode, Typ, Größe beim Lesen, genaue Felder. Anfragen mit `Origin` (Webseiten) lehnt er ab. Es gelten 3 Berichte je Minute und Absender und 100 am Tag insgesamt; lässt sich eine Grenze nicht prüfen, wird nichts weitergegeben. Der Text steht in einem Code-Block, Erwähnungen und Vorschauen sind aus, ein langer Bericht hängt als Textdatei an. Im Protokoll stehen nur feste Wörter und Statuszahlen.

Einrichten, Abschalten, der mögliche Missbrauch und was nicht geprüft ist: `services/report-relay/README.md`.

## 66.6 Einen neuen Ort anbinden

- Ein Fehlerhinweis mit `ErrorNotice` hat den Knopf von selbst. In schmalen Bereichen `reportable="small"`, ohne Knopf `reportable={false}`.
- Sonst `openReport()` aus `app/src/report/open.ts` aufrufen, mit dem Fehler, wenn es einen gibt. Was dort hineingeht, wird bereinigt.
- In der Browser-Demo sind alle Wege gesperrt (`lockedReason("report", …)`), denn sie kann nicht senden.

## 66.7 Tests

- `tests/unit/report/`: Bereinigen, Text, Zustand, Zugänge, Absturzseite, Senden, IPC und der Vermittler gegen ein nachgebautes Discord (`relay.test.ts`).
- `tests/e2e/specs/report.spec.ts`: das echte Programm gegen einen Testdienst auf `127.0.0.1`.
- Das Hochladen zu Cloudflare und ein echtes Discord-Forum prüft kein Test.

# 67 Bilder rendern

Aus dem offenen Dokument entsteht ein fertiges Bild. Gerechnet wird es in einem eigenen Programm, `halfcube-render.exe`, neben der Engine. Dieses Kapitel beschreibt die Schnittstelle: Nachrichten, Szene, Licht, Kamera, Ablage der Bilder, den Prozess und die Befehle.

Den Arbeitsbereich in der Oberfläche beschreibt 67.9. In den Tests rechnet ein einfacher Ersatz (67.7).

```mermaid
flowchart LR
  P["Seite<br/>RenderSession"] <-->|"MessagePort"| H["Hauptprozess<br/>RenderHost"]
  P -->|"render.mesh"| E["Engine"]
  H -->|"startet"| L["Sandbox-Starter<br/>--program=render"]
  L --> R["halfcube-render.exe<br/>LPAC"]
  H <-->|"stdin/stdout-Rahmen"| R
  P --> B["ProjectPictures<br/>(in der .hcube)"]
```

## 67.1 Nachrichten

Quelle ist `protocol/render-protocol.json`; `node protocol/generate-render.mjs` erzeugt `app/src/render/generated/protocol.ts` und `engine/src/generated/render_protocol.hpp` (Typen, Grenzen, strenge Leser). `npm run check:protocol` prüft beide Protokolle. Der Rahmen ist der der Engine: Vorspann, JSON-Kopf, Nutzdaten.

| Zum Programm | Vom Programm |
|---|---|
| `hello`, `scene`, `render`, `cancel`, `ping` | `ready`, `sceneReady`, `progress`, `preview`, `result`, `cancelled`, `error`, `pong` |

- Die Leser lehnen unbekannte Felder, fehlende Felder, Zahlen außerhalb ihres Bereichs, Puffer außerhalb der Nutzdaten und Nutzdaten ohne Puffer ab. Was mehrere Felder braucht (Puffergröße zur Anzahl, Verweise, Summen), prüfen `check.ts` und `scene.cpp`.
- Eine Vorschau ist immer das ganze Bild in voller Größe.
- `hello` und `ping` schickt nur der Hauptprozess.

## 67.2 Die Szene

`app/src/render/scene.ts`. `takeSnapshot` hält Dokument, Anzeigekörper, Plätze und Kamera fest; danach kann der Benutzer weiterbauen, ohne dass etwas davon ins Bild kommt.

- **Netze:** Der Engine-Befehl `render.mesh` vernetzt eine Kopie des Körpers fein. Das Netz der 3D-Ansicht bleibt, wie es ist, und der nächste Neuaufbau findet es wieder. Gehört die Antwort zu einem neueren Körper (`meshKey`) oder ist es ein Netzkörper, steht das Anzeigenetz der Momentaufnahme dafür.
- **Einheiten:** Meter um die Mitte der Szene, in 64 Bit gerechnet und dann auf Float32 gerundet.
- **Vorkommen:** ein Netz je Körper, je Platz eine Instanz. Ausgeblendete Körper fehlen.
- **Aussehen:** je Fläche, jedes verschiedene einmal.

## 67.3 Kamera

`app/src/render/camera.ts`. Die Höhe des Bilds zeigt, was die Höhe der Ansicht zeigt, perspektivisch und orthografisch. Ein anderes Format zeigt links und rechts mehr oder weniger. Eine andere Brennweite verschiebt das Auge, damit das Ziel gleich groß bleibt. Die Unschärfe wirkt nur perspektivisch. `pictureFrame` gibt die vier Ecken des Bildausschnitts für einen Rahmen in der 3D-Ansicht.

## 67.4 Licht und Einstellungen

`HalfCubeDocument.render` (`app/src/document/render-setup.ts`) enthält Stimmung (`studio`, `window`, `evening`, `dark`), Richtung, Helligkeit, Schatten, Lichtfarbe, spiegelnden Boden, ohne Hintergrund, Format, Brennweite und Unschärfe. Jede Änderung ist ein Undo-Schritt; Vorgaben werden nicht gespeichert. `lightOf` macht daraus Lampen, Himmel und Boden als Zahlen. Ansicht und Bildprogramm lesen dieselben Werte.

Qualität, Größe und Gerät gehören dem Benutzer: Einstellungen `renderQuality`, `renderSize`, `renderDevice`. Die Zeile für das Gerät erscheint nur, wenn das Bildprogramm mehr als ein Gerät gemeldet hat (`device-choice.ts`); ebenso ihr Eintrag in der Befehlssuche.

## 67.5 Die Bilder im Projekt

`ProjectPictures` (`app/src/render/pictures.ts`) hält die fertigen PNG-Dateien, bis man sie löscht. Sie stehen in der `.hcube` (3.3, Grenzen in 3.8), aber nicht im Verlauf: Rückgängig ändert sie nicht, und die automatische Sicherung enthält sie nicht. Nach dem Neuladen der Seite oder dem Wiederherstellen einer Sicherung holt `FileFlow.bringBackPictures` sie aus der Projektdatei; ein Speichern wartet darauf. Bilder, die nach dem letzten Speichern entstanden sind, gehen bei einem Absturz verloren.

## 67.6 Prozess und Fehler

`desktop/src/render-host.ts` startet je Fenster höchstens ein Bildprogramm, über den Sandbox-Starter (Kapitel 43) mit `--program=render`. Der Starter kennt genau zwei Programme und nimmt keinen Pfad. Die Speichergrenze ist 60 % des Arbeitsspeichers, mindestens 2 GiB. Ein Abbruch hat 4 s Zeit, ein Ping 20 s; danach wird das Programm beendet. Beendet wird es auch, wenn es mehr als 1000 Nachrichten in einer Sekunde, einen Kopf über 256 KiB oder ein Bild in einer anderen als der verlangten Größe schickt; Vorschauen, die schneller als alle 500 ms kommen, erreichen die Seite nicht. Engine, Dokument und Fenster laufen weiter, das nächste Bild startet ein neues Programm. Solange ein Bild rechnet, hält `desktop/src/stay-awake.ts` den Computer wach (Electrons `powerSaveBlocker`, höchstens einer für alle Fenster); der Bildschirm darf ausgehen.

| Code | Bedeutung |
|---|---|
| `HC-RENDER-001` | Programm fehlt oder startet nicht |
| `HC-RENDER-002` | abgestürzt |
| `HC-RENDER-003` | zu wenig Speicher |
| `HC-RENDER-004` | antwortet nicht |
| `HC-RENDER-005` | Szene zu groß |
| `HC-RENDER-006` | Bild zu groß |
| `HC-RENDER-007` | kein sichtbarer Körper |
| `HC-RENDER-008` | Engine lieferte keine Netze |
| `HC-RENDER-009` | Gerät meldet einen Fehler |
| `HC-RENDER-010` | Fehler im Programm selbst |
| `HC-RENDER-011` | kein Platz für weitere Bilder im Projekt |
| `HC-RENDER-012` | nur im Programm, nicht in der Demo |

## 67.7 Ein Bildprogramm schreiben

`engine/src/render/` enthält alles außer dem Rechnen. Ein Programm leitet von `Renderer` ab (`describe`, `setScene`, `render`) und ruft in `main` nur `runProgram(argc, renderer)` auf. Es meldet sich über `Progress` (`report`, `preview`, `previewDue`, `cancelled`) und wirft `RenderFailure` oder `std::bad_alloc`. Bilder sind RGBA mit 8 Bit, sRGB, nicht mit Alpha multipliziert, oberste Zeile zuerst.

Der Ersatz `engine/tests/render_standin/` liegt nur im Bauordner `render-standin-tests` und nie im Paket; das installierte Programm lehnt ihn ab.

| Umgebungsvariable (nur Entwicklung) | Wirkung |
|---|---|
| `HALFCUBE_RENDER_EXE` | Pfad des Bildprogramms |
| `HALFCUBE_RENDER_MEMORY_MB` | Speichergrenze in MiB |
| `HALFCUBE_TEST_RENDER` | der Ersatz benimmt sich falsch: `crash`, `hang`, `memory`, `memory-exit`, `stubborn`, `slow` |

## 67.8 Befehle

`render.start`, `render.cancel`, `render.setLight`, `render.setGround`, `render.setCamera`, `render.image.list`, `render.image.delete` (`app/src/commands/builtin-render.ts`). `render.start` antwortet, sobald die Momentaufnahme steht; den Fortgang zeigt `model.render.getState()`. Zeigt das Fenster nicht einfach alle sichtbaren Körper an ihrem Platz (Isolieren, Explosionsansicht), setzt es `CommandWorkspace.renderPlaces`.

## 67.9 Der Arbeitsbereich

Alles liegt in `app/src/screens/main/render/`; `MainWindow.tsx` setzt die Teile ein, solange der Bereich „Rendern“ offen ist.

| Teil | Aufgabe |
|---|---|
| `use-render-workspace.ts` | verbindet Sitzung, Befehle und Oberfläche; ruft beim Betreten `render.open()`, beim Verlassen `render.close()` auf |
| `render-desk.ts` | was gerade zu sehen ist: Modell, entstehendes Bild, fertiges Bild oder Fehler; offene Menüs; Bilder, die noch nicht gespeichert sind |
| `RenderStage.tsx` | Rahmen des Ausschnitts und an derselben Stelle das Bild, darunter Fortschritt oder Speichern, Kopieren, Löschen |
| `RenderButton.tsx` | der Knopf mit Qualität und Größe, gebaut aus den Listen in `app/src/render/output.ts` |
| `RenderMenus.tsx`, `LightPanel.tsx` | Ansicht, Format und Objektiv; Stimmungen, Regler und Untergrund |
| `RenderStrip.tsx` | Modell und alle Bilder des Projekts, als kleine Vorschauen |
| `RenderChip.tsx` | Fortschritt in der Statusleiste, wenn ein anderer Bereich offen ist |
| `render-model.ts` | Rechenregeln ohne Fenster: Lage des Rahmens, Restzeit, Texte der Regler |

- **Laufendes Bild:** `close()` bricht es nicht ab. Es rechnet weiter, während man im anderen Bereich baut.
- **Sperren:** `workspace-lock.ts` legt fest, welche Befehle im Bereich erlaubt sind; die Form lässt sich dort nicht ändern.
- **Licht in der 3D-Ansicht:** `app/src/render/view-light.ts` macht aus denselben Werten eine Vorschau. Spiegelung, Unschärfe und weiche Schatten zeigt nur das Bild.
- **Projektion:** Ein eigenes Objektiv oder Unschärfe schaltet die Ansicht auf perspektivisch, solange der Bereich offen ist.
- **Kacheln der Stimmungen:** `moods/*.png`, erzeugt mit `node scripts/render/mood-tiles.ts --program <halfcube-render.exe>`.

## 67.10 Tests

- `tests/unit/render/`: Szene, Kamera gegen die Projektion der 3D-Ansicht, Licht, Protokoll mit kaputten Nachrichten, Sitzung, PNG. `render-native.test.ts` fährt den ganzen Weg mit echtem Starter und Ersatz.
- `tests/unit/engine/pictures-engine.test.ts`, `tests/unit/files/flow-pictures.test.ts`: Bilder in der Projektdatei.
- `tests/unit/screens/render/`: Regeln des Arbeitsbereichs. `tests/e2e/specs/render-workspace.spec.ts`: der ganze Ablauf mit dem Ersatz, Kontraste, schmales Fenster.
- doctest: `engine/tests/unit/render/shell_test.cpp`, `engine/tests/unit/inspect/render_mesh_test.cpp`.
