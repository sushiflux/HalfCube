# Translating the program

Deutsch: [README.md](README.md)

German is the source; English stands in wherever a language lacks a text. Every language is nothing but text files under `translations/<id>/`, German and English in the same format as all others; nobody has to touch code for a translation. Italian (`it`), Spanish (`es`), French (`fr`) and Russian (`ru`) are set up.

## The files

There is one file per area, for example `common.json`, `sketch.json`, `steps/extrude.json` (a tool), `main/keys.json` (a part of the main window), `setup.json` (the setup program) and `library.json` (names of the materials). Each holds its texts under their full key:

```json
{
  "steps": {
    "hole": {
      "title": "Foro"
    }
  }
}
```

Whoever takes an area works in its file only, so two people never get in each other's way. `translations/de/` and `translations/en/` have the same file names and keys (only `library.json` and `language.json` are not there): a look into the German file shows what there is to translate.

`translations/notes.json` holds hints the words do not show (in English, per text or group of texts). The list of work puts them beside the texts as `note`, so `npm run translations:work` includes them.

## How it works

1. **Glossary first.** `docs/uebersetzung/glossar.<id>.md` holds the terms. Fill in the empty column before translating the first text. From then on a term has the same name everywhere.
2. **Get the list of work.** `npm run translations:work -- --lang it --area steps/hole` writes what is still missing in this area to `_build/i18n/work/it/steps.hole.json`: for each text its key, German, English the length from which it gets tight (`maxLength`) and, where there is one, the note (`note`). Without `--area` it writes the lists of all areas. `--all` includes the finished texts.
3. **Translate.** The result is a plain list `{ "<key>": "<text>" }` in a file of its own, for example beside it as `steps.hole.done.json`.
4. **Put it in.** `npm run translations:apply -- --lang it _build/i18n/work/it/steps.hole.done.json` sorts the texts into the right files. With an unknown key nothing is written.
5. **Check.** `npm run check:translations -- --lang it --area steps/hole --hints`. Errors (`ERROR`) have to go. Look at the hints (`hint`) and decide.

The files under `translations/` can also be edited directly; the check is the same.

## Rules for the texts

- **Placeholders** such as `{name}` stay exactly as they are but may move within the sentence. `{product}` is the name of the program and is never written out.
- **Form of address:** use what programs usually use in your language and stay with it: Italian and Spanish "tu"/"tú", French "vous", Russian "вы" (lower case).
- **Keep it short.** Buttons, tabs and field names have little room. When a word gets much longer than the German one, look for a shorter one.
- **Terms** come from the glossary. What counts is how CAD programs name them in your language, not the literal translation.
- **Left unchanged:** error codes (`HC-…`), functions of formulas (`round(x)`, `if(…)`), file endings, units and web addresses.
- **Soft hyphen** (a place where a long word may break): write it as `\u00ad` in the file, never as the invisible character.
- **Numbers in a text** use the decimal sign of the language. Formulas in documents never change with the language.
- **Quotation marks and punctuation** follow the rules of the language. In French, put a no-break space (U+00A0) before `:`, `;`, `?` and `!`, not the narrow U+202F: the program's font does not have it.
- **The same as English or German?** When a text really reads the same in your language as in English or in German (French "Masse", "Extrusion"), name its key at the top of the file under `"$same": ["…"]`. Otherwise it counts as forgotten. Never take a worse word just to get rid of the message.

## Plural

A text with a number may carry its forms instead of one sentence:

```json
"steps": { "$plural": "count", "one": "{count} шаг", "few": "{count} шага", "many": "{count} шагов", "other": "{count} шага" }
```

`$plural` names the placeholder with the number (without braces). Russian always needs all four forms: `one` (1, 21, 31 …), `few` (2 to 4, 22 …), `many` (0, 5 to 20 …) and `other` (fractions such as 1.5). The list of work names the texts that require it (`plural`). Italian, Spanish and French rarely need it, because the texts for exactly one have a key of their own (`…One`). The setup program (`setup.json`) has no forms; word the sentence there so it fits every number.

## Getting finished

A language can only be chosen in the program and in the setup program when everything is there:

1. `npm run check:translations -- --lang it` reports no error.
2. `npm run check:text-room -- --lang it` shows where a text is cut off; for the setup program `npm run check:setup-layout`.
3. `translations/it/language.json` says `"complete": true`.
4. `npm run check:translations -- --write` adds the language to the choice.

The manual, the changelog, the feature overview and the notes on licences exist in German and English. Every other language shows English there.

The translations into Spanish, French, Italian and Russian were made without native speakers. Corrections are welcome: write them as an [issue](https://github.com/sushiflux/HalfCube/issues) with the text as it reads now and the text as it should read.
