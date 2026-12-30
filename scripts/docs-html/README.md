# Offline HTML manual

Builds the user manual (German and English) as a self-contained HTML manual from the same Markdown files and the same renderer the
PDF uses (`docs/handbuch/*/*.md`, `scripts/docs-pdf/render.mjs`).

```
npm run build:manual                                   writes _build/handbuch-html/<de|en>/
node scripts/docs-html/build.mjs [--out-dir <folder>] [--lang de|en] [--channel <name>] [--version-id <id>] [--version-file <path>]
npm run check:manual-anchors                           every section id the program refers to exists in both languages
```

## Result

One folder per language, opened from disk (`file://`) without a server:

| File | Content |
|---|---|
| `index.html` | the whole manual in one page, side navigation, light and dark |
| `anchors.json` | every heading id: `{ format, lang, version, anchors: [{ id, depth, number, title }] }` |
| `manual.css`, `manual.js` | style and a small script (forced colour mode, open chapter of the navigation) |
| `fonts/` | Geist and Geist Mono (the static files of the PDF) with `OFL-LICENSE.txt` |
| `assets/` | the wordmark in both brand colour sets |
| `bilder/` | the images of the manual; opaque PNG screenshots get a palette of 256 colours (`shrink-png.mjs`: same pixel size, pictures with soft shading keep all their colours, the sources are only read) and are written as lossless WebP (`webp.mjs`, pure Node), together about a third of their size; a picture that would not get smaller stays a PNG |
| `clips/` | the short clips of the tools (`docs/handbuch/<lang>/clips/<tool>.webm`, one per tool; a name is letters, digits and hyphens), copied as they are |

References in the text ("Abschnitt 7.12", "Abschnitte 7.3 und 7.4", "Kapitel 9", and in English "section 7.12", "sections 7.3 and 7.4", "chapter 9") become links to the section in the HTML (`cross-refs.mjs`). Only the numbers are linked, and only in running text: never in code, preformatted blocks, headings, existing links or quotations in quotation marks. The PDF is made without this step and does not change. A reference to a section the manual does not have stops the build, so a wrong number in the Markdown is found at once. The links are plain `#s-7-12` anchors, so they work in the program's panel (an iframe) as well as in the browser.

No network request: the page carries a Content-Security-Policy that allows its own folder only, and the build stops when the HTML refers
to anything else. Light and dark follow the system setting; `index.html?theme=light` or `?theme=dark` forces one.

## In the program

The program shows the same page in a frame beside the 3D view: `/handbuch/<lang>/index.html?embed=1&theme=<light|dark>#<section id>`. `?embed=1` hides the side navigation
(the panel's contents button shows it) and narrows the typography. The main process serves the folder under `app://halfcube/handbuch/<lang>/` (`desktop/src/manual-serve.ts`: only
files below the manual folder, a fixed list of file types, `.webm` included), the dev server does the same. A test run of the built program sets `HALFCUBE_MANUAL_DIR` to the
output folder of this build. The cards at the tools ask once for `clips/index.json` (the main process makes the list of the clip files from the folder; it is always there, empty without clips) and show a clip only when its file is in the list.

## Clips of the tools

Every tool has a short clip (`docs/handbuch/<lang>/clips/<tool>.webm`). A clip is recorded from the real program, never drawn: a Playwright
test starts the built program in a fixed window of 1280 x 800, does the tool's steps with a visible pointer on invented demo data and records
the window. Nothing is faked: the test also checks the result (the sketch lines, the volume of the part).

```
npx playwright install ffmpeg                          once: the encoder (Playwright's own build, found through its registry)
HALFCUBE_MANUAL_CLIPS=1 node tests/e2e/run.mjs manual-clips        records both languages into _build/clips-raw/<lang>/
npm run build:clips                                    crops and encodes them into docs/handbuch/<de|en>/clips/
npm run build:clips -- --check                         the size limit, the index and the two languages having the same clips
node scripts/docs-html/clips.mjs --lang de --only line,extrude     one language, some clips
```

`HALFCUBE_CLIPS=line,extrude` limits the recording to some clips, `HALFCUBE_E2E_SKIP_BUILD=1` reuses the built program of the last test run.
The encoder is taken from `HALFCUBE_FFMPEG` or `--ffmpeg <file>` when set, otherwise from Playwright.

