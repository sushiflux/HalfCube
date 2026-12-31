# Das Programm übersetzen

English: [README.en.md](README.en.md)

Deutsch ist die Quelle, Englisch springt ein, wo einer Sprache ein Text fehlt. Jede Sprache besteht nur aus Textdateien unter `translations/<kürzel>/`, Deutsch und Englisch im selben Format wie alle anderen; Code muss für eine Übersetzung niemand anfassen. Angelegt sind Italienisch (`it`), Spanisch (`es`), Französisch (`fr`) und Russisch (`ru`).

## Die Dateien

Je Bereich gibt es eine Datei, zum Beispiel `common.json`, `sketch.json`, `steps/extrude.json` (ein Werkzeug), `main/keys.json` (ein Teil des Hauptfensters), `setup.json` (das Installationsprogramm) und `library.json` (Namen der Materialien). Jede trägt ihre Texte unter dem vollen Schlüssel:

```json
{
  "steps": {
    "hole": {
      "title": "Foro"
    }
  }
}
```

Wer einen Bereich übernimmt, arbeitet nur in dessen Datei. So kommen sich zwei nie in die Quere. `translations/de/` und `translations/en/` haben dieselben Dateinamen und Schlüssel (nur `library.json` und `language.json` fehlen dort): Ein Blick in die deutsche Datei zeigt, was zu übersetzen ist.

`translations/notes.json` enthält Hinweise, die man dem Wortlaut nicht ansieht (auf Englisch, je Text oder Gruppe von Texten). Die Arbeitsliste schreibt sie als `note` neben die Texte; `npm run translations:work` gibt sie also mit aus.

## So geht es

1. **Glossar zuerst.** `docs/uebersetzung/glossar.<kürzel>.md` enthält die Fachbegriffe. Die leere Spalte ausfüllen, bevor der erste Text übersetzt wird. Danach heißt ein Begriff überall gleich.
2. **Arbeitsliste holen.** `npm run translations:work -- --lang it --area steps/hole` schreibt nach `_build/i18n/work/it/steps.hole.json`, was in diesem Bereich noch fehlt: je Text den Schlüssel, Deutsch, Englisch, die Länge, ab der es eng wird (`maxLength`), und, falls vorhanden, die Notiz (`note`). Ohne `--area` entsteht die Liste aller Bereiche. `--all` nimmt auch die fertigen Texte auf.
3. **Übersetzen.** Das Ergebnis ist eine einfache Liste `{ "<schlüssel>": "<text>" }` in einer eigenen Datei, zum Beispiel daneben als `steps.hole.done.json`.
4. **Einsetzen.** `npm run translations:apply -- --lang it _build/i18n/work/it/steps.hole.done.json` ordnet die Texte in die richtigen Dateien ein. Mit einem unbekannten Schlüssel wird nichts geschrieben.
5. **Prüfen.** `npm run check:translations -- --lang it --area steps/hole --hints`. Fehler (`ERROR`) müssen weg. Hinweise (`hint`) ansehen und entscheiden.

Die Dateien unter `translations/` lassen sich auch direkt bearbeiten; die Prüfung ist dieselbe.

## Regeln für die Texte

- **Platzhalter** wie `{name}` bleiben genau so stehen, dürfen im Satz aber wandern. `{product}` ist der Name des Programms und wird nie ausgeschrieben.
- **Anrede:** Deutsch sagt „du“. Nimm die in deiner Sprache für Programme übliche Anrede und bleib dabei: Italienisch und Spanisch „tu“/„tú“, Französisch „vous“, Russisch „вы“ (klein geschrieben).
- **Kurz bleiben.** Knöpfe, Reiter und Feldnamen haben wenig Platz. Wird ein Wort deutlich länger als das deutsche, ein kürzeres suchen.
- **Fachbegriffe** kommen aus dem Glossar. Maßgeblich ist, wie CAD-Programme in deiner Sprache sie nennen, nicht die wörtliche Übersetzung.
- **Unverändert bleiben** Fehlercodes (`HC-…`), Funktionen der Formeln (`round(x)`, `if(…)`), Dateiendungen, Einheiten und Internetadressen.
- **Weiches Trennzeichen** (eine Stelle, an der ein langes Wort umbrechen darf): in der Datei als `\u00ad` schreiben, nie als unsichtbares Zeichen.
- **Zahlen im Text** mit dem Dezimalzeichen der Sprache schreiben. Formeln in Dokumenten ändern sich durch die Sprache nie.
- **Anführungszeichen und Satzzeichen** nach den Regeln der Sprache. Vor `:`, `;`, `?` und `!` im Französischen ein geschütztes Leerzeichen (U+00A0), nicht das schmale U+202F: Das fehlt in der Schrift des Programms.
- **Gleich wie Englisch oder Deutsch?** Wenn ein Text in deiner Sprache wirklich so heißt wie im Englischen oder im Deutschen (französisch „Masse“, „Extrusion“), den Schlüssel oben in der Datei unter `"$same": ["…"]` nennen. Sonst gilt er als vergessen. Nie ein schlechteres Wort nehmen, nur um die Meldung loszuwerden.

## Mehrzahl

Ein Text mit einer Zahl darf statt eines Satzes seine Formen tragen:

```json
"steps": { "$plural": "count", "one": "{count} шаг", "few": "{count} шага", "many": "{count} шагов", "other": "{count} шага" }
```

`$plural` nennt den Platzhalter mit der Zahl (ohne Klammern). Russisch braucht immer alle vier Formen: `one` (1, 21, 31 …), `few` (2 bis 4, 22 …), `many` (0, 5 bis 20 …) und `other` (Brüche wie 1,5). Die Arbeitsliste nennt die Texte, bei denen das Pflicht ist (`plural`). Italienisch, Spanisch und Französisch brauchen es selten, weil die Texte für genau eins einen eigenen Schlüssel haben (`…One`). Im Installationsprogramm (`setup.json`) gibt es keine Formen; den Satz dort so bauen, dass er zu jeder Zahl passt.

## Fertig werden

Eine Sprache ist erst im Programm und im Installationsprogramm wählbar, wenn alles da ist:

1. `npm run check:translations -- --lang it` meldet keinen Fehler.
2. `npm run check:text-room -- --lang it` zeigt, wo ein Text abgeschnitten wird; für das Installationsprogramm `npm run check:setup-layout`.
3. In `translations/it/language.json` steht `"complete": true`.
4. `npm run check:translations -- --write` nimmt die Sprache in die Auswahl auf.

Handbuch, Änderungsprotokoll, Funktionsübersicht und die Angaben zu den Lizenzen gibt es auf Deutsch und Englisch. Alle anderen Sprachen zeigen dort Englisch.

Die Übersetzungen in Spanisch, Französisch, Italienisch und Russisch sind ohne Muttersprachler entstanden. Korrekturen sind willkommen: Schreibe sie als [Issue](https://github.com/sushiflux/HalfCube/issues) mit dem Text, wie er jetzt steht, und dem Text, wie er stehen sollte.
