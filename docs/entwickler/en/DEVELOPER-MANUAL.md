---
title: "HalfCube"
subtitle: "Developer Manual"
tagline: "Structure, build and conventions for developers"
status: "Draft"
copyright: "© 2026 SushiFlux"
lang: "en"
---

# 1 About this manual

HalfCube is in early development. This manual is incomplete and grows with the code. So far it describes the update function of the Windows program the project file (.hcube), the automatic backup with recovery and the file commands in the command registry and the extrusion of a body face.

# 2 Update function (Windows program)

The update function exists only in the Windows program.

## 2.1 Overview

| Part | Location | Job |
|---|---|---|
| Update service | `desktop/src/updates/service.ts` | Holds the program's one update state in the main process and runs the transitions. Never checks by itself. |
| Velopack adapter | `desktop/src/updates/velopack-adapter.ts` | The only file that loads the npm package `velopack`. Behind the interface `VelopackAdapter`, so the service is tested with a fake. |
| Update source | `desktop/src/updates/feed.ts` | Chooses GitHub releases or, for tests, a local folder or server. |
| Version mapping | `desktop/src/updates/version-map.ts` | Maps the three-part package version to the five-part id. |
| IPC | `desktop/src/updates/updates-ipc.ts`, `desktop/src/preload.ts` | Five channels between the page and the main process. |
| Contract | `app/src/updates/types.ts` | Shared types and channel names. |
| UI | `app/src/updates/` | Controller, schedule, info icon, update card, update window, "What's new", "All changes", notice for a failed newer update. |
| Start | `installer/app/entry.cjs` | Velopack hooks first, then the main program. |

The main process owns Velopack's `UpdateManager` and the state. The page decides when to check (the setting and the time of the last check live in its preferences), shows the state and asks for the next step.

## 2.2 State machine

`UpdateState` is either `{ supported: false, reason }` (`dev-build`, `not-installed`, `portable`) or `{ supported: true, channel, phase, checking }`. The phases:

`none` → `up-to-date` | `available` → `downloading` → `ready` ⇄ `on-exit`; errors: `check-failed`, `download-failed`.

- A check that finds an update sets `available` and starts the download at once. The page therefore rarely sees `available`.
- A download never runs in parallel to a check. A check during a download only returns the state.
- A newer update found during `ready` or `on-exit` replaces the downloaded one and is downloaded too. The wish "install on exit" carries over to the newer one. If the download of the newer one fails, the older one (and its scheduling) stays. The phase `ready` or `on-exit` then carries `newerDownloadFailed` (offer and error). `download` first reads the source again (shared check, `sharedCheck`), because Velopack's object from the earlier check carries the checksum and file list of that moment and a release repaired since would fail again with it. Then the same rules as after any check apply (`applyFound`): a repaired update is downloaded with the fresh object, an even newer one instead; if the newer update is no longer newer than the ready one, the mark is removed and the ready one stays. Velopack keeps reporting the already ready version; the mark goes anyway, and every check tests this, not only the retry. From `download-failed` without a ready update, a withdrawn update leads to `up-to-date`. If the source cannot be read, the phase stays and carries `HC-UPDATE-001` (`retryCheckFailed`); a ready update stays ready. A call during a check or a download joins it.
- Only a manually started check (`check(true)`) leads to `check-failed`. An automatic one stays silent (log only). A known update is never replaced by `check-failed`.
- A package that an earlier session downloaded and found at start shows as `ready` at once.
- The service recognises a checksum failure by the wording of Velopack's error text (`HC-UPDATE-002`); other download failures are `HC-UPDATE-003`. `001` is the check, `004` applying. Every error carries `detail` (English, untranslated), time and channel.
- A check gives up after 10 s (`DEFAULT_CHECK_TIMEOUT_MS`).