| | |
|---|---|
| Format | WebM (VP9), no audio, 640 x 360, 15 or 25 frames per second, 3 to 7 seconds |
| Size | aim about 50 kB, hard limit 120 kB: the encoder raises the quantiser step by step (crf 34 up to 44) and the build fails when a clip stays above the limit |
| Name | the id of the tool's button: `line`, `rectangle`, `circle`, `arc3p`, `dimension`, `offset`, `trim`, `patternRect`, `extrude`, `revolve`, `chamfer`, `shell`, `hole`, `pattern` and the like. Where a sketch tool and a body tool share an id (fillet, mirror) the body tool keeps it and the sketch tool is `sketch-fillet`, `sketch-mirror` |
| Index | `clips/clips.json` lists every clip with its size, length, frame rate and quantiser; it stays in the source folder, only the `.webm` files go into the manual |
| Crop | every clip shows only the area that explains the tool (the drawing area, or the dialog and the part), cut to 16:9 so that no card or dialog is cut in half; the test fails when one would be |

A new tool gets its scene in `tests/e2e/specs/manual-clips.spec.ts`; the pointer, the crop and the timing helpers are in
`tests/e2e/support/manual-clips.ts`. The encoding step is `scripts/docs-html/clips.mjs`.

## Clips in the text

Each of the 18 tool clips also stands in the text of the manual, in the section of its tool. In the Markdown (`docs/handbuch/de/HANDBUCH.md`,
`docs/handbuch/en/HANDBOOK.md`) it is a marker on a line of its own, a blank line before and after, normally right under the heading:

```
## 4.6 Line

<!--clip:line-->
```

The marker is an HTML comment: the PDF prints the same Markdown and shows nothing (it keeps its still pictures, unchanged). The HTML build
(`clip-figures.mjs`) turns it into a figure with the clip `clips/<id>.webm`, a caption "Short clip: Drawing a line" in the language of the manual and a label for
screen readers.

- The room is reserved at 16:9 (and the video has its width and height), so nothing moves when the file arrives.
- Muted, looping, `playsinline`, never `autoplay`, `preload="none"`. `manual.js` loads the first picture when the clip comes within 600 px of the screen, plays
  the clip only while at least 40 % of it is in view and the page is shown, and pauses it otherwise. Its own button pauses and plays; a clip the reader paused stays paused.
- With the system setting "reduce motion" nothing starts by itself: the clip shows its first picture and a large play button.
- Without script the clip is a plain video with the browser's controls. Everything is in `manual.js` and `manual.css` (no inline script, no inline style), so it
  works under the page's Content-Security-Policy, from `file://`, in a browser and in the program's panel; light and dark follow the page. The clips are hidden when printing.
- A marker whose file `docs/handbuch/<lang>/clips/<id>.webm` is missing stops the build. A marker that does not stand alone on its line stops it too.
- The unit test `tests/unit/docs/manual-clip-figures.test.ts` checks that both languages have the same markers, every clip file is used once, sketch sections use
  the sketch clips (`sketch-fillet`, `sketch-mirror`, ...) and chapter 9 the body clips (`fillet`, `mirror`, ...), and that the PDF's HTML is the same with and without markers.
  A new clip needs its marker in both manuals, its two caption names in `CLIP_TITLES` and its id in `SKETCH_CLIPS` or `BODY_CLIPS`.
- The arcs by centre and by tangent have no clip of their own; their section shows none.

## Section ids

The same section has the same id in both languages, because both manuals number their sections alike:

| Heading | Id |
|---|---|
| `# 7 ...` (chapter) | `s-7` |
| `## 7.12 ...` | `s-7-12` |
| `### Title` (unnumbered) under 7.12 | `s-7-12--title` (language-specific slug, never referred to by code) |

Link to a section: `index.html#s-7-12`. The rule lives in `anchors.mjs`; the program names sections by help topic in
`app/src/help/manual-anchors.ts`, and `npm run check:manual-anchors` (and the unit test `tests/unit/docs/manual-anchors.test.ts`)
fail when an id there is missing in either language. Renumbering a section changes its id: edit the table, the check shows what.

## Packaging

`scripts/build-installer.ps1` builds the manual into `resources\handbuch\de` and `resources\handbuch\en` of the installed program.
`desktop/src/manual-path.ts` finds that folder (installed or in development) and builds the address with the section.