`restartNow()` calls `waitExitThenApplyUpdate(…, silent, restart=true)` and quits the program. `onBeforeQuit()` (on the main process's `before-quit`) hands a scheduled update over without restart.

## 2.3 IPC contract

Channels (`app/src/updates/types.ts`), all prefixed `halfcube:updates-`:

| Channel | Direction | Content |
|---|---|---|
| `get` | page → main | current `UpdateState` |
| `state` | main → page | every new state, also progress (throttled to 200 ms) |
| `check` | page → main | `check(manual: boolean)` → `UpdateCheckResult` |
| `download` | page → main | "Try again" after a failure (`download-failed`) or after a failed newer download (`newerDownloadFailed`); reads the source again first |
| `restart` | page → main | `restartNow()`; resolves only with an error |
| `on-exit` | page → main | `setInstallOnExit(boolean)` |

`updates-ipc.ts` accepts only the main frame of the program's own page (`isTrustedFrame`) and validates arguments again. `preload.ts` exposes the interface as `DesktopBridge.updates`.

## 2.4 Velopack settings

- `installer/app/entry.cjs` calls `VelopackApp.build().setAutoApplyOnStartup(false).run()`. By default Velopack would apply a downloaded package at the next start by itself.
- The GitHub source is created with `prerelease` set explicitly (`new GithubSource(url, undefined, prerelease)`), `true` for nightly and beta.
- `velopack` is marked external in `vite.desktop.config.ts` and loaded at run time, only after the check `app.isPackaged`.
- Install per user in `%LOCALAPPDATA%\HalfCube`. In a folder without write access `Update.exe` would relaunch itself as administrator and trigger a UAC prompt on every update.
- Version mapping (Velopack accepts only three-part SemVer 2): release `2026.11.12`, beta `2026.11.12-beta.13.557`, nightly `2026.11.12-alpha.13.557`. The display stays five-part. For a release, `version-map.ts` reads the two missing parts from the first stamped heading of the release notes.
- Known limit: Velopack's GitHub source reads only the ten newest releases of the repository and filters by channel afterwards. With several channels in one repository, a fixed feed per channel is needed before the first beta tag.

## 2.5 Local tests

Environment variable `HALFCUBE_UPDATE_FEED` (read in `desktop/src/main.ts`, evaluated in `feed.ts`): an absolute path of an existing folder with Velopack files, or `http://127.0.0.1:<port>/`. Anything else is written to the log and ignored; GitHub then applies.

Test of an update across several versions:

1. Build with `scripts/build-installer.ps1 -FeedDir <folder> -VersionId v2026.11.20.1.1`.
2. Repeat with two more, different `-VersionId` values. The folder is not wiped, `vpk` writes deltas between the packages.
3. Install the first setup and start the program with `HALFCUBE_UPDATE_FEED=<folder>`.

`-VersionId` and `-FeedDir` are for local tests only. With `-Ci` and in a CI tag build they are rejected. A build with `-VersionId` overwrites the bundles in `_build` that the local dev environment uses (run `scripts\dev.ps1 -Neubau` afterwards).

Dev build: the page parameter `?updates-demo=…` shows every state with made-up data (`none`, `uptodate`, `found`, `dl`, `ready`, `exit`, `failed`, `faildl`, `newerfail`, `news`). `?updates-demo=newerfail` shows a ready update whose newer update could not be downloaded (error code `HC-UPDATE-003`); the button """Try again""" succeeds there. The demo module belongs to the `dev` channel only and is missing from every shipped bundle (`__HC_UPDATES_DEMO__`).

Tests: `tests/unit/updates/`, `tests/unit/ci/`, `tests/e2e/specs/updates.spec.ts`.

## 2.6 Release path (CI)

The release consists of two jobs in `.github/workflows/ci.yml`. Both run only for a `v*` tag, after all other jobs (`windows`, `web`, `linux`, `ci-ok`). The split separates who runs third-party code from who may write: the job that runs `npm ci` and the project scripts has read access only. The job with write access runs nothing from the repository.

**Job `release-build`** (Windows, `contents: read`, 60 minutes):

1. Checkout without stored credentials. The annotated tag is fetched again explicitly with the read-only token, because the platform line lives in the tag object.
2. `npm ci`, then `scripts/ci/release.ts info`: checks the tag against `version.txt`, reads the channel and the platform line. Only `windows-desktop` and `all` are built; for other targets the job ends without publishing. Outputs: channel, title (the readable version), prerelease, Windows yes/no.
3. `release.ts body` writes the release text (only this version's entry, English then German; without an entry a neutral text with a notice line in the log; an entry in one language only fails the job). `release.ts excerpt` writes Velopack's release notes (see below).
4. The engine comes as an artifact from the `windows` job. `scripts/build-installer.ps1 -Ci` builds the package. Before that, `vpk download github` fetches the channel's previous package (only that program gets the token) so that `vpk pack` writes a delta. The script puts what is published into `<OutDir>\release`: the own setup, the packages, a slim `releases.<channel>.json` (no HTML, only the full package carries Markdown) and `build-result.json`.
5. Two artifacts are uploaded: `release-files` (the `release` folder) and `release-text` (only `body.md`), kept for three days.

**Job `release-publish`** (Ubuntu, `contents: write`, 15 minutes, no checkout, no npm, no project script):

1. Downloads both artifacts. Without a token, an embedded script checks everything the updater will read later: file set, file names, sizes and SHA-256 values against the feed, the Velopack version against the tag (the mapping of tag to channel and version is that of `Get-PackVersion` in `build-installer.ps1`; `tests/unit/ci/release-workflow.test.ts` runs this script against sample files). On any problem nothing is published.
2. With `gh`: a published release of the same tag stops the job, a draft of an earlier run is replaced. `gh release create --draft` with the files, then `gh release edit --draft=false`. The updater never sees a half-filled release.
3. Finally the job fetches the feed file publicly (up to six attempts). Only reachability is checked; the content was checked before.
4. Only one publish per channel runs at a time (`concurrency`, no cancelling). GitHub keeps one waiting run per group: of three tags of one channel pushed in quick succession the middle one is dropped; push that tag again.

`vpk upload github` is not used: it also uploads Velopack's bare setup and makes the package's notes the release body. The only download of the release is the own setup.

### Release notes up to the size limit

Velopack's release notes (`NotesMarkdown` of the full package) are built by `buildReleaseNotes` and `releaseNotesExcerpt` in `scripts/ci/release-lib.ts`. They consist of the frame of the channel file (title, link line, English and German section) with the **newest entries, as many as fit the limit**. The limit is `releaseNotesLimit` = 200 KB (characters). The program cuts notes only at 256 KB (`MAX_NOTES_LENGTH` in `desktop/src/updates/service.ts`); the gap leaves room for the frame, and a test keeps both numbers apart. Cuts fall only between entries, the same number in both languages (bisection for the largest count that fits). The entry of this version and everything newer are always included, even when that alone is over the limit (then a warning in the log). `release.ts excerpt --max-length <n>` changes the limit for one run. Without a channel file the frame stays with empty sections.

Reason: the dialog "All changes" of the update window reads exactly these notes (section 2.7). The feed file keeps the notes small because every client reads it for the newest releases on every check.

### Date stamp in the hook

`scripts/git-hooks/pre-commit` replaces, in the staged customer changelogs (`CHANGELOG.md`, `CHANGELOG.beta.md`, `CHANGELOG.nightly.md`), the placeholders `## vNEXT α`, `## vNEXT β` and `## vNEXT` with the version and the **day of the commit**, fetched once (`date '+%Y-%m-%d'`, local time). Example: `## vNEXT β · Unraid` becomes `## v2026.11.12.13.557 (β) · 2026-11-27 · Unraid`. The parser (`app/src/updates/changelog.ts`, `headingDate`) reads the first segment after the version as an ISO date if it is a real date; an entry without a date shows none. The release CI compares headings with `headingMatches` (equal to the version or starting with the version followed by ` · `), so the date does not get in the way there.

## 2.7 "What's new", update window and "All changes"

All views read customer changelogs of the same shape (parser `app/src/updates/changelog.ts`, rules in `app/src/updates/news-logic.ts`). The parser reads the bilingual file, takes only the section of the UI language and never throws: whatever it cannot understand is skipped.

| View | File | Shows |
|---|---|---|
| Update window | `UpdateDialog.tsx` | Only the entry of the offered version under "What's new in …" (`entryOfVersion` on the offer's release notes). No count of skipped versions. |
| "What's new" | `NewsDialog.tsx` | Only the entry of the running version, with channel badge and day (DE `27.11.2026`, EN `2026-11-27`, `formatIsoDate`). Older entries are not collected. |
| "All changes" | `ChangesDialog.tsx` | Every stamped entry of the channel, newest first (`allEntries`), with version, date and lines grouped by area with category badges. Unstamped "vNEXT" entries are left out. |
| Link "Show all changes" | `AllChangesLink.tsx` | Opens the website or the dialog (see below). In "What's new" with source `app`, in the update window with source `update`. |
| Notice for a newer update | `NewerHint.tsx` | One row with version, error code, "Details" and "Try again". |

**Entries:** `entryOfVersion` returns the entry of a version only if it has at least one line outside "General"; otherwise it counts as missing (window: "There is no description of the new features for this version"). `decideNewsOnStart` opens "What's new" at the first start after an update if the running version is newer than the last one shown and its entry has such a line; a first installation only remembers the version. On closing, the app remembers the version it showed.

**Source of "All changes":** with source `app` the shipped channel changelog, offline. With source `update` and an existing offer, the release notes of the offer (`offer.notesMarkdown`), which carry the newest channel entries thanks to the size limit (section 2.6); without an offer the dialog falls back to the shipped file.

**Website instead of dialog:** `CHANGELOG_WEBSITE_URL` in `app/src/updates/website.ts` is empty today. If an https address is entered there, the link opens it in the system browser (through `ExternalLink`, which allows https only) and the dialog is no longer reached. Nothing else has to change for the switch.

**URL parameters:** `?changes=app|update` keeps the dialog open across a reload (`app/src/screens/main/url-state.ts`, `ChangesSource`); besides it `?news=1` for "What's new" and `?update=window|restart|error`.

**Notice for a newer update:** phase `ready` or `on-exit` with `newerDownloadFailed` (type `NewerDownloadFailure`: offer and error). `newerFailure(phase)` in `view-model.ts` returns it; `detailError` hands its error to the detail view. In the update card the card then grows from 128 to 168 px, with the row at its bottom edge; in the update window the row sits above the buttons. "Details" opens the error view (`openUpdateError`), "Try again" calls `startDownload`, in the main process `download()`: the source is read again first (see 2.2). If the newer update is no longer offered, the notice disappears. Every check tests this; Velopack keeps reporting the already ready version. Without a network the notice shows `HC-UPDATE-001`. The ready update is kept in every case.

# 3 Project file .hcube, format 1

A HalfCube project file (`.hcube`) is a ZIP container that holds the document as text. This chapter describes format 1 as the code has it: layout, manifest, digest, reading and writing rules, limits, error codes, atomic saving, lock file, path tokens, the close guard, automatic backup with recovery and the file commands in the command registry and the extrusion of a body face.

## 3.1 Overview

| Part | Location | Job |
|---|---|---|
| Pack and read the container | `engine/src/file/project_file.cpp`, `.hpp` | `packProject`, `unpackProject`, `historyDigest`, strict JSON reading, PNG size. |
| Read ZIP | `engine/src/file/zip_reader.cpp` | Checks structure, names and limits before anything is unpacked. |
| Write ZIP | `engine/src/file/zip_writer.cpp` | Writes a plain, deterministic ZIP container (only "stored" and "deflate"). |
| Error helpers | `engine/src/file/file_errors.hpp` | Throws `EngineError` with the protocol code. |
| Messages and constants | `protocol/engine-protocol.json` | `document.pack`, `document.unpack`, their results, the error codes and all limits. `protocol/generate.mjs` generates the C++ and TypeScript code from it. |
| Document text | `app/src/document/validate.ts`, `protocol/document.schema.json` | `serializeDocument` produces the text of `history.json` in a fixed key order. |
| File service | `desktop/src/files/file-service.ts` | Dialogs, reading, atomic writing, lock file, tokens. |
| Close guard | `desktop/src/files/close-guard.ts` | Asks the page whether the window may close. |
| Page answer | `app/src/files/close-responder.ts` | The page answers the close question; without a handler or after a crash it keeps the backups. |
| File flow of the page | `app/src/files/flow.ts`, `problem.ts`, `host.ts` | New, open, save, close question, recovery; maps errors to an `HC-FILE` code. |
| Automatic backup | `app/src/files/autosave.ts`, `autosave-host.ts`, `autosave-writer.ts` | Scheduler, wiring and hand-over to the main process. |
| Recovery | `desktop/src/recovery/recovery-service.ts`, `recovery-ipc.ts`, `recovery-main.ts` | Backup folder, instance markers, offering and restoring. |
| Command registry | `app/src/commands/` | `document.new`, `document.open`, `document.save`, `document.saveAs` in `builtin-document.ts`. |
| IPC | `desktop/src/files/files-ipc.ts`, `files-main.ts`, `desktop/src/preload.ts` | Validates every request from the page and wires service, guard and window together. |
| Contract of the page | `app/src/files/types.ts`, `app/src/platform.ts` | Channel names, result and error types, `FilesBridge`. |
| Tests | `engine/tests/unit/project_file_test.cpp`, `tests/unit/files/file-service.test.ts` | Container and file service. |

The split is fixed: the **main process only moves bytes** (dialog, reading, writing, lock file). The **engine packs and unpacks** and knows no file path. The **page never names a path**, only opaque tokens that the main process issues after a native dialog.

```mermaid
flowchart LR
  P["Page<br/>document, token"] -->|"document text"| E["Engine<br/>document.pack"]
  E -->|".hcube bytes"| P
  P -->|"save(token, bytes)"| M["Main process<br/>file service"]
  M -->|"write atomically"| D[("File on the drive")]
  D -->|"read"| M
  M -->|"open: bytes"| P
  P -->|"document.unpack"| E
```

*Figure 3.1: Who does what when saving and when opening.*

## 3.2 Container layout

```mermaid
flowchart TB
  Z["Project.hcube (ZIP)"]
  Z --> A["manifest.json<br/>stored, always the first entry"]
  Z --> B["history.json<br/>deflate, level 6"]
  Z --> C["thumbnails/preview.png<br/>stored, only with a thumbnail"]
  Z -.-> D["cache/<br/>not written in format 1"]
```

*Figure 3.2: Entries of the container.*

| Entry | Method | Content |
|---|---|---|
| `manifest.json` | stored | Recognition of the file and metadata (see 3.3). Always the first entry. |
| `history.json` | deflate | The document text (feature history) exactly as the page handed it over. |
| `thumbnails/preview.png` | stored (PNG is already compressed) | Preview image; only when the page sent one. |
| `cache/` | – | Reserved for computed geometry. Format 1 writes **no** entry for it (not even an empty folder). Its format is not decided; the history alone always suffices. The reader reads only the entries named above but counts unknown ones towards the limits. |

There are no ZIP comments, no extra fields and no encryption.

## 3.3 manifest.json

The text has a fixed key order, two-space indentation and a newline at the end. It is always the same text for the same document and reads well in a diff.

```json
{
  "format": "<value of the constant documentFormatId>",
  "formatVersion": 1,
  "generator": { "name": "HalfCube", "version": "<program version, five parts>" },
  "documentId": "<id from history.json>",
  "historyDigest": "<64 lowercase hex characters>",
  "thumbnail": "thumbnails/preview.png"
}
```

| Field | Type | Meaning |
|---|---|---|
| `format` | string | **Format identifier.** It lets HalfCube recognise its files by content instead of by extension. The value is the protocol constant `documentFormatId` (`protocol/engine-protocol.json`). If the field is missing or the value differs, the file is not a HalfCube file (`not_a_project_file`, `HC-FILE-003`). The constant must never change once a version has been published, or older files would no longer be recognised. |
| `formatVersion` | integer ≥ 1 | Format version of the file. Must equal the field `format` in `history.json`. Always `1` today (constant `documentFormat`). |
| `generator.name` | string | Program name of the writer (the brand name). |
| `generator.version` | string | Version of the program that wrote the file. The reader reports it as `writtenBy` so messages can name it. If it is missing, `writtenBy` stays empty. |
| `documentId` | string | Id of the document; must equal the field `documentId` in `history.json`. The writer requires a non-empty string. |
| `historyDigest` | string | Digest over `history.json`, see 3.4. 64 lowercase hex characters, otherwise `damaged_project_file`. |
| `thumbnail` | string, optional | Entry name of the preview image. If the field is missing, the file has none. If it names an entry that is not there, the file is damaged. |
| `savedAt` | string, optional | The reader knows the field (UTC, ISO 8601) and reports it as `savedAt`. **The writer does not write it**, so that two saves of the same document give the same bytes (see 3.6). |

The reader ignores any other fields. The manifest may be at most `maxManifestBytes` long.

## 3.4 Digest of the history (historyDigest)

`historyDigest(history)` in `project_file.cpp`:

1. SHA-256 starts (Boost.Hash2).
2. The bytes of the constant `historyDigestContext` (protocol) go in. The value is stated only there.
3. One zero byte (`0x00`) separates the constant from the text.
4. The **stored bytes** of `history.json` go in, unchanged.
5. The result is written as 64 lowercase hex characters.

The constant separates this digest from other SHA-256 values over the same bytes. It, too, must never change once a version has been published, or older files could no longer be verified. The reader recomputes the digest over the unpacked bytes and compares; a difference is `damaged_project_file`. The engine never reformats the text: whoever supplies the history (`serializeDocument` in the page) supplies the final text.

## 3.5 history.json

`history.json` is the document text according to `protocol/document.schema.json`: a JSON object with at least the integer field `format` (format version) and the non-empty string field `documentId`. `serializeDocument` puts the keys in the order of the type description and indents with two spaces.

The engine checks only what it needs for the container: valid UTF-8 JSON (strict reading, 3.7), an object, `format` and `documentId`. **It checks the document schema neither when packing nor when unpacking**; `assertValidDocument` in the page and the command `model.sync` do that.

## 3.6 Writing (document.pack)

`document.pack` receives the text of `history.json` and optionally a PNG in its payload. It answers with the bytes of the file, `formatVersion` and `historyDigest`. Checks in this order (`packProject`):

1. `history.json` at most `maxHistoryBytes` (otherwise `limit_exceeded`, `historyBytes`).
2. Thumbnail at most `maxThumbnailBytes`, with a PNG signature and image header (otherwise `bad_message`), width and height each at most `maxThumbnailPixels`.
3. Strict JSON reading of `history.json` (error: `bad_document`), an object, integer `format`.
4. `format` greater than `documentFormat`: `unsupported_document`. Smaller: `bad_document` (files are written with the current version only).
5. `documentId` is a non-empty string.
6. Manifest at most `maxManifestBytes`; finished file at most `maxProjectFileBytes`.

**Deterministic:** the same history and the same thumbnail give the same bytes (for the same engine build). This is how:

- fixed entry order: manifest, history, thumbnail;
- fixed DOS time stamp 1980-01-01 00:00:00 in every entry, never a real time;
- "made by" MS-DOS, version 2.0, external attributes 0, no extra fields, no comment;
- deflate level 6 through Boost.Beast (a port of zlib);
- no `savedAt` in the manifest.

The writer never produces ZIP64; if it were needed, it would stop with `std::length_error`. The limits keep far away from that.

## 3.7 Reading (document.unpack)

The engine checks **structure and limits first**, from the central directory, and unpacks afterwards. Order in `ZipReader` and `unpackProject`:

```mermaid
flowchart TD
  S["File bytes"] --> L{"Size at most<br/>maxProjectFileBytes?"}
  L -->|"no"| X1["limit_exceeded"]
  L -->|"yes"| ER{"End record in the last<br/>22 + 65535 bytes?"}
  ER -->|"no, not a ZIP"| X2["not_a_project_file"]
  ER -->|"no, starts like a ZIP"| X3["damaged_project_file"]
  ER -->|"yes"| ST["Central directory: per entry name,<br/>flags, method, sizes, local header"]
  ST -->|"not allowed"| X4["refused_structure"]
  ST -->|"limit"| X1
  ST -->|"inconsistent"| X3
  ST --> MA["Unpack manifest.json, strict JSON"]
  MA --> FI{"Field format equals<br/>documentFormatId?"}
  FI -->|"no"| X2
  FI -->|"yes"| FV{"formatVersion at most<br/>documentFormat?"}
  FV -->|"no"| X5["newer_format"]
  FV -->|"yes"| HI["Unpack history.json,<br/>check digest and JSON"]
  HI -->|"error"| X3
  HI --> TH["Check thumbnail, if named"]
  TH --> OK["Result: history, thumbnail, metadata"]
```

*Figure 3.3: Order of the checks when opening.*

Details:

- **End record:** searched only in the last 22 bytes plus at most 65,535 bytes of comment; the comment length must reach exactly to the end of the file. Directory and end record must meet without a gap.
- **Local header:** must repeat flags, method, name, CRC and sizes of the directory (with a data descriptor, those as well).
- **Overlap:** two entries that share bytes are a known route to decompression bombs and are refused.
- **Unpacking:** into a buffer of exactly the declared size. A stream that wants to write more stops there. Afterwards length and CRC-32 must match.
- **Order of contents:** manifest (recognition, then format version, then digest and id), then `history.json` (digest, strict JSON, `format` and `documentId` equal to the manifest), then the thumbnail (PNG header, size). The format version is checked **before** the digest, so a file from a newer version is reported as newer.
- **Strict JSON** (`parseStrictJson`, for manifest and history): nesting at most `maxJsonDepth`; a key twice in the same object is refused (a common parser would silently keep one, and two readers could see different documents); syntax errors. Invalid JSON in the manifest or history is `damaged_project_file`, nesting that is too deep is `limit_exceeded` (`jsonDepth`).

## 3.8 Limits

All values are protocol constants (`protocol/engine-protocol.json`) and appear in `app/src/engine/generated/protocol.ts` and `engine/src/generated/protocol.hpp`. When one is exceeded, the engine answers `limit_exceeded` with the field `limit` (`what`, `actual`, `allowed`); the page builds the translated text from it.

| `what` | Constant | Value | Applies to |
|---|---|---|---|
| `fileBytes` | `maxProjectFileBytes` | 268,435,456 (256 MiB) | Size of the file; checked first. The file service already refuses bigger files before reading (`HC-FILE-002`). |
| `entries` | `maxProjectEntries` | 1000 | Number of entries. |
| `entryNameBytes` | `maxEntryNameBytes` | 255 | Length of an entry name in UTF-8 bytes. |
| `manifestBytes` | `maxManifestBytes` | 65,536 (64 KiB) | Unpacked `manifest.json`. |
| `historyBytes` | `maxHistoryBytes` | 12,582,912 (12 MiB) | Unpacked `history.json`; also the largest document `document.pack` accepts. |
| `thumbnailBytes` | `maxThumbnailBytes` | 2,097,152 (2 MiB) | Thumbnail. |
| `thumbnailPixels` | `maxThumbnailPixels` | 1024 | Width and height of the thumbnail, each on its own. |
| `unpackedBytes` | `maxUnpackedBytes` | 536,870,912 (512 MiB) | Sum of the declared sizes of all entries. |
| `compressionRatio` | `maxCompressionRatio` | 1000 | Ratio of unpacked to packed size per deflate entry; more counts as a decompression bomb. Stored entries must declare equal sizes. |
| `jsonDepth` | `maxJsonDepth` | 64 | Nesting of arrays and objects in manifest and history. |
| `modelExtent` | `maxModelExtentMm` | 500,000 (500 m) | Absolute value of every length and coordinate of the model in mm: sketch points, circle radii, length dimensions, extrusion distances, length parameters, drag targets. `actual` is the value found, in mm. |
| `sketchConstraints` | `maxSketchConstraints` | 10,000 | Constraints and dimensions (reference dimensions included) per sketch. |
| `sketchGeometry` | `maxSketchGeometry` | 10,000 | Points, lines and circles together per sketch. |

The last three limits (decision of 2026-11-29) apply to the model, not to the file. They are checked in `model.sync` and `sketch.solve` **before** the solver or the kernel runs. When a file is opened, exceeding one gives `HC-FILE-006` naming the limit. A value inside the limit whose consequence breaks it (for example a chain of dimensions that adds up, or a face extruded beyond the limit) does not give `limit_exceeded` but the problem `extent_exceeded` (4.3): the sketch counts as not solved, the extrusion builds nothing.

**Mesh density.** Bodies keep the absolute chord deviation of the display accuracy, so the mesh time grows with their size (cylinder of 500 m radius and height, measured on 2026-11-29: normal 3.1 s, fine 8.1 s, very fine 33.9 s). Sketch regions use `max(0.05 mm, region size / 100,000)` as the deviation (`kProfileRelativeDeflection`, `engine/src/model/geometry.cpp`): up to 5 m nothing changes, a 500 m circle takes 13 ms instead of 1,438 ms.

Size and ratio limits are checked from the central directory's declarations **before** unpacking; while unpacking, the buffer enforces the declared size.

## 3.9 Refused structures and error codes

The engine answers with the protocol error (`code`, `message`, optional `detail`, `limit`, `fileFormat`). The message names the entry; names from the file appear with `\xNN` for control characters, non-ASCII bytes, quotes and backslashes, so a hostile name cannot garble the message.

| Code | When |
|---|---|
| `not_a_project_file` (`HC-FILE-003`) | The file is not a ZIP (no end record and no ZIP start), there is no `manifest.json`, the manifest is not an object, or `format` is missing or is not `documentFormatId`. |
| `damaged_project_file` (`HC-FILE-004`) | Truncated or damaged container (end record missing although it starts like a ZIP, directory or local header inconsistent, data cut off, invalid deflate data, wrong length, wrong CRC-32), required manifest fields missing, `historyDigest` does not match, `history.json` missing or not a valid JSON object, `format` or `documentId` differ between manifest and history, the named thumbnail is missing or not a PNG. |
| `refused_structure` (`HC-FILE-006`) | A structure the engine does not read and never will (list below). |
| `newer_format` (`HC-FILE-005`) | `formatVersion` greater than `documentFormat`; `fileFormat` carries the version of the file (at most 2^53 − 1). No read-only mode (E84). |
| `limit_exceeded` (`HC-FILE-006`) | One of the limits in 3.8, also a model limit (`modelExtent`, `sketchConstraints`, `sketchGeometry`) found in a file; the message names the limit. Damage without a limit stays `HC-FILE-004`. |

`refused_structure` covers:

- **ZIP64:** locator before the end record, marker `0xFFFF` or `0xFFFFFFFF` in end record, directory or local header, extra field `0x0001`.
- **Encryption:** the encryption flags (also strong encryption and masked directory), the AES extra field (`0x9901`).
- **Several volumes** and patch data.
- **Compression methods** other than 0 (stored) and 8 (deflate).
- **Not a plain file:** an entry with a Unix type that is neither file nor folder (for example a symbolic link); a folder entry that holds data.
- **Duplicate names**, ignoring (ASCII) letter case; **overlapping** entries.
- **Unsafe names:** empty; not valid UTF-8 (per RFC 3629: no overlong forms, no surrogates, nothing above U+10FFFF); control characters (below U+0020, U+007F, U+0080 to U+009F); backslash; colon (drive letter, alternate data stream); a leading `/` (absolute path); an empty path segment; a segment `.` or `..`.

Writing adds `bad_message` (thumbnail is not a PNG), `bad_document`, `unsupported_document` and `limit_exceeded` (3.6). The codes `HC-FILE-004`, `-006`, `-015` and `-016` are not assigned by the engine but by the page in `app/src/files/problem.ts`: `damaged_project_file` and a failed check of the unpacked document (`validate.ts`) give `HC-FILE-004`; `refused_structure` and `limit_exceeded` give `HC-FILE-006` (for a limit with the name of the limit); every other engine error when reading and an engine that does not answer give `HC-FILE-016`; an error when packing gives `HC-FILE-015`. The error codes of the file service (`HC-FILE-001`, `-002`, `-010` to `-014`) are in 3.10, all codes in 3.16.

## 3.10 Saving: atomic

`FileService.save` never writes straight into the target file (`writeAtomically`):

```mermaid
flowchart TD
  A["Look at the target"] -->|"folder or read-only attribute"| F["Error HC-FILE-012 or 011,<br/>nothing created"]
  A --> B["Create temporary file next to the target<br/>exclusively"]
  B --> C["Write bytes"]
  C --> D["Flush to the drive (sync)"]
  D --> E["Close"]
  E --> R["Rename over the target"]
  R -->|"EBUSY or EPERM"| W["Wait 100 ms"]
  W -->|"up to 5 retries"| R
  R -->|"succeeded"| OK["Target is the new file"]
  C -->|"error"| U["Remove temporary file,<br/>target unchanged"]
  D -->|"error"| U
  R -->|"finally failed"| U
```

*Figure 3.4: Atomic saving.*

1. The target is looked at with `stat`. If it is a folder, saving fails with `EISDIR`; if the file has the read-only attribute, with `EACCES`. (A rename would replace a read-only file on some systems and not on others; this way the result is the same everywhere.)
2. The temporary file is named `~<name>.<8 hex characters>.tmp` and lies in the target's folder (same drive, so the rename is atomic). It is created exclusively (`O_EXCL`); if the name exists, saving fails.
3. Write the bytes, then `sync` (flush the file to the drive), then close.
4. Rename over the target. On `EBUSY` or `EPERM` (an antivirus scanner or preview handler holds the target for a moment) it retries up to 5 times after 100 ms each (`RENAME_RETRIES`, `RENAME_RETRY_DELAY_MS`), so at most 6 attempts.
5. On any error the temporary file is removed, but only if the service created it. The target is then either the old file or the complete new one.

"Save as" opens the native dialog and returns a **new** token; the old one stays valid until the page releases it. The file service appends `.hcube` when the extension is missing.

Mapping of write errors (`classifyWriteError`); the system code and the untranslated system text travel in `FileError`:

| Code | System codes | Meaning |
|---|---|---|
| `HC-FILE-010` | `ENOSPC`, `EDQUOT`, `EFBIG` | No space on the target drive. |
| `HC-FILE-011` | `EACCES`, `EPERM`, `EROFS` | No permission to write (also read-only file, folder or drive). |
| `HC-FILE-012` | `ENAMETOOLONG`, `EINVAL`, `ENOENT`, `ENOTDIR`, `EISDIR` | Name or path invalid or too long, folder gone. |
| `HC-FILE-013` | `EBUSY` | File in use by another program, also after the retries. |
| `HC-FILE-014` | everything else | Other system reason; `systemCode` and `systemText` name it. |

When reading: `HC-FILE-001` (cannot be read, with system code) and `HC-FILE-002` (larger than `maxProjectFileBytes`, with `size` and `maxSize`; checked after `stat` and once more after reading; `FsPort.readFile(path, maxBytes)` reads at most limit + 1 bytes, so a file that is too large never ends up in memory completely. The same holds for recovery containers).

Known limits: a temporary file left by a hard crash is cleaned up by nobody. Whether the folder entry would also have to be flushed to the drive is not checked; the code flushes only the file.

## 3.11 Lock file

On opening and on the first save, the service creates a lock file next to the project file (E85). It prevents nothing, it warns.

- **Name:** `~$<project file>.lock` in the same folder, for example `~$Part.hcube.lock`. On Windows the service sets the "hidden" attribute (`attrib +h`); if that fails, it is no error.
- **Content:** a one-line JSON object with `user` (user name), `host` (computer name), `pid` (process id, integer), `since` (ISO 8601, UTC, start of the lock) and `app` (program name). At most 4096 bytes, strings at most 256 characters, valid UTF-8; otherwise the lock file counts as unreadable.
- **Creating:** exclusively (`O_EXCL`). That is the guarantee against two simultaneous openers.

```mermaid
flowchart TD
  A["Create lock file exclusively"] -->|"succeeded"| H["held: the lock is ours"]
  A -->|"other error, e.g. read-only share"| UN["unavailable: no obstacle,<br/>the page may warn"]
  A -->|"exists (EEXIST)"| R["Read lock file"]
  R -->|"gone in the meantime"| A
  R --> ST{"Own stale lock?<br/>same app, computer, user,<br/>other process, no longer running"}
  ST -->|"yes"| TO["take over silently:<br/>delete the old one, create anew"]
  ST -->|"no"| FO{"force?"}
  FO -->|"no"| LK["Answer locked with holder<br/>(fields null if unreadable)"]
  FO -->|"yes"| TO
  TO --> A
```

*Figure 3.5: Decision when creating the lock (at most 3 passes).*

- **Own stale lock** (`isOwnStale`): same program (`app`), same computer name (letter case ignored), same user, a process id other than the running one, and that process no longer runs (`process.kill(pid, 0)`; `EPERM` counts as "running"). It is taken over silently: delete the file, create it anew (deleting is needed because the hidden attribute prevents an overwrite on Windows). A lock of another computer can never be stale, because its process cannot be checked here. A reused process id makes a stale lock look alive; then the dialog asks once too often.
- **Foreign lock:** without `force`, `open` or `save` answers `locked` (holder `user`, `host`, `since`). The page shows "Trotzdem öffnen" / "Abbrechen" (open anyway / cancel). "Open anyway" calls `open({ token, force: true })`, "Cancel" calls `release(token)`. Until then the entry stays unbound in the token table.
- **Cannot be created** (read-only share, no permission, deleting the old lock fails): `lock: "unavailable"`. Opening and saving go on; other people are then not warned. The result carries the state (`LockState`) so the page can say so.
- **Several tokens for the same file in the same program** share one lock (a counter); it is released with the last token.
- **Releasing:** `release`, closing the window (`releaseOwner`) and the program's end (`releaseAllSync`, on `will-quit`, synchronous). The file is removed only if its content is still ours (`pid`, `host`, `user`, `since` equal); if someone took it over with "open anyway", it stays.
- **Crash:** the lock file stays behind; the next start by the same user on the same computer takes it over silently.
- If opening fails after the lock was created (read error, file too large), the lock is released again. The same applies when saving fails and the lock came into being in that call.

## 3.12 Path tokens and IPC

The page never knows a path. After a dialog the service issues a token (16 random bytes, 32 hex characters); the page names it again when saving or releasing.

- **Separate per window:** the token table hangs on the id of the web contents. A token from one window means nothing in another (an unknown token throws an error).
- **Survives a reload** of the page; the page may keep it, for example in its URL.
- **Upper limit:** 256 tokens per window (`MAX_TOKENS_PER_WINDOW`).
- **`displayPath`** in a result is for display only; the page never sends it back.

Channels (`app/src/files/types.ts`), prefix `halfcube:files-`: `open`, `save`, `release` (page → main, with an answer), `close-query` (main → page), `close-ack` and `close-answer` (page → main, one-way; the answer carries `keepBackups` as its third value). Recovery has the channels `halfcube:recovery-list`, `-write`, `-restore` and `-discard`. `preload.ts` provides `FilesBridge` (`open`, `save`, `release`, `onCloseRequest`, `markCrashed`, `recovery`).

`files-ipc.ts` validates every request again (the coercion in the preload is not a boundary):

- only the main frame of the program's own page (`isTrustedFrame`);
- objects without unknown fields; tokens must match `^[0-9a-f]{32}$`; switches are booleans;
- `labels` (title, filter name) are short texts (at most 200 characters, no control characters);
- `suggestedName` is a file name only, without `\`, `/`, `:`, `.`, `..`; so the page can neither steer the dialog's folder nor name a path;
- `bytes` is a `Uint8Array` of at most `maxProjectFileBytes`;
- `force` without a token is refused.

Refused requests are logged with the reason and returned to the calling page as an error.

## 3.13 Close guard

Before a window closes, the main process asks the page whether it may (unsaved changes). `CloseGuard` keeps one open question per window for this.

```mermaid
sequenceDiagram
  participant U as User
  participant H as Main process
  participant S as Page
  U->>H: close window
  H->>H: hold the close, question with id
  H->>S: close-query
  S->>H: close-ack
  Note over H,S: no short time limit from here on
  S->>U: save changes?
  U->>S: answer
  S->>H: close-answer (allow or not)
  H->>H: if allowed, the window closes
```

*Figure 3.6: Flow of the close question.*

The guard **fails open**, so a plain close never hangs:

- The page must pick the question up within 3000 ms (`close-ack`, `CLOSE_ACK_TIMEOUT_MS`), otherwise the window closes anyway. A page without a handler answers "allow" at once (keeping the backups, see below); a page that is still loading, hung or crashed does not pick the question up.
- After the `close-ack` there is no short time limit (the handler may be waiting for the user). Three things still end the wait, so a later close can never be blocked for good: a reload of the page (its handler is gone), a hung page (`unresponsive`) and a last timer of 30 minutes (`CLOSE_ANSWER_TIMEOUT_MS`). All three **drop the question without closing the window**: the close intent is stale, nothing is lost, and the next close asks again.
- A second click on close while the page is deciding waits for the same answer.
- If the page's process dies (`render-process-gone`), the close is allowed at once (`abandon`), because nobody is left who could hold unsaved work. The window closes here even if the question was open.
- **Keep the backups:** If a window closes without the page having decided about its unsaved work (page gone, no pick-up within 3000 ms, question not sendable, `abandon`, or the page says so itself with `keepBackups`), the guard reports it through `onKeepBackups` before closing. `RecoveryService.keepOwner` then marks the window's entries as held (`hold: "abandoned"`); neither closing the window nor ending the program deletes them, and the next start offers them. Without a handler, and after a crash of the page (`ErrorBoundary` calls the bridge function `files.markCrashed()` through the hook `onCrash`), `close-responder.ts` therefore answers "close, keep the backups". A consent of the page (Save or Don't save chosen) and a close during `app.quit()` do not report it.
- From `before-quit` on (for example the restart for an update) the guard never vetoes again: the engine is already stopped, and a denied window would leave a half-ended program. The restart warning of the update window has asked the user beforehand.
- Answers to an unknown question, or from another window's page, are ignored. Malformed messages are dropped, never thrown back at the sender.
- If the page's handler throws, the window closes.

When the window is closed, `closed` releases all tokens and locks of the window.

## 3.14 Format versions and newer files

There are two separate numbers. The **protocol version** changes with every change of the messages. The **document format version** (`documentFormat`, `1` today) changes only when the stored format changes incompatibly. It appears in the manifest (`formatVersion`), in `history.json` (`format`) and in `helloResult.documentFormat`.

- The writer writes only the current version.
- The reader reads every version from 1 to `documentFormat`; zero or a negative number counts as damaged. There are no converters for older versions, because only version 1 exists.
- **Newer file (E84):** if the manifest names a higher version, the file is refused with `newer_format` (`HC-FILE-005`). There is no read-only mode and no manifest field "smallest reading version". The engine's message names the file's version, the readable version, the writing program version (when known) and the hint to update the program. The check runs after the file is recognised and before the digest (3.7).
- `documentFormatId` and `historyDigestContext` stay unchanged once a version has been published.

## 3.15 Automatic backup and recovery

The page backs up the open document at short intervals into the data folder; the main process only manages the bytes. After a crash the next start offers the backups.

**Scheduler** (`app/src/files/autosave.ts`; pure: the document, the clock, the timers and the writing are passed in and tested with fake timers):

| Rule | Value |
|---|---|
| Only a document with unsaved changes is backed up (`isDirty`). | – |
| After a change the scheduler waits for a quiet moment. | `AUTOSAVE_QUIET_MS` = 3000 |
| At the latest this long after the first change not yet written, it writes. | `AUTOSAVE_MAX_WAIT_MS` = 60,000 |
| A failed write is retried at the earliest this long after; the error `HC-FILE-020` stays in the state until a write succeeds. | `AUTOSAVE_RETRY_MS` = 60,000 |
| At most one write runs per document; changes meanwhile schedule the next one. | – |
| When the document becomes clean (saved, undone back, replaced by a load), the entry is deleted after a running write. | – |

After a restore or a reload (F5), the new page takes over the entry of the old one (`entryExists` in the scheduler, `AutosaveControl.replace(id, { entryExists })`, `flow.inheritedEntry`), so that it is deleted after saving.

**Folder** `<userData>/recovery`:

| File | Content |
|---|---|
| `<id>.json` | The record of the entry (name, original, owner, container name and size). Written last; it is the commit marker of the entry. |
| `<id>.<8 hex>.hcube` | The packed container; a new name per write. |
| `instances/<instance>.json` | One marker per running program: process id and start time. |

An entry is two files, and a crash between them must not leave a mismatched pair. So the container is put down under a new name first, then an atomic rename replaces the record, and only then is the old container deleted: at any moment the record on disk points to a complete container.

- **Whose entry is it:** `owner` in the record is the instance id. If the owner has no live marker (process ended, or the marker is older than the system start, with `BOOT_TOLERANCE_MS` = 60,000 tolerance), the entry counts as left behind and is offered at start. Entries of running programs are never offered and never touched.
- **Limits:** `MAX_RECOVERY_DOCUMENTS` = 64 entries per instance; a container at most `maxProjectFileBytes`; the document id must match `^[A-Za-z0-9_-]{8,64}$`, so it can never name a path. Files in the folder that no record points to are removed at start when older than `STRAY_AGE_MS` (1 hour). A damaged record is skipped and noted once in the log.
- **Restore** (`restore`): If the entry belonged to a file, `files.attach` binds it again like an open (with a lock file; with a foreign lock the service answers `locked`, the page asks, and `force` follows). If the file is gone, it answers `originalGone` and the document comes back untitled. If the file changed by more than 2 s after the backup, the dialog shows the note “file changed”. The entry is taken over with `hold: "restored"`: only the first write of the page that could read the container lifts that. If unpacking fails, the entry stays. Known remainder: if the user closes with “Don't save” less than 3 s after restoring, the entry stays and is offered once more at the next start.
- **End of a window:** `releaseOwner` deletes the entries of a closed window whose documents are decided (no `hold`). `shutdownSync` does so synchronously at a clean end of the program and removes the own marker; held entries stay, and because the marker goes they are offered at the next start.
- **Errors:** writing and deleting own entries give `HC-FILE-020`; listing, restoring and deleting a foreign entry give `HC-FILE-021`.

## 3.16 All HC-FILE error codes

The page shows every error as a problem dialog or a quiet notice with the code, the file name and a copyable text. The mapping is in `app/src/files/problem.ts`, the texts under `files.problem.eNNN` in `app/src/i18n/de.ts` and `en.ts`.

| Code | Meaning | Source |
|---|---|---|
| `HC-FILE-001` | File cannot be read (with system code). | File service |
| `HC-FILE-002` | File larger than `maxProjectFileBytes`. | File service |
| `HC-FILE-003` | Not a project file (`not_a_project_file`). | Engine |
| `HC-FILE-004` | Damaged (`damaged_project_file`), or the check of the document after unpacking failed. | Engine, page |
| `HC-FILE-005` | Newer format version (`newer_format`). | Engine |
| `HC-FILE-006` | Refused structure or exceeded limit (file or model limit, 3.8). | Engine |
| `HC-FILE-010` to `-014` | Saving failed (no space, no permission, invalid name, file in use, other system reason). | File service |
| `HC-FILE-015` | The engine could not pack. | Page |
| `HC-FILE-016` | The engine did not read the file (error or no answer). | Page |
| `HC-FILE-020` | Automatic backup failed. | Recovery service, page |
| `HC-FILE-021` | Recovery failed. | Recovery service, page |
| `HC-FILE-030` | Lock file not created (notice only). | File service, page |
| `HC-FILE-040` | File command not run (notice only; constant `FILE_COMMAND_CODE` in `app/src/files/host.ts`, not in `FileErrorCode`). | Page |

`HC-FILE-007` to `-009` and `-017` to `-019` are not assigned.

## 3.17 File commands in the command registry

New, Open, Save and Save as are named commands of the command registry (`document.new`, `document.open`, `document.save`, `document.saveAs` in `app/src/commands/builtin-document.ts`). Menu, shortcuts, tests and later the AI interface run the same commands. They call the `FileService` of the `CommandWorkspace` (`workspace.files`); as long as the Windows program does not provide it, they are unavailable (`needs_file_service`).

Rules of the registry (`app/src/commands/registry.ts`):

- `run()` never throws. Every failure is an answer `{ ok: false, error: { code, message, details } }` with a stable code; the UI translates by code.
- The parameters are checked against the schema before anything runs.
- Commands run one after another. Availability is checked when the command's turn comes.
- One command is one undo step: everything it commits goes into one group of the document store. Groups do not nest. So a command answers `busy` and changes nothing while the group of a gesture is open (`duringGesture`, default `busy`), or while a dialog holds the model preview (`duringDialog`, today the extrude dialog).
- The file commands run despite an open dialog (`duringDialog: "run"`): their flow ends it before another document replaces the open one (`FileHost.prepareReplace`). `document.save` and `document.saveAs` also run during an open gesture (`duringGesture: "run"`, for example Ctrl+S with an open dimension field): the committed state is saved and the gesture goes on. `document.new` and `document.open` answer `busy` there.
- `runFileCommand` (`app/src/files/host.ts`) retries a `busy` briefly and then shows the notice `HC-FILE-040` with the registry's text.
- The registry keeps no record of the commands that ran. A journal that turns direct manipulation into editable script code is deliberately not part of the design.

**Ownership of the open document** (`CommandWorkspace`, `app/src/commands/workspace.ts`): The workspace is the single owner of the open sketch. The UI opens and finishes sketches through the sketch commands and reads the open editor from there. A sketch opened by a command, a shortcut or a test is the one the UI shows; there is never a second editor on the same document. Undo inside an open sketch reaches back only as far as the steps made in the sketch. The workspace also keeps track of which dialog holds the model preview (`claimDialog`).

# 4 Extruding a body face

An extrusion step (`ExtrudeFeature`) starts either from a sketch region or from a planar face of a body. This chapter describes the data model, the engine's behaviour, the protocol fields and error codes (protocol version 5) and how the interface reads the failures.

## 4.1 ExtrudeFeature

Sources: `protocol/engine-protocol.json` (type `ExtrudeFeature`), `app/src/document/extrude-input.ts`, `app/src/document/validate.ts`.

| Field | Meaning |
|---|---|
| `profile` | The sketch region (`ProfileRef`: sketch step and region). Optional. |
| `face` | The planar body face (`BodyFaceRef`: `body` = body id, `face` = persistent face name, e.g. `f12:side:l7`). Optional. |
| `extent` | `oneSide` or `symmetric`. With `symmetric`, `distance` is the total thickness. |
| `distance` | Length in mm, not 0. Positive runs along the normal, for a face that is outward; negative runs into the material. |
| `operation` | `newBody` or `join`. |
| `body` | `newBody`: id of the new body this step creates. `join`: id of the target body the step is fused into; for a face usually the face's own body. |

Rules:

- **Exactly one input.** `profile` and `face` exclude each other; exactly one is set. The JSON Schema cannot express "exactly one of", so `extrusionProblems` checks it (called from `validate.ts`); the engine checks the same and answers `bad_document`. `extrudeInputOf` tells the two cases apart.
- **From an earlier step.** The face's body and the target body of `join` must have been created by an earlier step of the timeline; likewise the sketch of `profile` must be an earlier step. `extrusionProblems` reports every violation with its path (`document.timeline[i]…`). `bodiesBefore` returns the bodies a step at that place may use; `laterUsesOfBody` returns the later steps that lose their base when a step stops creating a body.
- **Face by name.** At every rebuild the face is looked up by its name on the body as it is just before this step. The engine never guesses a replacement.
- **Backward compatible.** Both fields are optional in the stored format: every older document has `profile`. An older program refuses a document with `face` (its schema has no such field); that is intended.
- **Default of the interface.** `defaultExtrudeOperation(input)`: a sketch region gives `newBody`; a body face gives `join` with the face's body as target (the extruded part grows out of that body).

## 4.2 Engine behaviour

Sources: `engine/src/model/geometry.cpp` (`extrudeFace`, `joinInto`, `mergeSameDomain`, `carryNames`, `planeOfFace`), `engine/src/model/model.cpp`.

1. **Prism from the face.** `extrudeFace` looks the face up on the body of the previous state (`findNamed`) and pulls it along its outward normal into a prism. If it is not planar, the step fails with `face_not_planar`.
2. **Fuse.** With `join`, `joinInto` fuses the prism into the target body (`BRepAlgoAPI_Fuse`, non-destructive so the cached bodies of earlier steps stay exactly as they were). The body keeps its id.
3. **Checks after the step** (`checkResult`, `kernel::inspectShape`): `BRepCheck` (valid solid), exactly one solid (otherwise `join_disjoint`), a plausible face count, and the **volume identity**: the expected volume is `V(target) + V(prism) − V(common part)`, with the common part computed independently by an intersection. If the result is not larger than the target, the step adds no material (`join_adds_nothing`). Deviations give `result_invalid` or `result_implausible`; the numbers are in `StepStatus.check`.
4. **Merge.** After the fuse, `mergeSameDomain` merges faces that lie on the same surface and edges that lie on the same curve, **only where the step touches the body**: across edges where a face of the body meets a face of the prism (whose names start with `<step>:`), and across edges between two pieces of one face that the fuse cut apart. Faces that were separate before (two collinear sketch lines give two side faces) stay separate. There are two passes, each with its own history: faces first, then edges. Afterwards all checks of point 3 run again; the merge may only join faces and edges, never change the solid (more faces, edges or vertices than before give `result_implausible`).
5. **Naming** (`carryNames`, `carryBody`). Names travel onto the result through the histories of the fuse and the merge; nothing is guessed from position.
   - Where parts of the body and of the prism become one, **the body's name wins** (its names are assigned first, names of this step last).
   - If the fuse cuts a face apart, each piece gets the name with `#1`, `#2` … appended (ordered by position).
   - When the pieces come together again as one face, **it gets its original name back** (without `#`).
   - A face the step removes (the start face where it lies on the body) loses its name.
   - Example: when the top of a box is extruded again, its side face is still `f2:side:l2`, now over the whole height.
   - If a part finds no name, the step fails with `kernel_failed` instead of getting an invented name.

When a step fails, it stays in the timeline and the body keeps the state of the last step that succeeded; later steps that need it fail with `upstream_failed`.

## 4.3 Protocol fields and error codes (protocol version 5)

Source: `protocol/engine-protocol.json` (`protocol.version` = 5); `protocol/generate.mjs` generates the C++ and TypeScript code from it.

| Field | Type | Meaning |
|---|---|---|
| `BodyFace.plane` | `FacePlane`, optional | For a planar face (`surface` = `plane`) its plane, for previews and handles; absent for every other face. |
| `FacePlane.point` | `Vec3` | A point on the face itself (the area centre when it lies on the face, otherwise the nearest point of the face on a 32 × 32 grid; `planeOfFace`). |
| `FacePlane.normal` | `Vec3` | Outward unit normal, pointing out of the material. A positive `distance` grows along it. |
| `StepStatus.inputPlane` | `FacePlane`, optional | For an extrusion of a body face: the plane of the input face as the body was just before the step (a join usually consumes the face). Present whenever the face was found and planar, even if the step fails later; absent for a sketch input, `face_not_found`, `face_not_planar` and `upstream_failed`. Independent of the step's distance, extent and operation. |

| Error code | When | `refs` / `values` |
|---|---|---|
| `face_not_found` | The body has no such face at this point of the timeline (an earlier step removed it or cut it into pieces). Never guessed; the face has to be chosen again. | `refs`: body id, face name |
| `face_not_planar` | The face is not planar. | `refs`: body id, face name |
| `join_disjoint` | The extruded part does not touch the target body; the result would be separate solids. | `refs`: target body; `values`: `solids` |
| `extent_exceeded` | A solved sketch or a built body reaches further than `maxModelExtentMm` from the origin although every value of the document is within it. The sketch counts as not solved (status `failed`, geometry as sent) and has no regions; the extrusion builds nothing. | `refs`: sketch element or body; `values`: `extent` (largest absolute coordinate reached, mm), `allowed` (mm) |
| `join_adds_nothing` | The extruded part lies inside the target body; the join adds no material (e.g. a face extruded into its own body with a negative distance). | `refs`: target body; `values`: `volume`, `targetVolume` |
| `upstream_failed` | A step this one builds on failed (also: the face belongs to a step that failed in the same rebuild, or the body is missing). | `refs`: the failed step |

## 4.4 Failures in tree and timeline

Source: `app/src/model/step-failures.ts`. The tree and the timeline read the engine's step states (`ModelView.steps`, type `StepStatus`) and ask only these two functions:

- `stepFailure(steps, featureId)` returns the failure of one step, or `null` if it did not fail (state `ok`, `warning`, `skipped`, or not in the answer).
- `stepFailures(steps)` returns every failed step in timeline order.

A `StepFailure` has four fields:

| Field | Meaning |
|---|---|
| `featureId` | The step itself. |
| `problem` | The engine's own answer for this step. |
| `cause` | The step whose own problem it is: for `upstream_failed` the function follows the `refs` to the first step that failed for a reason of its own (loops stop). A long chain thus points at the one step to fix. |
| `causeProblem` | The problem of that cause (equal to `problem` when the step failed for its own reason). |
