---
title: "HalfCube"
subtitle: "Developer Manual"
tagline: "Structure, build and conventions for developers"
status: "Draft"
copyright: "© 2026 SushiFlux"
lang: "en"
---

# 1 About this manual

HalfCube is in early development. This manual grows with the code. It is for developers who want to understand or extend the source. So far it describes:

- the update function of the Windows program (chapter 2),
- the project file `.hcube` with container, manifest, mesh and shape files, the contents of `history.json` (components, formulas, conditions, counts as formulas), the automatic backup with recovery and the file commands in the command registry (chapter 3),
- the extrusion of a body face and the sketch on a planar body face (chapters 4 and 5),
- the foundation for new step kinds: the protocol in parts (chapter 6), the register of step kinds in the engine (7), naming (8) and cancelling inside OCCT (9), the register of step kinds in the app (10), the registers of sketch shapes and drawing tools (11), the dialog frame and the toolbar (12), expressions (13) and editing the timeline (14),
- the view: the button "Opposite side" and the see-through look on a key press (chapter 15),
- the Space bar "Repeat last action" (chapter 16),
- **how to add a new step kind from start to finish** (chapter 17),
- the curve kinds of the sketch with protocol 9: arcs, ellipses, splines, conics, text, mirror and pattern, their mapping to the solver, the regions and the app (chapters 18 to 20),
- the sketch tools that change what is there (trim, extend, break, fillet, chamfer, blend curve, offset, copy, move, scale, edit a pattern): the protocol with the ellipse arc, the dimension `offset` and the command `sketch.curveOps` (chapter 21), the engine with cuts, approximation, solver and guards (22), the modify seam of the app (23), the rule core (24) and commands, field errors and notices (25),
- the constraints of the sketch : the kinds `curvature` and `polygon`, `explain` and `proposals` with `explained`, `dropped` and `proposalsCut`, the check after solving (chapter 26), the engine with the curvature class, explanation, proposals and the rule for joints (27) and the app with the registry of constraint tools, the symbols, the automatic setting and the diagnosis (28),
- the body steps : the protocol with twenty new step kinds, the field group `BodyOperation`, `GeomRef` and the projections of the sketch (chapter 29), the ways in the geometry kernel (30) and the app with one folder per kind, the dialog frame, the toolbar, the construction display and the projection tools (31).
- the construction: twelve new methods for planes, axes and points, the coordinate system, crossings, the direction kept with the name and thickening from pieces (chapter 33),
- inspecting: the Measure tool, eight new analysis kinds, mesh bodies from STL and OBJ files, held meshes, the zip reader fix, cutting along the shadow borders and the names with `combine_many` and `absorbed` (chapter 34),
- material, appearance, bill of materials, export: the optional document fields for material and appearance, the mass with the parallel-axis theorem, the bill of materials with its CSV file, the export with its security rules, the preview sphere and the environment for metal and inheritance (chapter 35),
- copy and paste with Ctrl + C and Ctrl + V: the commands `clipboard.copy` and `clipboard.paste` and their rules (chapter 32).
- the program settings: the SQLite file in the data folder, the narrow IPC interface, damage to the file and the one-time move from the former localStorage (chapter 36),
- the movable panels: the state of the arrangement, dragging with a preview, docking by keyboard and storing under `panels.layout` (chapter 37),
- the ring menu of the right mouse button: the rules for a short click, a stroke and a held button, the files, the glue and the tests (chapter 38).
- the command search of the key S and the search field of the title bar: the catalogue built from the toolbar registers, the search rules, the recently-used list and the one-query rule (chapter 39),
- the line styles of the settings page “Display → Lines”: the one source from theme and setting, the storage per theme and mode, the dash style rules and the dialog with a fixed size (chapter 40),
- the key map of the settings page “Keyboard”: one source for all key handlers, what a key is, scopes and conflicts, the recording in the row, the presets and the storage (chapter 41),
- the performance of the 3D view: measurement, rules for smooth orbiting, silhouette candidates in a worker and clicking on large models (chapter 42),
- the engine's sandbox on Windows: launcher, levels from LPAC to job, job limits, folder right, AppContainer profile, switches and measurements (chapter 43),
- meshes with a float64 origin per body (protocol 10): the origin rule, the engine side and the app's 64-bit model coordinates (chapter 44).
- the solver regression suite: the catalogue against the engine, the timing thresholds and the measurement of large connected groups (chapter 45).
- the closed regression set of naming and the performance test with many steps (chapter 46),
- the largest value of a step value: the command `model.maxValue`, the bisection from the cache, giving way to newer commands, and the slider and line in the dialogs (chapter 47).
- the export of geometry: 3MF, STL, OBJ, STEP, IGES and DXF built by the engine, the table of formats, the check of the content and the error code `HC-EXPORT-007` (chapter 48),
- the 3D curves: intersection, projection, edge chain and spline through points as a step of their own, piece names, path and rail, line type and depth (chapter 49),
- the import: STEP, IGES, 3MF, STL and OBJ, the hardening of the readers and the shape files in the container (chapter 50),
- 3D printing: 3MF to the slicer (chapter 51),
- the components: the tree in the document, the order of the bodies of a step, what the engine sees of it, the active component and the commands `component.*` (chapter 52),
- the manual and the help in the program: the HTML manual, its section ids and clips, how the program delivers it, the panel beside the 3D view, the cards at the tools, the intro with the hints and what you do when you add a tool (chapter 53),
- the npm scripts at a glance (chapter 54),
- the overview of the whole: main process, page and engine and how they talk (chapter 55), the layout of the folders (56),
- building the engine and the app and starting the development environment (chapter 57), the test levels as a whole (58),
- the colour and theme system with the contrast check (chapter 59) and the system of texts and translations (60),
- the info window with the generated list of third-party components and the feature overview (chapter 61), the welcome screen with the installer's setup choice (62),
- the choice of display and renderer (WebGPU or WebGL 2) and the interface scale (chapter 63),
- security at a glance: window hardening, headers and content policy, the bridge, the engine and the packaged program (chapter 64),
- the browser demo: the engine as a WebAssembly module, the list of open tools, serving it and exchanging the libraries (chapter 65),
- "Report a bug": the report, taking out names and paths, sending from the main process and the relay to the Discord forum (chapter 66),
- rendering pictures: messages, scene, light, camera, where the pictures are kept, process, error codes and commands (chapter 67).
- drawings: what is in the document, the engine messages, how the sheet is calculated, the PDF and the test data (chapter 68).

The protocol version this manual is based on is 10, the document format 11 (4 to 10 when the document needs no more, 3.14).

This manual describes what is in the code. Where a place could not be checked, that is stated at that place.

# 2 Update function (Windows program)

The update function exists only in the Windows program.

## 2.1 Overview

| Part | Location | Job |
|---|---|---|
| Update service | `desktop/src/updates/service.ts` | Holds the program's one update state in the main process and runs the transitions. Never checks by itself. |
| Velopack adapter | `desktop/src/updates/velopack-adapter.ts` | The only file that loads the npm package `velopack`. Behind the interface `VelopackAdapter`, so the service is tested with a fake. |
| Update source | `desktop/src/updates/feed.ts` | The fixed feed of the channel on GitHub or, for tests, a local folder or server. |
| Chosen channel | `desktop/src/updates/channel-choice.ts` | Remembers the channel the installation follows (`update-channel.json`). |
| Version mapping | `desktop/src/updates/version-map.ts` | Maps the three-part package version to the five-part id. |
| IPC | `desktop/src/updates/updates-ipc.ts`, `desktop/src/preload.ts` | The IPC channels between the page and the main process. |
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
- The service recognises a checksum failure by the wording of Velopack's error text (`HC-UPDATE-002`); other download failures are `HC-UPDATE-003`. `001` is the check, `004` applying, `005` changing the channel. Every error carries `detail` (English, untranslated), time and channel.
- A check gives up after 10 s (`DEFAULT_CHECK_TIMEOUT_MS`).
- `setChannel` waits for a running check, refuses during a download, loads the adapter for the new channel and stores the choice. The new channel applies only when both succeeded. A ready update stays only if the new channel receives it (`channelReceives`: the own channel and every release); otherwise the phase becomes `none` and a scheduled installation is dropped. It does not check for updates.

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
| `channel` | page → main | `setChannel("release" \| "beta" \| "nightly")` → `ChannelChangeResult` |

`updates-ipc.ts` accepts only the main frame of the program's own page (`isTrustedFrame`) and validates arguments again. `preload.ts` exposes the interface as `DesktopBridge.updates`.

## 2.4 Velopack settings

- `installer/app/entry.cjs` calls `VelopackApp.build().setAutoApplyOnStartup(false).run()`. By default Velopack would apply a downloaded package at the next start by itself.
- The source is `HttpSource` with the address of the fixed feed (see "Fixed feeds per channel"), never a plain string: Velopack would turn a github.com address into its GitHub source, which reads only the ten newest releases of the whole repository.
- `UpdateOptions` are always passed: `ExplicitChannel` (the channel the installation follows) and `AllowVersionDowngrade: false`. Every update is the full package; the adapter never hands deltas to Velopack.
- `velopack` is marked external in `vite.desktop.config.ts` and loaded at run time, only after the check `app.isPackaged`.
- Install per user in `%LOCALAPPDATA%\HalfCube`. In a folder without write access `Update.exe` would relaunch itself as administrator and trigger a UAC prompt on every update.
- Version mapping (Velopack accepts only three-part SemVer 2): release `2026.11.12`, beta `2026.11.12-beta.13.557`, nightly `2026.11.12-alpha.13.557`. The display stays five-part. For a release, `version-map.ts` reads the two missing parts from the first stamped heading of the release notes.
- **The channel comes with the installer and can be changed in the settings.** One value `$Channel` in `scripts/build-installer.ps1` is baked into the bundles (`HALFCUBE_CHANNEL`, from which `currentVersion().channel` follows), passed to `vpk pack --channel` and written into the setup's `payload.json`. After `vpk pack` the build script reads `<channel>` back from the finished package and stops on a mismatch. At the first start, `followedChannel` writes the channel of the build into `update-channel.json`; from then on only this file counts.
- **Why a file of its own:** a release reaches every channel. Whoever follows Nightly and installs a release then has a package with `<channel>release</channel>`. Without `ExplicitChannel`, Velopack would offer only releases from then on. The file lies in the installation next to `Update.exe`: an update replaces only `current`, so the choice stays. A setup that is run over an installation starts with an empty folder, so the channel of that setup applies. Uninstalling removes it.
- **Order across the channels:** of one commit the release is above the beta and the beta above the nightly, and a higher commit is always above. Velopack takes the highest version of the feed and offers it only if it is newer than the installed one. Changing to a calmer channel therefore means waiting until a newer version appears there.

### Fixed feeds per channel

Three GitHub releases serve only the updater: `feed-nightly`, `feed-beta` and `feed-release`. Each holds `releases.<channel>.json` and the full packages this file names. The program reads `https://github.com/sushiflux/HalfCube/releases/download/feed-<channel>/releases.<channel>.json`, a plain file address without an API limit.

| Feed | Content |
|---|---|
| `feed-nightly` | nightlies and releases |
| `feed-beta` | betas and releases |
| `feed-release` | releases only |

`scripts/ci/update-feeds.ts` (rules in `update-feeds-lib.ts`, access to GitHub in `update-feeds-store.ts`) keeps them current:

- The file names the ten newest versions, newest first. Only the newest entry carries release notes, because every program loads the file on every check.
- The old feed is merged with the feed files of the published version releases. A run therefore catches up on what an earlier one did not manage, and a damaged or missing feed file is made anew.
- Packages first, the feed file last. It is uploaded as `next.releases.<channel>.json` and takes the place of the old one by renaming. If a step fails, the old file still applies. While it is renamed the file is missing for a moment; a check at exactly that time reports `HC-UPDATE-001`.
- If the feed changes during the run, the merge starts over (at most three times).
- The script never changes or deletes version releases and tags. Installed versions that still use the GitHub source keep finding their updates there.
- `prune` removes packages a feed no longer names, only from the three feed releases. The step runs in the workflow only when the repository variable `PRUNE_UPDATE_FEEDS` is `true`. Without it, the feed releases grow by one full package per version.
- To withdraw a version: delete its version release and take its entry out of the feed files. If the version release stays, the next run enters it again.

The repository setting "Immutable releases" has to stay off, otherwise the feed releases can no longer be changed.

## 2.5 Local tests

Environment variable `HALFCUBE_UPDATE_FEED` (read in `desktop/src/main.ts`, evaluated in `feed.ts`): an absolute path of an existing folder with Velopack files, or `http://127.0.0.1:<port>/`. Anything else is written to the log and ignored; GitHub then applies.

Test of an update across several versions:

1. Build with `scripts/build-installer.ps1 -FeedDir <folder> -VersionId v2026.11.20.1.1`.
2. Repeat with two more, different `-VersionId` values. The folder is not wiped and serves as the feed.
3. Install the first setup and start the program with `HALFCUBE_UPDATE_FEED=<folder>`.

`-VersionId` and `-FeedDir` are for local tests only. With `-Ci` and in a CI tag build they are rejected. A build with `-VersionId` overwrites the bundles in `_build` that the local dev environment uses (run `scripts\dev.ps1 -Neubau` afterwards).

Dev build: the page parameter `?updates-demo=…` shows every state with made-up data (`none`, `uptodate`, `found`, `dl`, `ready`, `exit`, `failed`, `faildl`, `newerfail`, `news`). `?updates-demo=newerfail` shows a ready update whose newer update could not be downloaded (error code `HC-UPDATE-003`); the button """Try again""" succeeds there. The demo module belongs to the `dev` channel only and is missing from every shipped bundle (`__HC_UPDATES_DEMO__`).

`&updates-channel=fail` makes changing the channel fail with `HC-UPDATE-005`.

Tests: `tests/unit/updates/`, `tests/unit/ci/`, `tests/e2e/specs/updates.spec.ts`. `velopack-feed.test.ts` loads the real Velopack library and checks, on a made-up installation, which version each channel is offered, also through a server that redirects like GitHub. `update-feeds.test.ts` checks the feed job against a GitHub in memory and breaks the longest run off at every single step.

### Soak test of the engine's crash safety

`tests/e2e/specs/engine-soak.spec.ts` puts the engine through many cycles. The test is **opt-in**: without `HALFCUBE_SOAK=1` it is skipped, a normal `npm run test:e2e` does not run it. It needs an engine with test commands (`diagnostics.crash`, `diagnostics.hang`); without one it skips itself.

1. **Build the engine with test commands** (once, then reuse it): `engine/scripts/build-windows.ps1 -TestCommands` builds into `engine/_build/windows-release-testing/bin/halfcube-engine.exe`. Anyone working on the engine who does not want to overwrite the shared folder uses `-BuildName <name>`.
2. **Run it** (PowerShell):

```
$env:HALFCUBE_SOAK = "1"
$env:HALFCUBE_SOAK_CYCLES = "30"                # cycles, default 30
$env:HALFCUBE_SOAK_SEED = "12345"               # seed; without it one is drawn and printed
$env:HALFCUBE_E2E_ENGINE_EXE = "<path of the test engine>"
node tests/e2e/run.mjs engine-soak
```

Every cycle does real work (a box, a fillet, now and then a sketch drawn and extruded through the real dialogs, undo and redo, Save, New and Open) and then hurts the engine at a random point: ended from outside (idle, in the middle of a long command, of a model change, of Save, of Open), crashing by itself (`abort`, a call through a null pointer, an integer division by zero), frozen until the liveness check replaces it, hung and stopped with "Abbrechen" (with and without a restart), and the same work hung twice until the client refuses it (`HC-MAIN-026` / `HC-FILE-007` are what the windows show for that).

After each injection the test checks: the session is ready again and exactly one engine process of the program runs; the document is as before (for a change that raced the injection: before, or before plus exactly that step), the engine's bodies are exactly those of the document, no step is marked failed, the "unsaved" mark did not change; a Save that did not happen leaves the work unsaved and succeeds on the second try; no engine process of an earlier life is left. At the end the memory of the main process and of the page must not have grown without bound (median of the last third against the first third after the warm-up), and the program ends without a left-over engine.

The report of each run (seed, per cycle the kind, duration and memory values) is attached to the test result as `soak-report.json` (`_build/e2e/test-results/…`). **Limits:** the hang guard counts crashes and hangs per command content and refuses the same content after two; `diagnostics.crash` is therefore sent at most twice per mode and program run, every other injection carries content of its own per cycle. The seeds repeat the choice of work and injection, not their timing against the engine.

## 2.6 Release path (CI)

The release consists of three jobs in `.github/workflows/ci.yml`. They run only for a `v*` tag, after all other jobs (`windows`, `web`, `ci-ok`). The jobs `linux` and `engine-wasm` run only on a manual start (`workflow_dispatch`) since 2026-12-14; the job `linux` (compile check of the engine on Linux and `npm run check:notices`) is therefore no longer part of every run, because only Windows is built for now; check the third-party notices locally with `npm run check:notices` before a Nightly, Beta or Release. The split separates who runs third-party code from who may write: the job that runs `npm ci` and the project scripts has read access only. Of the two jobs with write access, `release-publish` runs nothing from the repository and `update-feeds` exactly one script without dependencies.

**The picture program in the job `windows`:** after the engine, the job fetches the sources of the group `render` (commit and SHA-256 checked, in every run), builds Cycles with `render/scripts/build-windows.ps1 -Install`, which at the end checks the licences of what was really linked, and has the program calculate a picture of 64 × 64 pixels in the sandbox launcher. The built libraries (`render/_build/prefix`, `stamps`, `inputs`) are cached. The key (`scripts/ci/render-key.mjs`) follows the pinned sources, the build scripts and the version of the compiler; a pull request reads the cache but writes none. Tests: `tests/unit/ci/render-build.test.ts`.

**Job `release-build`** (Windows, `contents: read`, 60 minutes):

1. Checkout without stored credentials. The annotated tag is fetched again explicitly with the read-only token, because the platform line lives in the tag object.
2. `npm ci`, then `scripts/ci/release.ts info`: checks the tag against `version.txt`, reads the channel and the platform line. Only `windows-desktop` and `all` are built; for other targets the job ends without publishing. Outputs: channel, title (the readable version), prerelease, Windows yes/no.
3. `release.ts body` writes the release text (only this version's entry, English then German; without an entry a neutral text with a notice line in the log; an entry in one language only fails the job). `release.ts excerpt` writes Velopack's release notes (see below).
4. The engine and the picture program come as an artifact from the `windows` job. `scripts/build-installer.ps1 -Ci` builds the package, always the full one without a delta. The step gets no token. The script puts what is published into `<OutDir>\release`: the own setup, the package, a slim `releases.<channel>.json` (no HTML) and `build-result.json`.
5. Two artifacts are uploaded: `release-files` (the `release` folder) and `release-text` (only `body.md`), kept for three days.

**Job `release-publish`** (Ubuntu, `contents: write`, 15 minutes, no checkout, no npm, no project script):

1. Downloads both artifacts. Without a token, an embedded script checks everything the updater will read later: file set, file names, sizes and SHA-256 values against the feed, the Velopack version against the tag (the mapping of tag to channel and version is that of `Get-PackVersion` in `build-installer.ps1`; `tests/unit/ci/release-workflow.test.ts` runs this script against sample files). On any problem nothing is published.
2. With `gh`: a published release of the same tag stops the job, a draft of an earlier run is replaced. `gh release create --draft` with the files, then `gh release edit --draft=false`. The updater never sees a half-filled release.
3. Finally the job fetches the feed file publicly (up to six attempts). Only reachability is checked; the content was checked before.

**Job `update-feeds`** (Ubuntu, `contents: write`, 45 minutes, after `release-publish`): checks out only `scripts/ci` and `branding`, without stored credentials and without npm, and calls `update-feeds.ts update` (rules in section 2.4, "Fixed feeds per channel"). Then `verify` reads the feeds through the public address, without a token. The token is only in the steps that change releases. Only one such job runs at a time, because a release changes all three feeds. A failure here leaves the version release untouched; "Re-run failed jobs" does what is missing.
4. Only one publish per channel runs at a time (`concurrency`, no cancelling). GitHub keeps one waiting run per group: of three tags of one channel pushed in quick succession the middle one is dropped; push that tag again.

`vpk upload github` is not used: it also uploads Velopack's bare setup and makes the package's notes the release body. The only download of the release is the own setup.

### Hardening the packaged program (Electron fuses)

Right after packaging, `scripts/build-installer.ps1` uses `@electron/fuses` (MIT, build tool only) to set in the `HalfCube.exe` of the application folder: `RunAsNode`, `EnableNodeOptionsEnvironmentVariable` and `EnableNodeCliInspectArguments` off, `OnlyLoadAppFromAsar` and `EnableEmbeddedAsarIntegrityValidation` on. The program therefore lives in `resources\app.asar`, and the packager (`@electron/packager`) writes the hash of the asar header into the exe as a resource. `scripts/ci/electron-fuses.ts` (logic in `electron-fuses-lib.ts`) sets the fuses and reads them back, checks `app.asar`, that no loose `resources\app` folder lies next to it and that the embedded hash matches the asar. After `vpk pack` the same check runs once more on the exe inside the full package. A deviation stops the build. Only the packaged copy is affected: the Electron from `node_modules` that `scripts\dev.ps1` and the end-to-end tests launch keeps its defaults (Playwright needs the debug arguments). By hand: `node scripts/ci/electron-fuses.ts check <application folder or exe>`. The fuses protect against tampering only together with code signing, because the installation folder stays writable for the user today. Tests: `tests/unit/ci/electron-fuses.test.ts`.

### WebAssembly compile probe

The job `engine-wasm` in `.github/workflows/ci.yml` compiles the engine with Emscripten (container `emscripten/emsdk`, tag and digest in `EMSDK_IMAGE`, the same in `engine/scripts/build-wasm.ps1`) as a probe only: no tests, no package, nothing published, so the code does not drift away before the browser demo. Flow: `scripts/ci/build-wasm-linux.sh` starts the container, `engine/docker/wasm-build.sh` builds OCCT statically for WebAssembly (cached in `engine/_build/occt-wasm-install`, key from `scripts/ci/occt-key.mjs wasm` and `EMSDK_KEY`) and then `engine/src/platform/main_wasm.cpp` through the `EMSCRIPTEN` branches of `engine/CMakeLists.txt`. Its first green run on GitHub was on 2026-12-14; since the same day it runs, like `linux`, only on a manual start (`workflow_dispatch`) and is part of neither `ci-ok` nor the release jobs, because only Windows is built for now. When the static OCCT is built but the engine fails, `scripts/ci/build-wasm-linux.sh` still hands the OCCT out, so the cache keeps it and the next run saves that build. In WebAssembly the engine runs single-threaded (no cancel during a computation, no ping while busy). The same script with `-Demo` builds the engine of the browser demo (chapter 65). Tests: `tests/unit/ci/wasm-probe.test.ts`.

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

# 3 Project file .hcube

A HalfCube project file (`.hcube`) is a ZIP container that holds the document as text. This chapter describes the file format as the code has it, for today's document format 11 (the smallest version that is enough is written, from 4 on) and the older versions the reader still reads (3.14): layout of the container (3.2), manifest, digest, reading and writing rules, limits, error codes, atomic saving, lock file, path tokens, the close guard, automatic backup with recovery and the file commands in the command registry. The contents of `history.json` (components, formulas, conditions and formulas for counts included) are in 3.18. The source of truth is the code of the engine (`engine/src/file/`), the protocol files under `protocol/` and the rules of the app (`app/src/document/`), not other documents.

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
| Automatic backup | `app/src/files/autosave.ts`, `autosave-host.ts`, `autosave-writer.ts`, `backup-pack.ts`, `plain-pack.ts` | Scheduler, wiring, hand-over to the main process and packing of the backup (3.15). |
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
  Z --> M["meshes/checksum.bin<br/>deflate level 1, one per mesh file"]
  Z --> S["shapes/checksum.brep<br/>deflate level 1, one per shape file"]
  Z --> T["textures/checksum.png or .jpg<br/>stored, one per picture of a surface"]
  Z --> U["surroundings/checksum.hdr<br/>stored, the surrounding picture as light"]
  Z -.-> D["cache/<br/>not written"]
```

*Figure 3.2: Entries of the container.*

| Entry | Method | Content |
|---|---|---|
| `manifest.json` | stored | Recognition of the file and metadata (see 3.3). Always the first entry. |
| `history.json` | deflate | The document text (feature history) exactly as the page handed it over. |
| `thumbnails/preview.png` | stored (PNG is already compressed) | Preview image; only when the page sent one. |
| `meshes/<checksum>.bin` | deflate, level 1 | The mesh file of a `meshImport` step, unchanged as it was inserted, once per checksum. The checksum in the name is SHA-256 over the bytes of the file (64 lower-case hex characters). Since document format 3 (`engine/src/file/project_file.hpp`). |
| `shapes/<checksum>.brep` | deflate, level 1 | The shape file of a `cadImport` step (chapter 50), named the same way. Since document format 3. |
| `textures/<checksum>.png`, `.jpg` | stored (compressed already) | A picture an appearance lays on a surface (`SurfacePicture`, 67.11), once per checksum however many appearances name it. Since document format 11. |
| `surroundings/<checksum>.hdr` | stored | The surrounding picture of the user that lights the rendered pictures (`RenderSetup.surroundings`, 67.4): a Radiance file in exactly one form, 4096 × 2048 pixels at most. Since document format 11. |
| `cache/` | – | Reserved for computed geometry. The engine writes **no** entry for it (not even an empty folder). Its format is not decided; the history with the mesh and shape files alone always suffices. The reader reads only the entries named above but counts unknown ones towards the limits. |

There are no ZIP comments, no extra fields and no encryption.

## 3.3 manifest.json

The text has a fixed key order, two-space indentation and a newline at the end. It is always the same text for the same document and reads well in a diff. The manifest stays indented (`m.dump(2)` in `project_file.cpp`); `history.json`, in contrast, is written without indentation (3.5).

```json
{
  "format": "<value of the constant documentFormatId>",
  "formatVersion": 2,
  "generator": { "name": "HalfCube", "version": "<program version, five parts>" },
  "documentId": "<id from history.json>",
  "historyDigest": "<64 lowercase hex characters>",
  "thumbnail": "thumbnails/preview.png"
}
```

| Field | Type | Meaning |
|---|---|---|
| `format` | string | **Format identifier.** It lets HalfCube recognise its files by content instead of by extension. The value is the protocol constant `documentFormatId` (`protocol/engine-protocol.json`). If the field is missing or the value differs, the file is not a HalfCube file (`not_a_project_file`, `HC-FILE-003`). The constant must never change once a version has been published, or older files would no longer be recognised. |
| `formatVersion` | integer ≥ 1 | Format version of the file. Equals the field `format` in `history.json`; only with rendered pictures (`pictures`) it is at least `10` and may be higher than there. The smallest version that is enough is written: `11` with pictures, a clear coat or a glow of an appearance, with lamps, light groups or a surround photo (`documentFormatSurfaces`), otherwise `10` with pictures or their setup (`documentFormatRender`), otherwise `9` with parts from files (`documentFormatLinks`), otherwise `8` with animations (`documentFormatAnimations`), otherwise `7` with offsets of the exploded view (`documentFormatExplode`), otherwise `6` with joints, otherwise `5` with occurrences, otherwise `4` (`documentFormatPlain`), 3.14. |
| `generator.name` | string | Program name of the writer (the brand name). |
| `generator.version` | string | Version of the program that wrote the file. The reader reports it as `writtenBy` so messages can name it. If it is missing, `writtenBy` stays empty. |
| `documentId` | string | Id of the document; must equal the field `documentId` in `history.json`. The writer requires a non-empty string. |
| `historyDigest` | string | Digest over `history.json`, see 3.4. 64 lowercase hex characters, otherwise `damaged_project_file`. |
| `thumbnail` | string, optional | Entry name of the preview image. If the field is missing, the file has none. If it names an entry that is not there, the file is damaged. |
| `pictures` | list, optional | The rendered pictures of the project, oldest first: checksum, size, time, mood, quality, samples, without background, stopped (`ProjectPicture`). Each lies uncompressed as `pictures/<checksum>.png` in the container. The pictures are not part of the history: `historyDigest` does not depend on them (67.5). |
| `savedAt` | string, optional | The reader knows the field (UTC, ISO 8601) and reports it as `savedAt`. **The writer does not write it**, so that two saves of the same document give the same bytes (see 3.6). |

The reader ignores any other fields. The manifest may be at most `maxManifestBytes` long. `packProject` writes the manifest with exactly these fields and with `thumbnail` only when a thumbnail is in the file. The page writes a manifest of the same kind (without a thumbnail) when it packs a small backup itself (3.15).

## 3.4 Digest of the history (historyDigest)

`historyDigest(history)` in `project_file.cpp`:

1. SHA-256 starts (Boost.Hash2).
2. The bytes of the constant `historyDigestContext` (protocol) go in. The value is stated only there.
3. One zero byte (`0x00`) separates the constant from the text.
4. The **stored bytes** of `history.json` go in, unchanged.
5. The result is written as 64 lowercase hex characters.

The constant separates this digest from other SHA-256 values over the same bytes. It, too, must never change once a version has been published, or older files could no longer be verified. The reader recomputes the digest over the unpacked bytes and compares; a difference is `damaged_project_file`. The engine never reformats the text: whoever supplies the history (`serializeDocument` in the page) supplies the final text.

## 3.5 history.json

`history.json` is the document text according to `protocol/document.schema.json`: a JSON object with at least the integer field `format` (format version) and the non-empty string field `documentId`. `serializeDocument` puts the keys in the order of the type description and writes the text without line breaks and without indentation (`JSON.stringify` without a spacing argument): both made up more than half of the text of a large document and count towards `maxHistoryBytes` (3.8). Files that were still written with indentation are read by the engine all the same.

The engine checks only what it needs for the container: valid UTF-8 JSON (strict reading, 3.7), an object, `format` and `documentId`, and it reads `type` and `checksum` of the steps `meshImport` and `cadImport` to find the mesh and shape files (`namedFiles`). **It checks the document schema neither when packing nor when unpacking**; `assertValidDocument` in the page and the command `model.sync` do that. What the text contains is in 3.18.

## 3.6 Writing (document.pack)

`document.pack` receives the text of `history.json`, optionally a PNG and optionally the mesh and shape files (field `meshes`, each entry a checksum and the bytes) in its payload. It answers with the bytes of the file, `formatVersion` and `historyDigest`. Checks in this order (`packProject`):

1. `history.json` at most `maxHistoryBytes` (otherwise `limit_exceeded`, `historyBytes`).
2. Thumbnail at most `maxThumbnailBytes`, with a PNG signature and image header (otherwise `bad_message`), width and height each at most `maxThumbnailPixels`.
3. Strict JSON reading of `history.json` (error: `bad_document`), an object, integer `format`.
4. `format` greater than `documentFormat`: `unsupported_document`. Any other than the smallest that is enough (3.14): `bad_document`.
5. `documentId` is a non-empty string.
6. Mesh and shape files (`meshesToPack`): every checksum sent consists of 64 lower-case hex characters and occurs only once (otherwise `bad_message`). Every checksum that a `meshImport` or `cadImport` step names must be among those sent (otherwise `bad_document`: the file would lose the mesh); every file is at most `maxMeshBytes` (`limit_exceeded`, `meshBytes`) and its bytes must match the checksum (otherwise `bad_message`). Files that are sent but named by nothing stay out of the container, so the page may send everything it has. The pictures of the surfaces travel in the same list: a missing one that an appearance names is `bad_document`; checksum, length, kind or size in the header that differ from what the document says are `bad_message`.
7. Manifest at most `maxManifestBytes`; finished file at most `maxProjectFileBytes`.

**Deterministic:** the same history and the same thumbnail give the same bytes (for the same engine build). This is how:

- fixed entry order: manifest, history, thumbnail, then the mesh and shape files in the order in which the timeline first names them (deflate level 1: a higher level takes about three times as long and hardly makes them smaller);
- fixed DOS time stamp 1980-01-01 00:00:00 in every entry, never a real time;
- "made by" MS-DOS, version 2.0, external attributes 0, no extra fields, no comment;
- deflate level 6 through Boost.Beast (a port of zlib);
- no `savedAt` in the manifest.

The writer never produces ZIP64; if it were needed, it would stop with `std::length_error`. The limits keep far away from that.

**Reading back before saving (page).** `packDocument` (`app/src/files/pack.ts`) checks before the command that the history has at most `maxHistoryBytes` (`HistoryTooLong`, without asking the engine) and that every mesh file the document names is there (`MeshFileMissing`). `FileEngine.pack` (`app/src/files/file-engine.ts`) then reads the finished package back with the same command `document.unpack` and the same limits as opening (structure, limits, checksums, history) and compares the `historyDigest` of the answer with that of packing. If it differs or the engine refuses the bytes, nothing is handed on: the drive has not been touched until then. This read-back does not check the document schema (3.5). Saving (`flow.ts`) and the automatic backup (`autosave-host.ts`) both go through it.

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
  TH --> NF["Read mesh and shape files,<br/>check the checksum of each"]
  NF --> OK["Result: history, thumbnail, files, metadata"]
```

*Figure 3.3: Order of the checks when opening.*

Details:

- **End record:** searched only in the last 22 bytes plus at most 65,535 bytes of comment; the comment length must reach exactly to the end of the file. Directory and end record must meet without a gap.
- **Local header:** must repeat flags, method, name, CRC and sizes of the directory (with a data descriptor, those as well).
- **Overlap:** two entries that share bytes are a known route to decompression bombs and are refused.
- **Unpacking:** into a buffer of exactly the declared size. A stream that wants to write more stops there. Afterwards length and CRC-32 must match.
- **Order of contents:** manifest (recognition, then format version, then digest and id), then `history.json` (digest, strict JSON, `format` and `documentId` equal to the manifest), then the thumbnail (PNG header, size), then the mesh and shape files `history.json` names (`namedFiles`: steps `meshImport` and `cadImport`, one per checksum, in the order of the timeline). If a file is missing or its SHA-256 does not match the name, the file is damaged (`damaged_project_file`); if it is larger than `maxMeshBytes` it is `limit_exceeded` (`meshBytes`). Other entries in the container are not read. The format version is checked **before** the digest, so a file from a newer version is reported as newer.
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
| `pictureCount` | `maxProjectPictures` | 100 | Rendered pictures of a project. |
| `pictureBytes` | `maxPictureBytes` | 100,663,296 (96 MiB) | One rendered picture. |
| `picturesBytes` | `maxPicturesBytes` | 134,217,728 (128 MiB) | All rendered pictures together. |
| `picturePixels` | `maxPicturePixels` | 8192 | Width and height of a rendered picture, each. |
| `surfacePictures` | `maxSurfacePictures` | 256 | Different pictures on the surfaces of a document (67.11). |
| `surfacePictureBytes` | `maxSurfacePictureBytes` | 16 777 216 (16 MiB) | The file of one such picture. |
| `surfacePicturesBytes` | `maxSurfacePicturesBytes` | 134 217 728 (128 MiB) | All different ones together. |
| `surfacePictureSide` | `maxSurfacePictureSide` | 4096 | Width and height of one such picture, each, from the header of the file. |
| `surfacePixels` | `maxSurfacePixels` | 134 217 728 (2^27) | Pixels of all different ones together; bounds the memory they take unpacked. |
| `meshBytes` | `maxMeshBytes` | 268,435,456 (256 MiB) | One mesh or shape file in the container (when packing and when reading; `maxShapeBytes` has the same value and applies to `shape.load` and `cad.read`). |
| `unpackedBytes` | `maxUnpackedBytes` | 536,870,912 (512 MiB) | Sum of the declared sizes of all entries. |
| `compressionRatio` | `maxCompressionRatio` | 1000 | Ratio of unpacked to packed size per deflate entry; more counts as a decompression bomb. Stored entries must declare equal sizes. |
| `jsonDepth` | `maxJsonDepth` | 64 | Nesting of arrays and objects in manifest and history. |
| `modelExtent` | `maxModelExtentMm` | 500,000 (500 m) | Absolute value of every length and coordinate of the model in mm: sketch points, circle radii, length dimensions, extrusion distances, length parameters, drag targets. `actual` is the value found, in mm. |
| `sketchConstraints` | `maxSketchConstraints` | 10,000 | Constraints and dimensions (reference dimensions included) per sketch. |
| `sketchGeometry` | `maxSketchGeometry` | 10,000 | Points and curves (lines, circles, arcs, ellipses, splines, conics) together per sketch, plus per text the segments of its outlines. |
| `projectedGeometry` | `maxProjectedGeometry` | 10,000 | Projected points, lines, circles and arcs of a sketch on a body face, counted apart from the own elements (5.6). |
| `patternInstances` | `maxPatternInstances` | 500 | Places of one pattern (19.6). |
| `patternValues` | `maxPatternCopiedValues` | 25,000 | Copied values of all patterns of a sketch together (19.6). `LimitDetail` then also carries `pattern`, `perPlace` and `maxPlaces`. |
| `solverGroup` | `maxSolverGroupSize` | 1500 | Size of the largest connected group the solver would get: the values after merging equalities plus a quarter of all unknowns (45.5). |

The limits from `modelExtent` on apply to the model, not to the file (`modelExtent`, `sketchConstraints` and `sketchGeometry` are the decision of 2026-11-29). They are checked in `model.sync` and `sketch.solve` **before** the solver or the kernel runs. When a file is opened, exceeding one gives `HC-FILE-006` naming the limit. A value inside the limit whose consequence breaks it (for example a chain of dimensions that adds up, or a face extruded beyond the limit) does not give `limit_exceeded` but the problem `extent_exceeded` (4.3): the sketch counts as not solved, the extrusion builds nothing.

**Mesh density.** Bodies keep the absolute chord deviation of the display accuracy, so the mesh time grows with their size (cylinder of 500 m radius and height, measured on 2026-11-29: normal 3.1 s, fine 8.1 s, very fine 33.9 s). Sketch regions use `max(0.05 mm, region size / 100,000)` as the deviation (`kProfileRelativeDeflection`, `engine/src/model/profile_face.cpp`): up to 5 m nothing changes, a 500 m circle takes 13 ms instead of 1,438 ms.

Size and ratio limits are checked from the central directory's declarations **before** unpacking; while unpacking, the buffer enforces the declared size.

## 3.9 Refused structures and error codes

The engine answers with the protocol error (`code`, `message`, optional `detail`, `limit`, `fileFormat`). The message names the entry; names from the file appear with `\xNN` for control characters, non-ASCII bytes, quotes and backslashes, so a hostile name cannot garble the message.

| Code | When |
|---|---|
| `not_a_project_file` (`HC-FILE-003`) | The file is not a ZIP (no end record and no ZIP start), there is no `manifest.json`, the manifest is not an object, or `format` is missing or is not `documentFormatId`. |
| `damaged_project_file` (`HC-FILE-004`) | Truncated or damaged container (end record missing although it starts like a ZIP, directory or local header inconsistent, data cut off, invalid deflate data, wrong length, wrong CRC-32), required manifest fields missing, `historyDigest` does not match, `history.json` missing or not a valid JSON object, `format` or `documentId` differ between manifest and history, the named thumbnail is missing or not a PNG. |
| `refused_structure` (`HC-FILE-006`) | A structure the engine does not read and never will (list below). |
| `newer_format` (`HC-FILE-005`) | `formatVersion` greater than `documentFormat`; `fileFormat` carries the version of the file (at most 2^53 − 1). No read-only mode. |
| `limit_exceeded` (`HC-FILE-006`) | One of the limits in 3.8, also a model limit (`modelExtent`, `sketchConstraints`, `sketchGeometry`) found in a file; the message names the limit. Damage without a limit stays `HC-FILE-004`. |

`refused_structure` covers:

- **ZIP64:** locator before the end record, marker `0xFFFF` or `0xFFFFFFFF` in end record, directory or local header, extra field `0x0001`.
- **Encryption:** the encryption flags (also strong encryption and masked directory), the AES extra field (`0x9901`).
- **Several volumes** and patch data.
- **Compression methods** other than 0 (stored) and 8 (deflate).
- **Not a plain file:** an entry with a Unix type that is neither file nor folder (for example a symbolic link); a folder entry that holds data.
- **Duplicate names**, ignoring (ASCII) letter case; **overlapping** entries.
- **Unsafe names:** empty; not valid UTF-8 (per RFC 3629: no overlong forms, no surrogates, nothing above U+10FFFF); control characters (below U+0020, U+007F, U+0080 to U+009F); backslash; colon (drive letter, alternate data stream); a leading `/` (absolute path); an empty path segment; a segment `.` or `..`.

Writing adds `bad_message` (thumbnail is not a PNG, wrong checksum of a mesh file), `bad_document` (also: a mesh file that a step names was not sent), `unsupported_document` and `limit_exceeded` (3.6). The codes `HC-FILE-004`, `-006`, `-015` and `-016` are not assigned by the engine but by the page in `app/src/files/problem.ts`: `damaged_project_file` and a failed check of the unpacked document (`validate.ts`) give `HC-FILE-004` (the check names at most `MAX_DOCUMENT_PROBLEMS` = 200 violations and stops there; the message shows the first 8 of them, `problemFromDocumentCheck`); `refused_structure` and `limit_exceeded` give `HC-FILE-006` (for a limit with the name of the limit); every other engine error when reading and an engine that does not answer give `HC-FILE-016`; an error when packing gives `HC-FILE-015`. The error codes of the file service (`HC-FILE-001`, `-002`, `-010` to `-014`) are in 3.10, all codes in 3.16.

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
4. Rename over the target. On `EBUSY` or `EPERM` (an antivirus scanner or preview handler holds the target for a moment) it retries up to 5 times after 100 ms each (`RENAME_RETRIES`, `RENAME_RETRY_DELAY_MS`), so at most 6 attempts. When it stays at `EPERM`, `heldByOther` tells apart the two reasons Windows gives the same code for: if the target can be opened for writing, or the system answers that with `EBUSY`, another program has the file open; otherwise the permission is missing.
5. On any error the temporary file is removed, but only if the service created it. The target is then either the old file or the complete new one.

**What comes before writing.** `FileService.save` only receives bytes that the page has already packed and read back (3.6). If the document is too large for a project file, packing already fails: neither a temporary file nor the target is touched, and the previous file stays (`HC-FILE-015`, 3.16).

**Notice for a long save.** Saving is timed from the packing (`savingStarted` in `flow.ts`; it ends as soon as the save dialog appears or the writing is done). If it takes longer than `SAVING_NOTICE_DELAY_MS` = 1000, `EngineBusyNotice` (`app/src/screens/main/EngineBusyNotice.tsx`) shows the notice "Saving <name> … <n> s" (`savingNoticeText` in `app/src/files/saving-text.ts`, key `files.saving.title`), without a Cancel button. If saving waits for a calculation of the engine that is still running, the notice of the calculation gets the extra line "The file is saved after that." (`files.saving.waits`). While a save is running, the area catalogue (`ProfileCatalogue.setPaused`, `useProfileCatalogue`) asks for no further sketch and its closed areas; a question that is already on its way still counts. Otherwise the engine would be busy with the questions and the save would have to wait. The catalogue always asks for the finished sketches one after the other, at most one question is open (`ProfileCatalogue.askNext`; the sketch changed last first).

"Save as" opens the native dialog and returns a **new** token; the old one stays valid until the page releases it. The file service appends `.hcube` when the extension is missing.

Mapping of write errors (`classifyWriteError`); the system code and the untranslated system text travel in `FileError`:

| Code | System codes | Meaning |
|---|---|---|
| `HC-FILE-010` | `ENOSPC`, `EDQUOT`, `EFBIG` | No space on the target drive. |
| `HC-FILE-011` | `EACCES`, `EPERM`, `EROFS` | No permission to write (also read-only file, folder or drive). |
| `HC-FILE-012` | `ENAMETOOLONG`, `EINVAL`, `ENOENT`, `ENOTDIR`, `EISDIR` | Name or path invalid or too long, folder gone. |
| `HC-FILE-013` | `EBUSY`; `EPERM` on replacing when another program has the file open (`heldByOther`) | File in use by another program, also after the retries. |
| `HC-FILE-014` | everything else | Other system reason; `systemCode` and `systemText` name it. |

When reading: `HC-FILE-001` (cannot be read, with system code) and `HC-FILE-002` (larger than `maxProjectFileBytes`, with `size` and `maxSize`; checked after `stat` and once more after reading; `FsPort.readFile(path, maxBytes)` reads at most limit + 1 bytes, so a file that is too large never ends up in memory completely. The same holds for recovery containers).

Known limits: a temporary file left by a hard crash is cleaned up by nobody. Whether the folder entry would also have to be flushed to the drive is not checked; the code flushes only the file.

## 3.11 Lock file

On opening and on the first save, the service creates a lock file next to the project file. It prevents nothing, it warns.

- **Name:** `~$<project file>.lock` in the same folder, for example `~$Part.hcube.lock`. On Windows the service sets the "hidden" attribute (`attrib +h`); if that fails, it is no error.
- **Content (format 2, since 2026-12):** a one-line JSON object with `v` (2), `app` (program name), `pid` (process id, integer), `since` (ISO 8601, UTC, start of the lock) and `owner` (owner mark, 43 characters of base64url). No user name and no computer name: project folders often lie on shares, in cloud folders or on USB sticks, and everyone who could see the folder could have read who works on what on which computer. At most 4096 bytes, strings at most 256 characters, valid UTF-8; otherwise the lock file counts as unreadable. An unknown later `v` counts as a lock of unknown origin.
- **Owner mark** (`desktop/src/files/lock-owner.ts`): HMAC-SHA256 over the user name, the computer name (lower case), the process id and `since`, keyed with a random 256-bit secret from the file `lock-key` in the user data folder (created exclusively with the first lock, readable for its owner only on Linux). Only the holder of the key can compute the mark: the program recognises its own locks, nobody else can guess a name and check it, and two locks of the same person cannot be linked (the time is part of every mark). When the key file is missing or unreadable, a key for this run only is used (a line in the log); a lock left behind by a crash is then no longer recognised as its own after the restart, and the dialog asks.
- **Format 1** (before 2026-12): `user`, `host`, `pid`, `since`, `app` in plain text. It is still read: such a lock warns as before and shows the names it carries; an own stale one is taken over silently. Only format 2 is written.
- **Creating:** exclusively (`O_EXCL`). That is the guarantee against two simultaneous openers.
- **A link in its place:** before creating, reading or removing it, the service asks with `lstat` (`FsPort.isLink`) whether a link of the file system stands there. Then it creates no lock and reads none (`lock: "unavailable"`): through a link, a file elsewhere would come into being or disappear.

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

- **Own stale lock** (`isOwnStale`): same program (`app`), an own lock (format 2: the mark computed again with the own key, user and computer matches; format 1: same computer name, letter case ignored, and same user), a process id other than the running one, and that process no longer runs (`process.kill(pid, 0)`; `EPERM` counts as "running"). It is taken over silently: delete the file, create it anew (deleting is needed because the hidden attribute prevents an overwrite on Windows). A lock of another computer can never be stale, because its process cannot be checked here. A reused process id makes a stale lock look alive; then the dialog asks once too often.
- **Foreign lock:** without `force`, `open` or `save` answers `locked` (holder `LockHolder`: `who` is `self` = an own lock of another, still running HalfCube of this user on this computer, `other` = someone else or another computer, `named` = format 1 with `user` and `host`, `unknown` = unreadable; plus `since`). For `self` and `other` the dialog shows no computer. The page shows "Trotzdem öffnen" / "Abbrechen" (open anyway / cancel). "Open anyway" calls `open({ token, force: true })`, "Cancel" calls `release(token)`. Until then the entry stays unbound in the token table.
- **Cannot be created** (read-only share, no permission, deleting the old lock fails): `lock: "unavailable"`. Opening and saving go on; other people are then not warned. The result carries the state (`LockState`) so the page can say so.
- **Several tokens for the same file in the same program** share one lock (a counter); it is released with the last token.
- **Releasing:** `release`, closing the window (`releaseOwner`) and the program's end (`releaseAllSync`, on `will-quit`, synchronous). The file is removed only if its content is still ours (`pid`, `since` and mark equal); if someone took it over with "open anyway", it stays.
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

There are two separate numbers. The **protocol version** changes with every change of the messages. The **document format version** (`documentFormat`, `11` today) changes only when the stored format changes incompatibly. It appears in the manifest (`formatVersion`), in `history.json` (`format`) and in `helloResult.documentFormat`.

| Version | Content |
|---|---|
| 1 | Up to the first Nightly: sketches on origin planes only; regions left out curves that cross. |
| 2 | Sketches also on planar body faces (`BodyFacePlaneRef`, chapter 5); regions are split where curves cross (5.9). |
| 3 | Everything stored after version 2 (since 2026-12-11): formulas (`Quantity.expression`, type `Scalar`), the comment and favourite of a parameter, suppressed steps (`suppressed`), the rollback marker (`rollbackBefore`) and the groups of steps (`stepGroups`); the curve, constraint, dimension and sketch step kinds of blocks 1 to 3 including centre lines and projections; the extended extrusion; the step kinds of blocks 4 to 6 (create and modify bodies, construction, coordinate system) with their references; the analysis kinds and `meshImport` with the mesh files in the container; materials and appearances (`materials`, `appearances`, `Body.material`, `Body.appearance`, `Body.faceAppearances`) and `DocumentSettings.massUnit`. The complete list is in the description of the constant in `protocol/engine-protocol.json`. |
| 4 | The tree of components (`Component.parent`, `Component.color`, `Component.hidden`) and the place of a body among the bodies of its step (`Body.place`), chapter 52 (since 2026-12-15). |
| 5 | Occurrences: one component at several places (`HalfCubeDocument.occurrences`), 52.5 (since 2026-12-19). Only documents with this field have version 5. |
| 6 | Joints between parts (`HalfCubeDocument.joints`), 52.10. Only documents with this field have version 6. |
| 7 | Offsets of the exploded view set by hand (`Occurrence.explode`, `Body.explode`), 52.13. Only documents with one of these fields have version 7. |
| 8 | Animations (`HalfCubeDocument.animations`), 52.14. Only documents with this field have version 8. |
| 9 | Parts from files (`HalfCubeDocument.links`), 52.17. Only documents with this field have version 9. |
| 10 | The setup of the rendered pictures (`HalfCubeDocument.render`) and the pictures themselves (`pictures` in the manifest), chapter 67. Only documents with this field and files with pictures have version 10. |
| 11 | Pictures on surfaces, clear coat and glow of an appearance (`Appearance.texture`, `clearcoat`, `glow`), 67.11; lamps and light groups (`HalfCubeDocument.lamps`, `lightGroups`), 67.14; the surround photo (`RenderSetup.surroundings`), 67.4. Only documents with one of these fields have version 11. |

- **The smallest version that is enough is written:** `11` exactly when an appearance has `texture`, `clearcoat` or `glow` or the document has `lamps`, `lightGroups` or `render.surroundings` (`documentFormatSurfaces`), otherwise `10` when the document has `render` (`documentFormatRender`; with rendered pictures the manifest says at least `10` while `history.json` keeps the version the document needs by itself), otherwise `9` when the document has `links` (`documentFormatLinks`), otherwise `8` when it has `animations` (`documentFormatAnimations`), otherwise `7` when an occurrence or body has `explode` (`documentFormatExplode`), otherwise `6` when it has `joints` (`documentFormatJoints`), otherwise `5` when it has `occurrences` (`documentFormatOccurrences`), otherwise `4` (`documentFormatPlain`), the same in the manifest and in `history.json`. An older program thus still opens every file without occurrences. The rule is there twice: `sufficientFormat` in `app/src/document/create.ts` (for `pack.ts` and `plain-pack.ts`) and in `project_file.cpp`; `packProject` refuses any other number with `bad_document`. A file that names `4` or less and has occurrences, `5` or less and has joints, `6` or less and has `explode`, `7` or less and has animations, `8` or less and has links, or `10` or less and has such an appearance, is damaged.
- The reader reads every version from 1 to `documentFormat`; zero or a negative number counts as damaged. Versions 1 to 3 need no converter: every document of theirs is also one of version 4, because everything later is an optional field or a new kind. When it opens one and before it packs one, the app only sets `format` to the smallest version that is enough and drops an empty list `occurrences`, `joints`, `animations` or `links` (`withCurrentFormat` in `app/src/document/create.ts`, used in `file-engine.ts`, `pack.ts` and `plain-pack.ts`); a document thus never becomes unsaveable. `model.sync` takes every version up to `documentFormat`.
- **Why version 2.** A program that reads only version 1 refuses a file of version 2 with `newer_format` ("comes from a newer version", `HC-FILE-005`), because it compares the manifest's `formatVersion` with its `documentFormat`. Had the version stayed 1, it would read the file and report a face sketch as damaged (`HC-FILE-004`): its document schema does not know `BodyFacePlaneRef`. Nor does it know the region keys of split curves.
- **Why version 3.** The engine does not read unknown fields and kinds: a program that reads only version 1 or 2 would report a formula, a suppressed step, a new curve, step or analysis kind or a material as damaged. With version 3 it refuses the file beforehand with `newer_format` (the `formatVersion` check comes right after the file is recognised, before the checksum and the content, 3.7), and `model.sync` refuses a document of a higher version with `unsupported_document` before any field is read. The first Nightly reads only version 1 and therefore already refused files of version 2 as too new; version 3 separates the kinds stored after version 2 from those of version 2. The protocol version stayed 9 with this step: no message changed its shape, only the value of the constant and with it `helloResult.documentFormat`.
- **Why version 4.** A program that reads only version 3 knows neither the fields of the tree nor `Body.place` and would report the file as damaged. Reading it without these fields would be worse: without `place` a body would get the shape of another one (52.2). The protocol version stayed 10, because only optional fields of the document were added.
- **Why version 5.** A program that does not know occurrences would report the field as damage; if it left the field out, all parts would lie in each other at the origin. The protocol version stayed 10 here too: the app sends the engine no occurrences (52.3), and no message changed its shape.
- **Why version 6.** A program up to version 5 does not know `joints` and would report the field as damage; if it left the field out, led parts would lie at their last place with no joint holding them. The engine gets no joints either (`withoutComponents`), so the protocol version stays.
- **Why version 7.** A program up to version 6 does not know `explode` and would report the file as damaged. As soon as the last offset is gone, the smaller version is written again.
- **Why version 8.** A program up to version 7 does not know `animations` and would report the file as damaged. With the last animation version 8 goes too; a file without animations stays byte for byte what it was. The app sends the engine no animations to compute with (`withoutComponents`); when `model.sync` gets some all the same, the engine checks them like the app. The protocol version stays.
- **Why version 9.** A program up to version 8 does not know `links` and would report the file as damaged; if it left the field out, a part from a file could be changed, and the next state of the file would throw the change away. With the last link version 9 goes too; a file without links stays byte for byte what it was. The engine gets no links to compute with (`withoutComponents`). The protocol version stays.
- **Why version 10.** A program up to version 9 does not know `render` and would report the file as damaged; it would open a file with pictures and throw them away at the next save. When the setup is back at the defaults and no picture is left, the smaller version is written again. The engine does not get the field to compute with. The protocol version stays.
- **Why version 11.** A program up to version 10 does not know the three fields of an appearance and would report the file as damaged; if it left them out, the pictures would be lost at the next save. With the last such appearance version 11 goes away again.
- **The app opens files with occurrences like any other.** `createFileEngine(…).unpack` only refuses what is newer than the format the engine names in its handshake (`supportedFormat()` = `hello.documentFormat`). An engine from another build that cannot read the app's format is already refused by `protocolRefusal` (`engine/client.ts`) at the handshake, with the advice to reinstall. The import of repeated parts as occurrences depends on no switch (52.6).
- **Evidence:** the kept files `tests/fixtures/files/format-1-box.hcube`, `format-2-face-sketch.hcube` and `format-3-pattern.hcube` (packed by engines of versions 2 and 3), `format-12-newer.hcube` (a version that does not exist yet), `format-5-newer.hcube` to `format-10-newer.hcube` (name 5 to 10 and have a field that version does not know: damaged), read by `engine/tests/unit/project_file_test.cpp` and `tests/unit/engine/format-files-engine.test.ts`. `tests/fixtures/files/make-files.ts` writes them.
- **Newer file:** if the manifest names a higher version, the file is refused with `newer_format` (`HC-FILE-005`). There is no read-only mode and no manifest field "smallest reading version". The engine's message names the file's version, the readable version, the writing program version (when known) and the hint to update the program. The check runs after the file is recognised and before the digest (3.7).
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
- **No way to the original file without a click:** the list is made at the start. `describe` therefore asks for its time through `files.glance`, which only goes to drives of this computer and through no link (52.18). A file on a network drive counts as present, with the time of the backup; restoring shows whether it still exists. Of a file opened this way the page only learns the name (`displayPath`), also with a foreign lock and when saving later.
- **End of a window:** `releaseOwner` deletes the entries of a closed window whose documents are decided (no `hold`). `shutdownSync` does so synchronously at a clean end of the program and removes the own marker; held entries stay, and because the marker goes they are offered at the next start.
- **Packing the backup** (`backup-pack.ts`, `plain-pack.ts`): a document whose history and mesh files together are at most `MAX_PLAIN_BYTES` (8 MiB) is packed by the page itself (`packPlain`), so the backup is also made while the engine is calculating or restarting. The container then has the manifest, `history.json` and the mesh and shape files, all uncompressed ("stored"), without a thumbnail, with the same digest and the fixed time stamp of the engine's writer; the engine reads it like any other. A larger document is packed by the engine (`packDocument`). If the page lacks a mesh file, `createBackupPacker` looks for it first in the last backup and in the project file; until that is settled no backup is written (`MeshFilesPending`), so it does not replace the one backup that still has the file. Only a file that is nowhere is replaced by a placeholder (`mesh-placeholder.ts`). For the picture of a surface that is a PNG of one pixel with the checksum of the original in a comment; reading it takes the picture out, the surface keeps its plain values, and `UnpackedDocument.lostSurfaces` names it for the notice `files.notice.lostPicturesTitle` after the recovery. A file the user saves is always packed and checked by the engine.
- **Halves of characters in old backups** (`repair-halves.ts`): backups of older versions can hold half of an emoji in a name, for which the engine refuses the whole file. Only after that refusal (`damaged_project_file`), `unpack` reads the container a second time by itself: only one of `packPlain`, and only with the right checksums. Each half becomes U+FFFD, then the engine checks it again. `UnpackedDocument.repaired` brings up the notice `files.notice.repairedTitle`. Any other damage stays refused.
- **Errors:** writing and deleting own entries give `HC-FILE-020`; listing, restoring and deleting a foreign entry give `HC-FILE-021`.
- **A document that is too large:** If the history is larger than `maxHistoryBytes`, `packDocument` throws `HistoryTooLong`. `AutosaveHost.guardedWrite` turns it into `HC-FILE-020` with `size` and `maxSize`, without the "again soon" that applies to a missing engine (`NOT_YET_CODE`). The notice is then called "The document is too large to save" and names both sizes (`files.notice.autosaveTooLongTitle`, `autosaveTooLongText`); it says that the last changes can neither be backed up nor saved. Saving reports the same case as `HC-FILE-015` (3.16). Neither writes anything.

## 3.16 All HC-FILE error codes

The page shows every error as a problem dialog or a quiet notice with the code, the file name and a copyable text. The mapping is in `app/src/files/problem.ts`, the texts under `files.problem.eNNN` in `translations/{de,en}/files.json`.

| Code | Meaning | Source |
|---|---|---|
| `HC-FILE-001` | File cannot be read (with system code). | File service |
| `HC-FILE-002` | File larger than `maxProjectFileBytes`. | File service |
| `HC-FILE-003` | Not a project file (`not_a_project_file`). | Engine |
| `HC-FILE-004` | Damaged (`damaged_project_file`), or the check of the document after unpacking failed. | Engine, page |
| `HC-FILE-005` | Newer format version (`newer_format`). | Engine |
| `HC-FILE-006` | Refused structure or exceeded limit (file or model limit, 3.8). | Engine |
| `HC-FILE-007` | The calculation of this state does not finish: the same work ended the engine twice in this program run, so it is not calculated again (guard, 6.6). | Page |
| `HC-FILE-008` | The chosen mesh file is neither STL nor OBJ by its extension. | Page |
| `HC-FILE-009` | By its content, the file to import is none of the import formats and no project. | Page |
| `HC-FILE-010` to `-014` | Saving failed (no space, no permission, invalid name, file in use, other system reason). | File service |
| `HC-FILE-015` | Saving failed before anything was written; the target file is unchanged. Reasons: the engine could not pack (not reachable, refused, a limit exceeded, the read-back does not match, 3.6); a mesh file is missing (`MeshFileMissing`); or the history is larger than `maxHistoryBytes` (`HistoryTooLong`, `limit.what` = `historyBytes`; heading "the document is too large", text `files.problem.e015.textHistory` with both sizes). Another limit of the engine (`limit_exceeded`) carries its `limit` into the text (`textLimit`). | Page |
| `HC-FILE-016` | The engine did not read the file (error or no answer). | Page |
| `HC-FILE-017` | The engine could not read the file to import (`cad_unreadable`, `mesh_unreadable` with `reason`, `limit_exceeded` with a limit, engine not reachable). Nothing was imported. | Engine, page |
| `HC-FILE-018` | The import window refuses the file because the project file would become too large with all mesh files (`ImportDialog.tsx`). Nothing was imported. | Page |
| `HC-FILE-019` | A project was not inserted (50.11): a limit of the document (depth, materials, appearances, size of the file), or the check, the formulas or the engine do not accept the result. The document is unchanged. | Page, engine |
| `HC-FILE-020` | Automatic backup failed. If the document is too large for a project file, the error carries `size` and `maxSize`, and the notice is called "The document is too large to save" (3.15). | Recovery service, page |
| `HC-FILE-021` | Recovery failed. | Recovery service, page |
| `HC-FILE-022` | A part from a file was not connected, did not get the new state or was not detached (52.17): the file is not suited for it (this project itself, a circle, a name that is not allowed, too many parts from files), the rollback marker stands before the part, a step of the new state fails, a limit of the document is reached or the engine gave no answer. The document is unchanged. | Page, engine |
| `HC-FILE-030` | Lock file not created (notice only). | File service, page |
| `HC-FILE-040` | File command not run (notice only; constant `FILE_COMMAND_CODE` in `app/src/files/host.ts`, not in `FileErrorCode`). | Page |

## 3.17 File commands in the command registry

New, Open, Save and Save as are named commands of the command registry (`document.new`, `document.open`, `document.save`, `document.saveAs` in `app/src/commands/builtin-document.ts`). Menu, shortcuts, tests and later the AI interface run the same commands. They call the `FileService` of the `CommandWorkspace` (`workspace.files`); as long as the Windows program does not provide it, they are unavailable (`needs_file_service`).

Rules of the registry (`app/src/commands/registry.ts`):

- `run()` never throws. Every failure is an answer `{ ok: false, error: { code, message, details } }` with a stable code; the UI translates by code.
- The parameters are checked against the schema before anything runs.
- Commands run one after another. Availability is checked when the command's turn comes.
- One command is one undo step: everything it commits goes into one group of the document store. Groups do not nest. So a command answers `busy` and changes nothing while the group of a gesture is open (`duringGesture`, default `busy`), or while a dialog holds the model preview (`duringDialog`, today the extrude dialog).
- Commands run one after the other. With `inOtherDocument: "refuse"` a command answers `unavailable` (`details.reason`: `other_document`) when another document has been opened meanwhile, for example because a command before it was loading for long. This holds for `body.setSurface`, `body.setAppearance` and `appearance.delete`; `body.setSurface` checks it once more after loading its pictures.
- The file commands run despite an open dialog (`duringDialog: "run"`): their flow ends it before another document replaces the open one (`FileHost.prepareReplace`). `document.save` and `document.saveAs` also run during an open gesture (`duringGesture: "run"`, for example Ctrl+S with an open dimension field): the committed state is saved and the gesture goes on. `document.new` and `document.open` answer `busy` there.
- `runFileCommand` (`app/src/files/host.ts`) retries a `busy` briefly and then shows the notice `HC-FILE-040` with the registry's text.
- The registry keeps no record of the commands that ran. A journal that turns direct manipulation into editable script code is deliberately not part of the design.

**Ownership of the open document** (`CommandWorkspace`, `app/src/commands/workspace.ts`): The workspace is the single owner of the open sketch. The UI opens and finishes sketches through the sketch commands and reads the open editor from there. A sketch opened by a command, a shortcut or a test is the one the UI shows; there is never a second editor on the same document. Undo inside an open sketch reaches back only as far as the steps made in the sketch. The workspace also keeps track of which dialog holds the model preview (`claimDialog`).

## 3.18 Contents of history.json (document format 11)

`history.json` is the document as one JSON object. 3.2 to 3.17 describe the container around this text; this section describes the text itself. It names only what is in the code and in the schema.

### Sources

| Source | Role |
|---|---|
| `protocol/engine-protocol.json` and `protocol/parts/` | The types of the stored document, their fields and their limits are written here (6.1). Change them only here. |
| `protocol/document.schema.json` | Generated from them (`node protocol/generate.mjs`, checked by `npm run check:protocol`): JSON Schema 2020-12 of the stored document, `$id` `urn:halfcube:document:4`. All object types have `additionalProperties: false`. |
| `app/src/document/generated/document-schema.ts` | The same schema as a value for `validate.ts`. |
| `app/src/document/validate.ts` | `documentProblems`: first the schema (a field the schema does not know is a violation: "is not a field of this object"), then the limits of the model (`modelLimitProblems`), the length of the parameter comments and, only if nothing was found up to then, the rules a schema cannot express: views, selection sets, origin and start view, transparency, ids, components, materials, steps, bundles, the rollback marker, groups, analyses and last the formulas. At most `MAX_DOCUMENT_PROBLEMS` (200) violations. |
| `engine/src/model/document.cpp` | The engine's check at `model.sync`; every violation is `bad_document` with the path. |
| `app/src/document/types.ts` | The TypeScript types (by hand, built on the schema). |

The engine does not read every field: what it does not read is said in the description of the field in the schema ("The engine does not read it"). Only the app checks those fields.

### The top-level fields

`serializeDocument` writes the keys in the order of the type description (`canonicalDocument`) without indentation (3.5).

| Field | Required | Content |
|---|---|---|
| `format` | yes | Document format, an integer from 1 (3.14). Equal to `formatVersion` in the manifest. |
| `documentId` | yes | A non-empty string. Equal to `documentId` in the manifest. |
| `settings` | yes | `DocumentSettings`: `lengthUnit` (`mm`, `cm`, `m`, `in`, `ft`; required), `lengthDecimals` and `angleDecimals` (0 to 6, 3 when absent), `massUnit` (`g`, `kg`, `lb`, `g` when absent). Display and input only; everything is stored in mm and degrees. The engine does not read them. |
| `nextId` | yes | The next free id number, an integer from 1. Never goes down, also not after undo: the file, the backup and the copy for a reload of the page write `store.snapshotToWrite()`, so the counter of the store and not the one of the state that was brought back. `markSaved` still gets the snapshot itself. |
| `nextParameter` | no | Counter of the dimension names `d0`, `d1` … (`Dimension.number`), from 0. When it is absent a reader numbers the dimensions in the order they were made (`numberDimensions`). |
| `parameters` | yes | The list of parameters (see "Formulas"). |
| `components` | yes | The tree of components with their bodies (see "Components"). |
| `occurrences` | no | Occurrences: components that lie at several places (52.5). With this field the document has format 5. |
| `joints` | no | Joints between parts of one space (52.10). With this field the document has format 6. |
| `links` | no | Parts from files: which component is the part of which project file (52.17). With this field the document has format 9. |
| `timeline` | yes | The steps in order, each a variant of the union `Feature` with `type`. |
| `rollbackBefore` | no | Id of a step: the rollback marker stands before it, from it on nothing is built. An id that is no step is `bad_document`. |
| `stepGroups` | no | Groups of steps of the timeline (`TimelineGroup`). Only the app checks them. |
| `views`, `analyses`, `selectionSets`, `originHidden`, `startView` | no | Saved views, analysis entries, selection sets (at most 100), hidden parts of the origin, the start view. The engine does not read them. |
| `materials`, `appearances` | no | Physical materials and appearances, each at most `maxMaterialEntries`. The bodies name them by id. The engine checks them (ids, density, colour, ranges) and computes nothing from them. |

Ids are a kind letter plus a number from `nextId`, unique in the whole document and never reused: `p` point, `l` line, `c` circle, `r` arc, `e` ellipse, `u` ellipse arc, `n` spline, `o` conic, `t` text, `m` pattern, `k` constraint, `d` dimension, `f` timeline step, `b` body, `s` sketch step, `v` saved view, `a` analysis, `x` material, `y` appearance, `g` group, `w` selection set, `h` component, `i` occurrence, `j` joint, `q` parameter (`store.newId("q")` in `parameters.ts`); the top component is always called `root`. The ids of an inserted project carry a mark between the letter and the number (`f3` becomes `fbz3`, 50.11); code that needs the number takes `idNumber` from `document/id-number.ts`, never `Number(id.slice(1))` (a test checks that). In a sketch the ids of its elements must not contain any of the characters `. [ ] ~ * # + , |` and must not start with `@`; the engine builds the names of region pieces, crossings and text outlines from them. Ids with `@` are fixed references of a sketch (`@origin`, `@axisU`, `@axisV`, and in a sketch on a body face its projected geometry) and never elements of its lists.

### Formulas

A quantity is an object with `value` (what counts) and, when it comes from a formula, `expression` (the text `value` was calculated from). There are three forms:

| Type | Fields | Used for |
|---|---|---|
| `Quantity` | `value`, `unit` (`mm` or `deg`), `expression` (optional) | Lengths and angles: dimensions, fields of the steps, distances and directions of a pattern. Lengths at most `maxModelExtentMm` (3.8). |
| `Scalar` | `value`, `expression` (optional) | Numbers without a unit: the counts of a `pattern` step, factors. |
| `Parameter` | `id`, `name`, `value` (`ParameterValue`: `value`, `unit` `mm`, `deg` or `number`), `expression`, `comment`, `favorite` | Named values of the document. The text the user typed is in `Parameter.expression`; `ParameterValue.expression` is not written and only read because the value was a `Quantity` before format 4. `comment` has at most `maxParameterCommentChars` characters. `favorite` is only stored as `true`. The unit `number` is a plain number; the app never sends such parameters to the engine (`withoutSingleCounts`, `model/engine-input.ts`). |

Rules that hold for every formula:

- **`value` counts, `expression` is only the text.** The engine never reads `expression`. The app removes it before `model.sync` and `sketch.solve` (`withoutFormulas`, `withoutCountFormulas`, `withoutSingleCounts`, 13.3). `document.pack` and `document.unpack` carry the formulas: they are in the file.
- **On opening, the formula wins.** `recalculateOpened` (`expression-bindings.ts`) calculates every formula again and replaces a stored `value` that differs; the status line names the number of changed values (13.2). A formula that cannot be calculated, a circular reference, a doubled name or a formula on a reference dimension (`driving: false`) does not pass the file check (`expressionProblems`, `HC-FILE-004`).
- **Where a formula may stand** (`collectSlots`): at every parameter, at every driving dimension (`Dimension.value.expression`), at every object of a step that has a numeric `value` and a text `expression` up to six levels below the step (`walkFields`) and at the quantities of a sketch pattern: `spacing1`, `spacing2`, `direction1`, `direction2`, `angle`. The counts have fields of their own (see "Counts as formulas").
- **One spelling.** The text is stored with the signs and words of conditions in one fixed form (`canonicalExpression`): `<=`, `>=`, `<>`, `=` and lower-case words. A number without a unit that met a length gets the unit of the document behind it ("d0 + 5" becomes "d0 + 5 mm", `pinBareLengths`), so the formula means the same after a change of the unit. The formula language is the same in every interface language, so a file reads the same everywhere; arguments are separated by `;`.
- **Limits:** at most `MAX_EXPRESSION_LENGTH` (1000) characters, `MAX_EXPRESSION_DEPTH` (32) nesting levels, 32 arguments per call, names at most 64 characters.

**Conditions and comparisons.** There is no field and no type of its own for them: they are text in the same `expression` fields. The grammar is in the head of `app/src/document/expressions.ts`:

```
value   := and ("or" and)*
and     := not ("and" not)*
not     := "not" not | compare
compare := sum [("=" | "<>" | "<" | "<=" | ">" | ">=") sum]      (also == != ≤ ≥ ≠; no chains)
primary := … | "if" "(" value ";" value ";" value ")" | …
```

- `if(condition; then; else)` may be nested. The condition is one comparison or several joined by `and`, `or` and `not`. `and`, `or` and `not` stand between the comparisons and are no functions.
- A comparison gives a **truth value**. It is no number, is never stored, cannot be calculated with and is no result (`truthNotNumber`, `truthResult`, `conditionNeeded`).
- Both branches of an `if` and both sides of a comparison have the same kind of quantity; a number without a unit adapts as in a sum (`branchKinds`, `dimensionMismatch`).
- "Equal" holds within `COMPARE_ABSOLUTE` (1e-9) and `COMPARE_RELATIVE` (1e-11): 20 cm = 200 mm and 0.1 + 0.2 = 0.3 hold; `<` and `>` exclude what is equal.
- The branch that is not chosen must still make sense: its text must be readable, its names must exist and its kind of quantity must fit. Only calculation errors (division by zero, square root of a negative number, overflow) do not count there, so `if(n = 0; 0; 10 / n)` works. The same holds for the right side of `and` and `or`. The names of **both** branches count as used (dependency graph, cycle check, renaming), so which values depend on which never changes with a value.
- `if`, `and`, `or` and `not` are reserved for new names, but a document may already have a parameter with such a name: the words are read by their place (`if` only before `(`, `and` and `or` only where an operator belongs, `not` only when an operand follows). All these texts were syntax errors before, so every older formula keeps its meaning and nothing is converted. A German word in their place ("wenn", "und") is answered by the app with the right one (`foreignWord`).

**Counts as formulas.** A count is more than a number: copies or sides have to be made or taken away. These fields therefore store the count **and** the text apart:

| Field | Where | The count is stored in | Range |
|---|---|---|---|
| `SketchPattern.count1Expression` | pattern of a sketch (`rectangular`, `circular`) | `count1` (an integer from 1) | 1 to `MAX_PATTERN_INSTANCES` (`maxPatternInstances`, 500; `SKETCH_PATTERN_COUNT`) |
| `SketchPattern.count2Expression` | `rectangular` only | `count2` (1 when absent) | as above. With this formula `count2`, `direction2` and `spacing2` are in the file also while the count is 1. |
| `GeometricConstraint.sidesExpression` | constraint `polygon` | The number of sides is `refs.length - 1` (the references: the helper circle, then the lines) | 3 to 100 (`POLYGON_SIDES`) |
| `PatternFeature.count1`, `count2` | step `pattern` | `Scalar.value`, formula in `Scalar.expression` | The document may hold 1 when a formula gives it; the engine takes at least 2 places (see below). |

- The value must be a whole number (rounding noise is caught) in the range of the field; otherwise the formula is unusable (`countNotWhole`, `countTooSmall`, `countTooLarge`).
- When the formula gives another count than the stored one, the app rebuilds the sketch itself, without the engine (`model/sketch-count-rebuild.ts`, `document/sketch-counts.ts`): a pattern changes by the same rules as editing it by hand, a place that stays keeps its copies and their ids; a polygon keeps corners and sides from the first one on and adds new ones at the end or removes the last ones. `value` and the lists (`instances`, `refs`) are then in the file together. If the new count is not possible (a limit of the sketch, a dimension another formula uses would go) it is an error of the formula (`countLimit`, `countInUse`).
- The engine sees none of these formulas. `withoutCountFormulas` removes `count1Expression`, `count2Expression` and `sidesExpression` and leaves out a pattern that has only the place of its sources; `enginePattern` turns a `pattern` step with the count 1 into a form the engine knows (one row without a second direction, one column as two columns with places left out, only the place of the source as a switched-off step).
- The count fields of the drawing tools and dialogs take a plain number, or a text that is no plain number as a formula (20.4).

### Components

The components are a flat list in `components`; `root` stands first, `parent` makes the tree (fields and rules: 52.1). Geometry is never stored, only the body entries:

| Field of `Body` | Content |
|---|---|
| `id`, `name`, `createdBy` | Id, name and the id of the step that makes the body. Required. |
| `visible` | The eye of the body. Required. |
| `transparency` | An integer from 5 to 90 in steps of 5, only when above 0. Display. |
| `material`, `appearance` | Ids from `materials` and `appearances`; an id that does not exist is `bad_document`. |
| `faceAppearances` | Faces with an own appearance, by face name. A name the body no longer has is kept and ignored. |
| `place` | Place among the bodies of the step, from 0. Either all bodies of a step have it (each number from 0 to count − 1 once) or none. Required as soon as the bodies of a step lie in several components; otherwise the order of the list counts. |
| `explode` | Offset of the exploded view set by hand (52.13): `{x, y, z}` in mm, in the space of the component. Absent: none. |

`Component` has `id`, `name` and `bodies` (required) and `parent` (absent: directly below `root`), `color` (a number 0 to 63 in the colour row of the theme, never a colour value) and `hidden` (only with `true`). An unknown parent, a circle, more than `maxComponentDepth` (32) levels and a sequence of `place` the engine cannot read are `bad_document` (`checkComponentTree`, `checkBodyPlaces`). Every step names its component in `Feature.component`; a component moves, turns or changes nothing about the calculation. The engine does not get the components (52.3).

### What a program does with a newer or an older file

Version 4 brought the components, the conditions, the counts as formulas and the parameters with the unit `number` (3.14). Version 5 brought the occurrences (52.5), version 6 the joints (52.10). All of it is optional or a new kind, so a document of versions 1 to 3 is also one of version 4. A program that reads only up to version 3 refuses a file of version 4 with `newer_format`, before any field is read; one that reads up to version 4 does the same with a file that has occurrences, one up to version 5 with a file that has joints; all others it opens.

# 4 Extruding a body face

An extrusion step (`ExtrudeFeature`) starts either from a sketch region or from a planar face of a body. This chapter describes the data model, the engine's behaviour, the protocol fields and error codes (introduced with protocol 6, today protocol 8) and how the interface reads the failures.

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
- **Default of the interface.** `defaultExtrudeOperation(input)`: a region of a sketch on an origin plane gives `newBody`; a body face gives `join` with the face's body as target (the extruded part grows out of that body), and so does a region of a sketch on a body face (`sketchFaceBody`, chapter 5). "New body" stays selectable in the dialog.

## 4.2 Engine behaviour

Sources: `engine/src/features/extrude.cpp` (the step kind), `engine/src/model/extrude_ops.cpp` (`extrudeFace`), `engine/src/features/combine_ops.cpp` (`combine`), `engine/src/naming/carry.cpp` (`carryNames`, `carryBody`, `mergeSameDomain`) and `resolve.cpp`, `engine/src/model/shape_tools.cpp` (`planeOfFace`).

1. **Prism from the face.** The kind resolves the stored name on the body of the previous state (`NameIndex::resolve` with `RefUse::Single`, chapter 8): if it does not find the face, the step fails with `reference_lost` or `reference_ambiguous`. `extrudeFace` pulls the face along its outward normal into a prism. If it is not planar, the step fails with `face_not_planar`.
2. **Fuse.** With `join`, `combine` (`CombineOp::Join`) fuses the prism into the target body (`BRepAlgoAPI_Fuse`, non-destructive so the cached bodies of earlier steps stay exactly as they were). The body keeps its id.
3. **Checks after the step** (`checkResult`, `kernel::inspectShape`): `BRepCheck` (valid solid), for a join no more solids than the target had (at least one) and every solid of the tool touching the body (otherwise `join_disjoint`), a plausible face count, and the **volume identity**: the expected volume is `V(target) + V(prism) − V(common part)`, with the common part computed independently by an intersection. If the result is not larger than the target, the step adds no material (`join_adds_nothing`). Deviations give `result_invalid` or `result_implausible`; the numbers are in `StepStatus.check`.
4. **Merge.** After the fuse, `mergeSameDomain` merges faces that lie on the same surface and edges that lie on the same curve, **only where the step touches the body**: across edges where a face of the body meets a face of the prism (whose names start with `<step>:`), and across edges between two pieces of one face that the fuse cut apart. Faces that were separate before (two collinear sketch lines give two side faces) stay separate. There are two passes, each with its own history: faces first, then edges. Afterwards all checks of point 3 run again; the merge may only join faces and edges, never change the solid (more faces, edges or vertices than before give `result_implausible`).
5. **Naming** (`carryNames`, `carryBody`). Names travel onto the result through the histories of the fuse and the merge; nothing is guessed from position.
   - Where parts of the body and of the prism become one, **the body's name wins** (its names are assigned first, names of this step last).
   - If the fuse cuts a face apart, each piece gets the name with `#1`, `#2` … appended (ordered by position).
   - When the pieces come together again as one face, **it gets its original name back** (without `#`).
   - A face the step removes (the start face where it lies on the body) loses its name.
   - Example: when the top of a box is extruded again, its side face is still `f2:side:l2`, now over the whole height.
   - If a part finds no name, the step fails with `kernel_failed` instead of getting an invented name.

When a step fails, it stays in the timeline and the body keeps the state of the last step that succeeded; later steps that need it fail with `upstream_failed`.

## 4.3 Protocol fields and error codes (introduced with protocol 6, as of protocol 8)

Source: `protocol/engine-protocol.json` and `protocol/parts/solid/extrude.json` (`protocol.version` = 8); `protocol/generate.mjs` generates the C++ and TypeScript code from it (chapter 6).

| Field | Type | Meaning |
|---|---|---|
| `BodyFace.plane` | `FacePlane`, optional | For a planar face (`surface` = `plane`) its plane, for previews and handles; absent for every other face. |
| `FacePlane.point` | `Vec3` | A point on the face itself (the area centre when it lies on the face, otherwise the centre of the cell of a 32 × 32 grid that lies on the face and is nearest to the area centre; for a face no cell falls into, a point one step beside the middle of an edge of the outer wire; `planeOfFace`). |
| `FacePlane.normal` | `Vec3` | Outward unit normal, pointing out of the material. A positive `distance` grows along it. |
| `StepStatus.inputPlane` | `FacePlane`, optional | For an extrusion of a body face: the plane of the input face as the body was just before the step (a join usually consumes the face). Present whenever the face was found and planar, even if the step fails later; absent for a sketch input, `reference_lost`, `reference_ambiguous`, `face_not_planar` and `upstream_failed`. Independent of the step's distance, extent and operation. |

| Error code | When | `refs` / `values` |
|---|---|---|
| `reference_lost` | The body does not have the face at this point of the timeline, and no piece of it is left (an earlier step removed it). Also for the plane of a sketch (chapter 5). Never guessed; the face has to be chosen again. | `refs`: body id, stored name; `Problem.reference`: step, field, name |
| `reference_ambiguous` | As above, but an earlier step cut the face into several pieces (`N#1`, `N#2` …) and more than one is left. A single piece is no ambiguity, the step takes it (rules in 8.3). | `refs`: as above; `Problem.reference.pieces`: the names of the pieces |
| `body_ended` | An earlier step already took the body this step works on out of the result: **Remove** removed it, or **Combine** used it up as a tool. It holds for every kind that works on a body. Never guessed; the body has to be chosen again. | `refs`: body id, then the id of the step that ended it (the app reads the kind of that step and says “removed by” or “used up by”, `endedBodyOf`) |
| `face_not_found` | The older code for both cases. The engine no longer reports it for `model.sync`; it stays for answers of older engines and for the app's own check against the shown model. | `refs`: body id, face name |
| `upstream_suppressed` | A step this one builds on is suppressed (chapter 7). The step has the state `suppressed`, no error. | `refs`: the suppressed step the chain starts from |
| `face_not_planar` | The face is not planar. | `refs`: body id, face name |
| `join_disjoint` | The new part, or a part of it, does not touch the target body; the result would have one separate solid more than the body had. | `refs`: target body; `values`: `solids` |
| `extent_exceeded` | A solved sketch or a built body reaches further than `maxModelExtentMm` from the origin although every value of the document is within it. The sketch counts as not solved (status `failed`, geometry as sent) and has no regions; the extrusion builds nothing. | `refs`: sketch element or body; `values`: `extent` (largest absolute coordinate reached, mm), `allowed` (mm) |
| `join_adds_nothing` | The extruded part lies inside the target body; the join adds no material (e.g. a face extruded into its own body with a negative distance). | `refs`: target body; `values`: `volume`, `targetVolume` |
| `sketch_unsupported` | The solver cannot map something the sketch holds, although the document is well formed (19.3). Only this sketch step fails (state `error`); the rest of the document is built, steps that build on the sketch fail with `upstream_failed`. | `refs`: the constraint or pattern first, then the elements it names |
| `upstream_failed` | A step this one builds on failed (also: the face belongs to a step that failed in the same rebuild, or the body is missing). | `refs`: the failed step |

## 4.4 Failures in tree and timeline

Source: `app/src/model/step-failures.ts`. The tree and the timeline read the engine's step states (`ModelView.steps`, type `StepStatus`) and ask only these two functions:

- `stepFailure(steps, featureId)` returns the failure of one step, or `null` if it did not fail (state `ok`, `warning`, `skipped`, `suppressed`, `rolledBack`, or not in the answer).
- `stepFailures(steps)` returns every failed step in timeline order.

A `StepFailure` has four fields:

| Field | Meaning |
|---|---|
| `featureId` | The step itself. |
| `problem` | The engine's own answer for this step. |
| `cause` | The step whose own problem it is: for `upstream_failed` the function follows the `refs` to the first step that failed for a reason of its own (loops stop). A long chain thus points at the one step to fix. |
| `causeProblem` | The problem of that cause (equal to `problem` when the step failed for its own reason). |

# 5 Sketch on a planar body face

A sketch (`SketchFeature`) lies on an origin plane or on a planar face of a body. In the second case the engine works out the sketch's frame (origin and axes) from the face at every rebuild and delivers the face's border edges as fixed geometry. This chapter describes the data model, the frame rule, the cache key, the problems, the projected geometry in the solver and the protocol.

## 5.1 Data model

Sources: `protocol/engine-protocol.json` (`PlaneRef`, `BodyFacePlaneRef`), `app/src/document/types.ts`, `app/src/document/sketch-plane.ts`, `engine/src/model/sketch_plane.hpp`.

`SketchFeature.plane` is a `PlaneRef`, a union on the field `kind`: `OriginPlaneRef` (`xy`, `xz`, `yz`) or, new, `BodyFacePlaneRef`.

| Field of `BodyFacePlaneRef` | Meaning |
|---|---|
| `kind` | Always `bodyFace`. |
| `face` | `BodyFaceRef`: body id and persistent face name (e.g. `f2:end`). The body must be created by an earlier step of the timeline. |
| `up` | `Vec3`: the direction the sketch's v axis points to. Computed and stored when the sketch is created, and kept when the face moves or turns. Finite and not the zero vector; readers normalise it. |

The face is looked up by its name at every rebuild, on the body as it is just before the sketch step. The engine never guesses a replacement and never searches by similarity.

`checkDocument` (`engine/src/model/document.cpp`) refuses with `bad_document`: a body that no earlier step creates, an empty face name, an `up` that is not finite or is the zero vector. The path reads `document.timeline[i].plane…`. The app checks the same with `sketchPlaneProblems` (`sketch-plane.ts`). `laterUsesOfBody` counts face sketches: when a step stops making a body, they lose their base.

## 5.2 Frame rule and creation rule

The **frame** (`PlaneFrame`: `origin`, `u`, `v`, `normal`) of a face sketch follows from the face's outward normal n, a point p of its plane and the stored `up`:

| Quantity | Computation |
|---|---|
| origin o | n · (n · p): the world origin moved perpendicularly onto the plane of the face. It can lie beside the face. |
| v | normalize(up − (up · n) n): `up` projected into the plane. |
| u | v × n, so n = u × v (right-handed). |

If |up − (up · n) n| < sin 1° (the stored `up` lies on the normal because the face has turned), the creation rule applies to the current normal and the step gets the warning `sketch_plane_turned`.

The **creation rule** (`defaultSketchUp`) decides the `up` a new sketch stores:

- A face within 1° of horizontal (|n · Z| ≥ cos 1°): u = normalize(X − (X · n) n), up = n × u. The top side has u = +X, v = +Y like the plane `xy`, the underside u = +X, v = −Y.
- Every other face: up = normalize(Z − (Z · n) n); v points up the face.

The rule exists twice in the code: in C++ (`engine/src/model/sketch_plane.cpp`, without OCCT, directly testable) and in TypeScript (`app/src/document/sketch-plane.ts`, so the app can store `up` at creation). The tests hold both sides to the same table, `tests/fixtures/engine/face-sketch-frames.json` (tolerance 1e-12), so they cannot drift apart.

## 5.3 Behaviour of the engine

Sources: `engine/src/features/sketch.cpp` (`SketchKind`, `resolvePlane`), `engine/src/model/face_geometry.cpp` (`planeAndNormalOf`, `projectFaceEdges`), `engine/src/model/sketch_plane.cpp` (`faceSketchFrame`, `defaultSketchUp`).

1. **Resolve the plane.** Origin plane: fixed frame. Face: the body state before the step, `NameIndex::resolve` with `RefUse::Single` (rules in 8.3), then `planeAndNormalOf` (only the plane and the outward normal, not the expensive `facePlaneOf`), then `faceSketchFrame`.
2. **Project the border edges.** `projectFaceEdges` delivers the face's border edges in sketch coordinates (5.5).
3. **Solve.** The sketch is solved with the frame and the projected geometry; `StepStatus.frame` and `StepStatus.projected` come with the answer.
4. **Extrusion.** A region of the sketch is built with the existing `extrudeRegion` on the sketch's frame; joining (`joinInto`) works with a start cap that is coplanar with the body face (as when extruding a face, `mergeSameDomain`).

`StepStatus.frame` exists for every sketch step with a resolved plane, always for origin planes.

## 5.4 Cache key

The key of a sketch step in the rebuild cache (`SketchKind::key` in `engine/src/features/sketch.cpp`) begins as before with `sketch`, the plane and the sketch as JSON.

- **Origin plane:** unchanged, byte-identical to the key before protocol 6. The mesh keys of existing documents therefore stay the same.
- **Face:** additionally the resolved frame and the projected geometry as exact numbers (with the mark `turned` when the axes were chosen again) or, when the plane was not found, the problem (`unresolved`). If the body changes so that frame and border edges stay the same, the sketch comes from the cache; if the face moves or its edges change, it is solved again.

## 5.5 Projected geometry as fixed geometry in the solver

The sketch stores **no** list of projected edges. The engine works out the face's border edges anew at every rebuild; a stored list could not represent edges that a later change adds to the face.

Types (`ProjectedGeometry`): `ProjectedPoint`, `ProjectedLine`, `ProjectedCircle`, `ProjectedArc`, each list sorted by id.

| Id | Meaning |
|---|---|
| `@edge:<edge name>` | Line, circle or arc: a border edge of the face. |
| `@vertex:<vertex name>` | A vertex of the body (end point of lines and arcs; edges that meet there share it). |
| `@center:<edge name>` | Centre of a circle or arc. |

The names are the persistent names of edges and vertices. A tie therefore follows the face when the body changes, as long as the edge keeps its name.

Rules in the solver (`engine/src/sketch/sketch.hpp`, `sketch_solver.cpp`, `engine/src/model/document.cpp` `readSketch`):

- **Fixed geometry.** Points, lines, circles, arcs, ellipses, ellipse arcs and splines with `fixed`: all values are constants of the solver, no unknowns (like a fixed point). A fixed curve takes the same entries in the parameter block as an own one of its kind (arc: radius, start and end angle; ellipse: focus and minor radius; ellipse arc two angles more; spline: weights and knots), only as constants, and gets no internal equations (no arc rules, no alignment of the axis ends), because its points are constants themselves. The parameters are in a fixed order: own elements in list order first, then the projected lists by id, and last among the points the helper points of fixed ellipses and splines (`@major:`, `@minor:`, `@pole:`, `isCurveHelperId` in `sketch.hpp`; they do not count as projected geometry). A sketch without projected arcs, ellipses and splines therefore keeps exactly its parameters, and in one with them the unknowns keep their order among themselves (doctest "projected curves no constraint names leave the solution … exactly as without them"). The order is binding because results depend on it.
- **Ordinary, symmetric constraints.** Own geometry is tied to projected geometry with the normal constraints and dimensions (`coincident`, `pointOnCurve`, distances …). All constraints are solved together in one solver run. A contradiction is an ordinary, named solver error (`sketch_conflicting`).
- **Own lines and circles** use only own points (otherwise `bad_document`); the tie is a constraint.
- **Fixed references only.** A constraint that refers only to fixed references and projected geometry has nothing to solve and is refused (`bad_document`); so is a driving dimension (`driving: true`) on them. A **reference dimension** (`driving: false`) on fixed references only (projected geometry, `@origin`, `@axisU`, `@axisV`) is allowed, e.g. the length of a projected edge: the engine never gives it to the solver and measures it after solving. The app therefore creates such a dimension directly as a reference dimension and shows the notice `fixedReference`; for a constraint made only of fixed things it shows `fixedConstraint` (`dimension-tool.ts`, `constraint-tool.ts`).
- **Arcs, ellipses, splines.** A projected arc is a fixed arc of the solver (`model::readSketch`, class `FixedCurves` in `document.cpp`) and a reference like an own one: tangent (anywhere against a line, circle or arc; at a joint through `curveJoint`), point on curve, concentric, equal, midpoint, distances; radius, diameter and arc length only as reference dimensions. Where a constraint needs a circle, a projected arc counts as its circle (kind check in `readSketch`). Projected ellipses, ellipse arcs and splines (from projections only) become fixed curves the same way, with helper points for the axis ends and the inner poles; tested are point on curve, a line tangent to an ellipse and a tangent at the end of a spline (`sketch_projected_curves_test.cpp`). `FixedCurves` leaves out what the solver's rules for own curves would refuse (a radius beyond `maxProjectedReachMm`, an ellipse whose radii differ by less than 2e-6 mm, a rational spline, a degree other than 2 to 5, knots or multiplicities own splines cannot have); a reference to one drops out with `projected_lost`, the curve still bounds regions (`withProjectedCurves`). So a sketch never fails because of a projection. The app mirrors this rule in `app/src/model/projected-references.ts` (`projectedReferenceKind`); the constraint and dimension tools offer only such curves (`refOfHit`, `refOfId` in `constraint-tool.ts`) and light up only those under the pointer (`hoverHit` in `screens/sketch/tools.ts` with the view); a projected curve still cannot be selected (`selectableId`). The app does not offer curvature on projected curves (not tested). Fixed curves are only constants in the one symmetric planegcs system; there is no one-sided constraint type and no solver groups ordered by direction. Projected lines, circles and arcs bound regions like own curves (5.9).
- **Automatic snap points.** The drawing tools snap onto snap points of curves, projected ones included: 25, 50 and 75 % of the length of a line or of the arc length of an arc, and the four quarter points of a circle (+u, +v, −u, −v in the sketch frame; `viewport/sketch/fractions.ts`). The tolerance is a fixed number of screen pixels (that of an existing point, 9 px) and is never worked out from the zoom or the camera distance; existing points and the origin win, a snap point wins over the bare "on the curve" (`screens/sketch/snap.ts`). A point on a snap point of a line or circle gets the constraint `pointOnCurve` to that curve; on a projected arc it only takes the position (`isProjectedNonReference` in `screens/sketch/project/reference.ts`; the user binds it afterwards with "Point on curve"). Only while a drawing tool is active and the pointer is near a curve does exactly that curve show its snap points, as small dots; the select tool does not snap.
- **Imagined sharp corner of a rounding.** An arc whose two ends both end tangent to a line or an arc of the sketch is a rounding; the crossing of its two neighbours, thought of as an infinite line and a whole circle, is one more snap point (`viewport/sketch/corners.ts`: `cornerMarks`, `snapCorner`). It is found from the geometry of the scene, not from constraints (a line, arc and line drawn tangent count even without a tangent constraint); parallel neighbours have no crossing, a projected arc is excluded as a neighbour but allowed as the rounding between projected lines. The pointer sees it like the marks of a curve, with the fixed distance in pixels (shown from 24 px, taken from 9 px, never worked out from the zoom); an existing point or the origin nearby wins (`pointTakenTest` in `fractions.ts`), and a corner point that is there already (a chamfer always keeps it, `cornerPointRule`) is such a point. Hidden helper geometry is not in the scene the snap sees (`display.ts`). `SketchSession.pointer` asks `SketchLayer.snapCorner` and lets at most one of the two snap points (a mark of a curve, the imagined corner) be active, the nearer one. `anchorOf` turns it into `PointInput { x, y, onCurve, alsoOnCurve }`; `Draft.point` (`model/sketch-editor.ts`) makes the one new point with two `pointOnCurve` constraints, in the same step as the line, circle or point that needs it. If a point of the sketch lies at the corner already (a hidden one too), `anchorOf` takes `{ snap }`. There is no rounding object that stores the position: the point is an ordinary sketch point and the solver works out the crossing. The preview shows the corner as a mark and, while a click would take it, two thin dashed hints (`SketchPreview.extensions`, line style `sketch.extension`) from the ends of the rounding to the corner.
- **Not projected:** ellipses and splines.
- **Not draggable.** A drag on a projected point is `bad_message`; the app never drags or deletes projected geometry. Projected points and elements are not listed in `sketchSolveResult.points`, `circles` and `entities`.
- **Lost tie.** A constraint with an `@` id that the projected geometry does not (or no longer) have is left out and named with the problem `projected_lost`; the rest of the sketch is solved. In the result it has the state `lost`. The same holds for projected geometry that exists but is of another kind than the constraint needs (the edge of that name is now an arc instead of a line, or the reference names the arc itself): the constraint is left out, and the whole `model.sync` is never refused with `bad_document`. Nothing is re-attached or guessed.

## 5.6 Problems

| Code | When | `refs` |
|---|---|---|
| `reference_lost`, `reference_ambiguous` | The body does not have the face at this point of the timeline (lost) or several pieces of it are left (ambiguous, 8.3); with exactly one piece the sketch takes it. The sketch step is `error`, has no frame and no projected geometry. Replaces `face_not_found` for `model.sync`. | body id, face name |
| `face_not_planar` | The face is not planar; sketches lie on planar faces only. | body id, face name |
| `upstream_failed` | The body or the face comes from a step that failed. Extrusions from a failed sketch fail too. | the failed step |
| `sketch_plane_turned` | Warning: the stored `up` lies within 1° of the normal; the axes were chosen again as at creation. "Choose sketch plane again" stores a new `up`. | body id, face name |
| `projected_lost` | Warning: constraints or dimensions refer to projected geometry the sketch does not have at this point (the edge is gone or renamed, or the sketch lies on an origin plane) or that is of another kind than needed (a projected curve the solver does not take, such as a rational spline; an edge of the same name that is now an arc instead of a line). Those constraints are left out. | the constraints left out, then the missing or wrong ids |
| `projected_too_many` | The face has more projected points, lines, circles and arcs than `maxProjectedGeometry` (10,000). Only this sketch step fails, without a frame; `values`: `count`, `allowed`. | body id, face name |
| `extent_exceeded` | Own geometry reaches beyond `maxModelExtentMm` after solving, for example a point on a projected corner far from the frame origin. Only this sketch step fails. (Projected geometry beyond `maxProjectedReachMm` would give the same problem without a frame; a body within the model extent never reaches that.) | the element |

**Limits.** Own elements and constraints of a sketch count against `maxSketchGeometry` and `maxSketchConstraints`, projected elements separately against `maxProjectedGeometry` (the same size). The 500 m limit (`maxModelExtentMm`) holds for own geometry in sketch coordinates and for world coordinates. Projected geometry is exempt from it in sketch coordinates: the frame origin is the world origin dropped perpendicularly onto the plane, so a point of a face within the model extent lies up to √3 × 500 m from it. It only has to be finite and reach at most `maxProjectedReachMm` (1000 m). The document itself names no projected geometry; its check on opening and in `checkDocument` counts only own elements. What depends on the face therefore never fails the whole `model.sync`, only the sketch step with a named problem: a saved document that built does not become unbuildable.

The app reads the state of a face sketch in `app/src/model/sketch-frames.ts` (`sketchPlaneState`). A sketch without a resolved plane is not opened; its plane is chosen again with the command `sketch.setPlane` (in the interface "Choose sketch plane again", one undo step, the 2D geometry stays).

## 5.7 Protocol 6

`protocol.version` rises from 5 to 6, `documentFormat` from 1 to 2 (3.14). New:

| Where | Content |
|---|---|
| `BodyFacePlaneRef`, `PlaneRef` | Union of `OriginPlaneRef` and `BodyFacePlaneRef`. |
| `StepStatus.frame` (`PlaneFrame`, optional) | Where the plane of a sketch step lies. |
| `StepStatus.projected` (`ProjectedGeometry`, optional) | The face's border edges as fixed geometry; only for a face sketch with a frame. |
| `sketch.solve`: `frame`, `projected` (optional) | With `plane.kind = bodyFace`, `frame` is required, with an origin plane it is refused (`bad_message`); `projected` only with a face. Both are the values of the last `model.sync`: the engine keeps nothing between commands and does not look the face up here. |
| `sketchSolveResult.constraints` | New state `lost`. |

Checks of `frame` (`checkedFrame`): all numbers finite, `u`, `v` and `normal` unit vectors within 1e-9, pairwise perpendicular, `normal` = `u` × `v`, otherwise `bad_message`; an origin beyond `maxModelExtentMm` is `limit_exceeded` (`modelExtent`). Checks of `projected` (`checkProjected`): ids of the right form and unique, lines, circles and arcs on their own points, numbers finite and at most `maxProjectedReachMm`, radii greater than 0 (`bad_message`); more than `maxProjectedGeometry` elements are `limit_exceeded` (`projectedGeometry`).

**Why an older program refuses a file with a face sketch.** The file has format version 2 (3.14). A program with protocol 5 reads only version 1 and therefore refuses it with `newer_format` ("comes from a newer version") before it reads the content. A document with a face sketch must not be read wrongly in silence, as with `ExtrudeFeature.face` (4.1).

## 5.8 Tests

Engine: `engine/tests/unit/face_sketch_test.cpp` (region detection with crossings and touches, performance test with 10,000 lines, frame rule against the shared table, sketch on `f2:end` of the box with a circle, joined and as a new body, effects of a height change, cache with the same mesh key, lost, consumed and non-planar face, `checkDocument` refusals, projected edges and regions, tie to a projected corner, `projected_lost`, contradiction, `sketch.solve` with and without a frame, limits (`face sketch limits: …`: projected geometry beyond 500 m in sketch coordinates, own and projected elements counted apart, `projected_too_many`), no earlier region rule on faces), `engine/tests/unit/model_test.cpp`, `engine/tests/unit/limits_test.cpp`, `engine/tests/unit/project_file_test.cpp` (format version 2, version 1 readable). App: `tests/unit/document/sketch-plane.test.ts`, `tests/unit/model/face-sketch.test.ts` (also: no `model.sync` while a sketch is open), `tests/unit/model/model.test.ts` (`waitPlaneSteps` after a failed rebuild), `tests/unit/files/file-engine.test.ts`, `tests/unit/commands/face-sketch.test.ts`, `tests/unit/viewport/sketch-projected.test.ts` and the recorded engine answers in `tests/fixtures/engine/`.

## 5.9 Region detection

`findRegions` in `engine/src/model/profiles.cpp` works out the regions of a sketch (`sketchSolveResult.profiles`, `Region`). Since protocol 6 the engine cuts curves at every crossing and touching point; the message `profile_intersecting` no longer exists.

**Input.** Lines, circles and arcs of the sketch, own and projected; construction lines do not take part.

**Splitting.** Every curve is cut at each point where it crosses another curve, where an end point lies on another curve, and where two curves touch (are tangent). Pieces lying on top of each other count once: own curves before projected ones, otherwise the smaller id. The regions are the faces of this arrangement; holes as before.

**Names from ids, never from positions.** They therefore stay while only dimensions change.

| What | Name |
|---|---|
| Vertex with a point of its own | the point group: the first point in list order among the points joined by driving `coincident` constraints |
| Crossing without a point of its own | `<a>*<b>` of the two curves, smaller id first (letter, then number); with `#1` and `#2` when they meet twice (line: along `p1`; two circles: `#1` is left of the line from the centre of `a` to that of `b`) |
| Several vertices at one place | the smallest point group, otherwise the smallest crossing name |
| Curve that is not cut | its own id |
| Piece of a cut curve | `<curve>[<from>~<to>]`; lines from `p1` to `p2`, circles and arcs counter-clockwise |

`Region.key` is made of the ids of the curves and pieces of the outer loop, sorted and joined by commas, then per hole `|` and its sorted ids, the holes sorted. `Region.outer` and `Region.holes` name curve ids only (a cut curve once per piece, projected ids included); the piece ids appear only in the `key`. A sketch whose curves neither cross nor touch gives byte-identical regions and keys as before the change.

**`Region.determined`.** True when every curve of the outer loop and of the holes is fully determined; projected curves are fixed and count as determined. It needs the element states and is therefore false when the request had `diagnose: false`.

**Pinched regions.** When a circle touches an edge from inside, a loop arises that touches itself at one point. `model/profile_face.cpp` splits it into simple wires that share that point.

**Old documents.** A `ProfileRef` names the key of a region. If the engine does not find it among today's regions, it looks it up, exactly, among the regions of the earlier rule (`findRegionsWithoutCrossings`: curves that cross or touch without sharing a point are left out entirely; called in `features/extrude.cpp`). A frame around two crossing curves thus keeps its extrusion as a frame without holes. This lookup applies only when the key is missing and never guesses; otherwise it stays `profile_not_found`. It applies only to sketches on origin planes: documents of the earlier rule (format version 1) had no face sketches. It cannot be narrowed further: a document of version 1 becomes version 2 when it is opened, and nothing in the document says by which rule a key was made.

**Performance** (measured values of the engine test `regions: 10000 lines, apart, in crossing chains and as a crossing grid`, taken in the test, not a promise): `findRegions` took 102 to 144 ms for 10,000 separate lines, 116 to 194 ms for 10,000 lines in crossing chains and 169 to 222 ms for a grid with 10,000 crossings. The bridge and component searches work without recursion so that large sketches do not fill the stack. `findRegions` assigns holes by their bounding boxes first; fine polylines are only made for outlines whose box contains the probe point.

**App.** When framing a face sketch the app waits only for the steps before the sketch (`planeSteps` and `waitPlaneSteps` in `app/src/model/model-sync.ts`), not for the whole rebuild. While a sketch is open (`ModelSync.hold`), nothing sends a `model.sync`: a later face sketch keeps the frame and the regions of the shown answer until the sketch is finished and the rebuild resolves them again. A face sketch therefore gets its frame before the hold (`openEditor` in `halfcube-model.ts`). A failed answer goes only to the callers that waited for it; the next call asks again.

## 5.10 Sketch visibility, same plane, picking areas

**`sketch.setVisible`** (`app/src/commands/builtin-sketch.ts`) shows or hides a sketch in the 3D view (the eye in the tree). Parameters: `sketch` (id of a sketch step) and `visible`. `withSketchVisible` (`app/src/model/doc-edit.ts`) sets `visible` on the sketch step and returns the same document when the sketch is already so or does not exist. The command makes exactly one undo step; if the call changes nothing there is no step (`changed: false` in the answer). An unknown sketch is `not_found`. A hidden sketch still offers its areas to the extrude command. If the command fails in the interface (`toggleSketchEye` in `MainWindow.tsx`), the interface shows error `HC-MAIN-025`.

**`body.setVisible`** (`app/src/commands/builtin-body.ts`) shows or hides bodies in the 3D view (the eye of the body row in the tree). Parameters: `visible` and `bodies` (ids) and/or `components` (ids; a component stands for all bodies in it and below it), at least one of the two. The eye of a component itself is something else: `component.setVisible` (52.4). The document field is `Body.visible`, which has existed since the first file format (a new body starts with `true`), so no format change and no migration are needed; older files are valid as they are. `withBodyVisible` and `setBodyVisible` (`app/src/document/body-visible.ts`) set it with the same targets as `body.setTransparency`, return the same document when there is nothing to change (no undo step, `changed: false`), and otherwise make exactly one undo step. An unknown id is `not_found`. The field is display only: the engine does not read it, so it is not part of the input of `model.sync` (`sameModelComponents`, `modelKey` in `model-sync.ts`), and a click on the eye starts no rebuild. The view does not get the hidden bodies at all (`committedBodies(view, componentOf, opacityOf, hidden)` in `screens/main/view-bridge.ts`, the set comes from `hiddenBodyIds(doc)`): they are not drawn, cannot be picked, are not cut by a section and do not count for fitting the view to everything (`fitAll`); a selection that contained them loses them (`afterContentChange`), and the view keeps the meshes of the bodies that stay (`keptBodies`). The analyses know the field already (`analysis-resolve.ts`, `analyses/common/targets.ts`: "every visible body"). The bill of materials and the export dialog show a hidden body like any other with a `hidden` mark (`bom-model.ts`, `export-model.ts`): what is built is listed, not what is visible. The tree gives every body row an `eye` (`tree-model.ts`), except a body a step used up; `MainWindow.tsx` runs the click and the V key through `toggleBodyEye` and shows an error as `HC-MAIN-025`.

**Selection sets** (`protocol/parts/document/selection-sets.json`, `app/src/document/selection-sets.ts`, `app/src/commands/builtin-selection-set.ts`). The document field `selectionSets` is an optional list of `SelectionSet` (`id` with the letter `w`, `name` of 1 to 80 characters, `members`). A member is an object with the tag `kind`: `body` (`body`), `component` (`component`), `sketch` (`sketch`, the id of the sketch step) or `face`, `edge`, `vertex` (`body` plus the persistent name of the part in the field `face`, `edge` or `vertex`; `refName` is used, else `name` from the body's lists). A set holds each thing at most once, at most 10000 things, and a document at most 100 sets. A document without sets carries no field. **Format:** the field is purely additive and optional, `documentFormat` stays 3 and there is no migration (like `views` and `startView`); an older file is valid as it is. Because the engine checks document fields strictly (`rejectUnknownMembers`), `engine/src/generated/protocol.hpp` knows the field too; it is generated from `engine-protocol.json` (`node protocol/generate.mjs`). The engine never reads the sets: `selectionSets` is in `MODEL_FREE_FIELDS` (`app/src/model/model-sync.ts`), so a change of it triggers no `model.sync`. The rules the schema cannot say (unique ids, name length, no member twice, the limits) are checked by `selectionSetProblems` through `documentProblems`. **Commands:** `selectionSet.create` (`name` optional, `members`: flat objects `{kind, body?, component?, sketch?, name?}`), `selectionSet.rename`, `selectionSet.replace` (id and name stay) and `selectionSet.delete` each make exactly one undo step; a command that changes nothing (`changed: false`) makes none. Errors: `invalid_params` for a bad name or a member that lacks a field of its kind, `refused` with `details.reason` `empty_set`, `too_many` or `too_many_members`, `not_found` for an unknown set id. `selectionSet.select` selects the things of a set in the view (answer `selected` and `missing`). Missing things stay in the set and are never removed silently (`resolveSet` in `app/src/screens/main/selection-set-model.ts`). The window layer is `use-selection-sets.tsx` (actions, questions with `useConfirm`, failure dialogs `HC-MAIN-041` to `-048`) and `SelectionSetsNode.tsx` (rows, name field, menu).

**Isolating** (`app/src/screens/main/isolation-model.ts`, `use-isolation.ts`, `IsolationBar.tsx`). The state lives only in the window, not in the document: not saved, no undo step, no `changeCount`. The commands `view.isolate` (`kind` `body`, `sketch`, `component` or `set`, plus `id`) and `view.endIsolation` have `undo: "none"`, also run during a gesture or a dialog, and need the view: the window provides them through `workspace.provideViewState` (`ViewStateService` in `app/src/commands/workspace.ts`); without a view they answer `unavailable` (`details.reason: "needs_view"`). `isolationOf(doc, target)` fixes at the start what is hidden (`hiddenBodies`, `hiddenSketches`, `hiddenConstruction`) and what stays visible although its eye is off (`forcedBodies`, `forcedSketches`); bodies made afterwards are visible. Isolating changes no eye: `MainWindow.tsx` gives the view `hiddenBodiesUnder(isolation, hiddenBodyIds(doc))` and filters sketches with `sketchShownUnder`; construction geometry drops out, the origin and the grid stay. A target that is gone or a new document (`lastChange === "load"`) ends it. **Esc order:** after what is open (a drag, a field, a dialog, a menu) `useSelection` asks the option `onEscape`, and only then clears the selection. Isolating never depends on a distance or a threshold.

**`sketch.create` with `sketchPlane`.** Besides `plane` and `face`, `sketch.create` takes `sketchPlane`, the id of a sketch step. Exactly one of the three must be set, otherwise `invalid_params` (code `onePlane`). The new sketch lies on the same plane and has the same 2D frame as the source sketch: an origin plane is taken over; a face is checked like a chosen face (`facePlaneRef` in `halfcube-model.ts`) but gets the stored `up` of the source sketch (`copiedSketchPlane` in `app/src/document/sketch-plane.ts`). Equal sketch coordinates are therefore equal points in space. Failures: an unknown source sketch is `not_found`; a face that is no longer in the shown model, is not planar or was made too late is `refused` with `details.reason` (`face_not_found`, `face_not_planar`, `face_not_usable`); no sketch is created then.

**Extrusion from areas.** When the extrude command confirms a new step made from areas of a sketch, it hides that sketch in the same undo step (`extrude-editor.ts`, `withSketchVisible`): its lines would otherwise lie on the new body. Undo shows the sketch again. A face input hides nothing, and editing an existing step never changes visibility.

**Picking areas while selecting.** While nothing else uses the mouse, the view offers the closed areas of the visible, finished sketches (`restingProfiles` in `app/src/screens/main/profile-bridge.ts`; the open sketch is not included, a hidden one offers nothing). The view receives them through `setProfiles(profiles, { quiet: true })` (`ProfileOptions` in `app/src/viewport/types.ts`). In `quiet` mode (`three-profiles.ts`) an area has no fill at rest; only the hovered and the selected area are drawn, so without a pointer there is no fill. When picking (`choosePick` in `app/src/viewport/picking.ts`), sketch lines and edges come first; an area that does not lie behind the body beats the coplanar body face. A click into a circle on a face therefore picks the circle, not the whole face.

**Lines exactly behind each other.** In a standard view without perspective every edge of a box covers the edge behind it exactly. When two lines or corners are less than 0.01 px apart on the screen, the one in front therefore counts (`byPointer` in `app/src/viewport/picking.ts`), otherwise the one closer to the pointer. Checked in `tests/unit/viewport/picking.test.ts` and with the real mouse in `tests/e2e/specs/pick-in-start-view.spec.ts`.

# 6 The protocol in parts

The protocol (the messages of the engine and the stored document) has one source. From it `protocol/generate.mjs` generates the TypeScript and C++ code and the JSON schemas. Every step kind lives in a file of its own, so that a new kind does not change a shared file. The protocol version is **10**. Protocol 7 brought the watchdog for hanging engine commands, protocol 8 formulas, suppressing and the rollback marker (6.3), protocol 9 the curve kinds of the sketch (6.4 and chapter 18), protocol 10 meshes with a float64 origin per body (6.5 and chapter 44).

## 6.1 Sources and generated files

| Source | Contents |
|---|---|
| `protocol/engine-protocol.json` | Head (`protocol.version`), constants (`documentFormat`, time limits, limits), error and problem codes, field groups, shared document types (`Quantity`, `Scalar`, `SketchData`, `Body` …), commands and messages |
| `protocol/parts/<group>/<name>.json` | One file per step kind: `parts/sketch/sketch.json` (`SketchFeature`), `parts/sketch/sketch-curves.json` (the curve kinds of the sketch, chapter 18) and `parts/solid/extrude.json` (`ProfileRef`, `ExtrudeFeature`) |

`node protocol/generate.mjs` writes from them:

| Generated file | Contents |
|---|---|
| `app/src/engine/generated/protocol.ts` | TypeScript types, constants and the table command → reply |
| `app/src/document/generated/document-schema.ts` | JSON schema of the stored document as a TypeScript value |
| `engine/src/generated/protocol.hpp` | C++ constants, structs, JSON writers and readers |
| `protocol/engine-protocol.schema.json`, `protocol/document.schema.json` | JSON schemas (draft 2020-12) |
| `engine/src/generated/branding.hpp`, `installer/setup/Generated/*` | The product name from `branding/branding.json` |

```
node protocol/generate.mjs           writes the generated files
node protocol/generate.mjs --check   exit 1 when a generated file is missing or differs
```

`--check` runs as `npm run check:protocol` and is part of `npm run ci:checks`. Generated files are never edited by hand or merged by hand after a merge conflict: merge the sources, generate again, commit both. With `--source-dir <folder>` and `--out-root <folder>` the generator reads and writes elsewhere; only its tests need that (`tests/unit/engine/protocol-parts.test.ts`).

## 6.2 Structure of a part

A part may have these sections, nothing else (apart from `$comment`):

| Section | Effect |
|---|---|
| `documentTypes` | New types of the stored document. In the result they stand where `engine-protocol.json` has the placeholder `$parts` in `documentTypes`, in the order of the parts. |
| `fieldGroups` | Named groups of fields that a type takes over with `"include"`. `TimelineStep` (in `engine-protocol.json`) gives every step the field `suppressed`. |
| `unionVariants` | `{ "Feature": ["ExtrudeFeature"] }` appends variants to a union, also one defined elsewhere. |
| `problems` | New problem codes (`{ "code", "doc" }`), after those of the main source. |
| `commands` | New commands, after those of the main source. |

The parts are merged in the order of their paths (plain string order, not the order of the file system). The order of the variants of `Feature` is that of the parts, which is why `parts/sketch/` comes before `parts/solid/`. A name, a variant or a code that two sources define stops the generator and names both sources; nothing is overwritten silently. The generator needs only Node.

The skeleton of a part for a new kind (example `revolve`, without the fields of the kind):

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

In the document a new kind is a new union variant, and its fields are optional or new; older documents read unchanged, and the mesh keys of their bodies stay byte-identical.

## 6.3 New in protocol 8

| Place | Contents |
|---|---|
| `Quantity.expression`, new type `Scalar` | The text of the formula a value was calculated from (chapter 13). `value` counts; the engine never reads `expression`. `Scalar` is a number without a unit with the same field. |
| `TimelineStep.suppressed` (field group) | `true` switches a step off (stored only while it is true). |
| `HalfCubeDocument.rollbackBefore` | Id of a step; nothing is built from it on. An id that the timeline does not have is `bad_document`. |
| `HalfCubeDocument.stepGroups`, type `TimelineGroup` (`id` of kind `g`, `name`, `steps`) | Groups of steps that stand next to each other in the timeline (chapter 14). Stored only while there is one; a document without groups stays byte for byte as it was, and an older program reads it as before. The engine never reads `stepGroups`: a group changes nothing about how things are built; it is in the protocol because the engine refuses unknown fields. The format stays 3 (only in the document that no Nightly has read yet, like everything after version 2). |
| `StepStatus.state` | Additionally `suppressed` and `rolledBack`. |
| `model.sync.noCache` | Rebuilds every step and ignores the cache (for tests). |
| `ModelResult.endedBodies` | Bodies that a step consumed or removed (`EndedBody`: body and step). |
| Problems `reference_lost`, `reference_ambiguous`, `upstream_suppressed` | See 8.3 and 7.4. `Problem.reference` (`ReferenceIssue`) names step, field, stored name, body and the pieces. |
| `BodyFace.refName`, `BodyEdge.refName` | The name a new reference stores when it is shorter than the name of the part (8.3). |

Formulas, suppressed steps and the marker belong to `documentFormat` 3 (3.14): a program that reads only version 1 or 2 reports such a document as too new (`newer_format`), not as damaged.

## 6.4 New in protocol 9

The curve kinds of the sketch: arcs, ellipses, splines, conics, text and patterns, the centre line, the constraints `tangent`, `midpoint`, `concentric`, `collinear` and `symmetric` and the dimensions `arcLength`, `majorRadius` and `minorRadius`. Types, rules and the changes to the main source are in chapter 18, the engine in chapter 19, the app in chapter 20. `documentFormat` stays 2.

For the sketch tools that change what is there, protocol 9 was extended without changing its version number: the curve kind ellipse arc (`SketchEllipseArc`, id letter `u`, list `ellipseArcs`), the dimension kind `offset`, the step kinds `trim`, `extend`, `break`, `fillet`, `chamfer`, `blend`, `offset`, `copy` and `ellipseArc`, the spline end value `"cut"`, the command `sketch.curveOps` with its answer `sketchCurveOpsResult`, the problems `offset_too_large` and `curve_not_found`, the limit `maxCurveCuts` and the fields `comment` and `favorite` of a parameter. Everything is in chapter 21; the engine in chapter 22, the app in chapters 23 to 25.

For the constraints of the sketch, protocol 9 was extended once more without changing its version number: the constraint kinds `curvature` and `polygon`, the request fields `explain` and `proposals` of `sketch.solve` and the answer fields `explained`, `dropped` and `proposalsCut`, and the check of every solution. Everything is in chapter 26; the engine in chapter 27, the app in chapter 28.

For the body steps, protocol 9 was extended a third time without changing its version number: twenty step kinds (`revolve`, `sweep`, `loft`, `rib`, `web`, `emboss`, `hole`, `thread`, `box`, `cylinder`, `sphere`, `torus`, `coil`, `pipe`, `pattern`, `mirror`, `thicken`, `constructionPlane`, `constructionAxis`, `constructionPoint`), the field group `BodyOperation`, the references `GeomRef`, the new fields of `extrude` and `SketchFeature.projections`. Everything is in chapter 29; the engine in chapter 30, the app in chapter 31. The kinds belong to `documentFormat` 3 (3.14).

## 6.5 New in protocol 10

Every mesh and every point set in model coordinates comes as float32 relative to a required field `origin` (`labelOrigin` for the face groups); the constant `localOriginFreeMm` decides when it is zero. The version number goes up because the meaning of `positions` changes. The document format stays. The description of `FacePlane.point` is corrected as well. Everything is in chapter 44.

## 6.6 Progress and time limits

A hang is recognised by missing progress, not by the total time: a document with many steps may compute as long as it needs.

**Message `progress`** (`phase`, `done`, `total`). `model.sync`, `inspect.interference` and `export.bodies` (mesh formats only) send it before they start the next piece; the answer follows only after that. Every other message with `replyTo` is final.

| `phase` | What is counted | Who reports |
|---|---|---|
| `steps` | timeline steps up to the rollback marker | `model.sync` before each step that is built; the same number again when a step with several tool bodies, copies or holes starts the next of them (`StepContext::nextPiece`) |
| `bodies` | bodies that are meshed | `model.sync` after the steps, `export.bodies` |
| `pairs` | pairs of bodies | `inspect.interference` |

- What comes from the cache reports nothing. The engine stays silent for the first 500 ms (`progressAfterMs`), so short commands answer with one message as ever. The source in the engine is `ProgressSink` (`engine/src/core/progress.hpp`), created by `Engine::execute`.
- `done` can go back: when the order decides about names, `Model::sync` walks the timeline another time.
- A new kind that runs several kernel operations one after the other calls `ctx.nextPiece()` before each. Nothing is ever reported inside a single kernel operation; it would prove nothing there.

**Time limits in the client.** The `timeoutMs` of a request bounds the time without a sign of life. Every message for the request starts the clock over (`CommandWatchdog.touch`).

| Constant (`app/src/model/engine-link.ts`) | Value | Applies to |
|---|---|---|
| `MODEL_STALL_TIMEOUT_MS` | 300 s | a single piece of `model.sync`, of the analyses and of the exports |
| `SKETCH_SOLVE_TIMEOUT_MS` | 60 s | one whole solve of a sketch, which has no pieces to report |

Why 300 s: in a large model on a fast computer the heaviest step took 9 s and the heaviest single piece of all (the curvature of one body at the finest accuracy) 29 s. An old, busy computer may need ten times that. The user does not have to wait that long and can cancel from 2 s on. Commands without progress (the export to STEP, for example) have the 300 s for the whole.

When the limit expires, the client stops the engine, and the text names the piece (“made no progress on model.sync … (last report: steps, 211 of 545 finished …)”). After two such cases with the same content the `HangGuard` refuses it (`HC-MAIN-026`, `HC-FILE-007`). A frozen engine is found independently by the liveness check of the main process (`pingTimeoutMs`, 5 s). After a cancel by the user the 3 s of `cancelGraceMs` apply; a `progress` message does not end that grace.

**Display.** `EngineClient.getBusy()` gives the last state as `progress`; `busyNoticeText` (`app/src/screens/main/engine-busy.ts`) appends it to the notice (“Step 212 of 545”).

**Tests.** The engine with test commands waits before steps when `HALFCUBE_TEST_SLOW_STEPS` is set: `300` means 300 ms before every step that is built, `f7=300` only before that one. A cancel is ignored meanwhile, as in a long kernel operation. With it `tests/unit/engine/progress-native.test.ts` checks that a long rebuild goes through and that a hanging step is found; `engine/tests/unit/features/progress_test.cpp` checks the sequence of reports.

## 6.7 Message size and `answer_too_large`

A message between page and engine consists of a JSON header and, where needed, binary data (payload). The limits are protocol constants: `maxHeaderBytes` = 268,435,456 (256 MiB, in both directions) and `maxPayloadBytes` = 1,073,741,824 (1 GiB). The header may be this large because the answer of `model.sync` names every face, edge and corner of every body, about 450 bytes per face of a box; 256 MiB cover the faces `maxImportFaces` allows (so the description of the constant in `protocol/engine-protocol.json`). The main process does not parse a header above 1 MiB (`MAX_READ_CHARS` in `desktop/src/engine-host.ts`): it reads type and request from the first characters and passes it on. Only the answer to a request of the page may be that long; any other message of that size ends the engine with a report.

- **Answer too large (engine).** `Engine::sendJson` (`engine/src/core/engine.cpp`) checks header and payload before anything is sent. If one part is larger, nothing goes out: the command has been carried out, the engine goes on, and the answer is the error `answer_too_large`. It carries the field `answer` (type `AnswerSize`): `part` (`header` or `payload`), `bytes` (the size) and `allowed` (the limit). The app reads it in `EngineCommandError.answer` (`app/src/engine/errors.ts`).
- **Request too large (app).** `checkFrameSize` (`app/src/engine/frame.ts`) refuses before anything is sent (`EngineRequestTooLargeError`); the engine sees nothing of it.
- **Display.** `tooLargeForMessage` turns both into `{ direction, bytes, allowed }`. `ModelSync.onTooLarge` reports it at most once per document state. The main window shows it as `HC-MAIN-051` with the heading "Model not shown: it is too large" (texts `engineWatch.tooLarge.answerText` and `requestText`). The 3D view keeps the state before, the document stays unchanged, nothing is saved.
- **Not readable.** The engine answers a message that is not valid JSON with `bad_message`. The client writes the `id` as the last field; when it stands at the end of the message, the answer names it in `replyTo` and the waiting request ends with this error. `ModelSync.onUnreadable` reports `bad_message` and `bad_document` at most once per document state, the main window shows it as `HC-MAIN-055`.
- **Half characters.** A JavaScript text can hold half of a character (a lone surrogate), JSON for the engine cannot. Texts are therefore shortened only with `shortened` (`document/text.ts`, whole characters), commands take half characters out, `documentProblems` refuses them. As the last safety net `DocumentStore.commit`, `serializeDocument` and the client replace them by U+FFFD.

## 6.8 Saved steps: `model.saveSteps` and `model.loadSteps`

Source: `protocol/parts/model/saved-steps.json`, the answers `saveStepsResult` and `loadStepsResult` and the constant `maxSavedStepsBytes` (512 MiB) in `protocol/engine-protocol.json`.

| Command | What it does |
|---|---|
| `model.saveSteps` | Returns the results of the steps the last `model.sync` used, as bytes in the payload (`saveStepsResult`: `file`, `revision`, `steps`, `timeMs`). Nothing in the engine changes. It gives way to every newer command: as soon as one is waiting, it stops and answers `cancelled`. More than `maxSavedStepsBytes` is `limit_exceeded` (`savedStepsBytes`). |
| `model.loadSteps` | Hands the engine these bytes before the first `model.sync` of a document (`loadStepsResult`: `steps`, `timeMs`). The next `model.sync` that gets to its end takes the result of a step from there when its key is the same and the steps it was built from came from there too; everything else is built as always, and what was not taken is forgotten. So loading never changes a result, only the time. Foreign, damaged or changed bytes are refused with `bad_message`, and nothing is kept. |

The engine itself reads and writes no file; the bytes go through the main process (7.3.1, 43.4, 51.6).

# 7 Engine: the register of step kinds

Every step kind of the timeline (`sketch`, `extrude`, every later one) is a module under `engine/src/features/`. `Model::sync` (`engine/src/model/model.cpp`) knows no kind any more: it builds the timeline in order and asks, for each step, the kind that belongs to its `type`.

## 7.1 The interface `FeatureKind`

Source: `engine/src/features/feature.hpp`. A kind is a class with a default constructor that derives from `FeatureKind`:

| Method | Job |
|---|---|
| `type()` | The protocol word of the kind (`"sketch"`, `"extrude"` …). Steps are dispatched by it. |
| `buildsBodies()` | Whether the results are bodies with display meshes. The rebuild then adds the display accuracy to the key. Default: yes. |
| `check(f, scan, path)` | Once per document, before building: structure of the step, references to earlier steps and bodies, limits. Throws `bad_document` (through `scan.bad`) or `limit_exceeded`; the whole `model.sync` then fails. Bodies the step creates are reported with `scan.create`. |
| `needs(f, ctx)` | The earlier steps the step cannot exist without: the sketch of a region, the step that makes a body the step reads or changes (`ctx.creatorOf`), the step whose id a face name starts with (`stepOfName`). Steps that only changed a body earlier do not count. If one of them is suppressed, the step counts as suppressed. |
| `key(f, ctx)` | The cache key from everything the step resolves at this point. Equal key, equal result. What `key` resolves (a plane, a face) it hands to `build` as a `Resolved`. |
| `build(f, ctx, resolved)` | Builds the step and returns a `StepOutcome`: `status`, the bodies it creates or changes (body id and `BodyShape` with names), the bodies it ends (`ended`), and data for later steps (`StepData`, for example the regions of a sketch). |

`StepContext` is the view of the running rebuild: the document, the path of the step, the display accuracy, the cancel check (`cancelled()`), earlier steps (`step(id)`, `data<T>(id)`, `failed(id)`), bodies as the steps before left them (`body(id)`), and `stateKey(body)` for keys.

Rules the rebuild enforces:

- A step with state `error` has no bodies and ends none; otherwise the rebuild ends with `internal`. A failed step leaves every body as it was.
- The keys of existing kinds never change for existing documents: the mesh key of a body is the hash of the key (`hashOfKey`, SHA-256), and the app keeps an unchanged mesh by its key. Should the way keys or their hash are made change after all, `kLayout` in `cache/step_memory.cpp` is raised; results saved before are then discarded silently and built again. The same goes for the mesh: should the same body be meshed differently at the same tolerance, `kMeshRevision` in `kernel/surface_mesher.hpp` is raised; the number is part of the identity of the saved steps, not of the mesh key. Keys of other steps, the mesh key and saved results always hold this hash, never a shorter one: two keys with the same hash would silently give one step the result of another.
- A kind that reads earlier steps puts the hashes of their keys (`StepRecord::keyHash`, `BodyState::stepKeyHash`) into its own, so a change further ahead reaches it.

## 7.2 Registering: `HC_REGISTER_FEATURE`

A kind registers itself in its own file, at the very end, outside every namespace and at the start of a line:

```cpp
HC_REGISTER_FEATURE(extrude, hc::features::ExtrudeKind)
```

The macro defines the function `hcRegisteredFeature_<name>()`. The register list is made at build time: `engine/CMakeLists.txt` collects `engine/src/features/*.cpp` (`file(GLOB … CONFIGURE_DEPENDS)`), `engine/cmake/FeatureList.cmake` reads the `HC_REGISTER_FEATURE(…)` lines from them and writes `feature_list.inc` (one line per kind, sorted by name, rewritten only when its text changes). `engine/src/features/registry.cpp` includes the list. A kind that registers twice stops the build. Why a generated list and not static self-registration: the linker drops object files of a static library that nothing refers to, and the kind with them.

A new kind therefore changes **no** shared file of the engine. The test files are the exception: `engine/CMakeLists.txt` lists them one by one (section `halfcube-engine-tests`).

## 7.3 What the rebuild does for every kind

`Model::sync` asks `check` for each step (once, up front), then `needs`, `key`, `build`, and takes care of what is the same for all kinds:

- **Rollback:** From `HalfCubeDocument.rollbackBefore` on nothing is built; the state is `rolledBack`.
- **Suppression:** A step with `suppressed`, or with a suppressed step in `needs`, is `suppressed` and not built; dependent steps get the problem `upstream_suppressed` naming the step where the chain starts.
- **Cache:** a few results per step, not only the one of the previous rebuild; `noCache` ignores it. Before writing to the cache `Model::sync` checks the cancel check once more (chapter 9). Details in 7.3.1.

### 7.3.1 The step cache

`Model` (`engine/src/model/model.hpp`, `model.cpp`) keeps a list of `CachedStep` per step, the most recently used result first. A step therefore also comes from the cache when a value goes back to an earlier state (undo, a slider moved back and forth); before, that recomputed.

- **Hit:** a result is taken when its key (`StepKey::text` and `reportOnly`) is equal. The key holds the keys of everything read, so any change before the step leads to another key and never to a stale result.
- **Dependencies:** every result remembers the entries the step read for its key when it was built or last taken (`CachedStep::serial` and `inputs`; `Rebuild` records every entry `step()` or `body()` hands out). A result never outlives them: when one is evicted or replaced, the result goes too (and what was built from it). Otherwise an input built again under the same key (other shapes) could meet a result that shares sub-shapes with the old input. A key that leaves an input out on purpose (a sketch on a face reads the body but counts only the frame and the edges) still hits when only the body changes; the result then depends on the entries it was last taken with. A second walk of the timeline (names decided by the order of the lists, section 34.5) builds every step again and so replaces the entries before as well: the earlier results of the steps after them go then.
- **Limits** (`CacheLimits`, `Model::cacheLimits`): at most 4 results per step (the latest included) and a memory budget of 256 MiB for all earlier results together; beyond it the least recently used goes first, whichever step it belongs to. The latest result of every step does not count and is never evicted for the limits; with a budget of 0 the cache behaves as before (one entry per step).
- **Size** (`estimatedBytes`): display meshes exactly (their buffers), shapes estimated from faces, edges, vertices, the poles of spline geometry and the triangulations stored on faces, plus names, keys and status, the data a step publishes (`StepData`) as a flat 16 KiB. Sub-shapes an entry shares with others count for each of them, so the sum is high rather than low.
- **Held entries:** what the running walk of the timeline settled is never evicted (`CachedStep::walk`): the rebuild, the bodies of the answer and `bodyStep_` (analyses and measuring after the sync) point into them. Entries live in a `std::list`, so their addresses stay while others come and go.
- **Cancel and crash:** a step goes into the cache only after the cancel check behind `build` (as before); a cancelled sync leaves only finished results, and the limits hold then too, because they are enforced whenever a result is stored. A restart of the engine (watchdog, crash) empties the cache; the app sends the document again.
- **Measured** (Release, development PC, 2026-12-12, `engine/tests/unit/features/step_cache_test.cpp`): a plate with 20 holes, its outer edges rounded with radius 2 → 3 → 2 → 3 → 2 before two heavy steps (fillet and chamfer on the 20 holes): 524 to 595 ms per step back before, 3.0 to 3.3 ms after (three runs each, old and new build alternating); an estimated 2.4 MiB for the three earlier results of this model.

Tests: `engine/tests/unit/features/step_cache_test.cpp` (back to an earlier value byte for byte from the cache, a change before misses and gives what a fresh engine gives, the bound per step, the budget evicting the oldest and what was built from it, names decided by the order of the lists on a hit, a cancel at every point, timing).
- **Body state:** The bodies come from the `components` of the document, no longer from the `newBody` extrusions. Every step reads every body as the steps before it left it. Bodies a step ends are in `ModelResult.endedBodies`.
- **Display:** the mesh of every body that is still there at the end, and the result.

**Beyond program starts (`engine/src/cache/step_memory.*`).** `saveSteps` turns the results of the steps into bytes, `loadSteps` reads them back; `Model::saveSteps` and `Model::loadSteps` call them. For every step whose result holds shapes, the bytes hold: the bodies with their names and display meshes, the tool bodies later steps may ask for, the status and what the result was built from (`builtFrom`). Not saved (`savable`) are steps that only publish numbers (sketches, planes, axes; they are quick to build again), steps that bring in a file (mesh, STEP/IGES) and everything built on them. A result is found by the hash of its key (`hashOfKey` of `StepKey`); the key text with the names the user gave is not in the bytes. A changed step has another key and never gets an old result. The bytes come from outside and are checked as such: every count and reference against what is there, every name against its part, every buffer of a mesh against its block, every body by the kernel's own check. If anything is wrong, the steps are simply built. The format only fits the same engine build: the main process seals the file with an identifier of the engine programs (51.6).

## 7.4 States and problems

| `StepStatus.state` | Meaning |
|---|---|
| `ok`, `warning` | Built, with or without a remark. |
| `error` | Failed; later steps that need it fail with `upstream_failed` or are skipped (`skipped`). |
| `suppressed` | Switched off, or dependent on a step that is (`upstream_suppressed`); not built. |
| `rolledBack` | Behind the marker; not built. |

## 7.5 Files

| File | Contents |
|---|---|
| `features/feature.hpp`, `feature.cpp` | `FeatureKind`, `StepContext`, `DocumentScan`, `Registry`, helpers (`makeProblem`, `exactNumber`, `hashOfKey`, `stepOfName`) |
| `features/registry.cpp` | The register list from the generated `feature_list.inc` |
| `features/sketch.cpp`, `sketch.hpp` | Kind `sketch`: resolve the plane (origin plane or body face), solve, regions |
| `features/extrude.cpp` | Kind `extrude`: pull a region or a face up, new body or join |
| `features/combine_ops.cpp`, `combine_ops.hpp` | `combine(target, tool, CombineOp)`: join, cut, intersect with name carry and checks; for every kind that combines bodies |
| `model/profile_face.cpp`, `extrude_ops.cpp`, `face_geometry.cpp`, `mesh.cpp`, `shape_tools.cpp`, `sketch_plane.cpp` | Kernel operations: the face of a region, the prism and its names, planes and edges of named faces, the display mesh, small helpers, the frame rule of the face sketch |

Tests: `engine/tests/unit/registry_test.cpp` (every step type of the protocol has exactly one kind in the register; the rebuild through the register gives the recorded answers byte for byte), `timeline_state_test.cpp` (suppression, marker, `noCache`, keys, ended bodies).

# 8 Engine: naming, carrying and resolving

Every face, edge and vertex of a body has a persistent name that the engine assigns itself. A step that refers to a part (the plane of a sketch, the face of an extrusion, later the edges of a fillet) stores that name. `engine/src/naming/` has two parts: **carrying** the names through an operation and **resolving** a stored name on the body.

## 8.1 Names

A name has the form `<step>:<role>[:<origin>]`, for example `f12:side:l7` or `f2:end`. The origin is always an identifier from the document (a sketch curve, a point group, the name of an input face), never a number of the kernel. If an operation cuts a part into pieces, each piece gets the name with `#1`, `#2` … appended, ordered by position (x, then y, then z). Pieces of pieces occur too (`#1#2`).

**Two parts with the same name (`features/several_parts.*`).** A step with several regions puts its tool body together from parts (`assembleParts`, `joinTouchingParts`). A part names its faces after its curves and points, so two parts of one step can carry the same name (for example two cells of a grid that meet only at a corner). The parts are first put together with their plain names, because stored references depend on them. If that gives no body (a name twice, a lost name, a problem), it runs once more with the shared names told apart: a name that is still there twice gets the suffix `+<hash of the region key>` at the later part, before the piece numbers (`f2:end#1` becomes `f2:end+1a2b3c4d#1`). The key is made of the ids of the curves around the region, so the mark stays while only dimensions or the place in the list change. Every model that could be built with the plain names keeps exactly those; a region added at the end of the list leaves the names of the earlier ones as they are. The second run counts when it has a body, otherwise the first.

## 8.2 Carrying (`naming/carry.hpp`)

Every operation delivers its own history (what it removed, what became of each input part). The names travel over that history onto the result; `BRepTools_History::Merge` is never used, chaining across steps is the engine's own business. The rules hold for every operation that changes a body:

- A part the operation leaves in place keeps its name.
- A part it cuts into pieces gives each piece its name with `#1`, `#2` … by position.
- Where parts of several inputs become one, the name of the input listed first wins (the body before the step's own parts, `carryBody`).
- A part the operation removes loses its name.
- Parts the operation makes from scratch are named after their neighbours (`nameTheRest`: `<prefix>:<names of the neighbours joined by |>`).
- A part that becomes whole again from all pieces of one split name gets the name without `#` back.

| Function | Job |
|---|---|
| `carryNames` | Carries the names of one kind of part over the history of an operation. |
| `carryBody` | The same for a whole body; names of the step last. If a part finds no name, the step fails (`NamingLost` → `kernel_failed`) instead of inventing one. |
| `unifyPass`, `mergeSameDomain` | Merge faces on one surface and edges on one curve, only where a face of the body meets one of the tool (names start with `<step>:`) or two pieces of a split face meet again. |

Open observation: the names from `nameTheRest` contain the piece numbers of the neighbours (`f7:edge:f2:side:l1#1|f7:side:l14`); `baseName` cuts at the first `#`. Becoming whole again could merge such names. To be checked as soon as fillet and chamfer name edges.

## 8.3 Resolving (`naming/resolve.hpp`)

At every rebuild the stored name is looked up on the body as the steps before left it. There are exactly four rules, in this order, and nothing else:

1. **A part carries exactly this name:** it is the part.
2. **No part carries the name, but there are pieces of it** (the name with `#1`, `#2` … appended, also pieces of pieces): a reference to a **set** (`RefUse::Set`, for example the edges of a fillet) takes all pieces, because together they are the whole former part. A reference to **exactly one part** (`RefUse::Single`, for example the plane of a sketch or the face of an extrusion) takes the piece only if there is exactly one. Otherwise it fails with `reference_ambiguous` and names the pieces.
3. **Neither, but the part or pieces of it went into other parts** when parts of the body became one (`Named::absorbed`, see 34.5): those take its place, a set all of them, a single reference the one only if there is exactly one, otherwise `reference_ambiguous`.
4. **Otherwise** the reference is lost (`reference_lost`).

Nothing is guessed: no part is chosen by position, shape, size or similarity, and a reference never moves to another part by itself. A failed reference stays in the document as it is until the user chooses the part again.

| Part of `resolve.hpp` | Job |
|---|---|
| `NameIndex(parts).resolve(name, use)` | Returns a `Resolution`: `Found` (with the part or parts), `Ambiguous` (with the names of the pieces) or `Lost`. |
| `NameIndex::shortestName(part)` | The name a **new** reference to the part stores: its name without trailing piece numbers if that shorter name resolves to the part as the only piece, otherwise its full name. It stands as `refName` in `BodyFace` and `BodyEdge` when it differs from the name. Piece numbers follow position and change when something changes further ahead; a reference keeps them only if it cannot do without. |
| `referenceProblem(resolution, site)` | Turns a reference that was not found into the problem `reference_lost` or `reference_ambiguous` with `refs` (body, name) and `Problem.reference` (step, field, name, pieces). Nothing for a found reference. |
| `isPieceOf(candidate, name)` | Whether `candidate` is a piece of `name` (`f2:end#1` yes, `f2:end1` and `f2:end#1:l3` no). |

A step whose reference fails is `error` and has no bodies. A sketch whose plane is lost has no frame and no projected geometry. If the step that makes the name fails in the same rebuild, the dependent step fails with `upstream_failed` instead of `reference_lost`.

## 8.4 In the app

- `app/src/model/reference-names.ts`: `referenceName(part)` is the name a new reference stores (`refName` or `name`); `isNamedBy(part, stored)` says whether a stored name means a part.
- `app/src/steps/extrude/extrude-reference.ts`: `inputReference(state)` recognises from the engine's answer (code and `Problem.reference`) whether the input of a step is lost or ambiguous. The pieces of an ambiguous input are marked in the view, never chosen (`pieceFaces`). "Choose again" only empties the field (`ExtrudeCommand.repick`); the stored reference stays until the user clicks a part.
- The choice of the plane of a sketch maps `reference_lost` and `reference_ambiguous` to the refusals `notFound` and `ambiguous` (`screens/main/sketch-plane-pick.ts`); the sketch has no surface in the style of the dialog frame yet, its repair is "Choose sketch plane again".
- Analyses resolve their targets in the engine; a lost or ambiguous target is reported as missing. The full name stays stored; the lookup accepts name and `refName`.
- Regression frame: `engine/tests/unit/naming_regression_test.cpp`. Every case builds a model, changes something before the named parts and expects the same names or a named failure (`reference_lost`, `reference_ambiguous`, `upstream_suppressed`). Every new kind brings its cases. The closed set (a plate with a hole, a fillet and a chamfer, sketch dimensions changed) and its counterpart in the real program are in 46.1.

# 9 Engine: cancelling inside OCCT

A cancel (`cancel`) acts on the running command through the cancel check (`CancelCheck`, two atomic reads, no lock). The algorithms of OCCT do not check it by themselves; they ask a progress indicator (`Message_ProgressIndicator`) whether to stop. `engine/src/kernel/interrupt.hpp` and `interrupt.cpp` provide that indicator for one piece of work. `findRegions` asks the cancel check itself, before every pair with a general curve and in every stage after that.

## 9.1 `kernel::Interrupt`

| Method | Job |
|---|---|
| `Interrupt(cancelled)` | With the cancel check of the command. An empty check means: cannot be cancelled; the ranges are still valid. |
| `range()` | The `Message_ProgressRange` for the next OCCT call, one range per call. The `Interrupt` must outlive the call. |
| `stopped()` | Whether to stop. The first answer `true` is latched, so that OCCT and the caller see the same answer to the end. |
| `throwIfStopped(what)` | Throws `EngineError` with the code `cancelled` ("<what> was cancelled.") when `stopped()`. |
| `polls()` | How often OCCT asked (measurements and tests). |

## 9.2 Where it is used

- **Booleans** (`combine` in `features/combine_ops.cpp`): `BRepAlgoAPI…::Build(range)`.
- **Mesh** (`model/mesh.cpp`): `kernel::meshSurfaces` with `range` (`kernel/surface_mesher.cpp`). Edges, planes, cylinders, spheres and faces that end in a tip are meshed by OCCT; on cones, tori, free-form surfaces and extruded or revolved curves the points inside the face follow the curvature, and every triangle is checked against the surface. In addition one query per face, in the search for the point of a face (`planeOfFace`, before every row of 32 grid cells and before every edge of the fallback search) and every 256 edges.
- **`Model::sync`:** one more query before writing to the cache.

After **every** OCCT call with a range the caller asks `throwIfStopped` before it reads the result. A stopped call returns an unfinished result (a boolean with errors instead of a shape, a mesh with some finished faces) that OCCT reports like an ordinary failure. This way a stopped call never becomes a `kernel_failed`, never a step result and never a cache entry: the command ends with the error `cancelled`.

**The mesh is set back.** The mesher writes the triangles of each face into the shape itself as soon as the face is done, also half-finished ones when the break comes inside a face. The shape is a cached step result whose faces earlier and later body states share, and the next call takes every matching triangulation for complete. `MeshWrites` (`mesh.cpp`) therefore records, before meshing, what OCCT writes into faces and edges (triangulations, edge representations, state flags) and restores it exactly after a cancel. After that the same work gives the same bytes as without a cancel (`engine/tests/unit/kernel_cancel_test.cpp`).

## 9.3 What cannot be cancelled from inside

`BRepPrimAPI_MakePrism` (pulling up), `BRepCheck_Analyzer` (417 ms for a plate with 625 holes), `BRepGProp` (volume and surface), `ShapeUpgrade_UnifySameDomain` (merging) and the preparation of the Delaunay triangulation in the mesher take no range. The caller asks `throwIfStopped` after them. What takes longer is still caught by the time limit of the main process: 3 s after the answer `cancelResult` with `state: "running"` it restarts the engine (`cancelGraceMs`).

Measured on the development PC (test case `kernel cancel: a cancel that reaches the engine …`, which prints the times as a message; single values not re-measured here): a cancel in a join or in the mesh typically arrives after 18 to 160 ms, the worst case was 1.86 s for a plate with 625 holes. The limit of 3 s stays.

The search in `planeOfFace` runs at every new mesh and every face extrusion. It prepares the face once (`BRepTopAdaptor_FClass2d`: every wire as a polygon with its own box), tests the cells of the 32 × 32 grid ordered by their distance to the area centre and stops at the first cell on the face (confirmed by the exact `BRepClass_FaceClassifier`); before, every one of the 1024 cells was classified against every edge (2.7 s for 625 holes on the development PC, measured 2026-12-12; now 21 ms, the same point). A face no cell falls into (a thin sliver) gets a point one step beside the middle of an edge of its outer wire (at most 32 edges, steps of an eighth of the face size, each time a quarter of the step, down to 100 × the tolerance); before, the point stayed the area centre, off the face. The search can be cancelled (before every row of 32 cells and before every edge of the fallback); the measurement and the comparison with the old procedure are in `engine/tests/unit/plane_of_face_test.cpp`. No cache per face is built: the model has no key that safely fixes the shape and place of a face, and the search is now fast enough that one does not pay off.

## 9.4 Meshing on several cores

`meshBodies` (`engine/src/model/mesh_bodies.*`) meshes the bodies of a rebuild at the same time as far as they have nothing in common; `runOnWorkers` and `workersFor` (`engine/src/core/workers.*`) provide the threads: the cores of the machine less one, at most 16, never more than pieces; where there are no threads the caller does the pieces one after the other. Every body gets the same mesh to the last byte as when meshed one after the other, because the mesher writes the triangles into the faces and edges and takes over what it finds there: bodies that share a face or an edge (copies of a pattern, moved bodies) stay on one thread, in their order. The calling thread does no piece itself: it waits, and only it asks the cancel check and reports the progress, so neither has to be safe for several threads. `meshBodies` returns the times split into meshing and preparing the answer (`MeshTimes`). If several bodies fail, the error of the first counts; the finished bodies are stored before.

# 10 App: the register of step kinds

The app asks everything that is not the kind's own business (symbol, name in tree and timeline, whether it makes a body, which bodies it reads or changes, what it depends on, where its tool sits) in the register `app/src/steps/registry.ts` instead of writing `if (type === "extrude")` in shared code.

## 10.1 One folder per step kind

```
app/src/steps/<kind>/
  index.ts    default-exports the descriptor (defineStep)
  ui.tsx      default-exports the UI module (defineStepUi)
  …           command, dialog, form, messages of the kind
translations/de/steps/<kind>.json, translations/en/steps/<kind>.json
```

`registry.ts` collects `steps/*/index.ts` with `import.meta.glob`; the folder is found by being there. The collection is made on first use, not when the file loads (the modules of the folders import code that imports `registry.ts` again). The list is sorted by `type` and does not depend on the order of the files. Two descriptors with the same `type`, or a module without a descriptor, stop with a message that names the type or the file.

`StepDescriptor` (`defineStep<ExtrudeFeature>({ … })`):

| Field | Job |
|---|---|
| `type`, `is(feature)` | The protocol word and the type guard of the kind. |
| `glyph`, `label(feature)` | Symbol and name in tree and timeline. |
| `glyphOf(feature)` | Optional: the symbol of a single step when it depends on how the step was made (pattern: one per layout; construction plane: one per method). Without the field `glyph` applies. `glyphOfStep` in `registry.ts` asks for it. |
| `makesBody(feature)` | Whether the step makes a new body of its own. |
| `affectedBodies(feature)` | Bodies the step works on without making them (the face it pulls up; the body it joins into). A failure of the step also shows at these bodies in the tree. |
| `needs(feature, doc)` | The mirror of the engine's `FeatureKind::needs`: the steps that are deleted with it and whose suppression suppresses it. |
| `changesBodies(feature)` | Bodies whose shape the step changes (a join), as opposed to those it only reads. |
| `defaults` | Start values; a length starts at 10 mm. |
| `toolbar` | Place and words of the tool in the toolbar (chapter 12). Without the entry the kind has no tool of its own. |
| `subSteps(feature, text)` | The inner steps the timeline shows under the step (only the sketch). |
| `defineCommands(registry)` | The commands of the kind in the command registry (the names that the command interface, shortcuts and tests call). |

For a kind whose folder does not exist (a document of a newer version), `stepFor` returns the stand-in `unknownStep`: shown plainly, with a warning symbol and its own name, touching no body. It never throws; engine and document check say what is wrong with the step.

## 10.2 The UI module

`steps/<kind>/ui.tsx` default-exports `defineStepUi({ type, useCommand })`. `useCommand(context)` is a React hook that runs the kind's function command in the main window: start from the toolbar, from the selection and by key, the choice in the view, preview, drag arrow, Esc, dialog. It returns a `StepCommandUi` (`start`, `edit`, `cancel`, `repick`, `draft`, `editingId`, `overlay` …). `ui-registry.ts` collects `steps/*/ui.tsx` separately from the descriptors, so that document and tree code can look a kind up without loading its React code. `use-step-commands.ts` calls the hooks of all kinds on every render in the order of the kinds; the main window only knows "a function command is running" and "these commands can be started".

## 10.3 Texts

The texts of a kind are in `translations/de/steps/<kind>.json` and `translations/en/steps/<kind>.json`, under their full key (`steps.<kind>.*`). No code is needed for that: the files are found by being there, and `npm run texts` takes new keys into the type (60.3). A text missing in one of the two languages fails the type check. Under `steps.*` there are also groups that are no step kind (`steps/timeline.json`: the texts for editing the timeline, chapter 14); only the key counts.

## 10.4 Why the document level stays per kind

`app/src/document/` knows the rules of the kinds without the register of the app. Every kind has a rules file there, `app/src/document/kinds/<kind>.ts`, written with `defineKind` (type `KindRules`):

| Field | Purpose |
|---|---|
| `refs(feature)` | Everything the step refers to, in the order of the document check. |
| `operation(feature)` | What the step does with its body (`newBody`, `join`, `cut`, `intersect`, the target bodies). Absent for kinds that make no body through this field (sketch, hole, rib). |
| `bodiesPerCopy` | Pattern and mirror: with `newBody` one body belongs to every copy. |
| `reconcileBodies` | Brings the bodies of a step in line with its values when their number follows the values (pattern). |
| `fieldSigns`, `plainLengths` | Sign rules of values by their path in the step, and lengths in mm that are plain numbers. |
| `problems(feature, check)` | Rules that the references cannot state. |

The table `KIND_RULES` in `kinds/index.ts` is written by hand. The compiler checks it against the union `Feature`: a kind without an entry, or an entry for a kind the protocol does not have, does not compile. `step-problems.ts` (called by `validate.ts`), `model-limits.ts`, `expression-bindings.ts` and `sketch-plane.ts` ask this table (`kindRules`, `fieldSign`); a new kind needs no code there. The checks of the extrusion are still in `extrude-input.ts`.

Reason for writing it by hand: six end-to-end specs, the scripts and the desktop process load modules of the app directly in Node, where `import.meta.glob` does not exist; a module that calls it fails when it loads. So the document level must not reach the register of the app (`steps/registry.ts`) from any of those paths. The guard test `tests/unit/steps/node-safe.test.ts` walks the imports of those entries (type imports do not count) and names the chain that reaches a module with `import.meta.glob`.

## 10.5 What is still tied to the kind Extrude

The new kinds of the body steps go ways of their own and need none of this: every one has a file `<kind>-start.ts` in its folder with a function `<kind>ContextOf(model, t)` (for example `coilContextOf`, `holeContextOf`). It takes the store and the preview from the editor host of the model (`app/src/model/preview-host.ts`) and gives the context from which `start<Kind>Editor` and `edit<Kind>Editor` (for example `startCoilEditor`) build the editor of the kind. The step name of the kind is in its texts under `steps.<kind>.stepName`.

Still tied to the kind Extrude are: `HalfCubeModel.startExtrude`, `startFaceExtrude` and `editExtrude` (`app/src/model/editors.ts`), `FeatureNames.extrude` (`model/texts.ts`) and `DevHooks.extrude` (`screens/main/main-model.ts`). The sketch keeps its special treatment in `screens/main/tree-model.ts` and `kind !== "sketch"` in `Timeline.tsx`, because it is the only kind with inner steps.

# 11 App: sketch shapes and drawing tools

Two more registers, by the same pattern: one file per entry, found by `import.meta.glob`, checked at load (duplicate ids stop it).

## 11.1 Sketch shapes

A **shape** says which points, curves and constraints a drawn shape puts into the sketch (line, rectangle, circle). The editor (`model/sketch-editor.ts`) opens a draft, lets the shape fill it, records the one sketch step, solves and commits the result.

- Folder: `app/src/model/sketch-shapes/<shape>.ts`, register `model/sketch-shape-registry.ts`.
- A file default-exports a `ShapeModule`: `id`, `step` (the kind of the sketch step the editor records and that names the shape, for example "Rectangle 2") and `build(draft, input)`. `build` throws `Invalid` when the input makes no shape.
- The input is typed by the id: the module adds its entry to `ShapeInputs` from its own file (`declare module "../sketch-shape.ts" { interface ShapeInputs { arc: ArcInput } }`). Then `editor.addShape("arc", input)` is checked, and no shared list changes.
- The draft (`ShapeDraft`) offers new ids (`id(kind)`), points (`newPoint`, `point(input)`), lines, constraints and dimensions; `sketch` may also be filled directly.
- A new shape needs a part of the protocol (`protocol/parts/sketch/sketch.json`: sketch step kind), a check in the document and a value in `SubStepKind` (`screens/main/timeline-model.ts`); the commands in `commands/builtin-sketch.ts` call `editor.addShape(id, input)`.
- A shape can also describe itself as a command (`command`), rule what deleting its elements does (`removal`) and ask for a normal form of its sketch (`normalize`); `ShapeDraft` knows all curve kinds, `Invalid` can carry a code. All of it is in 20.1.
- A shape only adds. What changes, replaces and removes (trim, fillet, offset, move) is a **modify module** with a register of its own in the same pattern (`model/sketch-modify/<module>.ts`, `model/sketch-modify-registry.ts`); it is in chapter 23.

## 11.2 Drawing tools

- Folder: `app/src/screens/sketch/draw/<tool>.ts`, register `screens/sketch/draw-registry.ts`.
- A file default-exports a `DrawToolModule`: `id`, `glyph`, `draws` (whether it draws geometry: then it gets the square pointer with symbol and snaps to the snap points of curves), `order` (order in toolbar and menus), `toolbar` (group and whether it has a button of its own), `repeatable` (whether the Space bar switches the tool on again, chapter 16; **mandatory**, the register stops at load if a module does not say `true` or `false`) and `create(ctx)`, which returns the state machine of the tool (`Tool`). A tool's key is not in the module but in the key map (chapter 41).
- The id enters the type `DrawToolId` from the tool's own file (`declare module "../tool.ts" { interface DrawToolIds { circle: true } }`), so do the hints (`DrawPromptIds`).
- The toolbar of the tab "Sketch" (`SketchToolbar.tsx`) builds its groups from this register, with the same rules as the tab "Body" (chapter 12). The constraints are still built-in tools (`BuiltinToolId`).
- The test `tests/unit/sketch/sketch-cursor-session.test.ts` expects exactly today's drawing tools; with a new one it has to be adjusted deliberately.
- Tools with a fixed number of clicks inherit from `MultiPointTool`, a spline ends with `Tool.finish`, and `toolbar.family` orders the group menu by kind. The details are in 20.2.
- The modify tools live in the folder `app/src/screens/sketch/modify/<tool>.ts` (second glob in `draw-registry.ts`), with `toolbar.group: "modify"`, `draws: false` (they show the normal arrow, not the drawing pointer) and `repeatable: true`. They call their modify module through `modifyThrough` and ask the engine through `curveOpsThrough` (chapter 23).

# 12 App: the dialog frame and the toolbar

## 12.1 The dialog frame

`app/src/ui/feature-dialog/` is the shared frame of all function dialogs. A kind supplies its **fields as data** (`FieldSpec`, `types.ts`); the frame draws them in the one look of all function dialogs (one row per field, the name on the left, the control on the right) and never writes the scaffold of a row.

| Part | Job |
|---|---|
| `FeatureDialog.tsx` | The floating window with corner tab (the close button forms the top-right corner, `ui/CornerTabFrame.tsx`), head (symbol, title), one row per field, a message line under the fields with room for the longest possible message from the start (`messageReserve`, two lines if not given), **Cancel** and **OK**. Confirms on Enter. No row moves when a message, a hint or a problem comes or goes. Head and buttons stay in place, the rows between them scroll (below). `FeatureDialogPanel` and `PickHint` for the message with failure box and the hint bar of the choice. |
| `../CornerTabFrame.tsx` | The corner tab of every window, dialog and notice (one component, one class): `CornerTabFrame` is the frame (closed 1 px outline, card radius), `CornerTabHeader` the header row in which the tab is a flex item (the title wraps to its left, content never runs under it). `kind: "close"` draws the X (window, dialog), `kind: "delete"` the trash can (card, tile; the caller asks in its own dialog). With `line` a separator line runs under the header; the tab is then as tall as the header (at least 48 px), ends on the line and is square at its bottom left, otherwise it is rounded a little there. `stretch={false}` keeps 48 px on a card whose content grows. Filled with `destructive` and `onDestructive`; hover is lighter in the dark theme. The button's name names the object (`common.closeWindow`, `common.closeNotice`). Tests: `tests/unit/ui/corner-tab.test.ts`, `tests/e2e/specs/corner-tab.spec.ts`. |
| `failure.ts` | `FeatureFailure` (`headline`, `reason?`, `code`, `details`), `failureBlocks` (the reason first, then the details), `failureReserveOf` (the texts for the room of the folded box that is kept free). All kinds, Pattern too, hand in their message as a `FeatureFailure`. |
| `fields.tsx` | The field kinds: `NumberField` (length, angle, number; a `ValueField` with formulas), `PickField` (selection field), `ChoiceField` (choice), `OperationField` (new body / join / cut / intersect), `CheckField`. |
| `types.ts` | `PickKind` (`profile`, `face`, `edge`, `body`, `axis`, `plane`, `point`), `FeatureOperation`, the field types. |
| `keys.ts` | Key rules: Enter confirms (except on a plain button), who takes the keyboard (`useTakeKeyboard`: when opening and when the choice changes, never from a text field outside the dialog), Esc (`useEscapeToCancel`: for the whole command, also before the window opens). |
| `number.ts`, `validate.ts`, `operation.ts`, `pick.ts`, `defaults.ts` | Reading a number field with the names of the document, checking the fields, offering the operations, the text of a selection field, `FEATURE_START_LENGTH` (10 mm). |

**"Reference lost" in the frame:** A `PickField` with `lost: { onRepick, kind, text?, tip? }` draws itself red with the symbol of the broken link (`linkOff`, `ui/glyphs/reference.ts`), the text "Reference lost" (for `ambiguous` "Ambiguous: N pieces") and the button "Choose again". `data-lost` and `data-lost-kind` tell the reader of the DOM. The frame only draws; what is lost and what "Choose again" does is decided by the command of the kind.

**A message under the window:** A kind hands the `FeatureDialogPanel` a `FeatureFailure`. `headline` says briefly what failed ("No preview possible", "Coil not applied"), and never the reason. `reason` is the reason in plain words, `code` the label (`HC-<KIND>-<PROBLEMCODE>`, `…-ENGINE` when the engine failed, `…-INVALID` when an input was refused), `details` the rest (the lead sentence, the engine's own line as a `copyOnly` block). `ErrorNotice` (`app/src/ui/ErrorNotice.tsx`) shows the headline with the code in brackets and the arrow "Show details" / "Hide details". Behind the arrow the reason is the first paragraph, then the details (`failureBlocks`). "Copy" puts the whole text on the clipboard (`buildErrorText`, `ui/errorText.ts`: headline, all blocks including the `copyOnly` blocks, code, version, environment, time), also while the details are folded. Pattern works like the other kinds. One special case: if the document check refuses the values and the dialog has no words of its own for it (`InvalidReason` with `kind: "document"`), the message line in the window says the reason in the language of the interface (`invalidWords`). The sentences of the check itself (English, with paths in the document) are only in the copied text: `invalidFailure` in `app/src/steps/pattern/pattern-messages.ts` puts them as a `copyOnly` block under `HC-PATTERN-INVALID`, and the unfolded box does not show them.

**Room and scrolling:** The window is 372 px wide, stands top left in the view under the context badge and never grows taller than the room `FeatureDialogPanel` leaves it. The head with the title and the buttons **Cancel** and **OK** stay in place, the rows between them lie in a `ScrollArea` (`app/src/ui/ScrollArea.tsx`). Its bar lies over the content and takes no room; it appears only when there is something to scroll, while scrolling, on hover and while dragging. A negative margin with equal padding puts its thumb at the edge of the window. Under the window `ErrorNoticeReserve` keeps the room of a folded notice free from the start (invisible, as tall as the longest possible text; the kinds name their headlines with `failureReserve(t, kind)`, in the language of the interface). The window shrinks for it, and nothing jumps when a failure comes or goes. If the room under the window does not suffice for unfolded details (less than `LEAST_DETAILS_ROOM`, 88 px), the notice grows upwards over the lower part of the window, and its details scroll inside it.

**The message line in the window:** Under the fields (under the field that `messageAfter` names, otherwise under the last) stands the line with the hint or with the reason why OK is off (`message`). From the start it has the room of the longest message the kind can show: the kind lists all its hints and refusals in `messageReserve`, and the texts lie invisible in the same cell, so no message moves a row. What every number field says about a text it cannot read comes from `quantityReserve` (`app/src/steps/common/message-reserve.ts`); it counts all formula errors too (`expressionReserve`), because they appear while the user types. Pattern puts its list together in `patternMessageReserve` (`pattern-messages.ts`): the hints of all three layouts, the errors of the count fields and `quantityReserve` for length and angle.

**What stays with the command of the kind:** the preview of the values through `model.sync` and the one undo step at OK. The frame only calls `onConfirm` and `onCancel`.

## 12.2 The toolbar register

`app/src/screens/main/toolbar-registry.ts` (types in `toolbar-types.ts`). A toolbar knows no tool by name; the row is made from the register.

- **Groups:** tab "Body": `create`, `modify`, `construct`, `inspect`, `insert`; tab "Sketch": `create`, `modify`, `dimension`, `constraints` (`TAB_GROUPS`). A group without a tool is not shown.
- **Registering a tool:** A step kind puts it in with `toolbar` in its descriptor (`{ group, rank, button, repeatable, label, tip }`); it then starts the function command of the kind (`stepTool`). A tool that is no step kind (new sketch, an analysis, a measurement) is a module `screens/main/toolbar/<name>.ts` that default-exports `defineToolbarTools({ id, group, rank, button, repeatable, glyph, label, state, … })`.
- **`repeatable` is mandatory:** Every tool says whether the Space bar may start it again (`ToolbarSlot.repeatable: boolean`, chapter 16). `buildToolbarTools` stops if a module does not say it; for a step kind the type enforces it. `true` is for a tool that starts a command of its own (a function, a new sketch), `false` for one that only opens a menu or chooses something (`toolbar/analysis.ts`).
- **Button and focus:** The button components `Tool`, `MenuTool` and `CompactTool` in `Toolbar.tsx` set `onMouseDown={releaseFocusOnPress}` (`app/src/ui/pointer-focus.ts`). A mouse click does not leave the focus on the button, or the button would take the Space bar for itself (chapter 16). Tab, focus ring, Enter and Space on the button stay untouched.
- **Limited buttons:** A group shows at most `MAX_GROUP_BUTTONS` (4) tools with `button: true` as buttons, a group of small buttons (the constraints) `MAX_COMPACT_BUTTONS` (8). All others stand in a menu that the name of the group opens (`layoutGroups`, `GroupMenu` in `Toolbar.tsx`). A group in which no tool carries `button` still shows the first one (never only a name).
- **One row at every width:** when the words of a language need more than the width of the window, buttons move into the menu of their group until the row fits (`toolbar-fit.ts`, pure): from `assembly` first, then from the other groups, the last one first, in a group the highest `rank` first; one button always stays. `useToolbarFit` measures the widths once per wording, screen scale and loaded font on the full row and only calculates after that, all before painting. So the result depends only on the width, not on the way there, and nothing flickers. The fixed widths (gap, padding, divider, chevron) are constants there and have to match the classes of `Group` and `GroupMenu`. While a tool of a menu is running, the name of the group is highlighted and the entry is marked. At 960 px this gives one row in all six languages (`tests/e2e/specs/toolbar-fit.spec.ts`). The sketch tab fits without it.
- **The group menu in columns:** `GroupMenu` (`Toolbar.tsx`) lays the sections out with `menuColumns` (`screens/main/menu-columns.ts`, pure, test `tests/unit/screens/menu-columns.test.ts`) in as few columns as the height under the button asks for. A section (a family) is never split, the order stays (first column down, then the next), the columns are balanced (`pack` searches the smallest column height by bisection). It works with fixed heights: an entry `MENU_ENTRY_PX` (32), an entry with a second line `MENU_ENTRY_WITH_HINT_PX` (46), a separator `MENU_SEPARATOR_PX` (9), the box `MENU_BOX_PX` (10) and the column width `MENU_COLUMN_PX` (296). The upper limit of columns is the number of sections and what the window width allows (`MENU_MAX_COLUMNS` is only the default of `menuColumns`; `GroupMenu` passes `Math.floor((window.innerWidth - 2 × MENU_MARGIN_PX) / MENU_COLUMN_PX)`). If even the largest number of columns does not suffice, the menu scrolls inside. The second line of an entry (`menuHint`, `toolbar-registry.ts`) is the reason a tool is blocked (`state.unavailable`); otherwise the tooltip, but only if it says something other than the name (without a key it equals the name and gives no line). `FloatingMenu.tsx` handles the keys: Esc closes the menu and stops the event (`stopPropagation`), Tab closes it, Up and Down run with `nextMenuIndex`, Left and Right change with `menuColumnStep` (`ui/menu-keys.ts`) to the next column and take the entry whose middle is nearest to that of the current one (entries that cannot be taken are skipped, a column without a takeable entry is passed over). The columns carry `data-menu-column`.
- **Planned tools:** One without `state` stays as a greyed-out entry with "Comes in a later version." (`toolbar/planned.ts`); when built, the entry moves to the descriptor of the kind and is deleted there.
- **Lock by a running command:** `commandRunning` ("Confirm or cancel the open function first.") locks tools that would get in the command's way, such as "Sketch".
- The tab "Sketch" (`screens/sketch/SketchToolbar.tsx`) builds its view with the same rules from the drawing tools (chapter 11) and draws them with the same group component.

# 13 App: expressions

The app calculates formulas; the engine reads only numbers. A value is a `Quantity` or `Scalar` with `value` (counts) and optionally `expression` (the text `value` was calculated from). A number without a formula has no `expression`: documents, mesh keys and files without formulas stay as they were.

## 13.1 Building blocks (`app/src/document/`)

| File | Job |
|---|---|
| `expressions.ts` | Tokenizer, parser (recursive descent) and evaluator with dimensional analysis. Pure functions, no `eval`: the text is only ever read here. Errors carry code, position and length and the message `expression.error.<code>`. |
| `expression-graph.ts` | Dependency graph over named values (parameters, dimensions `d0`, `d1` …, fields of steps): order of calculation (Kahn's algorithm), cycles, recalculation of what a change touches. All walks are iterative, so a long chain in a hostile file does not fill the stack. |
| `expression-input.ts` | What a value field does with the typed text: `parseValueInput` (length and angle), `parseScalarInput`. A number with a unit is still read by `quantity.ts` and stored without `expression`; only a real formula keeps its text. `NameScope` supplies the names and reports a cycle while typing. |
| `expression-bindings.ts` | Formulas in the document: `collectSlots` (every value that is named or has a formula), `settleExpressions` (calculates all formulas in the order of their dependencies and writes the results into `value`, in the same document, so in the same undo step), `documentScope` (the names for a field), `removalRefusal` (what prevents a value from disappearing that a formula needs), `recalculateOpened`, `expressionProblems` (the file check), `renameInFormulas`. |
| `parameter-names.ts`, `parameters.ts` | Names of the dimensions (`d` + number) and the parameters of the document (commands `parameter.add`, `.set`, `.rename`, `.remove`; the dialog "Change parameters" and the table commands are in 25.3). |
| `model/expression-texts.ts` | The words for refusals (`bindingRefusalText`) and the note after opening (`recalculatedText`). |
| `sketch-counts.ts`, `model/sketch-count-rebuild.ts` | Counts that follow a formula: the places of a pattern and the sides of a polygon (13.6). |

**The language of formulas:** grammar and rules are in the head of `expressions.ts` (precedence, numbers without a unit, trigonometry in radians, separators, names, limits: `MAX_EXPRESSION_LENGTH` 1000, `MAX_EXPRESSION_DEPTH` 32). The text of a formula is stored with the document unit written in wherever a number without a unit met a length (`pinBareLengths`: "d0 + 5" becomes "d0 + 5 mm"), so that it means the same when the unit is changed later.

## 13.2 When it is calculated

- The store (`document/store.ts`) runs `settleExpressions` on every `commit`. If a formula gives an error or a value not allowed for its field (length 0 of an extrusion, negative diameter, angle between two lines above 180°), the commit is refused. The editors call it first themselves, so that they can refuse before solving and before asking the engine.
- A sketch that is not open is not solved again when its dimensions follow a formula. Its stored point positions are only the start of the solver at the next rebuild, and the sketch is solved when it is opened.
- On opening (`files/flow.ts`, `replaceWith`) `recalculateOpened` calculates every formula; if a stored value differs, the formula counts, and `host.recalculated(count)` shows the note in the status line. The document counts as opened that way, not as changed. A document with a formula that cannot be calculated fails the file check (`expressionProblems`).

## 13.3 What the engine gets

`app/src/model/engine-input.ts`: `withoutFormulas(data)` removes every `expression` next to a number `value` (a parameter with its own text keeps it, the engine has always read it); `forEngine(command)` applies it to `model.sync` and `sketch.solve`. `model/engine-link.ts` calls it for every request. The engine thus sees only numbers: if a formula changes without its result changing, it is the same work for the engine (its cache is keyed by what is sent), and an engine that does not know the field yet still reads the document. `document.pack` and `document.unpack` get the formulas: they belong in the file. The engine does not read the text of `history.json` as a document when packing and unpacking (3.5), so the formulas are in the file without the engine having to know them. The same principle holds for the formulas of the counts (`withoutCountFormulas`), for parameters with the unit `number` and for patterns with the count 1 (`withoutSingleCounts`, `enginePattern`, 3.18).

## 13.4 Fields

`ui/ValueField.tsx` reads with `names` (`ValueNames`: kind, `NameScope`, settings, sign rule) on every key press, turns red when the text is neither a value nor a formula, and shows the result in small type in place of the unit ("= 24 mm"); the size of the field never changes. The message belongs to the frame of the field (`readFieldText`, `quantityErrorText`). Used in: the dimension field of the sketch (`screens/sketch/SketchOverlay.tsx`, `session.dimNames()`), the fields while drawing (`TypedFields`, `NameScope` from `documentScope`) and the dialog frame (`ui/feature-dialog/number.ts`, `fieldNames`). An extrusion with the direction reversed stores the formula as `-(…)` (`signedDistance`); the field shows it again without the sign.

## 13.5 Conditions and comparisons

The grammar and all rules are in the head of `expressions.ts`; 3.18 summarises them for the file. Here is the implementation:

- The syntax tree (`ExprNode`) has the nodes `CompareNode`, `LogicNode` (`and`, `or`), `NotNode` and `IfNode` next to number, reference, operator and call. Next to number and kind of quantity (exponents of length and angle) the evaluator carries a flag `truth`. A truth value is accepted only where a condition belongs (`evalTruth`) and is a result nowhere (`conditionNeeded`, `truthNotNumber`, `truthResult`).
- Both branches of an `if` are read and checked for the kind of quantity; calculation errors of a branch that is not chosen are suppressed by the evaluator (`Ctx.quiet`, `valueFail` then returns NaN). The names of both branches belong to `references` of the parse result, so to the dependency graph (`expression-graph.ts`), the cycle check and renaming.
- The words `if`, `and`, `or` and `not` are listed in `CONDITION_WORDS`; they are read by their place, so an existing parameter of the same name stays valid. A foreign word ("wenn", "und", "sonst") is answered by the parser with `foreignWord` and `elseWord`; if the document does have a name like that, it is `unexpectedToken` (`evaluateExpression`).
- `canonicalExpression` writes the signs and words of conditions in the stored form (`respellings` of the parse). Reading a typed field calls it (`evaluateTyped` in `expression-input.ts`); if the text becomes longer than `MAX_EXPRESSION_LENGTH` by it, the typed one is kept.
- The kind of a new parameter that nobody names a kind for is given by `inferParameterKind` (`parameters.ts`): angle when the text names an angle unit; a plain number when the formula can only be one (`Breite / Würfel`) or is a condition between numbers without a unit (`if(…)`, mostly a count); otherwise length.
- Tests: `tests/unit/document/expression-conditions.test.ts`, `expressions.test.ts`, `expression-bindings.test.ts`, `expression-graph.test.ts`; `manual-if-formulas.test.ts` checks the examples of the user manual against the evaluator.

## 13.6 Counts as formulas

A count field takes a plain whole number (`parseCount`) or, for a text that is not a plain number, a formula (`parseScalarInput` with the range `count`; 20.4). The count **and** the text are stored (3.18): `count1Expression`, `count2Expression`, `sidesExpression`, and for a `pattern` step `Scalar.expression`. `document/sketch-counts.ts` knows them (`sketchCounts`, `SketchCount`, `withCountExpression`); `collectSlots` makes each of them a value of the graph with the range `SKETCH_PATTERN_COUNT` (1 to `MAX_PATTERN_INSTANCES`) or `POLYGON_SIDES` (3 to 100).

A new count means: copies or sides must be made or taken away. `model/sketch-count-rebuild.ts` (`rebuildCounts`) does that in the document, without the engine and also when the sketch is not open; the layer of the document does not import the model and gets the function registered with `registerSketchCountRebuild`. A pattern changes by the same rules as editing it by hand (`sketch-modify/pattern-edit.ts`): a place that stays keeps its copies and their ids, so nothing that refers to them (a dimension, the range of an extrusion) moves. A polygon (`setSides`) keeps corners and sides from the first on, adds new ones at the end or removes the last ones, and keeps what the user dimensioned: the circle through the corners, the circle the sides touch, or the length of the first edge. If a count is not possible it is an error of its formula: `countTooLarge` (the sketch has room for fewer places or copied values), `countLimit` (another limit of the sketch), `countInUse` (a dimension or a mirror that rests on a curve that would go would be lost). None of this reaches the engine; it solves the sketch at the next rebuild from positions that already fit.

The count of the `pattern` steps (`count1`, `count2` as `Scalar`) follows the same way through `kindRules(...).counts` (`kinds/pattern.ts`: 1 to `PATTERN_MAX_COPIES`); the step brings its bodies into line (`KindRules.reconcileBodies`), and for the engine the count 1 stands in a form it accepts (3.18).

# 14 App: editing the timeline

Deleting, suppressing, rolling back and renaming a step. The rules are pure functions of the document; commands, menus and later the AI interface call the same ones.

| Layer | File | Contents |
|---|---|---|
| Rules | `app/src/document/timeline-rules.ts` | `rollbackProblems`: the marker stands before a step the timeline has (the engine otherwise refuses with `bad_document`). |
| Groups | `app/src/document/step-groups.ts`, `app/src/model/timeline-groups.ts` | Document: `stepGroupProblems` (every group has steps, a name that is unique among the groups, members in timeline order and next to each other; a step in one group at most) and `settleStepGroups` (the store calls it on every `commit`: deleted members go, empty groups vanish, a step inserted in the middle of a group joins it). Operations: `canGroup`, `makeGroup`, `renameGroup`, `ungroup`, `freeGroupName`, `groupNameError`. Names: like step names, unique among the groups; a group may carry the name of a step (steps give out their own names, a clash must not make a document unsavable), but the input refuses it. |
| Operations | `app/src/model/timeline-edit.ts` | `needsOf`, `dependentsOf`, `suppressedWith`, `planDelete`, `deleteSteps`, `withSuppressed`, `setSuppressed`, `rollTo`, `markerOf`, name checks (`stepNameError`, `bodyNameError`, `renameStep`, `renameBody`), moving (`planMove`, `moveSteps`). |
| Commands | `app/src/commands/builtin-timeline.ts` | `timeline.delete`, `timeline.setSuppressed`, `timeline.rollTo`, `timeline.rename`, `body.rename`, `timeline.move`, `timeline.group`, `timeline.renameGroup`, `timeline.ungroup`. Every call is one undo step. Delete, suppress and marker are unavailable while a sketch is open (`needsNoOpenSketch`); renaming touches only a name. |
| Display | `app/src/screens/main/timeline-edit-model.ts` | Which entries a menu has and why one is off (`editEntries`, `editBlockReason`, `renameBlockReason`, `lineAboveEntry`), what a step looks like (`stepLook`), where a dragged marker lands (`markerIndexAt`), what the delete question lists (`deleteSummary`). Without React. |
| Flow | `app/src/screens/main/use-timeline-edit.tsx` | Connects menus, name field, question, marker and commands; a block (open sketch, running step) and a busy engine show a line in the status bar, every other failure the failure dialog with the codes `HC-MAIN-027` (delete), `-028` (suppress), `-029` (marker), `-030` (rename). |
| Drawing | `Timeline.tsx`, `BrowserTree.tsx`, `StepEdit.tsx` | Menu, name field (`NameField`), signs for "suppressed" and "rolled back" (`StateMark`: never colour alone), marker (`RollMarker`: pointer, arrow keys, Esc, one command on release). |

**What depends on what.** The dependency of a step is the list `needs` of its kind (`StepDescriptor.needs`, the mirror of the engine). Nothing is guessed: a reference is never moved to another step when one goes away. In addition a step whose **formulas** use values of a disappearing step counts as dependent (it could not calculate its value any more); the formula of a parameter or of a staying step, on the other hand, prevents the delete (`removalRefusal`).

**Block while a sketch is open or a step is running.** One rule says what waits; the menu, the keys and the marker ask it, so none of them starts something the model would refuse.

- `editBlockReason(block)` (`timeline-edit-model.ts`, `block` = `{ sketchOpen, commandRunning }`) returns `"SketchOpen"` (first), else `"StepRunning"` (a command with a dialog of its own is running), else `null`. It blocks deleting, suppressing, rolling back and "Choose again".
- `renameBlockReason(block)` is the rule of renaming: only `"StepRunning"`. A name is no part of what is built, so "Rename" stays on while a sketch is open.
- The menu (`editEntries`) leaves a blocked entry in place, grey, with the reason (`reasonText`: `steps.timeline.menuReason<Reason>`) as hint text and `aria-description`.
- The keys and the marker report the block before anything else, in `use-timeline-edit.tsx`: `refuse(reason)` writes `reasonText(t, reason)` with `tone: "warning"` into the status bar and returns `true`. `askDelete` and `moveMarker` call `refuseWhileBlocked()` (rule `editBlockReason`) first, so there is neither the question nor a command. `startRename` calls `refuseRenameWhileBlocked()` (rule `renameBlockReason`) before `setRenaming` opens the field; this holds for F2 (timeline and browser) and for the menu entry.
- The marker gets the block as properties: `markerBlocked: string | null` (the reason in words) and `onMarkerBlocked`. `RollMarker` (`Timeline.tsx`) starts no drag when `markerBlocked !== null` (`onPointerDown` only reports), reports a key that would move the marker (not at the edge, where nothing would move), shows the reason as hint text (`Tip` with a fixed place, nothing shifts), carries it in `aria-disabled` and `aria-description` and has the pointer `cursor-not-allowed`.
- The codes `HC-MAIN-027` to `-030` therefore stand only for real failures: `run` shows the line `steps.timeline.busy` for the answer `busy` and the failure dialog for any other error. `needsNoOpenSketch` in the commands stays the second safeguard for paths that do not go through the interface.
- `HC-MAIN-031` does not belong to the timeline but to the line type in the sketch palette: `onLineType` in `screens/main/MainWindow.tsx` calls `sketch.element.linetype` through `runCommand`. If the command fails, the window shows the error dialog with the title `sketch.palette.lineTypeFailed` (“Line type not changed”) and this code (20.3).
- **Lines in the menu:** Every `EditEntry` carries `separatorAbove`. `lineAboveEntry(index, entry, separatorFirst)` decides: above the first entry there is a line exactly when the menu has an entry of its own before it (`separatorFirst`: "Choose sketch plane again" in the menu of a sketch, "Transparency" in the menu of a body row); above every later entry where it begins a group (Suppress, Delete, and Rename after "Choose again").

**Deleting.** `planDelete` forms the closure (every later step that needs a deleted one, once, in timeline order), removes the bodies the deleted steps made and cleans up analyses (`pruneAnalyses`). A marker before a deleted step moves to the next remaining one. `DeleteImpact` names what goes and what changes; the question shows it with names, never with ids. The body entry in the tree is deleted by the same command through the step that made it.

**Marker.** `rollbackBefore` is in the document (`rollTo(store, id | null)`; at the end nothing is stored). New steps are made at the marker: `insertionIndex` and `appendFeature` (`model/doc-edit.ts`) put them before the step the marker stands before and leave the marker where it is. `bodiesBefore` (`document/extrude-input.ts`) takes the bodies before the marker for a new step.

**Reordering.** The order of `timeline` is the build order: the engine walks `doc.timeline` in turn, the cache hangs on the step and its inputs, so a reordered document is built again from the first changed place, what lies before it comes from the cache (test `reordered timeline` in `engine/tests/unit/timeline_state_test.cpp`; a step in front of what it builds on fails by itself and changes nothing about what lies before it). The app does not allow that: `planMove(doc, ids, before)` moves a block of neighbouring steps in front of `before` (`null`: to the end) and refuses only **new** wrong pairs (`needsOf` and formulas, `stepFormulaUses`, count as dependency; reasons `needs_step`, `needed_by`). Besides: the marker must stand at the end (`marker_not_at_end`), a member of a group stays in it (`leaves_group`), a foreign step does not go between its members (`enters_group`). `moveSteps` writes the result with one `commit`; `firstChanged` names the first step from which on things are built again.

**Playing.** `use-timeline-play.ts` (pure rules in `timeline-play-model.ts`) moves `rollbackBefore` step by step: a run opens **one** undo group of the store (`beginGroup`) and calls `rollTo` directly, not through the commands (those would open a group each; groups do not nest). One beat is: wait until the engine has answered for the step released last (`playCheck`: an error ends the run), then after `800 / speed` ms the marker moves one step on. End: `group.close()` (one undo step) or, if the marker stands where the run began (`runLeavesStep`), and on Esc `group.cancel()`. `UndoGroup.cancel()` (`document/store.ts`) closes the group, takes its entry out of the history, sets the document back to the state before `beginGroup` and restores the redo stack. While the group is open other commands answer `busy`; an undo or a reload that ends the group ends the run. Speed and run are state of the interface, not of the document. The Space bar belongs to “Repeat last action”, playback has Enter on the marker.

**Groups in the interface.** `timeline-layout.ts` (no React) turns steps and groups into the items of the bar (`layoutTimeline`), counts “built of all” for a marker inside a group (`groupCount`) and finds the gap under the pointer and for Alt + arrow (`nearestGap`, `keyGap`, `keyGapOfGroup`); `timeline-arrange-model.ts` builds the sentences (`checkMove`, `dropText`, `groupWhy`). `use-timeline-arrange.tsx` carries it out (`HC-MAIN-032` group, `-033` rename a group, `-034` ungroup, `-035` move), `use-timeline-drag.ts` the dragging (threshold 4 px, Esc, gaps from `data-gap-before`), `TimelineGroups.tsx` and `TimelineTransport.tsx` draw. **Whether a group is unfolded is not in the document** (state of the interface, `GroupProps.open`): a change of looks should be neither an undo step nor mark the document as changed. Ctrl + G is in `FIXED_CHORD`, so no command can be given that key.

**Names.** At most `MAX_NAME_LENGTH` (64) characters, not empty, no control characters; unique among the steps (of whatever kind) or among the bodies, regardless of case and spaces at the ends.

**Repair ("Choose again").** `editEntries(doc, target, block, repair?)` puts the action `repick` first, set apart from `rename` by a line, when `repair` says that the input of the step is missing: `hasLostInput(status)` is true for state `error` and a code from `LOST_INPUT_CODES` (`reference_lost`, `reference_ambiguous`, the older `face_not_found`, and `profile_not_found` for an area the sketch no longer has), and the UI kind of the step can do it (`RepairInfo.repickable`, from `StepCommands.canRepick(type)`; a UI module says so with `StepCommandUi.repick`). A step that only builds on a failed one (`upstream_failed`) has no input of its own to choose and does not get the entry; sketches do not get it, because their kind has no such UI, and they keep "Choose sketch plane again". For a body row `repair` is the step that failed on that body (`row.failedStepId`, the one the double-click opens), not always the one that made it. Like every entry that changes something, it is off while a sketch is open (`SketchOpen`) or a dialog is running (`StepRunning`). `use-timeline-edit.tsx` calls `StepCommands.repick(featureId, type)`; that opens the dialog of the step (`ExtrudeCommand.edit(id, { repick: true })`) straight in the state of choosing: the field is empty, `OK` is off, the old reference stays stored until something is chosen (Cancel changes nothing), and the choice is one undo step with `OK`.

**Show error.** The action `showError` (`EditAction`) comes before `repick` in `editEntries` when `repair.status` has the state `error` with a `problem` (for a body row the step that failed on the body; `repickable` does not matter), and is never off: it changes nothing, so it also works while a sketch is open or a dialog runs. `rename` gets the line before it when `showError` or `repick` stands before it. `use-timeline-edit.tsx` calls `showStepError(featureId)` from its options; `MainWindow.tsx` builds from it, through `failureOfStatus(status)`, the same `Failure` as the problem list of the status bar (`showProblems`): headline "step name: reason", the cause as text, the engine's own text as the technical detail, code `HC-STEP-<PROBLEM CODE>`; `useReportFailure` opens it in the existing error window (`ErrorNotice`, details unfolded, a copy button that copies the whole message with version and time). A double-click on a red step still opens its dialog, so the menu (and its key, `ContextMenu` or Shift+F10) is the only way. A warning does not have the entry. Tests: `timeline-edit-model.test.ts` (entries and lines), E2E `step-error.spec.ts`.

**Note in analyses for bodies without a mesh.** `app/src/screens/main/analysis-unbuilt.ts` (pure functions, without React): `unbuiltBodies(doc, view, bodyIds)` names the bodies of the target of an analysis that the engine's answer does not have as a committed body (a preview of a dialog does not count) and whose creating step has the state `suppressed`, `rolledBack`, `error` or `skipped`, each with the reason `suppressed`, `rolledBack` or `failed` and, if all have the same, as the overall reason (otherwise `mixed`). Only a state the engine names counts: if a body is missing although its step is fine, the answer is still loading, and the entry says nothing about it. `unbuiltHint(unbuilt, names)` picks the sentence (`main.analysis.hint.unbuilt<case>`: one body names itself and its step, several only count, mixed reasons have a general sentence). `analysis-content.ts` fills `EntryStatus.unbuilt` with it, for face targets as for the curvature comb on edges; `AnalysisProperties.tsx` shows it as a note row (`analysis-hint-unbuilt`), with an info sign for a step switched off on purpose, with a warning sign for a failed one. The size of the properties does not change.

# 15 App: view, opposite side and see-through

Two functions of the 3D view (`app/src/viewport/`) that change nothing in the document: the button "Opposite side" and the see-through look while the right Alt key (AltGr) is held.

## 15.1 Opposite side

The button shows the target from exactly the opposite direction.

| Part | File | Job |
|---|---|---|
| Calculation | `camera.ts`: `viewFromOppositeSide(view)` | Pure function, tested in Node. |
| Camera | `three-viewport.ts`: `flipView(animate = true)` | Moves the view. Declared in `types.ts` (`Viewport.flipView`). |
| Multiple views | `view-group.ts`: `ViewGroup.flipView` | Calls the active pane; every pane has its own button (`ViewportView.tsx` gives `OppositeButton` the `PaneViewport` of the pane). |
| Button | `OppositeButton.tsx` | Symbol `flipSide` (`ui/glyphs/view.ts`), name `viewport.opposite`. |

**The calculation.** `cameraBasis(view)` returns `forward`, `right` and `up` of the view. `viewFromOppositeSide` uses `viewFromOrientation(view, [...view.target], −forward, up)` to build the view that looks in the opposite direction and has the same `up`. That is a half turn of the camera about its own up vector: `forward` and `right` reverse, `up` stays. Target, distance and projection come from `view`. A roll is part of `up` and so stays as it is on the screen; at the poles the turn about the vertical goes into the azimuth and the roll is 0 (`viewFromOrientation`). The function works from every view and in both projections without case distinctions; applied twice it gives the starting view (`tests/unit/viewport/opposite-side.test.ts`).

**The difference to a click on an axis end.** `viewFromAxis` always leads to one of the six standard views (`levelView`: a roll is dropped, the azimuth is a multiple of 90°). `viewFromOppositeSide` leaves the view otherwise as it is. For the four side views the same camera basis results as with `viewFromAxis` for the opposite end. Top and Bottom differ by 180° on the screen (calculated with `cameraBasis`, azimuth 0):

| View | `right` | `up` |
|---|---|---|
| Top (`viewFromAxis(view, "+z")`) | +X | +Y |
| Opposite side from Top | −X | +Y |
| Bottom (`viewFromAxis(view, "-z")`, also the second click on "Top") | +X | −Y |

**The camera.** `flipView` returns at once when the pane holds its viewing direction (`directionLock`, a coupled view; `setDirectionLock`, like every orbit). Otherwise it calls `moveTo(viewFromOppositeSide(this.animation?.to ?? this.view), animate)`. The starting point is the end of a running move, not the half-travelled view, so two quick clicks lead back. `moveTo` moves animated (`TRANSITION_MS`) and jumps when motion is reduced (`motionReduced()`).

**The button.** `OppositeButton` takes `viewport` and `locked` (`pane.locked`). With `locked` it is `aria-disabled` and not `disabled`, so that it stays reachable with Tab and the hint is visible; `onClick` then does nothing, and `aria-description` and the hint text carry the reason (`viewport.multi.lockedTip`, with the name of the button in front). `ViewportView.tsx` puts it in the same column as `HomeButton`, below it. The start view button is missing in a coupled view (`pane-chrome.ts`: `home: !locked`); "Opposite side" stays there alone, dimmed. It does not depend on sketch mode. It shows no cube and no face, edge or corner of a body and does not follow the pointer.

**Tests.** Unit: `tests/unit/viewport/opposite-side.test.ts`. E2E: `opposite-side.spec.ts`, `opposite-contrast.spec.ts`.

## 15.2 See-through on a key press

While the key is held, the view draws every body strongly transparent, with solid visible edges and dashed hidden edges. It is only a display: no command, no undo step, no change to the document or the settings.

| Part | File | Job |
|---|---|---|
| State of the key | `see-through-key.ts`: `seeThroughAfter`, `attachSeeThroughKey`, `isTypingPlace` | Pure state function plus the binding to the window. |
| Look table | `display-style.ts`: `SEE_THROUGH_LOOK`, `SEE_THROUGH_OPACITY`, `seeThroughOpacity`, `drawnLook` | What is drawn. |
| Drawing | `three-viewport.ts`: `setSeeThrough`, `look()`, `shownOpacity`, `applyBodyOpacity`, `applyDisplayTo`, `syncGhostPasses`, `updateGround`, `configureRest` | Switches visibility and material. |
| Multiple views | `view-group.ts`: `setSeeThrough` | Sends to all panes; it is in `replayOrder`, so a new pane takes over the state. |
| Binding | `ViewportView.tsx` | One `useEffect` per group calls `attachSeeThroughKey((on) => group.setSeeThrough(on))`, in sketch mode too. |

**The key.** What counts is the position of the key, not its character: `event.code === "AltRight"` (`SEE_THROUGH_CODE`). On a German layout Chromium sends `ControlLeft` and then `AltRight` with `key: "AltGraph"`; on a US layout `AltRight` has the `key` `"Alt"`. `seeThroughAfter(held, input)` decides:

| Event | Result |
|---|---|
| `away` (the window loses the focus or is hidden) | off |
| `keydown` of `AltRight` | `held \|\| !inField`: in a typing place it never starts (AltGr types @, €, brackets there), a held key stays on (key repeat) |
| `keyup` of `AltRight` | off, also when the focus is in a field by then |
| any other event that carries modifiers (pointer, wheel) | off when it was on and neither `altKey` nor `getModifierState("AltGraph")` is set (a lost `keyup` after Alt+Tab or a system dialog must not leave the view see-through); otherwise unchanged; never turns it on |

`isTypingPlace(target)` is `keysBelongToTarget(target)` from `ui/typing-target.ts` (`input`, `textarea`, `select`, `[contenteditable='true']`, everything inside `[role='dialog']`, `[role='alertdialog']` or `[role='menu']`, a checkbox or radio outside dialogs not; an open menu owns its keys: Esc closes it first, the arrows move inside it, and the window's shortcuts wait) or an element with `isContentEditable`. The function dialog "Extrude" has `role="dialog"`, so the key does not work there while the focus is in it.

`attachSeeThroughKey(apply, win = window, typing = isTypingPlace)` listens in the capture phase and passively to `keydown`, `keyup`, `pointerdown`, `pointermove`, `pointerup` and `wheel` of the window, to `blur` and to `visibilitychange`. It never prevents or stops an event: Alt + drag (orbit), Alt + Shift + drag (pan), Alt + mouse wheel (hidden hits) and AltGr + 8 or 9 (`[` and `]`, brush size of the selection mode Paint) work as before. `apply` is called only on a change; the returned function ends a look that is still on and removes all listeners.

**The look table.** `drawnLook(style, seeThrough)` returns `SEE_THROUGH_LOOK` while the key is held, otherwise the look of the display style:

| Field | Value | Effect |
|---|---|---|
| `faces` | `"ghost"` | Faces with `SEE_THROUGH_OPACITY` (`sharedOpacity.seeThrough`, 0.25, so 75 % transparency). A body that is more transparent itself keeps its value (`seeThroughOpacity(own)` = `min(own, 0.25)`). |
| `edges` | `true` | Visible edges solid (style `bodyEdge`). |
| `hiddenEdges` | `true` | Hidden edges dashed (style `hiddenEdge`). |
| `silhouettes` | `true` | Outlines of curved faces. |
| `linesSeeThrough` | `false` | Concerns selecting only and is never read from this look there. |

**The face mode "ghost".** A ghost face is drawn in the opaque pass between the hidden and the visible edges, without depth test and without depth write, with a blend of its own (`CustomBlending`, `SrcAlpha` and `OneMinusSrcAlpha` on the colour, the alpha channel of the canvas stays). So every layer of every body shows through the ones in front, and the grid, axes and sketches show through too. So that the edges can still be told apart into visible and hidden, `syncGhostPasses` creates two extra passes per body (`GHOST_DEPTH_ORDER` before the faces: depth only; `GHOST_RESET_ORDER` after them: gives the depth back). They share the geometry of the body and are visible only while the look holds.

**What rests or is hidden.** The test everywhere is `look().faces === "shaded"`: `updateGround` (ground shadow and mirror ground), `configureRest` (ambient occlusion and reflections of the rest image), `updatePrepassLayer` (the depth and normal passes for them) and `analysis.setSurfacesVisible` (the colour faces of Zebra and Curvature map; the lines of a curvature comb do not depend on it and stay). When the look ends, the shadow is made once again. Preview bodies of a command (`b.preview`) stay untouched. Switching uploads nothing; it only sets visibility and material.

**Selecting never reads the look.** The selection in `three-viewport.ts` (hits under the pointer, selection by a ray, frames) reads `displayLook(this.displayStyle).linesSeeThrough`, so the look of the display style, never `drawnLook`. With the key held, a click hits what it hits without it.

**Tests.** Unit: `tests/unit/viewport/see-through.test.ts` (look table, opacity, state of the key, binding). E2E: `see-through.spec.ts`, `body-transparency.spec.ts`.

## 15.3 Orbiting with the mouse, mouse buttons and the previous view

**One source for the mouse buttons.** Whoever needs to know what a press in the view does asks `mousePressOf(event)` (`app/src/keys/mouse-input.ts`). The 3D view (`three-viewport.ts`), the open sketch (`SketchMode.tsx`, `SketchOverlay.tsx`), the ring menu (`use-ring-menu.tsx`) and the back button (`use-view-history.ts`) do so. Nobody compares `event.button` with Shift or Alt on their own.

| File | Content |
|---|---|
| `app/src/keys/mouse-binding.ts` | pure: the combination (`MouseBinding`: at most one held key and a mouse button), the text form (“Shift+Middle”), `classifyMousePress`, `stepKeyOf`, the conflicts (`checkMouseBinding`) and the swap (`withMouseBinding`) |
| `app/src/keys/mouse-input.ts` | `HeldKeys` (which keys are held now), `mousePressOf`, `stepsHeldNow`, `installMouseInput` (in `main.tsx` before the first render) |
| `app/src/keys/mouse-runtime.ts` | reads and writes the settings `mouseOrbit`, `mousePan`, `mouseRing` and tells the key map which keys are held for the mouse |
| `app/src/screens/main/MouseRows.tsx` | the three rows of the tab “Navigation”; the recording uses `recordKeys` of the keyboard page |
| `app/src/viewport/orbit-drag.ts` | pure: one orbit drag (`OrbitDrag`), the straightening and the names of the straight views |
| `app/src/viewport/orbit-state.ts`, `OrbitHint.tsx` | the middle of the part as the orbit point (`centreInSight`); the cross and the name of the view |
| `app/src/viewport/view-history.ts`, `app/src/screens/main/use-view-history.ts` | the previous views per pane; Alt + arrow and the side buttons of the mouse |

**Rules of the mouse buttons.**

- Further held keys do not matter (Ctrl for the steps, AltGr for the see-through look). If two combinations fit, the one with a held key wins.
- Alt + left orbits and Alt + Shift + left pans in addition at all times, unless an own combination uses them. It works with AltGr as well, so the view can be turned during the see-through look.
- A press with left or right becomes a drag only when the pointer moves by more than `CLICK_SLOP_PX` (`deferred`). Until then it is a click, so Ctrl + click still acts on the selection.
- AltGr is recognised by the position of the key (`AltRight`). The Ctrl and Alt that Windows reports with it do not count.
- A letter typed into a field does not count as held.
- The key for the 15° steps is Ctrl, and Shift when the orbit combination contains Ctrl or AltGr.
- A key that belongs to the mouse starts no command: `KeymapState.mouse`, `keyOf` returns `""` for it, `checkKey` refuses it with the reason `mouse`. The stored key map stays untouched.

**Orbiting.** `OrbitDrag` computes every view from the start view and the whole path, so nothing drifts by adding up. Nothing snaps during the drag. `goal()` names the target of a release: turn and tilt each go to the nearest straight value when it is at most `RELEASE_ANGLE` (6°) away. A drag in steps, the free orbit and a small turn out of a straight view have no goal. In an open sketch on a slanted plane, `straightDirection()` of the sketch layer gives the viewing direction onto the plane; it is then the only straight view, and the steps count from it. Setting the orbit point never moves the view.

**Previous view.** `moveTo` remembers animated changes, every drag and every run of wheel notches is one entry. The document and undo are not involved.

**Old setting.** `settings.orbitAtPointer` of earlier versions is still read: `off` counts as `orbitPivot` = `target` while `orbitPivot` is not set. The first choice or the reset removes it.

**Tests.** Unit: `tests/unit/viewport/orbit-drag.test.ts`, `tests/unit/keys/mouse-binding.test.ts`, `tests/unit/prefs/navigation-settings.test.ts`. E2E: `mouse-navigation.spec.ts`, `viewport-camera.spec.ts`, `main-window-navigation.spec.ts`.

# 16 App: repeat last action

The Space bar starts the command that was started last again, fresh, like another click on its button. There is no list of earlier commands and no recording of values; the window remembers exactly one id per area.

| Part | File | Job |
|---|---|---|
| Logic | `app/src/screens/main/repeat-last-model.ts` | `RepeatMemory`, `decideRepeat`, `sketchIsBusy`, `isRepeatKey`, `focusZoneOf`. Without React and without DOM. |
| Binding | `app/src/screens/main/use-repeat-last.ts` | Hook `useRepeatLast`: notes, listens for the key, reads the state of the window, starts and reports. |
| Wiring | `MainWindow.tsx` | Owns `repeatMemory` (`useState(() => new RepeatMemory())`), gives `SketchSession` the option `onTool` and the toolbar `onToolStarted`, and calls `useRepeatLast`. |
| Focus | `app/src/ui/pointer-focus.ts` | `releaseFocusOnPress`. |

## 16.1 The memory

`RepeatMemory` is a `Map` from area to id with `note(context, id)` and `recall(context)`. The areas (`RepeatContext`) are `"part"` (the tools of the tab "Body") and `"sketch"` (the tools of an open sketch). It is no part of the document and not persistent; there is one per main window.

Who notes:

- **Part, click:** `toolViews` (`toolbar-registry.ts`) wraps `run` of every tool with `repeatable === true`: first `onToolStarted(tool.id)`, then the start. This holds for the button and for the entry in the menu of a group.
- **Part, other ways:** If a step is made another way than through the button (the key E), `use-repeat-last.ts` notes the kind that `stepCommands.creating` names, when `descriptorOf(kind)?.toolbar?.repeatable === true`. Changing an existing step (double-click) does not set `creating`.
- **Sketch:** `SketchSession` calls `onTool(id)` at every choice of a tool (button, key, Esc, the start by the repeat key itself; not the tool the session begins with). `MainWindow` notes the id when `isRepeatableTool(id)`. Selecting (`select`) is never repeatable and leaves the memory as it was.

## 16.2 The decision

`decideRepeat(last, busy, targets, running)` checks in this order and returns `{ kind: "start", target }` or `{ kind: "idle", why }`:

| Order | Condition | `why` |
|---|---|---|
| 1 | `busy` | `"busy"` |
| 2 | `last === null` | `"nothing"` |
| 3 | `last` is not among `targets` or `target.unavailable !== null` | `"unavailable"` |
| 4 | `running === last` | `"already"` |

`targets` holds only the repeatable commands of the area, so an id of any other origin never starts.

- **Part** (`repeatInPart`): `targets` from `toolViews("body", …)` filtered by `view.repeatable`; `unavailable` is `view.state.unavailable`, else "Comes in a later version" when the button has no `run` yet. `busy` is `partBusy = commandRunning || pickingPlane || analysisPicking || analyses.menuAnchor !== null`. Start: first the line of the status bar, then `view.state.run(new DOMRect())`; the line comes first so that the message of a command that refuses at once (no flat face) is not covered by it.
- **Sketch** (`repeatInSketch`): `targets` from `repeatableToolIds` (`sketch/tools.ts`: the drawing tools with `repeatable: true`, then `constraintToolIds`), `unavailable` always `null`. `busy` is `sketchIsBusy(state, finishing)`, so `finishing || state.inProgress || state.dimEdit !== null || state.typed !== null`; `running` is `state.tool`. Start: `session.setTool(id)`.

The line of the status bar is `main.repeat.done` with the name of the tool (`view.label`; in a sketch `sketch.tools.<id>`), `tone: "info"`.

## 16.3 The key and the focus

`useRepeatLast` listens with `window.addEventListener("keydown", …)` (bubbling phase), then reads the state fresh and calls `isRepeatKey(event, facts)`:

- `event.code === "Space"` (the key, not the character), without `ctrlKey`, `altKey` (so without AltGr too), `metaKey` and `shiftKey`; not `defaultPrevented`, not `repeat`, not `isComposing`.
- `facts.zone !== "other"`: `focusZoneOf(target, document)` is `"page"` for `null`, `document.body`, `document.documentElement` and non-elements, `"view"` for `canvas,[data-view-area]`, otherwise `"other"`. In every other element (field, select, button, menu entry, tree row, dialog, the controls over the view) the Space bar keeps its meaning.
- `!facts.inert`: `#root` carries `inert` while a modal dialog covers the window.
- `!facts.menuOpen`: `menuIsOpen(document)` (`[role='menu'],[role='listbox']`).

When the hook has started a command, it calls `event.preventDefault()`.

**Buttons and focus.** A button that keeps the focus after a mouse click would take the next Space bar for itself and press itself again. So the tool buttons set `onMouseDown={releaseFocusOnPress}`: `preventDefault()` keeps the button from taking the focus, and whatever had it (a tree row, a field) is let go with `blur()`, except `document.body`. The click stays a click. The keyboard is untouched: Tab reaches the buttons, the focus ring shows, Enter and Space on a button press it.

## 16.4 Declaring repeatable

Every tool says whether it is repeatable; there is no default, so none becomes repeatable by accident.

| Where | Field | Check |
|---|---|---|
| Step kind: `StepDescriptor.toolbar` (`StepToolbar`, extends `ToolbarSlot`) | `repeatable: boolean` | the type |
| Tool module `screens/main/toolbar/<name>.ts` (`defineToolbarTools`) | `repeatable` | `buildToolbarTools` stops at load: "does not say whether it is repeatable" |
| Drawing tool `draw/<tool>.ts` (`DrawToolModule`) | `repeatable` | `buildDrawRegistry` stops the same way |
| Constraints | `isRepeatableTool(id)` | all `constraintToolIds` are repeatable, `select` never |

The rule for the choice: `true` for a tool that starts a command of its own (a function, a new sketch, a drawing tool, the dimension, a constraint), `false` for one that only opens a menu or selects. Today `toolbar/analysis.ts` is the only one with `false`: the button only opens a menu, and a stray Space bar must not add another entry to the document. The placeholders in `toolbar/planned.ts` carry `true`, because they become repeatable as soon as they exist; until then they are grey, and the key does not start them.

**Tests.** Unit: `tests/unit/screens/repeat-last.test.ts` (memory, decision, key and focus, every tool says it). E2E: `repeat-last.spec.ts`, `repeat-last-contrast.spec.ts`.

# 17 Adding a new step kind: from start to finish

The order in which a kind comes into being (example: `revolve`). Every item names the files.

1. **Protocol.** `protocol/parts/solid/revolve.json` with `RevolveFeature` (`include: ["TimelineStep"]`, `type` as a `const`), `unionVariants`, new problem codes (6.2). `node protocol/generate.mjs` generates TypeScript, C++ and schemas; `node protocol/generate.mjs --check` must be green. The protocol version rises in the integration step that changes messages, not per kind. New stored kinds bring the next `documentFormat` (3.14); in the document the kind is a new union variant, older documents read unchanged.
2. **Engine.** `engine/src/features/revolve.cpp` with a class of `FeatureKind` (`type`, `check`, `needs`, `key`, `build`) and `HC_REGISTER_FEATURE(revolve, hc::features::RevolveKind)` at the end (7.1, 7.2). Join, cut or intersect bodies with `combine` (7.5). Resolve references to faces, edges and vertices with `naming::NameIndex::resolve` and report them with `naming::referenceProblem` (8.3); name the new parts with `carryBody` and `nameTheRest` (8.2). After every kernel operation `BRepCheck_Analyzer` and a plausibility check (`kernel::inspectShape`, `checkResult`). Long OCCT calls get a range from `kernel::Interrupt` and ask `throwIfStopped` afterwards (chapter 9). The key contains everything the step resolves and the key of earlier steps it reads. The file needs no change of a shared file.
3. **Engine tests.** `engine/tests/unit/revolve_test.cpp`, listed in `engine/CMakeLists.txt` (section `halfcube-engine-tests`); cases for the naming regression frame (`naming_regression_test.cpp`) and for suppression and marker (`timeline_state_test.cpp`); record the answers `tests/fixtures/engine/cases.ts` again when answers of existing cases change.
4. **Document level.** The rules of the kind that must also run without the bundler stand in one file, `app/src/document/kinds/revolve.ts` (`defineKind`, 10.4): `refs`, `operation`, `fieldSigns`, `plainLengths`, `problems`. It is entered by hand in the table `KIND_RULES` in `kinds/index.ts`; without the entry the compiler does not accept the kind. The document check, the lengths and the formula fields take the rules from there. The guard test (10.4) must stay green.
5. **App folder.** `app/src/steps/revolve/index.ts` with `defineStepFromRules("revolve", glyph, { … })` (`app/src/steps/from-rules.ts`): which bodies the step makes, reads and changes and which earlier steps it needs is answered by the rules from item 4; the file supplies only what the kind has beyond that: `toolbar`, `defaults`, `defineCommands`, a `label` of its own if needed. Whoever has to differ from the rules takes `defineStep<RevolveFeature>({ … })` (10.1) with all fields. The symbol is a file under `app/src/ui/glyphs/` (one set of symbols per file, names from the file itself) or an entry in `glyph-data.ts`; self-drawn, isometric, lines neutral, only the changed part coloured.
6. **UI module.** `app/src/steps/revolve/ui.tsx` with `defineStepUi` (10.2): start from toolbar, selection and key, choice in the view, preview, a dialog from the frame (`FeatureDialog` with `FieldSpec`s, 12.1), Esc with `useEscapeToCancel`, one undo step at OK. For the state "reference lost" a `lost` in the selection field and `repick` in the `StepCommandUi`.
7. **Texts.** `translations/de/steps/revolve.json` and `translations/en/steps/revolve.json` (10.3) with all words of the kind, also the messages of the problems it can raise. The keys stand under `steps.revolve.*`.
8. **Toolbar.** The `toolbar` entry in the descriptor (12.2) with `repeatable` (mandatory: `true` if the Space bar may repeat the command, chapter 16); if the kind is still listed in `screens/main/toolbar/planned.ts` (only tools that do not exist yet stand there; today only Fillet), the entry moves into the descriptor and is deleted there.
9. **Timeline and tree.** Nothing, if the kind fills in the fields of the descriptor. How a kind gets by without the places that are still tied to Extrude is shown in 10.5 (`<kind>-start.ts`).
10. **Editing.** Delete, suppress, roll back and rename work through `needs` and the fields of the descriptor (chapter 14); the kind needs no code of its own for that.
11. **Documentation.** `docs/funktionen/funktionen.json` (then `npm run features`), the chapters of the user manual (German and English) with the id for F1 and the card, for a tool also card, clip and possibly a hint (53.7), this manual when the format or the rules change.
12. **Checking.** `npm run ci:checks` (types, lint, tests, protocol), the engine tests and the specs for the kind; for face references the naming test. The end-to-end specs run with `npm run test:e2e` against the real program (Electron with the native engine). Which engine they start is decided by `tests/e2e/support/electron-app.ts`: the environment variable `HALFCUBE_E2E_ENGINE_EXE` if it is set (a path to a `halfcube-engine.exe`, for example the copy `engine/_build/e2e-snapshot/bin/halfcube-engine.exe`; that way a test runs with a fresh build while a running program holds the folder `windows-release`), otherwise `engine/_build/windows-release/bin/halfcube-engine.exe` and, if that does not exist, `engine/_build/windows-release-testing/bin/halfcube-engine.exe`. If the variable points at a file that does not exist, the run stops with a message. After a change to the engine or the protocol, the engine the specs start has to be built again; an engine with another protocol version already refuses the greeting `hello`, and an older engine of the same version gives the old answers (for example `face_not_found` instead of `reference_lost`).

# 18 Protocol 9: curve kinds of the sketch

Protocol 9 extends the sketch with arcs, ellipses, splines, conics, text and patterns, with the centre line and with new constraint and dimension kinds. This chapter describes the protocol side. Chapter 19 describes what the engine does with it, chapter 20 the app.

## 18.1 The part `sketch-curves.json`

The new types are in `protocol/parts/sketch/sketch-curves.json`, beside `parts/sketch/sketch.json`. The path sorts before `parts/solid/` (6.2). The main source `engine-protocol.json` changed only where a part cannot change anything: the version, the enumerations and the two `include`s.

| Type | Fields (core) | Rule |
|---|---|---|
| `SketchArc` | `id`, `center`, `start`, `end` (point ids), `construction` | Counter-clockwise from `start` to `end` around `center`. The radius is \|start − center\| and is not stored; the engine keeps `end` on the same circle. `start` and `end` differ (a whole circle is a `SketchCircle`). |
| `SketchEllipse` | `id`, `center`, `majorEnd`, `minorEnd`, `construction` | Three points of the sketch. `minorEnd` lies a quarter turn counter-clockwise from `majorEnd`; the engine keeps it on the perpendicular through `center`. Major radius greater than minor radius. Equal radii are a circle, which this type does not describe. |
| `SplineFitPoint` | `point`, `knot` | The point the curve passes through at the knot `knots[knot]`. |
| `SketchSpline` | `id`, `degree` (2 to 5), `poles[]`, `knots[]`, `mults[]`, `periodic?`, `fit?[]`, `startTangent?`, `endTangent?`, `construction` | B-spline without weights. Open (`periodic` absent): clamped, `mults` at the edge `degree + 1`, inside 1 to `degree`, sum of `mults` equal to poles + degree + 1. Closed: sum of `mults` without the last equal to the number of poles, first and last multiplicity equal. `fit` only for the fit point spline (degree 3): exactly one fit point per knot, and with an open spline the first and the last are the first and the last pole (the same ids). The inner poles are invisible to the user. `startTangent` or `endTangent` equal to `"free"` or `"cut"`: the natural end condition (second derivative zero) is left out, with `"free"` because something else holds the direction, with `"cut"` because the curve was trimmed here and keeps its curvature (21.6). |
| `SketchConic` | `id`, `start`, `apex`, `end`, `rho` (`Scalar`), `construction` | Rational quadratic Bézier arc with the poles `start`, `apex`, `end` and the weights 1, rho / (1 − rho), 1. `0 < rho < 1`; `rho` is never an unknown of the solver. |
| `TextContour` | `path` (list of numbers) | One closed outline in the text frame (mm, x along the baseline from the anchor, y across it to the left). Segments: code 0 `x y` (start, exactly once and first), 1 `x y` (line), 2 `cx cy x y` (quadratic), 3 `c1x c1y c2x c2y x y` (cubic). |
| `SketchText` | `id`, `text`, `font` (`Geist` or `Geist Mono`), `weight` (100 to 900), `height` (`Quantity`, mm), `anchor`, `direction`, `advance`, `contours[]`, `construction` | The outlines are stored fixed in the document. Only `anchor` and `direction` (points of the sketch) are unknowns; the engine keeps \|direction − anchor\| = `advance`. The text can be moved and turned, not stretched. Never a reference of a constraint (its two points are). |
| `SketchPatternInstance` | `index[]`, `copies[]`, `suppressed?` | One place of the pattern: the copy of each source in the order of `sources`. Rectangular `[i, j]`, circular `[i]` with `i ≥ 1`; the sources themselves (`[0, 0]`) are never an instance. `suppressed: true` means `copies` is empty and nothing of it is in the sketch. |
| `SketchPattern` | `id`, `kind` (`rectangular` or `circular`), `sources[]`, `count1`, `count2?`, `direction1?`, `spacing1?`, `direction2?`, `spacing2?`, `center?`, `angle?`, `instances[]` | The copies are ordinary elements; the engine ties each of their points linearly to the source point. `direction`, `spacing` and `angle` are `Quantity` and may be formulas; the counts are whole numbers. |

Two field groups attach the new fields to existing types: `SketchCurveLists` to `SketchData` (`arcs`, `ellipses`, `splines`, `conics`, `texts`, `patterns`, all optional) and `SketchLineRole` to `SketchLine` (`role: "centerline"`, always with `construction: true`). The generator writes an optional list only when it holds something.

The id letters of the new kinds are `r` (arc), `e` (ellipse), `n` (spline), `o` (conic), `t` (text), `m` (pattern) and `u` (ellipse arc, chapter 21), beside the existing `p`, `l`, `c`, `k`, `d`, `f`.

## 18.2 Changes to the main source

| Place | Change |
|---|---|
| `protocol.version` | 8 to **9**. |
| `GeometricConstraint.kind` | additionally `tangent`, `midpoint`, `concentric`, `collinear`, `symmetric`. |
| `Dimension.kind` | additionally `arcLength`, `majorRadius`, `minorRadius`; `radius` and `diameter` apply to arcs too, `distance` takes an arc like a circle (its rim is the whole circle). |
| `SketchStep.kind` | additionally `centerline`, `arc`, `polygon`, `slot`, `ellipse`, `spline`, `conic`, `point`, `text`, `mirror`, `pattern`. A sketch step applies to every shape the user draws in one go. |
| `SketchData.shapeCounts` | The keys are the shape kinds of `SketchStep.kind` except `constraint` and `dimension`. |
| `maxSketchConstraints` | Also counts the equations of the patterns: per pattern 2 for each point of its sources (point 1, line 2, circle 1, arc 3, ellipse 3, spline its poles, conic 3, text 2) times the instances that are not suppressed. |
| `maxSketchGeometry` | Counts points and curves (lines, circles, arcs, ellipses, splines, conics) and, per text, the number of segments of its outlines (codes 1, 2 and 3 of `TextContour.path`). Projected geometry is counted apart (`maxProjectedGeometry`). |
| `maxPatternInstances`, `maxPatternCopiedValues`, `copiedValues*` | At most 500 places per pattern and at most 25,000 copied values per sketch over all patterns (until 2026-12-13: 800); the counting rule and the reason are in 19.6. |
| `maxSolverGroupSize` | At most size 1500 per connected group of the solver (limit `solverGroup`, 45.5). |
| `StepProblemCode` (`problems`) | additionally `sketch_unsupported` (19.3). |
| `Region` | Regions with general curves; naming see 19.5. |
| `FreedomFact`, `freedom` | Additionally the kinds `majorRadius`, `minorRadius`, `arcLength` and `slide` and the shapes `arc` and `ellipse`. Empty for sketches with splines, conics or text: these curves are not analysed. |
| `entities` | State also for each new curve and each text, from all its parameters, the hidden ones included. |
| `sketch.solve` (dragging) | If a fit point is dragged, the engine holds the other fit points of the same spline with the same soft tie. |

`sketchSolveResult` gets no new fields: every curve is determined by points (arc radius from start and centre, ellipse radii from the axis ends, poles are points, text from anchor and direction), and `points` returns all points. Helper quantities of the solver such as the focus of an ellipse, arc angles and curve parameters stay in the engine.

The new lists belong to `documentFormat` 3 (3.14, since 2026-12-11). A program that reads only version 1 or 2 refuses a file with them as too new (`newer_format`), not as damaged.

## 18.3 Constraints and dimensions

| Kind | `refs` | Meaning |
|---|---|---|
| `tangent` | curve, curve | They touch. If they share an end point (the same point id or two points joined by `coincident`), they run on there with the same or the opposite direction. The engine takes the choice from the current geometry, after that it is fixed. |
| `midpoint` | point, line or arc | The point is the middle of the line or arc. |
| `concentric` | two of circle, arc, ellipse | Same centre. |
| `collinear` | line, line | Both on one straight line. |
| `symmetric` | point, point, line or point; or curve, curve, line | Mirror images about the line or the point. With curves the second is the mirror image of the first, both of the same kind (a centre line counts as a line). This is the constraint of the tool “Mirror”. |
| `equal` | additionally arc and arc, arc and circle; ellipse and ellipse | Equal radii, with the ellipse both. |
| `pointOnCurve` | additionally point on arc (whole circle), ellipse, spline or conic (within the parameter range) | If the solution would push the point beyond an end of the spline or conic, the engine refuses it as `sketch_conflicting` and names this constraint. When dragging, the point stops at the end. |
| `radius`, `diameter` | arc too | As with the circle. |
| `arcLength` | arc | Length along the arc. |
| `majorRadius`, `minorRadius` | ellipse | \|majorEnd − center\| and \|minorEnd − center\|. |

A text is never a reference of a constraint. Pairings that the solver cannot map are **not** a format error but the problem `sketch_unsupported` of the sketch (19.3). That applies, for example, to a tangent between two lines, between an ellipse and a circle or arc, and to a spline or conic that does not end at an end point of the other curve, even when only a deleted coincidence has brought that about. `bad_document` with the path stays for statements that say nothing, such as a tangent or collinearity of a curve with itself.

## 18.4 Checks when reading and old documents

The engine checks a document when reading it (`engine/src/model/document.cpp`, `checkSketchLimits`) and refuses violations with `bad_document` and the path:

- All point ids of the curves exist in the sketch, curve ids are unique across all lists.
- Arc: centre, start and end pairwise different, \|start − center\| greater than 0.
- Ellipse: three different points, major radius greater than minor radius greater than 0.
- Spline: degree 2 to 5, multiplicities and knots as in 18.1, knots finite and strictly increasing; `fit` only with degree 3, `startTangent` and `endTangent` only with `fit`.
- Conic: three different points, `rho` in (0, 1).
- Text: `advance` and `height` greater than 0, at least one outline, each starts with code 0, each code has the right number of numbers, all finite, every coordinate at most `maxModelExtentMm`, `anchor` different from `direction`.
- Pattern: sources exist and are no copies of a pattern; `count1` from 1; the mandatory fields per `kind`; `angle` in (0°, 360°]; each instance has as many copies as there are sources, of the same kind and role; an element is a copy in at most one instance; suppressed means `copies` is empty.
- `symmetric` with curves: both curves of the same kind, the third reference a line, no text.
- **Drawing rule for ids:** The ids of the points, curves, texts and patterns of a sketch contain none of the characters `. [ ] ~ * # + , |` and do not start with `@`. The engine builds the names of region pieces, crossings and text outlines from them (`<curve>[<from>~<to>]`, `<a>*<b>#k`, `<text>.<k>`), and an id with one of these characters would make the names ambiguous. A violation is `bad_document` with the path (`kNameCharacters` in `engine/src/model/document.cpp`). The ids of the app (a letter plus a counter, 18.1) keep the rule by themselves.

**Old documents and keys.** The new lists and `role` are missing in older documents. Generator and engine do not write missing optional fields, so the sketch JSON, the step key (`engine/src/features/sketch.cpp`) and the mesh keys of a sketch without the new kinds stay byte-identical. A test reads the recorded answers `tests/fixtures/engine/solve-*.json` and writes them again (`engine/tests/unit/sketch_format_test.cpp`). This holds only as long as the app never writes an empty list. It removes an empty list after every change (`withoutEmptyLists` in `app/src/model/sketch-normalize.ts`, 20.1).

# 19 Engine: solver, copies and regions with general curves

## 19.1 Files

| File | Contents |
|---|---|
| `engine/src/sketch/sketch.hpp`, `sketch.cpp` | The data model of the engine: `Point`, `Line` (with `centerline`), `Circle`, `Arc`, `Ellipse`, `Spline`, `Conic`, `Text`, `Pattern`, `Constraint` with all kinds. |
| `engine/src/sketch/sketch_curves.hpp`, `sketch_curves.cpp` | The curves as plain numbers (ellipse from three points, spline and conic as a weighted B-spline evaluated by de Boor's algorithm) and the planegcs side: ellipses, splines, conics, text and the constraints that take them. |
| `engine/src/sketch/sketch_relations.hpp`, `sketch_relations.cpp` | Mirrors and patterns as equations between source and copy, including the row selection (19.3). |
| `engine/src/sketch/sketch_check.hpp`, `sketch_check.cpp` | Measuring the reference dimensions after solving and checking the residual of every equation. |
| `engine/src/sketch/sketch_system.hpp` | The order of the parameter block. |
| `engine/src/sketch/sketch_freedom.cpp` | The freedom analysis for points, lines, circles, arcs, ellipses and elliptical arcs; it does not take splines, conics and text. |
| `engine/src/model/profile_curves.hpp`, `profile_curves.cpp` | The general curves of the regions (intersections, area, polyline), OCCT behind it. |
| `engine/src/model/curve_contacts.hpp`, `curve_contacts.cpp` | The proof that two curves come close to each other only at the crossings found. |
| `engine/src/model/profile_face.cpp` | Builds the edges and the face of a loop for extruding. |
| `engine/tests/unit/sketch_curves_test.cpp`, `sketch_relations_test.cpp`, `profiles_curves_test.cpp`, `sketch_format_test.cpp` | The tests of this chapter. |

**What the tests check.** `sketch_curves_test.cpp` checks the degrees of freedom of every kind alone, every new constraint (number of equations, solving from a disturbed start, name in a conflict), the reference dimensions, holding the fit points while dragging, ellipses near a circle, splines of degree 2 to 5 and closed splines. `sketch_relations_test.cpp` checks mirrors and patterns (a mirrored chain line, arc, line; a mirrored slot with a centre line; six circles in a circle; three by two rectangles with a suppressed place; a text that turns along and is never mirrored; a ten by ten grid as a measurement). `profiles_curves_test.cpp` checks the regions (ellipse, intersections with `#1` and `#2`, touching, spline and conic, the figure eight, the letters H, t, o and 8, the side faces of a letter, the stability of the names).

## 19.2 Parameters and curves in the solver

The parameters of planegcs lie together in one block in a fixed order. This is mandatory (pointers to the parameters must stay valid, results depend on the place in memory). The number of parameters is fixed before filling (`countParameters`); a deviation is a `std::logic_error`. The order in `sketch_system.hpp`:

1. the fixed references (6 constants), only if a constraint names them,
2. points in list order (x, y), own before projected,
3. circle radii,
4. arcs: radius, start angle, end angle,
5. ellipses: x and y of focus 1 and the minor radius (hidden unknowns),
6. splines: a weight (constant 1) per pole, the knots, and for a fit point spline with a natural end a constant 0,
7. conics: three weights and two knots (constants),
8. texts: the advance (constant),
9. per driving constraint in list order: its value, the locked angle of a tangent at a shared end point, the constants of “Fix” and the hidden curve parameter of “point on spline or conic”,
10. patterns in list order, with their constants,
11. the targets when dragging (two constants each), the held fit points of a dragged spline among them.

**A sketch without the new kinds gets the same parameters in the same order as before.** A test in `sketch_curves_test.cpp` checks it bit for bit (`sketches without … kinds solve bit for bit as before`).

| Kind | Mapping to planegcs | Degrees of freedom alone |
|---|---|---|
| Arc | `GCS::Arc` with `addConstraintArcRules`; the angles start from `atan2`, the end angle lies above the start angle | 5 |
| Centre line | like a line | 4 |
| Ellipse | `GCS::Ellipse` with centre, focus 1 and minor radius; `InternalAlignmentPoint2Ellipse` ties the two axis ends (4 equations, tag 0) | 5 |
| Control point spline | `GCS::BSpline`, poles are the points, weights and knots constants; start and end are aliases of the end poles | 2 times poles |
| Fit point spline | as above, plus `InternalAlignmentKnotPoint` per inner fit point; the natural ends as a linear equation with constant factors (`naturalEndFactors`, second derivative zero at the end) | 2 times fit points, plus 2 per free end |
| Conic | `GCS::BSpline` degree 2 with the poles `start`, `apex`, `end` | 6 |
| Text | `anchor` and `direction` as points; `addConstraintP2PDistance` holds the advance | 3 |

Equations that belong to a curve (arc rules, alignment of the ellipse, knot points, natural ends, advance) have **tag 0**. `idsOfTags` skips tags less than or equal to 0, so a conflict never names them. Equations of a constraint carry its tag. The equations of a pattern carry tags after those of the constraints, and `idsOfTags` maps them to the id of the pattern so that a conflict names the pattern.

As before: diameters are doubled like FreeCAD, always the six-argument `addConstraintP2PAngle`, and **reference dimensions never go to planegcs**: they are measured after solving (`measure` in `sketch_check.cpp`).

**Dragging.** If the user drags a fit point, the other fit points of the same spline get the same soft target tie to their position before the drag as the dragged point (tag −1). Without that they would move along. The knots stay unchanged while dragging.

**Ellipse near a circle.** If the difference of the radii falls below 1e-6 mm while solving, the direction of the major axis is undetermined. The engine then reports `sketch_unsolvable` and names the ellipse in `refs`. When reading it demands major radius greater than minor radius.

## 19.3 Mirror and pattern: the mapping to the solver

A copy is an ordinary element. The engine ties its points to those of the source, by the role of the element:

| Element | Equations |
|---|---|
| Point, line, centre line | all points as pairs |
| Circle | centre as a pair, equal radius |
| Arc | both ends as pairs (with a mirror `copy.start` with `source.end`), equal radius; never the centre |
| Ellipse | centre and `majorEnd` as pairs, equal minor radius; `minorEnd` follows |
| Spline and conic | every pole, with fit point splines every fit point and, at a free end, the neighbouring pole, in the same order |
| Text (pattern only) | the anchor as a pair, the angle between the baselines of source and copy as a constant (`addConstraintL2LAngle`) |

A pair of points is made at most once per group (one mirror line, one instance of a pattern), even if several curves share the point. Pair equations: a mirror takes two rows (the connection perpendicular to the line, `addConstraintPerpendicular`, and the middle on the line, `addConstraintMidpointOnLine`), a rectangular pattern `addConstraintDifference` (offset as a constant), a circular pattern a linear equation with constant turning factors whose factors add up to 1; the constants are in the parameter block. A point that is its own mirror image (it lies on the line) gets `addConstraintPointOnLine`.

**Why a row selection (way B).** If copies share points, there are more equations than degrees of freedom. An example is a mirrored slot with its centre line: the centre line pairs the two centres, the side lines pair the ends. planegcs tells redundant from conflicting by solving without the redundant rows. If a double root is left then (the centre of a half circle from its two ends and the radius), it calls the relation conflicting although it is not. The engine therefore does not pass on all rows. Per relation group `planRelations` keeps only rows that are linearly independent of the equations of the copy curves and of the rows already kept. It tests this with a rank test of the gradients at the start position, in plan order, with a point pair the larger of the two rows first. The kept equations fix every copy exactly once, and the solver never sees a redundancy among them. The selection is the same for every solve and every drag request, nothing is switched off while dragging. A constraint of the user that repeats a mirror stays redundant and is reported.

**Copies nothing holds are not solved.** Before a sketch with patterns is solved, `detachCopies` (`sketch_relations.cpp`) takes out every place of a pattern whose copies nothing else holds: no constraint and no dimension (not even a reference dimension) names a copy or one of its points, no copy is fixed, no point of a copy is a source, the centre of a circular pattern, part of another place or a point of an element outside the copies. The solver gets the sketch without these copies (the place counts as suppressed there); `placeCopies` then sets them from the solved source with the pattern's motion (translation, rotation about the solved centre point or the origin) and takes over the radii. A place with a held copy stays with the solver with its equations as above; the other places of the same pattern are still placed. The result is the same as with the equations: dof and status come from the source (a copy has no freedom of its own), `freePoints`, `freeRadii` and `freeCurves` of a copy follow its source (with a circular pattern also the free centre), states, conflicts and redundancies name real constraints only. When a copy is dragged, `sourceTarget` maps the target onto the source point with the inverse motion; when a copy and its source (or two copies of one source) are dragged together, those places stay with the solver. If a placed copy lies beyond the model limit, the solve ends with `failed` (`extent`) as usual. The parameter order stays fixed (the reduced sketch keeps the order of the lists). Effect: 300 rectangles of a pattern solve in about 7 ms instead of 25 s.

`planRelations` throws a `SketchUnsupported` (derived from `SketchError`, `sketch_solver.hpp`) for relations that cannot be mapped: a text as a mirror image, copies that are not congruent with their source (a spline with other knots, a conic with another `rho`, a text with another advance), a point that a translation maps onto itself, a copy that would be the image of two different sources, a closed copy of an open spline. The solver throws the same for a tangent without an equation (two lines, an ellipse and a circle, a spline or conic without a shared end point, `sketch_curves.cpp`).

**`sketch_unsupported` is a problem of the sketch, not a format error.** It depends on what the sketch holds at the moment (a deleted coincidence can bring it about) and so must not make a valid document unreadable. `solve()` never lets the exception escape: the result has the status `failed` and `SolveResult::unsupported`, the geometry stays as it was sent, nothing is diagnosed, and the sketch has no regions (`markUnsupported`, `sketch_solver.cpp`). The sketch step of a rebuild (`engine/src/features/sketch.cpp`) reports it as the problem `sketch_unsupported` with the `refs` of the exception (the constraint or pattern first, then its elements); only this step fails, the rest is built. The app shows it as a sketch message with the title of the action (`HC-SKETCH-UNSUPPORTED`) and, at the step, as `HC-STEP-SKETCH_UNSUPPORTED` (text `model.problem.sketch_unsupported`). Test: `engine/tests/unit/model_test.cpp` (`a tangency the solver cannot map fails its own sketch step`).

## 19.4 What the engine returns

- `points` holds all points, also poles, fit points, axis ends and text anchors.
- `entities` names the state of every point, line, circle and every new curve and text. “full” means that all parameters of the curve are determined, the poles of a fit point spline included. “over” means that a contradictory constraint names it.
- `reference` holds the measured reference dimensions, also of the new kinds.
- `freedom` stays empty as soon as the sketch has a spline, a conic or a text (`analyseFreedom` returns before). `dof` comes from planegcs as before. The app reads the facts for these three curves itself from the states of the points (`screens/sketch/missing-curves.ts`: `curveFacts` returns `splinePoints`, `splineShape`, `conicPoints`, `textPosition`, `textRotation`; the text height is a stored value and no unknown of the solver, so it is never free). `missingEntries` (`missing-model.ts`) puts them behind the facts of the engine; a click selects the curve with its free points and brings them into view. The sentence `sketch.missing.uncovered` only stands when other shapes (`othersUnanalysed`) remain free and unnamed after that (`needsUncoveredNote`). The number in the field counts the entries as soon as there are some, `dof` otherwise. For elliptical arcs neither the engine nor the dimension tool has an arc length; the note `extentEllipse` stays.
- **Arcs, ellipses and elliptical arcs are analysed.** Their points (centre, start, end, ends of the axes) are the parameters. The equations that keep them a curve (the end of the arc on its circle, the minor axis at right angles to the major one, start and end of an elliptical arc on the ellipse) are rows of the Jacobian like the constraints. Their free motions are therefore counted the way planegcs counts them. New `FreedomFact.kind` values: `majorRadius` and `minorRadius` (ellipses and elliptical arcs), `arcLength` (the extent of an arc or elliptical arc, the angle between its ends) and `slide` (the arc can still slide along its circle or ellipse with its extent unchanged; the place is not told again where the same motion already changes the extent). `radius` names circles or arcs, never both in one fact. `direction` also applies to the major axis. `shape` additionally knows `arc` and `ellipse` (also for the elliptical arc).
- **Tangents.** Where two curves end tangentially at one point (`detail::tangentJoint`), the analysis takes the same row as the solver in `addJointTangent`: the sine of the angle between the two directions at that point (`directionAt`: for a line its direction, for an arc at a right angle to the radius, for an elliptical arc the tangent of the ellipse). The distance form has a double root there, its gradient is zero, and a linearisation would not see it. Without a shared end point the distance form stays.
- **Not analysed.** If a driving constraint has no equation for the analysis (curvature, offset with arcs), or a connected shape has more than 360 parameters (`kMaxParameters`), `analyseFreedom` reports `analysed = false` and `freedom` stays empty although the sketch has degrees of freedom. The app recognises this with `isNotAnalysed` (`screens/sketch/missing-model.ts`: state “open”, no facts, no splines, conics or texts, no drag, no preview) and shows the sentence `sketch.missing.notAnalysed` with the number of degrees of freedom instead of an empty list.
- **Shared rules of the app (`app/src/model/`).** `union-find.ts` (`UnionFind`) is the one grouping of point ids; `sketch-joints.ts` (`JoinedPoints`, `endPointsOf`, `curveJoint`) is the one joint rule and is used by `constraint-check.ts`, `offset-math.ts`, `sketch-modify/blend.ts` and others; `sketch-relations.ts` (`copyGroups`) and `auto-constrain.ts` group with the same `UnionFind`. Test: `tests/unit/model/joint-rules-shared.test.ts`.
- **Minimum length while dragging.** `drag-guard.ts` (`keepMinimumLength`, `MIN_DRAGGED_LENGTH_MM` = 0.01 mm) keeps the distance to the other end of every line above the minimum length while a single point is dragged, instead of pulling the line down to zero; `DragSession.send` calls it after `clampToExtent`. There is no message, the end stops at the limit. Test: `tests/unit/model/drag-guard.test.ts`.
- **Switching a dimension.** `SketchSession.setSelectedDimensionDriving` (`screens/sketch/session.ts`) calls `SketchEditor.setDriving` in one step; the card `DimensionModeCard.tsx` (selection in `dimension-mode.ts`) only shows with exactly one dimension selected and no tool running. A refused switch to driving goes through `report` and `reject-model.ts` (`PendingDimension.switchToDriving`: no offer “Add as reference dimension”). Tests: `tests/unit/sketch/dimension-mode.test.ts`, `tests/unit/model/dimension-driving.test.ts`.
- **Closed splines.** The drawing tools (`screens/sketch/spline-points-tool.ts`) close with a click on the first point from three points on (`addShape("spline", { …, closed: true })`). Later, `sketch-modify/spline-close.ts` closes and opens (command `sketch.splineClose.modify`, card `SplineCloseCard.tsx`), always for the whole group of source, mirror images and copies (`copyGroups`), because the engine requires congruent knots. The mathematics is in `model/spline-math.ts`: `interpolateClosed` solves the cyclic system of the cubic spline (m points, m + 1 simple knots, m poles), `unrollClosed` unrolls a closed spline in the pole order of OCCT and is the one place for it. The last entry of `fit` names the first point again; `fitPointsOf` in `sketch-shapes/spline.ts` gives each point once. Only splines of the drawing tools (`isRegularFit`, `isRegularControl`) can be closed or opened, otherwise `splineCloseShape`. Tests: `tests/unit/model/spline-math-closed.test.ts`, `sketch-closed-spline.test.ts` and the same cases against the engine in `sketch-closed-spline-engine.test.ts`, E2E `sketch-closed-spline.spec.ts`.
- **Dragging and snapping a dimension.** The select tool (`SelectTool`, `screens/sketch/select-tool.ts`) drags a dimension when the press lies on a hit of `kind: "dimension"` (number or dimension line). The HTML number in `SketchOverlay.tsx` passes press, move and release to the session with `numberPointer` and hands over the hit itself (`SketchSession.pointerDown(…, on)`); its click and double-click stay. After `DRAG_START_PX`, `SketchEditor.previewLabel(id, point)` shows the number at the pointer (the view only: no request to the engine, no document step; the point where it was grabbed is kept). On release exactly one `moveLabel` sets the place. That is **one** step for Undo, without solving and without touching the value. `Esc` and the right button (`cancelOpen`) call the `reset()` of the tool, which calls `cancelPreview()`; a refused `moveLabel` and a return to the start place do the same. `Tool.inProgress()` holds while dragging, the hint line says `dragLabel`. The snapping is plain maths in `screens/sketch/dimension-snap.ts`: `directionOf` and `linearDimensions` (only `distance`, `distanceX` and `distanceY` have a direction, the other kinds drag freely) and `snapLabel(direction, neighbours, point, pxPerMm)`, which returns the place, `across` (`row`, `spacing`), `along` and the guides. Neighbours count only when they run parallel (sine at most 1e-4). Across the dimension line the number snaps to the row of a neighbour, to the continuation of the gap of the two outermost rows (on both sides) and to the middle between two rows; along the line to the number of a neighbour in another row. The reach is `DIMENSION_SNAP_PX` = 8 pixels, never derived from the zoom; a row beats an equally near spacing. Nothing arranges, sorts or places dimensions by itself: the snapping only acts under the dragging pointer. Ctrl (`Pointer.ctrl`, `SketchSession.setCtrl` from key down and up in `SketchMode.tsx`) switches it off; Alt belongs to the view. The guides come from `SelectTool.preview()` as `SketchPreview.dimensionGuides`; the layer `previewDimensionGuides` in `three-sketch-layer.ts` draws them with the style `sketch.dimensionGuide` (colour `dimText`, dash-dot, the width of the guides). Tests: `tests/unit/sketch/dimension-snap.test.ts`, `tests/unit/sketch/dimension-drag.test.ts`, `tests/unit/model/dimension-drag.test.ts`, `tests/e2e/specs/sketch-dimension-drag.spec.ts`.
- **Distance of the number from the geometry in pixels.** The stored place of a number stays in model units (mm, relative to the geometry, `document/dimension-label.ts`); it is drawn at `displayedLabel(dimension, geometry, mmPerPx)` (`viewport/sketch/label-clearance.ts`): the number keeps a minimum distance in **pixels** from the geometry it measures, so that zoomed out it does not lie on its geometry or on the neighbouring numbers. The distance is half the extent of the horizontal text box in the direction of the number (`LABEL_HALF_WIDTH_PX` = 30, `LABEL_HALF_HEIGHT_PX` = 12 from `pick.ts`) plus `LABEL_GAP_PX` = 6, so 18 pixels above or below a horizontal line and 36 beside a vertical one (`labelClearancePx`). Per kind: the length of a line or of two points across the dimension line, on the side the number was put on (exactly on the line: the positive side); a length between a line, a circle and a point along the dimension line, away from the line or circle at its end; horizontal and vertical lengths away from both points; an angle at least `ANGLE_MIN_RADIUS_PX` = 24 (or the box distance) from the vertex, so that the number is on the arc that is drawn; diameter and radius outside the rim, arc length and the semi-axes of an ellipse outside the end; a number inside a rim and the ring number of an offset stay. Numbers that are further away are never pulled in; zoomed in (stored distance larger than the minimum) nothing changes, and the stored place does not change at any zoom. `dimensionGraphic` draws the number, the dimension line and the extension lines at that place (`DimensionGraphic.label`); the layer rebuilds the graphics on every change of zoom. Dragging (`select-tool.ts`) starts from the drawn place (no jump), stores the drawn place instead of one nearer to the geometry, and `linearDimensions(…, mmPerPx)` takes the drawn rows for the neighbours, so that the fixed reach of the snapping (8 pixels) matches what is seen; a row inside the distance of the dragged number's own geometry is no snap. A number therefore cannot be put on its geometry. Numbers of different dimensions keep no distance from each other; with a rectangle smaller than about 50 pixels they can touch at the corner. Tests: `tests/unit/viewport/sketch-label-clearance.test.ts`, `tests/e2e/specs/sketch-dimension-zoom.spec.ts`.

## 19.5 Regions with general curves

`findRegions` in `engine/src/model/profiles.cpp` keeps the naming for lines, circles and arcs and the analytic path. **A sketch of lines, circles and arcs only gives exactly the same regions and keys as before protocol 9.** New are ellipses, B-splines (splines and conics) and the outlines of text, the general curves (`GeneralCurve`, `LoopEllipse`, `LoopBSpline`). They count like all curves if they are not `construction`.

**Intersections.** Only pairs with at least one general curve are intersected by OCCT: `Geom2dAPI_InterCurveCurve` for crossings (also a curve with itself) and `Geom2dAPI_ExtremaCurveCurve` for touching. The search for touching is left out where bounds prove that it adds nothing (`curve_contacts.cpp`, `nowhereElse`). Curves that touch are always searched, and so is every pair with a curve that lies on another one: otherwise the names of the regions could change. Hits closer together than a tolerance are one. Pre-filters are the bounding boxes (`profile_curves.cpp`, `intersect` and `selfIntersect`).

**Parameters and names.**

- Line 0 at the first point, 1 at the second; circle the angle from +u; arc the angle from its start; ellipse `t` from `majorEnd` counter-clockwise; B-spline its knots, a closed one from knot 0.
- An intersection without a point of its own is called `<a>*<b>` (smaller id first). If two curves meet more than once, `#1`, `#2` … follow this rule (`generalPair`, `selfCrossings` in `engine/src/model/profiles.cpp`):
  - **Along an open curve:** If one of the two curves has two ends (a line from `p1`, an arc counter-clockwise, an open spline or conic from its start), `#k` counts in its direction; if both have ends, the one with the smaller id applies. Along such a curve two crossings change their order only where they coincide and vanish.
  - **Two closed curves with exactly 2 intersections:** like two circles. `#1` lies left of the line from the reference point of the curve with the smaller id to the reference point of the other (geometric rule). The reference point (`referenceOf`) is the centre of a circle or an ellipse, the mean of the poles of a closed spline, or the centre of the frame of a text outline (worked out in the text's own frame, so it moves and turns with the text). So every number follows its curve when it is moved or turned and changes only a little when a dimension changes.
  - **Two closed curves with 3 or more intersections** and **a closed spline that crosses itself 3 times or more:** by the parameter of the curve with the smaller id (an ellipse from `majorEnd` counter-clockwise, a closed spline from knot 0). This is the one limit of the rule: if a crossing slides across that start while a dimension changes, the intersections are renumbered and the keys of the regions there change. An extrusion of such a region then fails with `profile_not_found`, and the region has to be picked again. The text stands like this in the protocol (`Region`).

  A curve that crosses itself is called `<a>*<a>`, with `#k` in its parameter direction if it does so more than once (an open spline from its start, a text outline from its first point, which only moves and turns with its text). A closed spline that crosses itself exactly twice names `#1` the crossing from which the other lies counter-clockwise, seen from the mean of its poles; this turn does not depend on knot 0.
- Pieces are called `<curve>[<from>~<to>]` in parameter direction (ellipses counter-clockwise). A curve that crosses itself can have several pieces between the same corners (the two loops of a figure eight). The second and every further one in parameter order gets `+2`, `+3` … appended.
- The outlines of a text are the curves `<text id>.<k>` (`k` the index of the outline in `contours`). `elementIdOfCurve` (`app/src/document/element-kind.ts`) and `elementOf` in `profiles.cpp` take the part before the dot to find the state of the text for the outline.
- Order at corners: by the tangent angle, with equal tangents by the signed curvature, as with arcs. The derivatives come from `Geom2d_Curve::D2`.

**Text by the non-zero rule.** The outlines of a font overlap for many characters (Geist and Geist Mono, measured on the shipped files). An edge between two faces of the arrangement is dropped if both sides lie inside by the winding number of the outlines of the same text and the edge belongs to that text. So a letter becomes one region, counters as in the “o” stay holes and regions of their own, and a curve that runs through the letter splits it further. An outline is expressed as a periodic cubic B-spline with the knots 0, 1 … n (multiplicity 3 each): one Bézier piece per knot span. Outlines with fewer than two pieces or without area are dropped (`textOutlines`).

**The app stores merged outlines.** The fonts build many letters from outlines that overlap or cross themselves (the triangle in the “L”, the crossbar of the “t”). `app/src/fonts/union.ts` (pure, on numbers in the format of `TextContour.path`) cuts every segment where it meets others, keeps a piece when the area filled by the nonzero rule lies on exactly one side of it, and chains the pieces into closed outlines. The pieces stay exact parts of the original segments (a line stays a line, a Bézier segment keeps its degree). So the outlines of the filled area are stored, without inner lines: a “t” is one outline, a “B” has three (outside and two holes). If the computation cannot close, the outlines go on unchanged. The engine does not rely on it: raw, self-crossing outlines (for example from an older file) it cuts piece against piece (`selfIntersectPieces`, `profile_curves.cpp`; called in `selfCrossings`, `profiles.cpp`) and then applies the nonzero rule as above.

**Area and polyline.** The area of a piece comes from `chordArea` (Gauss-Legendre over every knot span), the polyline for `Region.loops` and `fill` from `polyline` with the same chord deviation as the circles (`GCPnts_TangentialDeflection`).

**Extruding.** `profile_face.cpp` builds edges from the data of a loop: `Geom2d_Ellipse` and `Geom2d_BSplineCurve` transferred to the sketch plane, one edge per smooth section. After extruding, the side faces carry the name of the curve with `/k` per section (`<curve>/<k>`, the corner between section `k` and `k+1` `<curve>/<k>~<k+1>`). After that, as always, `BRepCheck_Analyzer` plus the plausibility check of area and volume apply.

## 19.6 Limits of patterns

Three limits concern patterns. The engine checks them **before** the solver runs, in `model.sync` (`document.cpp`: `checkPatternValues`, `checkSolverGroups`) and in `sketch.solve` (`sketch_solver.cpp`), and answers with `limit_exceeded`.

| `limit.what` | Constant | Value | What it counts |
|---|---|---|---|
| `patternInstances` | `maxPatternInstances` | 500 | The places of **one** pattern: `count1` × `count2` rectangular, `count1` circular, the place of the sources and suppressed places included. The app's tools keep the same limit. |
| `patternValues` | `maxPatternCopiedValues` | 25,000 | The values that **all** patterns of a sketch copy together. |
| `solverGroup` | `maxSolverGroupSize` | 1500 | The size of the largest connected group the solver gets; places whose copies are placed after the solve (19.3) do not count (45.5). |

**Counting rule for `patternValues`.** Per pattern, the values one place copies times the places that are not suppressed. The place of the sources copies nothing (`copiedValuesPerPlace`, `copiedValues`, `patternValuesOverrun` in `sketch_relations.cpp`; the app counts the same in `app/src/model/pattern-values.ts`). The values per place come from the protocol constants:

| Constant | Value | Counted |
|---|---|---|
| `copiedValuesPoint` | 2 | per point that the sources use, once however many sources use it (ends of a line, centre of a circle, centre, start and end of an arc, centre and axis ends of an ellipse, every pole and fit point of a spline, start, apex and end of a conic, anchor and direction point of a text) |
| `copiedValuesLine` | 0 | in addition to the points |
| `copiedValuesCircle` | 1 | the radius |
| `copiedValuesArc` | 3 | radius, start and end angle |
| `copiedValuesEllipse` | 3 | the focus (two values) and the minor radius |
| `copiedValuesSpline`, `copiedValuesConic`, `copiedValuesText` | 0 | nothing in addition |

The number of places that still fit next to the existing patterns is `1 + ⌊rest / values per place⌋`, at most 500. In an otherwise empty sketch the limit of 500 places binds first for every source (a rectangle of four lines copies 8 values per place, 499 copies are 3992 values).

**Why 25,000 and no longer 800.** Until 2026-12-13 every copy was an unknown of the solver, and planegcs solved all copies of a sketch as one connected system with dense matrices: 100 places of a rectangle (792 values) took about 0.9 s, 300 places 25 s. Hence the 800 copied values per sketch. Since copies are placed after the solve (19.3), copies nothing holds cost the solver nothing; copies a constraint holds are bounded by the group limit `solverGroup` with what they really cost. `maxPatternCopiedValues` stays as a guard against sketches whose curves share points (many arcs on one centre copy more values than elements); with ordinary sources `maxPatternInstances` and `maxSketchConstraints` (which counts the pattern equations) bind first. The app keeps computing with the same constant (`patternRoom`), with no change to its code.

**In the app.** `patternRoom(sketch, sources)` works out for the chosen source how many places still fit next to the patterns that exist (`maxPlaces = min(1 + ⌊rest / values per place⌋, 500)`, 1 when not even one copy fits). The count fields of the two pattern tools (`draw/patternRect.ts`, `draw/patternCirc.ts`) report the error `valuesTooMany` with `sketch.count.valuesMax` while you type; the shape (`sketch-shapes/pattern.ts`) refuses with the `InvalidCode` `patternValues`, with the same numbers that the engine would name. If there is no room at all for a copy (`maxPlaces` below 2), the error in the field is `sketch.count.valuesNone` and the refusal the `InvalidCode` `patternNoRoom`. The message for `limit_exceeded` when a file is opened is `HC-FILE-006` with the name of the limit; for `patternValues`, `problemText` (`files/problem.ts`) appends the sentence with the possible places (`files.limit.patternValuesPlaces`, with fewer than 2 places `files.limit.patternValuesNone`), from `pattern`, `perPlace` and `maxPlaces` of the `LimitDetail`. Tests: `tests/unit/model/pattern-values.test.ts`, `tests/unit/model/sketch-pattern-values-engine.test.ts` (against the real engine), `engine/tests/unit/sketch_relations_test.cpp`.


# 20 App: shapes, tools, copies and text

## 20.1 The seams of the sketch shapes

A shape is a `ShapeModule` in `app/src/model/sketch-shapes/<shape>.ts` (11.1). For this step the seams grew so that a new shape only adds new files:

- **`ShapeDraft`** (`model/sketch-shape.ts`) now offers `arc`, `ellipse`, `spline`, `conic`, `text` and `pattern`, plus `line(…, { role: "centerline" })` and `constraint(kind, refs)` with up to three references (`symmetric`). New ids come from `id(kind)` with the letters from 18.1 (`IdKind` in `document/types.ts`, `element-kind.ts`).
- **`ShapeModule.command`** (`defineShapeCommand`) describes the shape as a command. `defineShapeCommands` (`commands/builtin-sketch.ts`) makes `sketch.<shape word>.add` of it, where a hyphen of the shape id becomes a capital letter (`line-midpoint` becomes `sketch.lineMidpoint.add`). The title is `commands.sketch.<shape word>.add` in the catalogue. Line, rectangle and circle have commands of their own and no description.
- **`ShapeModule.removal`** gives a `RemovalHook` per element kind (`line`, `circle`, `arc`, `ellipse`, `spline`, `conic`, `text`, `pattern`). Two modules that set the same kind abort at load (`collectRemovalHooks`). A kind without a hook follows `defaultFate` (`model/sketch-removal.ts`): a curve falls with any of its points, the points only it used fall with it, constraints and dimensions fall with every element they name.
- **`RemovalHook.fate(element, removed, points)`** answers `"keep"`, `"remove"` or `{ replace, remove? }` (the element changed, plus ids that go along). `RemovalHook.together(sketch, removed)` names, before the first pass, ids that have to go along with the named ones because elements built alike must fall alike. The spline hook (`spline.ts`) uses it: a mirror or pattern of a spline loses the same point at the same place in all copies, otherwise the engine would find copy and source built differently. The pattern hook (`pattern.ts`) turns the deletion of a copy into suppressing its whole instance (`suppressed`, the other copies of the instance go with it) and lets the pattern fall only with a source or its centre; the copies of the other instances stay ordinary elements.
- **Copies after a formula (`layPatternCopies`).** If the spacing, direction or angle of a pattern follows a formula, a parameter changes the numbers of the pattern without the points of the document moving. The solver, however, starts at the points it is sent and would find sources and copies equally wrong. So `layPatternCopies` (`model/sketch-relations.ts`) puts every copy at the image of its source by the current numbers before sending (copies within `SAME_PLACE_MM` stay; a solved document, a drag and a fresh pattern come back as the same object; suppressed places and a pattern that lacks a number stay). `forEngine` (`model/engine-input.ts`) calls it for `model.sync` (every sketch of the timeline) and `sketch.solve`, before `withoutFormulas`. When a sketch is opened (`SketchEditorImpl.open`, `sketch-editor.ts`), the app then shows the solved result (`applySolved`), not the points as the document holds them. This solved state is in the field `shown` while the document still holds the older points (after a parameter change; otherwise `null`). `workBasis()` returns `shown ?? basis`: every edit, every drag and every measurement starts from what the user sees. Opening alone does not change the document and costs no undo step; only the first change writes the solved sketch into the document. Test: `tests/unit/model/sketch-pattern-formulas.test.ts`.
- **`ShapeModule.normalize`** takes `Normalizer`s (`model/sketch-normalize.ts`): rules that bring every sketch into its normal form after every change and return the same object when there is nothing to do. Built in are `emptyLists` (never write empty optional lists, 18.4) and `forms`. The spline sets `startTangent` and `endTangent` to `"free"` when a tangent holds the end, and takes them back when not; the mark `"cut"` of a trimmed end it leaves alone (24.4).
- **`Invalid`** (`model/sketch-shape.ts`) is the refusal of an input. Its message is English (commands and logs read it). If it has a **`code`** (`InvalidCode`), the interface words it itself: `reject-model.ts` takes `sketch.reject.invalidCode.<code>` instead of the message. `INVALID_CODES` (`model/sketch-shape.ts`) is the list of all codes with the names of the numbers their text names (whole numbers only: a length would need the document unit and the decimal separator of the language, so sentences about lengths name no number). `InvalidCode` and `InvalidParams` are derived from it, and `new Invalid(message, code, numbers)` is typed so that a code does not compile without its numbers. The texts are in `translations/{de,en}/sketch.json` (`sketch.reject.invalidCode.<code>`); a text missing in one language breaks the type check, and so does a code without a text or a text without a code (a type line in `tests/unit/model/invalid-codes.test.ts`). A sentence says what is wrong with the input and what to do; **what the user was making is in the title** (`sketch.reject.<tool>Title`, for example “Ellipse not applied”, “Cannot mirror”; `reject-model.ts`). A dimension and a formula keep the general title (“This change is not possible”). Every refusal without a code appears with its English message behind “This change is not possible” (`HC-SKETCH-INVALID`); that is allowed only where only a command or a script gets to (checks of units, signs and ids that tools and fields settle before). The source-text test `tests/unit/model/invalid-codes.test.ts` reads `app/src` and fails when a new `new Invalid(…)` or a hand-built refusal outcome (`reason: "invalid"`) has no code and is not in `COMMAND_ONLY` with a reason; an entry there that no longer exists fails it too. It also checks that every code has a German and an English text (with exactly the numbers the code names) and that the dialog (`rejectText`) shows the sentence under the title of what the user made.

## 20.2 The drawing tools

A tool is a `DrawToolModule` in `app/src/screens/sketch/draw/` (11.2). New:

- **`toolbar.family`** assigns a tool to a family (`line`, `rectangle`, `circle`, `arc`, `polygon`, `slot`, `curve` for ellipse, splines and conic, `mark` for point and text, `relation` for mirror and the patterns). `menuSections` (`screens/main/toolbar-registry.ts`) forms the sections of the group menu from it, one per family, with a line between them; the order is `order`, then id. A family whose `order` numbers are not contiguous would split into two sections. How the sections are spread over columns is in 12.2. A group shows at most four buttons (`toolbar.button`): in “Create” these are line, rectangle and circle, all others stand in the menu.
- **`MultiPointTool`** (`screens/sketch/multi-point-tool.ts`) is the base of the tools with a fixed number of clicks (`clicks`): the clicks stay as `Anchor`s (point of the sketch, origin, snap point, curve or free). At the last click it calls `commit()`. Press, drag and release sets the first two points. `commitTyped()` applies when only the last point is missing. `SegmentTool` (centre line, line from the centre), `TangentCircleTool`, `StraightSlotTool` and `ArcSlotTool` and the polygon tools build on it.
- **`SplinePointsTool`** is the exception: a spline has no fixed number of clicks. A double-click (`DOUBLE_CLICK_MS`, `DRAG_DRAW_PX`) or **`Tool.finish()`** ends it. `finish` is optional in the contract `Tool` (`tool.ts`); the session (`finishTool` in `session.ts`) calls it on Enter when no field is open and the tool has begun, and publishes the state afterwards. Until then nothing is in the sketch.
- **`RelationTool`** (`relation-tool.ts`) is the base of mirror and patterns: the sources are the selection at the start (`copyableSources`) or are clicked, a click into empty space ends the choice. `applyAndLeave` makes the change if no command holds an undo group open, and goes to selecting afterwards.
- **`TextTool`** (`draw/text.ts`) holds the state of the dialog; `TextDialog.tsx` is only the view on it (`FeatureDialog`), and `text-form.ts` checks purely: from text, font, weight and height it makes a `TextVerdict` (the outlines or exactly one problem).
- The test `tests/unit/sketch/sketch-cursor-session.test.ts` expects exactly the existing drawing tools.

## 20.3 Copies, groups and line type

`model/sketch-relations.ts` holds the pure functions: `applyTransform`, `copySources` (makes the copies of a set of sources as new elements at the target place; sources that share a point have copies that share the copied point), `rectangularInstances`, `circularInstances`, `ownMirrorImage` (an element that lies on its mirror image gets no copy), `checkedSources` (checks the sources, refuses the copy of a pattern when mirroring with the code `mirrorPatternCopy`) and **`copyGroups`**. `copyGroups(sketch)` forms the groups of curves that are copies of one another: source, mirror images (the `symmetric` constraint with two curves and a line) and copies of a pattern, across mirrors of mirrors. Two things depend on it: `withLineType` (`model/sketch-linetype.ts`) sets the line type on the whole group, because the engine refuses a copy with another role than its source, and the spline hook (20.1) deletes the same point in the whole group.

The command **`sketch.element.linetype`** (`ids`, `type`: `normal`, `construction` or `centerline`) takes lines, circles, arcs, ellipses, splines, conics and texts; a centre line is possible for lines only. The sketch palette (`SketchPalette.tsx`, `line-type-model.ts`) shows a `Segmented` with the three choices for the selection. `MainWindow.tsx` calls the command with `runCommand` and reports an error with the title `sketch.palette.lineTypeFailed` (“Line type not changed”) and the code **`HC-MAIN-031`**.

## 20.4 Count fields

A field of the kind `count` (`TypedFields`, `screens/sketch/typed-fields.ts`) reads a plain text of sign and digits with `parseCount` (`document/quantity.ts`) as a whole number without a unit; every other text is a formula that `parseScalarInput` reads with the range `count` (13.6). `formulaMin` names the smallest count a formula may give when it differs from that of a fixed number (the patterns allow 1). A `CountRule` has `min`, `max` and `word` (`sides` or `places`). The error (`notWhole`, `tooFew`, `tooMany`, with the rectangular pattern `totalTooFew` and `totalTooMany`) is translated by `countErrorText` into `sketch.count.*`; the text names the number typed, so it is true at every key press. Rules: `SIDES_RULE` 3 to 100 (`arc-tool-parts.ts`), `CIRCULAR_COUNT_RULE` from 2, `RECTANGULAR_COUNT_RULE` from 1, both up to `MAX_PATTERN_INSTANCES` (500, `sketch-shapes/pattern.ts`). The rectangular pattern also checks the product of the two numbers (`PlaceFields` in `draw/patternRect.ts`). Both pattern tools then check whether the places still fit next to the patterns the sketch already has (`patternRoom`, 19.6): otherwise the error is `valuesTooMany` (text `sketch.count.valuesMax`: “With this source at most {places} places fit (each place copies {perPlace} values, at most {limit} per sketch).”). The total angle of the circular pattern has the limit 360° (`MAX_ANGLE_DEG`, `draw/patternCirc.ts`); above it the field reports `angleTooLarge` (`model.quantity.angleTooLarge`: “The angle may be at most {max}°.”).

## 20.5 Text, fonts and the texts per package

`app/src/fonts/` makes outlines from text, font and weight: `load.ts` loads the two shipped variable WOFF2 files at program start, `outline.ts` makes the outlines from the line with fontkit (version 3, MIT) and `font.layout` (the kerning and ligatures of the font included), `flatten.ts` turns them into polylines for the preview. The weight is the axis `wght` (100 to 900). The height is that of the capital letters (`capHeight`). The coordinates keep five decimals. A height with a formula is refused by the shape `text` (`sketch-shapes/text.ts`): stored outlines follow no parameter. After `textOutline`, `text-form.ts` checks the limits: width plus position at most `MAX_MODEL_EXTENT_MM`, points, curves and outline segments at most `MAX_SKETCH_GEOMETRY`. fontkit stands with its dependencies in the list of third-party components (`third_party/notices.sources.json`, `npm run check:notices`).

**Texts per package.** The texts of all sketch tools are in `translations/de/sketch.json` and `translations/en/sketch.json` under `sketch.*`. Every package adds keys of its own there; `npm run texts` names a key that stands twice in a file (60.3).

## 20.6 Snap points, curvature comb and tests of the app

- **Snap points** (`viewport/sketch/fractions.ts`, `fractionMarks`): line and arc 25, 50 and 75 percent, circle the four quarter points, ellipse the four axis ends. Spline, conic and text have none. `anchorOf` (`screens/sketch/snap.ts`) ties a point on a curve of the sketch (line, circle, arc, ellipse, spline, conic) with `onCurve`; on a projected arc and on text it takes only the position. The imagined sharp corner of a rounding (`corners.ts`) ties a point with `onCurve` and `alsoOnCurve` to both neighbours (the commands and shapes take `alsoOnCurve` as part of `point`).
- **Curvature comb** (`model/curvature-comb.ts`, `curveOfSketch`): line and circle in closed form, arc, ellipse, B-spline and conic as a parametric curve with a table of the arc length. A text has no comb (`SketchCurveType` in `document/analysis-targets.ts`); `drawnCurvesOf` leaves construction curves out.

**Tests.** `tests/unit/sketch/draw-<tool>.test.ts` per tool, plus `count-fields.test.ts`, `snap-fractions.test.ts`, `snap-corner.test.ts` (with `tests/unit/viewport/sketch-corners.test.ts` and `tests/unit/model/point-on-two-curves.test.ts`), `line-type-model.test.ts`, `text-form.test.ts`, `text-session.test.ts`, `draw-spline.test.ts`, `draw-line-tangent-arc.test.ts`. The shapes: `tests/unit/model/sketch-shapes-curves.test.ts`, `sketch-shapes-lines.test.ts`, `sketch-relations.test.ts`, `sketch-pattern-removal.test.ts`, `sketch-pattern-formulas.test.ts`, `sketch-copy-links.test.ts`, `sketch-copy-links-engine.test.ts` (against the real engine), `sketch-mirror-self-image.test.ts`, `sketch-normalize.test.ts`, `sketch-typed-dimensions.test.ts`, `spline-math.test.ts`. The fonts: `tests/unit/fonts/text-outline.test.ts`.

# 21 Protocol: ellipse arc, dimension `offset` and `sketch.curveOps`

The sketch tools that change what is there (trim, extend, break, fillet, chamfer, blend curve, offset, copy, move, scale, edit a pattern) need little from the protocol: one curve kind, one dimension kind, new step kinds and one read-only command. The bookkeeping (ids, constraints, copies, formulas, steps) stays entirely in the app (chapters 23 and 24). The engine delivers only what the app cannot do cheaply or exactly by itself: where all kinds of curves cut each other, and the approximation of an offset of general curves. The protocol version stays **9**; the new kinds belong to `documentFormat` 3 (3.14).

## 21.1 The part `sketch-modify.json`

`protocol/parts/sketch/sketch-modify.json` holds the document type `SketchEllipseArc`, the problems `offset_too_large` and `curve_not_found` and the command `sketch.curveOps`. A part may not hold `types` and `messages` and may not extend enumerations (6.2). So the types of the command (`CurveOp` and its follow-up types), its answer `sketchCurveOpsResult`, the dimension kind `offset` and the step kinds are in the main source `engine-protocol.json`, and the list `ellipseArcs` is in `sketch-curves.json` (field group `SketchCurveLists`).

| Place | Change |
|---|---|
| `SketchCurveLists` (`sketch-curves.json`) | also `ellipseArcs`, optional like `ellipses`. |
| `Dimension.kind` | also `offset` (21.3). |
| `SketchStep.kind` | also `trim`, `extend`, `break`, `fillet`, `chamfer`, `blend`, `offset`, `copy`, `ellipseArc`. These are the steps of the modify tools; their members are the elements the step created. Move, scale and editing a pattern add no step, like dragging. |
| `SketchSpline.startTangent`, `endTangent` | besides `"free"` the value `"cut"` (21.6). |
| `Parameter` | also `comment` (at most `maxParameterCommentChars` = 500 characters, counted in Unicode code points; the engine reads it only for this check) and `favorite` (only `true` or absent). |
| Constants | `copiedValuesEllipseArc` = 5, `maxCurveCuts` = 100000, `maxParameterCommentChars` = 500. |
| `LimitDetail.what` | also `curveCuts` (21.5). |
| `maxSketchConstraints` | The dimension `offset` counts with its rows (21.3). |
| Id letter | `u` for the ellipse arc (`IdKind` in `app/src/document/types.ts`). |

The generated code is, as always, in `app/src/engine/generated/protocol.ts` (`SketchEllipseArc`, `CurveOp`, `CurveCuts`, `OffsetSpline`, `SketchCurveOpsCommand`, `SketchCurveOpsResult`), `app/src/document/generated/document-schema.ts` and `engine/src/generated/protocol.hpp`.

## 21.2 The ellipse arc `SketchEllipseArc`

A piece of an ellipse, counter-clockwise from `start` to `end`.

| Field | Rule |
|---|---|
| `id`, `construction` | as for the other curves. A construction ellipse arc belongs to no region. |
| `center`, `majorEnd`, `minorEnd` | describe the whole ellipse exactly as for `SketchEllipse` (major radius greater than minor radius, `minorEnd` a quarter turn counter-clockwise from `majorEnd`). `majorEnd` and `minorEnd` need not lie on the piece. |
| `start`, `end` | points of the sketch on that ellipse; the engine keeps them on it, as it keeps the end of an arc on its circle. All five points are different (`start` equal to `end` would be a whole ellipse, a `SketchEllipse`). |

The parameter of a point is the angle `t` of the whole ellipse: point = `center` + cos t · (`majorEnd` − `center`) + sin t · (`minorEnd` − `center`), counted counter-clockwise from `majorEnd`. The tools make the arc by trimming or breaking an ellipse (24.2). Everything that takes an ellipse also takes an ellipse arc as its whole ellipse: `pointOnCurve`, `concentric`, `equal`, `majorRadius`, `minorRadius`.

## 21.3 The dimension `offset`

`Dimension.kind` `offset` keeps copies at a fixed distance from their sources. It is always driving; a reference dimension `offset` is `bad_document`.

| Field | Rule |
|---|---|
| `refs` | Pairs `[source, copy, source, copy, …]`, at least one pair, an even number. A pair is line–line or two of circle and arc (circle–circle, arc–arc, circle and arc in either order). Every id occurs at most once in the dimension. Sources may be projected or an axis, a projected arc too (a fixed arc of the solver); the app's offset tool offers projected arcs as sources like projected lines and circles (`offset-math.ts`, `findChain`). Copies are own curves of the sketch. |
| `value` | greater than 0, in mm. |

Wrong pairings are errors of the document (`bad_document` with a path; `readOffset` in `engine/src/model/document.cpp`). The app shows the value at the first pair.

**Counting against `maxSketchConstraints`:** one equation per reference (2 per pair) and 2 more for every copy that is a line or an arc. That is the most the solver gives a pair (22.5): one row for the position (parallel or concentric), the value row and one normal at each of the two ends of the copy. The engine counts in `offsetEquations` (`document.cpp`), the app does the same in `app/src/document/model-limits.ts`.

## 21.4 The command `sketch.curveOps`

Stateless like `sketch.solve`: the engine keeps nothing. The command changes nothing and proposes no constraint.

| Field | Rule |
|---|---|
| `sketch` | `SketchData` as the last `sketch.solve` had it. The sketch is **not solved**; it is taken as it is. It is read and checked as for `sketch.solve`: `bad_document` and `limit_exceeded` name the path below `sketch`. |
| `projected` | optional, for a sketch on a body face: its projected geometry (`StepStatus.projected`). Its lines, circles and arcs take part in `cuts`. |
| `op` | `CurveOp`, tagged by `op`: `cuts` or `offsetApprox`. |

Answer `sketchCurveOpsResult`: `op`, `cuts` or `offset` depending on the operation, `problem` on failure (and nothing else of the operation) and `timeMs`.

### Operation `cuts`

Input: only `{ "op": "cuts" }`. Answer `cuts`: one `CurveCuts` entry per curve that takes part, in the order of the sketch (lines, circles, arcs, ellipses, ellipse arcs, splines, conics, then the projected lines, circles and arcs), also for a curve that meets nothing. All curves take part, construction curves and centre lines too; texts do not. A curve without length or without a shape in the kernel has an empty entry.

| Field of `CurveCuts` | Content |
|---|---|
| `curve` | the id of the curve (own or projected). |
| `cuts` | the places where it meets another curve (or itself), sorted by `t`, by `with` for equal `t`. |
| `extensions` | lines, arcs and ellipse arcs only: the hits of their extension. Absent for every other curve and for a line, arc or ellipse arc without length; empty when the extension meets nothing. |

`CurveCut`:

| Field | Content |
|---|---|
| `t` | the parameter on this curve (table below). |
| `x`, `y` | the place in sketch coordinates (mm). |
| `with` | the id of the other curve; for a spline or conic that crosses itself, its own id (the place is then listed at both parameters). |
| `kind` | `end`: an end point of one of the two curves lies there (on the other curve, or both end there). Otherwise `cross` when the directions differ (absolute value of the cross product of the unit directions above 1e-5), and `touch` when the curves run along each other there. |

`CurveExtensionHit`: `end` (`start` or `end`: beyond which end it is extended), `t`, `x`, `y`, `with`. Per end the nearest hit comes first. A hit at the end itself, or at the other end of an arc, is a cut, not an extension hit. `t` lies outside the curve's own range: below 0 or above 1 for a line; for an arc and an ellipse arc on the whole circle or ellipse (beyond the end up to the start again, or before the start back to the end).

**The parameter `t` per curve kind** (`CurveCut.t`, the same counting as in `app/src/model/curve-pieces.ts`, so an answer of the engine is valid there as it comes):

| Curve | `t` |
|---|---|
| Line | 0 at `p1`, 1 at `p2`. |
| Circle | angle in rad from +u, counter-clockwise, 0 to 2 π. |
| Arc | angle in rad from its start, counter-clockwise, 0 to its sweep. |
| Ellipse | the angle `t` of the whole ellipse from `majorEnd` (21.2), 0 to 2 π. |
| Ellipse arc | the same angle `t`, from the `t` of its start to that of its end; may go beyond 2 π. |
| Spline | its knots, first to last. |
| Conic | 0 at the start, 1 at the end. |
| projected curves | like own curves of their kind. |

### Operation `offsetApprox`

Input: `{ "op": "offsetApprox", curve, distance, tolerance }`.

| Field | Rule |
|---|---|
| `curve` | id of an own curve (no text, not projected). |
| `distance` | mm, not 0, at most `maxModelExtentMm` in absolute value. **Positive: to the left of the direction the curve runs** (seen from above on the sketch plane; a line from `p1` to `p2`, arcs, ellipses and ellipse arcs counter-clockwise, so towards their centre; a spline along its knots, a conic from start to end). Negative: to the right. OCCT counts the other way round; the engine turns the sign. |
| `tolerance` | largest allowed distance of the approximation from the exact offset in mm, 1e-7 to 1, default 0.001. |

Outside these bounds the engine answers `bad_message`; the generated reader does not hold numbers to their bounds, the engine checks them itself (`checkOffsetRequest` in `engine/src/sketch_ops/sketch_ops.cpp`).

Answer `offset`: an `OffsetSpline`, a non-rational B-spline laid out like a `SketchSpline` (poles in curve order, knots strictly increasing, open and clamped with multiplicity degree + 1 at both ends). Degree 2 to 5: the offset of a straight piece comes from the kernel with degree 1 and is raised to degree 2, the same curve. The offset of a closed curve starts and ends at one place (first and last pole equal). `periodic` is allowed by the type, but the engine never delivers a periodic spline (`fitOffset` in `engine/src/model/profile_curves.cpp` rejects it as the wrong kind). For a closed spline the application makes a closed one itself: `model/closed-offset.ts` lays a closed cubic spline through points of the exact offset and measures it against the offset; if 144 points do not reach the tolerance, the engine's open answer is used. `maxError` is the largest measured distance from the exact offset, at most `tolerance`.

## 21.5 Problems, errors and limits

What the operation cannot compute is a **normal answer with `problem`**, never an error message:

| Code | When | `refs`, `values` |
|---|---|---|
| `curve_not_found` | `curve` names no own curve: no id, a point, a pattern, a text, a projected edge. | `refs`: the id as sent. |
| `offset_too_large` | The absolute value of `distance` reaches the smallest radius of curvature on the side of the offset. The offset would fold back on itself (cusps). Nothing is approximated. | `refs`: the curve; `values`: `distance` (as sent, mm) and `minRadius` (mm). |
| `kernel_failed` | The kernel cannot offset the curve or cannot approximate it within `tolerance` (a curve without length, a spline with a corner, too long or too winding), or it returns a B-spline of another kind than an open, non-rational one of degree at most 5. | `refs`: the curve; `values`: `maxError` (the last measured error, 0 for a curve without a shape) and `tolerance`. |

The general codes come as an error message: `bad_message` (a field outside its bounds), `bad_document` (the sketch is faulty, with a path below `sketch`) and `limit_exceeded` (the usual limits of the sketch, plus the following one).

**Limit `maxCurveCuts` = 100000.** All places of the answer `cuts` are counted together, cuts and extension hits, each meeting at both curves (with short ids about 12 MB of JSON, below `maxHeaderBytes`, 256 MiB, 6.7). The engine refuses more with `limit_exceeded` and `limit.what` = `curveCuts` (`actual`: the number at which it stopped counting; `allowed`: 100000) instead of building an answer the frame could not carry.

**Limit of the approximation: 200 segments.** The approximation is searched with at most 200 segments and degree at most 5. If that is not enough, it is `kernel_failed`. If the measured error is above `tolerance` (the kernel only estimates it), the engine tries up to three times more with half the tolerance.

## 21.6 Spline ends: `"free"` and `"cut"`

`startTangent` and `endTangent` of a fit point spline (open, with `fit`) say that the natural end condition (second derivative zero) is left out at that end.

| Value | Meaning |
|---|---|
| absent | natural end: the fit points alone define the curve. |
| `"free"` | Something else holds the direction, a tangent constraint to another curve. The app takes the mark away as soon as no tangent holds the end any more. |
| `"cut"` | The curve was trimmed or broken here and keeps the curvature it had there. The condition is left out for good; the app keeps the mark even when no tangent holds the end. |

The solver reads both values the same. The difference matters only to the app: without `"cut"` the normaliser would take the mark away at the cut end, the curve would get the natural end condition back and change its shape (24.4).

# 22 Engine: `sketch.curveOps` and the solver for ellipse arc and offset

This chapter describes what the engine does for the modify tools: the command `sketch.curveOps` (22.1 to 22.3), the ellipse arc in the solver (22.4), the dimension `offset` (22.5) and the guards of the solver (22.6). The protocol side is in chapter 21.

## 22.1 Files

| File | Content |
|---|---|
| `engine/src/core/engine.cpp` | The command is wired in directly (`cmd::kSketchCurveOps`), like `sketch.solve`; there is no command register. A faulty field below `sketch` is `bad_document` with a path, every other one `bad_message`. |
| `engine/src/sketch_ops/sketch_ops.cpp` | `run`: checks the request, reads the sketch with `model::readSketch` (as `sketch.solve` does) and calls `computeCuts` or `offsetApprox`. |
| `engine/src/sketch_ops/curve_set.cpp` | `collectCurves`: all curves of the sketch as `CurveRec` (kind, kernel geometry, ends and their parameters, bounding box), in the order of the answer. |
| `engine/src/sketch_ops/cuts.cpp` | `computeCuts`: cuts and extension hits. |
| `engine/src/sketch_ops/offset.cpp` | `offsetApprox` and the curvature check (`detail::sideCurvature`). |
| `engine/src/model/profile_curves.cpp` | the curve maths the regions use too: `curves::intersect`, `selfIntersect`, `nearest` and `fitOffset`. |
| `engine/CMakeLists.txt` | collects all `engine/src/sketch_ops/*.cpp` with a glob; a new source file there needs no entry. |
| `engine/tests/unit/sketch_ops_test.cpp`, `sketch_offset_test.cpp` | tests of the command and of the dimension `offset`. |

The operations can be cancelled (`throwIfCancelled`: for `cuts` every 64 curve pairs, for `offsetApprox` before and after the curvature check).

## 22.2 Cuts (`cuts`)

The places come from the same computation the regions are cut with: the same touching distance `kTouch` = 1e-6 mm, the same merging of hits that lie closer together than `kCluster` = 1e-5 mm. A place of this answer therefore lies where a piece of a region ends.

1. **Find the pairs.** The curves are sorted by the left edge of their bounding box; only pairs whose boxes touch (gap `kBoxGap` = 2 · `kTouch`) are computed. Without this pre-check a thousand curves would be up to 500,000 pairs.
2. **Hits per pair.** Lines, circles and arcs among themselves use the closed formulas (`exactMeetings`), every pair with an ellipse, an ellipse arc, a spline or a conic uses OCCT's `curves::intersect`. In addition come the end points that lie on the other curve (`meetings`): OCCT does not always report them, and the regions add them the same way.
3. **Kind of the place.** If an end of one of the curves lies there, it is `end` and `t` is exactly the parameter of that end. Otherwise the cross product of the unit directions decides: above 1e-5 `cross`, else `touch`.
4. **Self-intersections.** A spline or conic that crosses itself (`selfIntersect`) gets the place twice, at both parameters, with its own id as `with`.
5. **Sort.** Every entry is sorted by `t`, then by `with`.
6. **Extensions.** For every line, arc and ellipse arc (projected ones too) a helper curve is laid beyond each end: a ray for a line, the rest of the whole circle or ellipse for an arc and an ellipse arc. Its hits with all other curves come as `extensions`, the nearest per end first. The helper curve is never part of the sketch.
7. **Counting.** Every place counts against `maxCurveCuts` (21.5); counting stops at the first place past the limit.

## 22.3 Approximation of the offset (`offsetApprox`)

Order in `offsetApprox` (`offset.cpp`):

1. The curve is looked up among the own curves (`findOwnCurve`); none: problem `curve_not_found`. Without kernel geometry: `kernel_failed` with `maxError` 0.
2. **Curvature check.** `detail::sideCurvature` samples the curvature of the curve on the side of the offset at 4096 points and refines every real maximum with a golden-section search. If |`distance`| · curvature ≥ 1 − 1e-12, it is `offset_too_large` with `minRadius` = 1 / curvature. The check runs before the approximation so nothing folds back.
3. **Approximation.** `curves::fitOffset` builds a `Geom2d_OffsetCurve` (OCCT offsets to the right, the protocol to the left: the sign is turned) and approximates it with `Geom2dConvert_ApproxCurve` (continuity C2, at most 200 segments, degree at most 5). The error is measured against the exact offset at the same parameter, densely in every span and at both ends; if it is above `tolerance`, there is another attempt with half the tolerance, at most three times. The result must be an open, non-rational B-spline; a degree 1 result is raised to degree 2.
4. OCCT cannot offset a curve with a corner (a spline with a knot of full multiplicity); that is `kernel_failed` ("the kernel cannot offset this curve").

The app offsets lines, arcs and circles itself and exactly (23.7); this operation is for ellipse, ellipse arc, spline and conic, and it takes any other curve too.

## 22.4 The ellipse arc in the solver

The ellipse arc is the whole ellipse (centre, end points of the two axes, plus the hidden quantities focus and minor radius, as for the ellipse) plus two hidden angles, the parameter `t` of its start and of its end. Per arc that is five own unknowns: focus (x, y), minor radius, start angle, end angle (`PlanegcsModel::addCurves` in `sketch_curves.cpp`).

- The build takes the angles from the points of the sketch (`ellipseParameter`); if the end angle is not above the start angle, 2 π is added.
- The points `majorEnd` and `minorEnd` are tied to the ellipse as for the ellipse, with four alignment equations (`addConstraintInternalAlignmentPoint2Ellipse`). In addition come the arc rules of planegcs (`addConstraintArcOfEllipseRules`: start and end point lie on the ellipse at their angles). Both belong to the arc itself and have the tag 0.
- Constraints that take an ellipse take the ellipse arc as its whole ellipse (`pointOnCurve`, `concentric`, `equal`, the radii). A tangent constraint of a line to an ellipse arc that does not end on the line is a tangent to the whole ellipse, like an arc to its whole circle. A tangent at a shared end point goes the same way as for other curves (`calculateAngleViaPoint`, the direction fixed at the build).
- `fix` holds centre, focus, minor radius and both angles at their values.
- The arc counts in the limits with five points (`copiedValuesEllipseArc` = 5) and one geometry. The check when reading demands five different points and the dimensions of an ellipse.

## 22.5 The dimension `offset` in the solver

`planOffset` (`engine/src/sketch/sketch_relations.cpp`) breaks the dimension into ordinary rows at the build, each with the tag of the dimension. A conflict or a redundancy therefore names the dimension, not a row. The rows are two-sided: when a copy is dragged, the source may move along; there is no order of computation from the source to the copy.

| Pair | Rows (`OffsetRowKind`) |
|---|---|
| line–line | `Parallel`: the copy parallel to the source. `LineDistance`: the first point (`p1`) of the copy has the value as its distance from the source line. |
| circle or arc | `Concentric`: the centres coincide (left out when both are one point; a pair of centres only once per dimension). `RadiusDifference`: radius of the copy minus radius of the source equals the value, or radius of the source minus radius of the copy for a copy inside. Inside or outside is fixed at the build from the current position, as a tangent constraint fixes its 0 or π. |
| open chain end | An end point of a copy that is no end point of another copy of the same dimension (the same point, or joined by `coincident`) lies on the normal of the source at the matching end; points match by role (`p1` to `p1`, `start` to `start`). `LineNormal`: perpendicular to the source line through its end. `ArcNormal`: on the line through source centre and source end. Sources without an end there (an axis, a circle) give no normal. |

**Smooth joints.** When two sources continue each other at a joint without a kink (collinear, a line and a tangent arc, tangent arcs, arcs about one centre; recognised on the geometry, within 1e-7), their copies form a run. Then:

- Only one copy of the run (the first in the order of the references) keeps the value row.
- Every smooth joint gets the normal of the later source at its end instead of a value row.
- A closed run has one row too many. A line in the run keeps the value row and loses its `Parallel` row; a run of arcs only loses the normal at the closing joint or puts the centre of the later copy on that normal.

The reason: at an exactly tangent joint the plain rows have a double root; the rank test reads it as a free degree of freedom or as a conflict as soon as the joint is exact, as the app lays out the copies. With the normal at every smooth joint and one value row per run, every joint point is the crossing of a curve with a normal. A slot and an oval get degree of freedom 0 and a remainder below 1e-9 mm that way, even when started exactly.

## 22.6 Guards of the solver

The solver checks the solved result (`checkSolved` in `engine/src/sketch/sketch_solver.cpp`) and, on a violation, resets the geometry to the input.

| Guard | Checks | Result |
|---|---|---|
| `turnedOffset` | The rows of the dimension `offset` have no sign (distance from a line, radius difference with a direction fixed once, normals). A value larger than the room of the copy would therefore turn the copy over. Input and solution are compared per pair: a circle or arc with radius ≤ 1e-9 mm, a copy on the other side of its source (line: the side of its start point; circle and arc: outside or inside), a line that runs against the direction of its source. A copy that lay exactly on its source before, or had no length, has no side and no direction to keep; for it only the positive radius counts. | Problem `sketch_conflicting`; `refs` and `conflicting` name **the dimension** (its id). |
| `nonPositiveRadius` | An own (not fixed) circle or arc with a radius ≤ 0 in the solution. planegcs keeps radii as plain unknowns and can take them through 0. | Problem `sketch_unsolvable`; `refs`: the id of the circle or arc. |

Behind them the solver also checks the model extent (`extent_exceeded`) and degenerate ellipses (`sketch_unsolvable`). A solve that needs too much work also ends with `sketch_unsolvable` (`values.stopped`, 45.5). Which guard becomes which problem is in `solveProblem` (`engine/src/features/sketch.cpp`).

## 22.7 Regions with ellipse arcs

The ellipse arc takes part in region detection as a trimmed ellipse (`PlaneCurve::ellipseArc`, `profiles.cpp`). Its parameter is the angle of the whole ellipse from `majorEnd`; an arc keeps its angle from its start. Names and pieces follow the rules of the general curves (19.5).

# 23 App: the modify seam

A **shape** (11.1) only adds. A **modify module** changes what is there: it replaces and removes elements and rewrites the references that point at them. Trim, extend, break, fillet, chamfer, blend curve, offset, copy, move, scale and editing a pattern are such modules. The editor owns everything around it, as for the shapes: it opens a draft, lets the module work on it, records the one step, refuses a result that would take away a value a formula uses, solves and commits the result as one undo step. A module is a pure function from the draft and its input to the changed draft and can be tested without an engine.

## 23.1 A modify module

- Folder: `app/src/model/sketch-modify/<module>.ts`, register `model/sketch-modify-registry.ts` (`import.meta.glob`, duplicate ids abort at load, `modifyModule(id)`, `modifyIds`). Types and draft: `model/sketch-modify.ts`.
- A file default-exports a `ModifyModule`:

| Field | Meaning |
|---|---|
| `id` | the id of the module; also the key in `ModifyInputs`. |
| `step` | the kind of the one sketch step the editor records, which also names the step ("Trim 2"). **Absent** for modules that are no step (move, scale, edit a pattern): the editor records nothing and commits nothing when nothing changed. |
| `apply(draft, input)` | changes the draft. Throws `Invalid` with a code when the input cannot be applied; a case no rule covers is refused, not guessed. May return `{ notes }` (23.4). |
| `verify?(context, input)` | checks the **solved** result before it is committed. `apply` sees the sketch before solving; the solver is the last judge and may move what the module put somewhere. `VerifyContext` has `before` (the sketch before), `asked` (what went to the solver) and `solved` (what came back, in normal form). Throws `Invalid`, then nothing is committed. |
| `command?` | offers the module as a command (25.1). |

The input is typed by the id as for the shapes: the module adds its entry from its own file to `ModifyInputs`, so `editor.modify("trim", input)` is checked and no shared list changes.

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

Call from the app: `await editor.modify("trim", input)`. From a tool: `ctx.run(action, () => modifyThrough(ctx, "trim", input))` (`screens/sketch/tool.ts`), so a refusal opens the message like every other edit.

## 23.2 The draft `ModifyDraft`

`ModifyDraft` extends the `ShapeDraft` of the shapes (new ids, points, all curve kinds including `ellipseArc`, constraints, dimensions; every id handed out is a member of the module's step) with:

| Call | Effect |
|---|---|
| `replace(element)` | puts `element` in the place of the element with the same id (a point, a curve, a pattern, a constraint, a dimension), at the same place of its list. The references to it stay as they are. Throws `Invalid` for an unknown id. |
| `remove(ids)` | removes the elements and everything that depends on them, by the rules of deleting (`model/sketch-removal.ts` with the removal hooks of the shapes): a curve with its points, the points only it used, the constraints and dimensions that name any of them. Unknown ids are ignored. |
| `rewriteRefs(map)` | makes every reference to a key of the map point at the value instead: the references of constraints and dimensions, the points of curves, sources, centre and copies of patterns, the members of the steps. This is how a circle that became an arc keeps its dimensions. The keys themselves stay; the module removes them with `remove`. |
| `joinStep(stepId, members)` | adds elements to a step that is in the sketch already (23.5). |
| `projected` | the fixed edges of the face the sketch lies on (lines, circles, arcs, points; ids `@edge:…`, `@vertex:…`, `@center:…`), or `null` on an origin plane. Read only; projected geometry is never changed. |
| `formulaUses` | how the formulas of the document use the dimensions of this sketch (`formulaUses` in `curve-rewrite.ts`): every dimension some formula uses, with its name, slot and the slots of the values that use it. Read from the document when first asked, as it was **before** the change. |

Example "circle becomes arc": `draft.arc(…)`, then `draft.rewriteRefs(new Map([[circleId, arcId]]))`, then `draft.remove([circleId])`.

**Projected edges.** A tool passes them on as part of the input (`projected`); a command or a script cannot. A module therefore reads `input.projected ?? draft.projected ?? undefined`. On an origin plane it is `null` or absent.

**Formulas.** A module that removes dimensions (everything that cuts curves) names the dimension a formula uses with `modifyFormulaInUse`, from `formulaUses`. So every change that cuts curves gets the named refusal, whether tool, command or script. Independently, the editor checks once more after the module (23.3).

## 23.3 The way through the editor

`SketchEditor.modify(id, input)` (`model/sketch-editor.ts`) runs in the sketch's queue of edits (`serial`) and returns a `Promise<EditOutcome>`. In this order:

1. **Find the module** (`deps.modifiers(id)` for tests, otherwise the registry). None: `Invalid`.
2. **Draft** from the working basis of the sketch (`workBasis`), call `module.apply`. A plain `Error` of the module (an unknown id, pieces out of order) becomes `MalformedInput` (23.4).
3. **Collect notices:** of the "dropped" entries only the constraints and dimensions the user knew before the change stay (what the module made itself and took away again is no loss); `mergeNotes` merges equal kinds (23.4).
4. **Step:** with `step`, `draft.finish(step)` appends exactly one step; without `step`, `finishWithoutStep` applies, and a change that changed nothing (`sameElements`) is not committed and leaves no undo step.
5. **Formula check:** if a dimension went away that formulas of other values use (`removedDimensionSlots`, `removalRefusal`), the whole change is refused (`binding`), as when deleting.
6. **`solveAndCommit`:** calculate the formulas of the sketch (`settle`), bring the sketch into normal form, check the model-extent limit, send it to the engine (`sketch.solve`). If the status is not `solved`, the result is `rejected` with the problem of the engine. Otherwise the solution is normalised and, if the module has `verify`, checked: if that throws `Invalid`, nothing is committed and the view returns to the committed state. Then the commit follows as **one** undo step (`store.commit`).
7. The result `{ ok: true, notes? }` carries the notices of the module.

The `edit` layer catches `Invalid` as an "invalid" result and a `RangeError` of the spline maths as the refusal `splineNoFit`; everything else it throws on.

## 23.4 Result, refusals and notices

`EditOutcome`:

| Result | Meaning |
|---|---|
| `{ ok: true, notes? }` | The change is made (one undo step or none). `notes` only when there is something to say. |
| `{ ok: false, reason: "rejected", problem, conflicting, redundant }` | The engine refused the proposed sketch (contradictory, over-constrained, not solvable). Nothing is committed. |
| `{ ok: false, reason: "engine", error }` | The engine did not answer. |
| `{ ok: false, reason: "invalid", message, code?, params?, binding?, malformed? }` | The change itself is not possible. `code` and `params` for a refusal the interface words in the user's language; `message` stays English. `binding` when formulas are the reason. `malformed` when the input itself was faulty. |

**Refusals (`Invalid`).** `new Invalid(englishMessage, "code", { name })` (`model/sketch-shape.ts`). The codes are in `INVALID_CODES` with the names of the numbers their text carries (`{name}` for `moveBound`, `scaleFormula`, `modifyFormulaInUse`: the name the user sees, such as `d3`), the texts in `translations/{de,en}/sketch.json` as `sketch.reject.invalidCode.<code>`. The test `tests/unit/model/invalid-codes.test.ts` reads the source: a `new Invalid(…)` without a code is allowed only where only a command or a script can get to it, and every such place is listed there with a reason.

| Group | Codes |
|---|---|
| What cannot be changed | `modifyProjected` (projected geometry is fixed), `modifyText` (a text is never trimmed), `modifyPatternCopy` (a copy of a pattern: change the source, the copies follow), `conicRhoFormula` (the fullness of a conic is a formula), `modifyFormulaInUse` (a dimension that formulas use would go away) |
| Trim, extend, break | `trimNoCut`, `extendNoHit`, `breakNoCut`, `breakGap` |
| Corner | `cornerNoCorner`, `filletTangent`, `filletTooLarge`, `chamferNotLines`, `chamferNoFit` |
| Blend curve | `blendNoEnds`, `blendSameCurve` |
| Offset | `offsetTooLarge`, `offsetApproxFailed` |
| Moving | `moveBound` (the binding constraints are named), `scaleFormula` (a dimension with a formula would not follow the factor) |
| Patterns | `patternValues` and `patternNoRoom` (the new pieces of a pattern source would copy more values than the sketch allows), `patternTooFew` and `patternTooMany` (the number of places when editing a pattern) |

**`MalformedInput`.** An input that only a command or a script can get wrong (an unknown id, a cut without its parameter `t`, pieces out of order, a count that is no whole number) is a `MalformedInput` (an `Invalid` without a code). A plain `Error` of the module is turned into one too (`isMalformedInput`). The result carries `malformed: true`, and the command answers `invalid_params` (`failParams`, `commands/common.ts`) instead of an error of the program. A tool never sends such an input.

**Notices (`ModifyNote`).** A change that succeeded can tell the user something without being a refusal. Two kinds:

| Kind | Content |
|---|---|
| `dropped` | `items`: constraints and dimensions the rules of the change took away (the length of a line after a trim, the midpoint of an arc, a tangent constraint at a joint that is gone). Every item names what the user knew: a dimension with its name and kind, a constraint with its kind and references (`DroppedItem`). |
| `offsetOpen` | `curves`: the source curves at corners where the copies of an unlinked offset do not meet (in pairs). |

Nothing goes silently: what the rules remove is in `SplitResult.dropped` and handed on as a notice (status line and command answer, 25.5).

## 23.5 An element belongs to exactly one step

Every step of the sketch lists its members; every element belongs to **exactly one** step. `Draft.finish` appends the module's step and lists as members only what the draft created, what belongs to no step yet and what still lives after a removal. An element that took the place of another (the arc a circle became, through `rewriteRefs`) stays in the other's step.

New elements for a step that exists already come with `draft.joinStep(stepId, ids)`: the new copy of a pattern belongs to the step of the pattern, so the timeline does not list it as a loose element (example `model/sketch-modify/pattern-edit.ts`). Members the step has already are skipped. An unknown step or element throws an `Invalid` without a code, which only the command path reaches. If the draft removes a member afterwards, `ModifyDraft.remove()` cleans the step as well: it runs through `removeElements` (`model/sketch-removal.ts`, section "steps"), which takes the removed ids out of the steps and drops a step that has no members left.

All step kinds except `constraint` and `dimension` are shape kinds and are numbered (`isShapeStep`, `shapeCounts`): "Trim 2".

## 23.6 Asking the engine: `curveOps`

The engine delivers what a tool has to know before the click (cuts, the approximation of an offset). A module never calls it itself, because `modify` computes synchronously. The tool asks beforehand and hands the answer over as part of the input (`approx` for the offset, the pieces from the cuts for trim, extend, break).

- `SketchEditor.curveOps(op)` (`model/sketch-editor.ts`): waits for running edits so the answer describes the sketch the user sees, sends `sketch.curveOps` with the working basis of the sketch and its projected geometry (timeout `SKETCH_SOLVE_TIMEOUT_MS`, 60 seconds). Nothing is committed, there is no undo step.
- Answer `CurveOpsOutcome<T>`: `{ ok: true, value }` (`CurveCuts[]` for `cuts`, `OffsetSpline` for `offsetApprox`), `{ ok: false, reason: "problem", problem }` (what the engine could not compute, 21.5) or `{ ok: false, reason: "engine", error }` (crash, restart, timeout).
- From a tool: `curveOpsThrough(ctx, { op: "cuts" })` and `curveOpsThrough(ctx, { op: "offsetApprox", curve, distance, tolerance })`. The text of the problem comes from `problemText(t, problem)`.

## 23.7 The modules

| Module (command) | Step | Input (core) | What it does |
|---|---|---|---|
| `trim` (`sketch.trim.modify`) | `trim` | `curve`, `pieces` (the pieces that stay) | The piece between two cuts, or between a cut and an end, goes. |
| `extend` (`sketch.extend.modify`) | `extend` | like `trim`, one piece | A line, arc or ellipse arc is extended to the hit. Anything else: `extendNoHit`. |
| `break` (`sketch.break.modify`) | `break` | like `trim`, the pieces cover the curve without a gap | Divides a curve into several. |
| `fillet` (`sketch.fillet.modify`) | `fillet` | `corners` (each `a`, `b`, `pickA`, `pickB`), `radius`, `projected?` | Rounds corners: both curves are cut at the touch points, the new arc is an ordinary arc with two tangent constraints and a radius dimension. Several corners share one radius: the first arc carries the dimension, every further one is `equal` to it. |
| `chamfer` (`sketch.chamfer.modify`) | `chamfer` | `corners`, `mode` (`equal`, `distAngle`, `twoDist`), `distance`, `distance2?`, `angle?` | Lines only. The chamfer is an ordinary line; its dimensions hang on the corner point, which always stays (24.3). Several corners: the dimensions of the further ones are formulas on the names of the first. |
| `blend` (`sketch.blend.modify`) | `blend` | `a`, `endA`, `b`, `endB` | Blend curve (G1) between two free ends: a control point spline with four poles. Pole 0 and 3 are the end points, pole 1 and 2 lie on the tangents at a third of the chord. Two degrees of freedom stay. Free ends of open curves only. |
| `offset` (`sketch.offset.modify`) | `offset` | `curve`, `chain?`, `distance`, `toward?`, `projected?`, `approx?` | See below. |
| `copy` (`sketch.copy.modify`) | `copy` | like `move` | Lays the selection, moved and turned, as new elements of the same kind. Constraints and dimensions come along when all their references are in the selection and still hold on the copy; formulas on copied dimensions refer to the copies. A whole pattern becomes a new pattern (with a check of `patternRoom`). |
| `move` (`sketch.move.modify`) | none | `ids`, `dx`, `dy`, `angle?`, `pivot?` | Moves and turns points, curves and whole patterns and solves from there. |
| `scale` (`sketch.scale.modify`) | none | `ids`, `factor` (greater than 0), `center?` | Scales about a point; length dimensions of the selection follow the factor, a text gets `height` times the factor and new outlines. |
| `pattern-edit` (`sketch.patternEdit.modify`) | none | `pattern`, `count1?`, `count2?`, spacings, directions, angle, suppressed places | Edits a pattern afterwards: existing places keep their copies (key `index`); new places get copies through `copySources` and `joinStep`; places that go lose them through `remove`. |

**Offset.** The app offsets lines, arcs and circles itself (`model/offset-math.ts`) and exactly: the copies share their joints, at a smooth joint the point at the distance along the normal, at a corner the point where the extended offset curves meet (outside the corner stays sharp, inside it is cut off). **One** dimension `offset` with all pairs `[source, copy, …]` (the clicked curve first; the number sits at this pair) keeps them afterwards (22.5). A copy that would turn inside out or vanish is `offsetTooLarge`; nothing drops silently. The chain is the clicked curve and every curve that meets it at an end (the same point or `coincident`, the same line type), up to a point where more than one other curve meets; `chain: false` takes only the one curve.

If the chain holds an ellipse, an ellipse arc, a spline or a conic, the solver cannot keep it at a distance: the whole chain is offset **without a link**. Lines, arcs and circles exactly, the other curves as the engine's approximation (`approx`, one `OffsetSpline` per curve id, tolerance `APPROX_TOLERANCE_MM` = 1e-3 mm), and every copy gets `fix`. Where the copies run on smoothly they share their joint (the ends of the approximation may lie at most 2e-3 mm apart); at a sharp corner next to an approximation they do not meet, and the result carries the notice `offsetOpen`. The tool also shows the fixed notice "approximation, not linked" (25.5).

**Move and scale** (`model/sketch-transform.ts`) do not resolve constraints. Constraints and dimensions to the rest of the sketch stay. Whether the selection can reach its target is answered by `checkMotion` **before** solving, by measuring every constraint on the geometry after the motion; what it cannot measure (a tangent constraint of splines, a symmetry of curves, anything on projected geometry) counts as held when everything it names moves as one piece with the selection, otherwise as binding. If something binds, the module refuses with `moveBound` and names the names. `verify` checks after solving, with `missedArrival`, that the points of the selection arrived within `BIND_TOLERANCE_MM` = 1e-6 mm where the module put them; otherwise it refuses with `moveBound` as well. Nothing is switched off and switched on again later.

The text of `moveBound` is neutral because scaling uses it too: "The selection cannot be changed that way. It is held in place by: …" (`sketch.reject.invalidCode.moveBound`). The ids of the holding elements are in `Invalid.ids` and do not go into the text; `heldBack` (`model/sketch-modify/move.ts`) sets them there and passes them on to the command path as `params.name` (`d3, k7`). The interface names the elements as the sketch does, for example "d3 · 60 mm; Vertical: Rectangle 1" (`namedParams` in `screens/sketch/reject-model.ts` through `describeElement`), never with ids.

## 23.8 Texts and command titles of a module

The texts of a package are in `translations/{de,en}/sketch.json` (11.2, 20.5), the titles of the commands in `translations/{de,en}/commands.json` (key `commands.sketch.<word>.modify`) and the texts of the main window in `translations/{de,en}/main/<group>.json` (`main.*`). The refusal texts of all codes are in `sketch.json` under `sketch.reject.invalidCode`.

# 24 App: the rule core of modifying

Trim, extend, break, fillet and chamfer cut curves. What happens to the rest of the sketch is decided by three pure files without engine and editor; the modules (23.7) only say which pieces stay, and the core does everything else the same way for all of them:

| File | Content |
|---|---|
| `app/src/model/curve-pieces.ts` | exact pieces of all curve kinds, parameter and point into each other. |
| `app/src/model/curve-rewrite.ts` | the rules: `splitCurve`, `modifyRefusal`, `formulaUses`, the corner point rule. |
| `app/src/model/curve-cuts.ts` | the cache of the cuts and the search for pieces under the pointer. |

Besides come `corner-build.ts` and `fillet-math.ts` (corners, 24.3), `offset-math.ts` and `sketch-transform.ts` (23.7). Nothing here runs by itself: the functions run only when a tool calls them for an explicit click.

## 24.1 Pieces (`curve-pieces.ts`)

The parameter `t` of every kind is the same as `CurveCut.t` of the protocol (21.4), so a cut of the engine is valid here as it comes. A piece is again a curve of a kind the sketch has, and lies exactly on the original curve:

| Kind | Piece |
|---|---|
| Line | a line again. |
| Circle | an **arc** (the same circle, two angles). |
| Arc | an arc again. |
| Ellipse | an **ellipse arc**. |
| Ellipse arc | an ellipse arc again. |
| Spline | inserting the parameters of the ends as knots until clamped (Boehm), the poles in between stay. The piece of a fit point spline again has two poles more than knots (the same number of simple inner knots as before); the piece of a closed spline is **open**. |
| Conic | rational de Casteljau subdivision of its Bézier curve, back to the standard form with end weights 1: the new middle weight w′ = W1 / √(W0 · W2) gives the new fullness ρ = w′ / (1 + w′). |

The functions: `curveGeometry(source, id)` (an own or projected curve as `CurveGeom`), `parameterRange`, `wrapParameter`, `pointAt`, `derivativesAt`, `curveEnds`, `nearestParameter` (the nearest point on the curve, refined with Newton steps) and `curvePiece(g, t0, t1)`. On a closed curve a piece runs forward from `t0` to `t1` and may cross the seam; on an open one `t0 < t1` holds, and a line, arc and ellipse arc may reach beyond their ends (an extension). An empty piece throws `RangeError`. `pieceKind` says which kind a piece has (`circle` becomes `arc`, `ellipse` becomes `ellipseArc`).

## 24.2 One cut: `splitCurve`

Input `SplitInput`: `curve`, `pieces` (the pieces that stay, in curve order, at least one), `keep` (the piece that keeps the id; default: the one that holds the start, else the first), `keepPoints` (points that stay even when no curve uses them any more: the corner point, 24.3), `formulaUses`, `projected`.

An end of a piece (`PieceEnd`) is `{ at: "start" }`, `{ at: "end" }` or a cut `{ at: "cut", t, point?, boundary? }`. `point` is an existing point that lies there and becomes the end; without it a new point is made at `t`. `boundary` is the curve that bounds the piece: the new end point gets `pointOnCurve` to it, except at a projected arc (the tools do not bind to it by themselves, as with snapping) or where an arc holds it itself (fillet).

The words: the **kept piece** keeps the id; every other piece is a **new piece** with a new id. A circle or an ellipse becomes an arc or an ellipse arc with a new id, and every reference to it is rewritten to the new id (`rewriteRefs`). New arcs share the centre point, new ellipse arcs the centre and axis points with the original.

**What ties the new pieces together** (`tieRootPieces`): lines `collinear`; arcs `equal` (only where they share no end point, otherwise it would be redundant); ellipse arcs through their shared points; splines and conics `tangent` at a shared point when the curve was smooth there. If the curve is held with `fix`, the new pieces get `fix` too and no other bindings.

**Rules for constraints and dimensions** (`ruleOf`; the switch is exhaustive over all kinds, a kind without a rule does not compile):

| Kind | Rule |
|---|---|
| `horizontal`, `vertical`, `parallel`, `perpendicular`, `concentric`, `collinear`, `angle`, `radius`, `diameter`, `majorRadius`, `minorRadius`, `fix` | Position and shape: they hold on the infinite line, the whole circle, the whole ellipse, so they stay with the kept piece. |
| `coincident`, `distanceX`, `distanceY` | stay; when a point goes, it goes with it (the removal does that). |
| `equal` | For lines it is the length (extent): falls. For circles, arcs and ellipses the radii (shape): stays. |
| `arcLength`, `midpoint` | extent: fall. |
| `distance` | With one reference the length of the line: falls. With two a distance from the infinite line or the whole circle: stays. |
| `pointOnCurve` | If the point is now at the end of a piece, it is implied and falls. For a line, arc and ellipse arc it stays with the kept piece (infinite line, whole circle, whole ellipse). For a spline and a conic it holds the point only within the parameter range: it moves to the piece the point lies on, and falls when it lies on what is gone. |
| `tangent` | At a joint (the curves end at one point, or at two points joined by `coincident`) it follows the piece that still has that end, and falls when the end is gone. A tangent constraint that is no joint (a line at a circle) is position and stays. |
| `symmetric` | as mirror line (third reference): stays. As a pair of curves: see below. |
| `offset` | stays unchanged. Whether it still holds after the cut is decided by the solver (22.6); if it cannot hold the end, it refuses the change and names the dimension. |

What falls is in `SplitResult.dropped` (`droppedBy`: the constraints and dimensions that were there before and are not any more; a `coincident` whose points are all gone does not count). Points that no curve and no pattern uses any more go with everything that names them; points a pattern refers to are never removed.

**Mirror images and patterns change along.** A curve that holds a `symmetric` constraint to another is cut the same way (mirroring is an involution, either side is allowed); the new pieces become new mirror pairs with a new `symmetric`. If the cut curve is the source of a pattern, every place that is not suppressed is cut the same way; the new pieces become new sources of the pattern with one copy at every place (`index` stays). The points of the copies are images of the points of the source and get no constraints of their own. The new copy pieces belong to the step of the cut, not to that of the pattern.

**Refusals** (all with a code, 23.4): projected geometry, a text, a copy of a pattern, a conic whose fullness `rho` is a formula (`modifyRefusal`, also for the display while hovering, before the click; the check also applies to every mirror image and copy that would change along). Besides `patternValues` or `patternNoRoom` when a pattern with the new pieces would copy more values than the sketch allows (`checkPatternRoom`), and `modifyFormulaInUse` when a dimension that goes away is used by the formula of a value that stays (`checkFormulaUses`). Faulty inputs (unknown ids, pieces out of order) are plain `Error`s and so `MalformedInput` (23.4).

## 24.3 The corner point rule

For fillet and chamfer, `cornerPointRule(s, [a, b], cornerPoints, kind)` asks whether the corner point between the curves stays. The corner point is an ordinary sketch point with one `pointOnCurve` to each neighbour; no rounding stores where it lies relative to the curves.

- **Chamfer:** always. Its dimensions are distances from it.
- **Fillet:** only if something ties the corner point to other geometry **and** both curves can carry a point beyond their new end. Tied means: a constraint or dimension at the corner point that names something other than the two curves and the corner points themselves; another curve that uses a corner point; a pattern that refers to it. Line, arc, circle, ellipse arc and ellipse can carry (their infinite line, whole circle, whole ellipse); a spline or conic holds a point only within its range, so the corner point cannot stay there, and what holds it falls.
- Otherwise the corner point falls with the parts that were cut off; a dimension that formulas use makes the change refused then.

`keepCorner(draft, rule, [a, b])` keeps the corner point after both neighbours were cut: the corner points become one (the first), the coincidence between them goes, and the point gets `pointOnCurve` to each kept piece, so it stays at the crossing of their extensions. `trimCorner` and `finishCorner` (`corner-build.ts`) cut both curves at their new ends; the geometry of fillet, chamfer and blend curve is computed by `fillet-math.ts` in the app, because the start position is needed while the pointer moves. The result is exact only in the solver: the arc is tangent to both curves with a radius dimension.

The position of the rounding: closed form for line, circle and arc (`tangentCircles`, the problem of Apollonius), a Newton method on the two curve parameters for every other pair (ellipse, ellipse arc, spline, conic). Which of the up to eight circles is meant and which part of each curve stays is decided by the pointer: the path "kept part of A, rounding arc, kept part of B" must be smooth, and the pointer chooses the circle whose touch points lie nearest to the place. The rounding arc is always the short one (less than half a turn). Refused with `filletTooLarge` (no circle of this radius, or a curve too short for the touch point), `filletTangent` (the curves already touch tangentially there), `cornerNoCorner` (the same curve twice, a curve without ends, parallel lines, curves that cross at the corner). The chamfer exists only for lines (`chamferNotLines`).

## 24.4 Spline ends in the normaliser

A sketch is normalised after every change (`sketch-normalize.ts`). For fit point splines, the normaliser `spline.ends` (`model/sketch-shapes/spline.ts`) decides which mark each end carries (`endMarks`):

- `"cut"` stays `"cut"`: the curvature the curve had at the cut is its shape; nothing holds it, nothing may take it away.
- An end that another curve holds tangent is `"free"`; as soon as the tangent constraint goes, it has the natural end condition again.
- Every other end has no mark, and so does every spline that is no open fit point spline.
- A copy (mirror image, copy of a pattern) has the marks of its source, whatever holds the copy itself: the engine checks that source and copy have the same free ends.

`splitCurve` writes `"free"` at the cut end, which the normaliser would take away again as soon as no tangent constraint holds the end: the curve would get the natural end condition back and change its shape. That is why every cut afterwards calls `markCutEnds(draft, pieces, result)` (`cutCurve` in `model/cut-input.ts` and `corner-build.ts` do it): the cut ends of the kept piece, of the new pieces and of their copies become `"cut"`; an end that was an end of the old curve already keeps its mark. A control point spline gets all its poles new and needs no mark.

## 24.5 Cache and search (`curve-cuts.ts`)

The tools trim, extend, break and the corner tools need the cuts of the curves, but not a question to the engine at every mouse move.

`CurveCutsCache` holds the answer to `sketch.curveOps` (`cuts`) **once per sketch state**:

- The key is the committed state of the view (`SketchEditor.getView()` while `view.preview` is false). It changes exactly when the sketch the editor builds on changes: an edit, undo, redo, a formula that moved the sketch. A new key forgets the old answer.
- `get(key, ask)` asks once; asking with the same key while the first question runs returns the same `Promise`.
- An error of the engine (`reason: "engine"`) is **not** kept, the next question asks again. A problem of the sketch (`reason: "problem"`) is kept with the state.
- `current(key)` returns the answer when it has arrived, else `null` (the pointer then shows no piece yet). `clear()` forgets everything (the tool ends).

From the answer `curve-cuts.ts` computes locally: `cutsOf(all, curve)`; `curveUnderPointer` (the curve nearest to the pointer, within a tolerance the tool converts from the pick width in pixels and the scale of the view into mm; own and, if wanted, projected curves); `dividingCuts` and `pieceAround` (the piece around the pointer, for the preview); `trimPieces` (the pieces that stay; `null` means `trimNoCut`), `breakPieces`; `nearerEnd`, `extensionHit` and `extendPieces` (`null` means `extendNoHit`). A cut becomes the end of a piece with `t`, the existing point that lies there (a T-junction at an end), and the curve that bounds. Pieces are computed only for the curve under the pointer, and only to show and to hand over at the click.

# 25 App: commands, field errors and notices of the modify tools

This chapter describes how a script or a tool hears from the modify modules (chapter 23): through commands, through errors at a value and through notices after the step.

## 25.1 The commands of the modify modules

`defineModifyCommands` (`app/src/commands/builtin-sketch.ts`) offers every module that has a `command` as **`sketch.<word>.modify`**, as the shapes are offered as `.add`. The word is the module id in camelCase instead of hyphens (`commandWord`: `pattern-edit` becomes `patternEdit`). A new module needs no command file; its title is under `commands.sketch.<word>.modify` in the catalogue (23.8).

| Command | Parameters (core) |
|---|---|
| `sketch.trim.modify`, `sketch.extend.modify`, `sketch.break.modify` | `curve`, `pieces[]` (each `from` and `to`), `keep?` |
| `sketch.fillet.modify` | `a`, `b`, `radius`, `pickA?`, `pickB?` (one corner per call) |
| `sketch.chamfer.modify` | `kind` (`equal`, `distAngle`, `twoDist`), `a`, `b`, `distance`, `distance2?`, `angle?`, `pickA?`, `pickB?` |
| `sketch.blend.modify` | `a`, `endA`, `b`, `endB` |
| `sketch.offset.modify` | `curve`, `distance`, `toward?`, `chain?` |
| `sketch.move.modify`, `sketch.copy.modify` | `ids[]`, `dx`, `dy`, `angle?`, `pivot?` |
| `sketch.scale.modify` | `ids[]`, `factor`, `center?` |
| `sketch.patternEdit.modify` | `pattern`, `count1?`, `count2?`, `direction1?`, `spacing1?`, `direction2?`, `spacing2?`, `angle?`, `suppressed?` |

All are available only while a sketch is open (`needsOpenSketch`). The command reads the parameters with the names and units of the document (`parseEnvOf`; values with units and formulas are allowed), builds the module's input from them (`command.input`) and calls `editor.modify(module, input)`. The parameters of a command are not always the input of the module: the command `fillet` rounds one corner per call, and `sketch.offset.modify` cannot hand over an approximation of the engine. It therefore refuses a chain with an ellipse, ellipse arc, spline or conic with `offsetApproxFailed`; the tool asks for the approximation before the click and hands it over as `approx`.

**Answer.** `{ added, notes? }`:

- `added` are the ids created, per kind (`SketchIds` in `commands/common.ts`): always `points`, `lines`, `circles`, `constraints` (dimensions are with the constraints), plus `arcs`, `ellipses`, `ellipseArcs`, `splines`, `conics`, `texts`, `patterns` when something of that kind was added.
- `notes` only when the change has something to say: the `ModifyNote`s of the module (23.4). A script learns that way what a tool shows in the status line.

```json
{
  "added": { "points": ["p9"], "lines": [], "circles": [], "constraints": ["k12"] },
  "notes": [
    { "kind": "dropped", "items": [ { "id": "d7", "what": "dimension", "kind": "distance", "name": "d3" } ] }
  ]
}
```

**Errors.** `expectOk` (`commands/common.ts`) translates the result of the editor:

| Result of the editor | Error of the command |
|---|---|
| `rejected` | `refused`, with `problem`, `conflicting` and `redundant` in the details, plus `explained` (the ids of the constraints and dimensions that take part, see 28.7) when the editor named them; the message appends them (“ Taking part with it: …”). |
| `engine` | `engine`. |
| `invalid`, `malformed` set | `invalid_params` (`failParams`): the parameters are wrong, for example a cut without `t`. |
| `invalid` otherwise | `invalid` with the English message; when the refusal has a code, `invalidCode` and `invalidParams` are in the details. `commandErrorText` then words it in the user's language (`sketch.reject.invalidCode.<code>`). |

## 25.2 The command `sketch.curveCuts`

The commands trim, extend and break take the pieces of a curve as parameters along the curve (`t`), which only the engine can tell. `sketch.curveCuts` is the reading side of that for a script: it asks `sketch.curveOps` (`cuts`) and changes nothing (`undo: "none"`, no undo step), available while a sketch is open.

| Parameter | Meaning |
|---|---|
| `curve?` | the id of one curve. Absent: every curve that takes part (own curves and projected edges; texts do not). |

Answer: `{ sketch, curves }`. One entry per curve `{ curve, cuts, extensions? }` as in 21.4 (`t`, `x`, `y`, `with`, `kind`; for extensions `end` instead of `kind`). Every place additionally carries **`point`** when a point of the other curve already lies at the cut (a T-junction at its end): the same existing point the tools take as the end of the piece (`cutPoint` in `model/curve-cuts.ts`). Without `point` a new point is made. If a script passes on `point` and `with`, it cuts exactly like the tool:

```json
{
  "curve": "l1",
  "pieces": [
    { "from": { "at": "start" }, "to": { "at": "cut", "t": 0.4, "point": "p7", "boundary": "l2" } }
  ]
}
```

(Parameters of `sketch.trim.modify`: `l1` keeps the piece from the start to the place where `l2` cuts it at `t` = 0.4; `p7` is the point of `l2` that lies there, `boundary` the curve that bounds the piece. What lay beyond goes.)

Errors: a problem of the engine is `refused` ("The cuts could not be worked out", with `problem`); the engine does not answer: `engine`; an id that is no curve with cuts: `not_found` with the id.

## 25.3 The parameter commands

The commands of the parameter dialog are in `app/src/commands/builtin-parameters.ts`. They answer `{}`, not `added` and `notes`.

| Command | Parameters | Behaviour |
|---|---|---|
| `parameter.comment` | `id`, `comment` | sets the note of a parameter, at most `MAX_PARAMETER_COMMENT_CHARS` = 500 characters (Unicode code points). An empty text removes it (the app never writes `""`). Too long: `invalid_params` with the code `tooLong`, nothing changes. The same text is no change and no undo step. Unknown id: `not_found`. Available only when the document has parameters. |
| `parameter.favorite` | `id`, `favorite` | sets or removes the favourite mark (stored is `favorite: true` or nothing). |
| `parameter.setModelValue` | `slot`, `value` | sets a value of the model outside its step. `slot` is `dimension:<sketch>/<dimension>` or `field:<step>/<field>`, as the dialog lists them; `value` a number with a unit or a formula over parameters and dimensions. The value keeps its kind. Not available while a sketch is open (it owns its values until it is finished). Unknown slot: `not_found`; unreadable value: `invalid_params`; a formula that cannot be calculated: `refused` (reason `formula_failed`). |
| `parameters.open` | – | asks the main window to open the parameter dialog (for the S-key search; the toolbar opens it the same way). No undo step, also works while a dialog is open. If no window listens: `unavailable` (reason `no_window`). |

Every command that changes the document is one undo step. The logic is in `app/src/document/parameters.ts` and `document/model-values.ts`.

## 25.3a CSV import and export, automatic calculation

The commands are in `app/src/commands/builtin-parameter-table.ts` (`defineParameterTableCommands`, called in `commands/index.ts`):

| Command | Parameters | Behaviour |
|---|---|---|
| `parameters.exportCsv` | `separator?`, `fileName?` | writes the **user parameters** (name, unit, expression, comment, favourite) as CSV through the desktop bridge `tables.save` (the system's save window; the page never names a path). Answer `{saved, name, path, count}`, or `{saved:false}` on cancel. No undo step. Unavailable without the desktop (`needs_desktop`) or without user parameters (`no_parameters`). Errors: `refused` with `details.reason` `write_failed` (with `exportError`) or `too_large`, `unavailable` with `bridge_refused`. |
| `parameters.importCsv` | `csv`, `dryRun?` | reads the text of a table into the document, **one** undo step (the command's group, one commit). With `dryRun` only the plan. Answer `{applied, added, updated, unchanged, skipped, rows[{line, name, result, reason?}]}`. An unreadable file is `invalid_params` with `path: "csv"` and the code `unclosedQuote`, `tooManyRows`, `empty` or `noColumn`. |
| `parameters.apply` | `changes[{target, id, value}]` | sets several values together (`target` `parameter` or `model`), **one** undo step, all or nothing: if one change fails (even only together with the others) it is `refused` with `details.reason: "changes_refused"` and `failures[{index, id}]`. Model values while a sketch is open: `unavailable` (`sketch_open`). |

**Modules** (`app/src/parameters/`):

| File | Content |
|---|---|
| `csv-table.ts` | The text layer: `parseCsv` (byte order mark, `sep=` line, separator from the head line, quotes, CR, LF, CRLF, empty rows; errors `unclosedQuote`, `tooManyRows` at `MAX_CSV_ROWS` = 1001), `serializeCsv` (CRLF, byte order mark optional), `guardCell`/`unguardCell` (protection against formulas after OWASP: an apostrophe before `=`, `+`, `-`, `@`, tab, CR, also behind spaces; both directions are exact inverses, also for text that already starts with an apostrophe and a formula sign). |
| `parameter-csv.ts` | The columns (`PARAMETER_COLUMNS`, German and English head words, Fusion's `Comments`, `Value` as the expression when `Expression` is missing), `parametersToCsv`/`parametersCsvBytes` (user parameters only), `readParametersCsv`, `decodeCsvBytes` (UTF-8, else windows-1252 like Excel's plain CSV), `favoriteOf`, `unitKindOf`. |
| `parameter-import.ts` | `planParameterImport(doc, records)`: the plan per row (`add`, `update`, `same`, `skip` with a reason) on a scratch copy (`new DocumentStore(doc, {validate:false})`); a row that fails is tried again after the others as long as a round applied something (order does not matter, loops are reported). `applyParameterImport` makes the same plan against the real store and writes the result with **one** `commit`; `counterAdjusted` first raises the id counters to those of the store (an undo does not give an id back). |
| `value-changes.ts` | `simulateChanges` (the queue on a scratch copy, a result per change) and `applyValueChanges` (all or nothing, one commit). |

**The queue in the dialog.** `ParametersDialog.tsx` keeps `pending` (text per row key). `queueState` (`screens/main/parameters-table-model.ts`) lets only texts count that differ from the value of the row, and simulates the whole queue together: that gives the preview values (old value struck out, new one) and the errors of a change that fails only together with the others. Stale entries (row gone, undo brought the old text back) drop out during rendering. Only expressions are queued; names, comments, favourites, adding, copying and deleting are immediate steps. `ParametersTableDialogs.tsx` holds `ImportSummary` (the summary before the import) and `CloseConfirm` (Calculate and close / Discard and close / Back).

**Files on the desktop.** Channels of their own, `table-save` and `table-open` (`app/src/files/table-file-types.ts`, `desktop/src/files/table-ipc.ts`, `table-main.ts`, bridge `tables` in `preload.ts`), not the export dialog (`EXPORT_FORMATS` stays at `bom-csv`). As with export: only the main frame of the own page, arguments are checked again in the main process (UTF-8 without NUL, at most `MAX_TABLE_BYTES` = 1 MiB, name suggestion without a folder, labels), no path from the page, the extension is `.csv` (`.txt` too for reading), atomic writing, one window asks only one thing at a time, errors carry only the file name. The row limit (1001 rows) and the size are further limits against large files.

Tests: `tests/unit/parameters/` (CSV layer, columns, import, changes), `tests/unit/commands/parameter-table-commands.test.ts`, `tests/unit/screens/parameters-queue.test.ts`, `tests/unit/files/table-ipc.test.ts`, `tests/unit/ui/parameters-dialog.test.ts`; end to end `tests/e2e/specs/parameters-table.spec.ts`.

## 25.4 Field errors in the tool (`fieldNote`)

A value that reads as a number may still not fit the geometry: a radius that cannot be placed at the corner, an offset that would turn a copy over. The tool says so with `Tool.fieldNote?(id)` (`screens/sketch/tool.ts`):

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

- `FieldNote` is `{ code, params? }`: a refusal code from `INVALID_CODES` with the numbers its text names. `fieldNoteOf(e)` builds it from an `Invalid`; an `Invalid` without a code gives `null`, because there would be no text.
- The session asks the tool **at every state for every shown field** (key, pointer move). The check must be cheap; the tool memoises the result (example: `evaluate` in `screens/sketch/modify/offset.ts`).
- If the text does not read as a value, the field shows the reading error. A note **never comes together** with a reading error (`TypedFieldState.note` in `session.ts`).
- The field turns red (`aria-invalid`) and shows the text `sketch.reject.invalidCode.<code>` in a reserved line (`SketchOverlay.tsx`). The note needs no texts of its own.
- While a note is shown, nothing takes the value: not Enter in the field, not a click while the field is open (it stands for Enter) and not Enter without an open field (`hasNote` in `session.ts`). The tool blocks nothing itself.
- The tool still checks when committing, in case `finish()` comes directly: a refusal then through `ctx.run` (example `OffsetTool.commit`).

## 25.5 Notices after the step (status line)

A notice is a short, calm line in the hint bar that takes the place of the prompt until the next click or key. It says something about a step that succeeded.

`ctx.notify(notice)` takes a `Notice`: a `NoticeId` or `NoticeLines` (`{ id: "lines", lines }`, each line a `NoticeId` or a `ModifyNote`). Fixed notices (`NoticeId`): `alreadyFixed`, `noDistance`, `fixedReference`, `fixedConstraint`, `noTangentCurve`, `tangentCurveTaken` and `approxNotLinked` ("The copy is a fixed approximation and is not linked to its source: if the source changes, it does not follow.").

```ts
this.ctx.done();
// Always AFTER done(): done() goes back to selecting, which clears the notice.
notifyOutcome(this.ctx, outcome, notLinked ? ["approxNotLinked"] : []);
```

`notifyOutcome(ctx, outcome, fixed)` (`screens/sketch/tool.ts`) makes the notice from the result of a successful change: nothing when there is nothing to say; a single fixed notice stays a plain `NoticeId`; otherwise `NoticeLines` with the fixed notices first and then the `notes` of the result. The bar shows every line on its own, nothing is cut (`SketchMode.tsx`). The notice goes with the next click or key press; a tool that stays active (trim, extend, break) calls `notifyOutcome` right after the step, the tools that go back to selecting only after `ctx.done()`.

The words are in `screens/sketch/notice-text.ts`: a fixed line from `sketch.notice.<id>`, a `ModifyNote` through `modifyNoteText` (`model/texts.ts`): `dropped` as "Removed: d0 (Length), Midpoint" (the list separated with `sketch.dropped.separator`; a dimension with name and kind, a constraint with its word), `offsetOpen` as "Contour not closed: at a corner next to an approximated curve the copies do not meet.".

A new notice: add the id to `NoticeId` and write the text under `sketch.notice.*` into `translations/{de,en}/sketch.json`; `npm run texts` names a key that stands twice.

# 26 Protocol: constraints, explanation and proposals

This chapter belongs to the constraints of the sketch. It describes what protocol 9 knows for it. The version number stays 9; the new kinds belong to `documentFormat` 3 (3.14). The source is `protocol/engine-protocol.json` (the texts are in the field `doc` there; the files `engine-protocol.schema.json`, `document.schema.json` and `app/src/engine/generated/protocol.ts` are generated from it with `protocol/generate.mjs`).

## 26.1 New kinds of constraint

`GeometricConstraint.kind` now has fifteen kinds: `coincident`, `pointOnCurve`, `horizontal`, `vertical`, `parallel`, `perpendicular`, `equal`, `fix`, `tangent`, `midpoint`, `concentric`, `collinear`, `symmetric` and the new `curvature` and `polygon`.

| Kind | `refs` | Meaning |
|---|---|---|
| `curvature` | curve, curve | Two curves with ends (line, arc, elliptical arc, open spline, conic) run on into each other at a shared end point with the same tangent and the same curvature vector (G2). “Shared” is meant as with `tangent`: the same point id, or points joined by `coincident`. Arc and arc: shared end point and the same centre. |
| `polygon` | circle, line 1 … line n (n ≥ 3) | A regular polygon: the lines are own lines of the sketch in chain order, the corners lie on the circle, all sides have the same length. The engine takes it as n point-on-circle equations and n − 1 equal-length equations; a conflict names the polygon, never a part of it. |

Errors when reading: a chain that is not closed in this order, fewer than three lines, a first reference that is no circle, and a line or corner named twice are `bad_document`. A curvature of a curve with itself or of two lines is `bad_document` too; what the engine merely cannot map (no shared end point, circle, ellipse, closed spline) is the problem `sketch_unsupported` of the sketch. A line with an arc, elliptical arc or conic is accepted but cannot be solved (their curvature is never 0): the engine reports `sketch_conflicting` naming this constraint.

The document stores both kinds like any other constraint (`SketchStep` of the kind `constraint`). The app writes a polygon as **one** entry `polygon`, no longer as single equations (chapter 28.5).

## 26.2 `sketch.solve`: new request fields

| Field | Meaning |
|---|---|
| `explain` | Id of a constraint or dimension that is new. If the sketch is redundant or conflicting afterwards, the engine looks for the smallest set of the other constraints and dimensions that together with this one gives the redundancy or the conflict. Only a diagnosis: the status and the lists `conflicting` and `redundant` stay as without the field. An id that does not exist is `bad_message`. The search stops after 1 s. |
| `proposals` | Ids of constraints (no dimensions) that are only proposals, in the order of priority, each at most once. Never together with `drag` (`bad_message`). |

`explain` has two exceptions. First, a sketch whose solve failed although the solver named nothing (status `failed` without names, for example a vertical next to a horizontal against an angle dimension of 89.7°) is searched by solving. If without the new constraint a solution and a set are found, the answer is `conflicting` with the set in `explained`. Second, a solved sketch whose diagnosis at the solved geometry names a redundancy that the diagnosis at the drawn geometry did not see (a perpendicular next to a horizontal and a vertical on lines drawn a little off) is searched there as a redundant one: the status stays `solved`, `explained` names what the new constraint repeats at the solution.

Without `explain` (a rebuild with `model.sync`, an edit that names nothing) only a solution that collapsed a curve is searched (27.3, `explainCollapse`): two or more constraints that shrink a curve to nothing together (horizontal and vertical on one line) are answered `conflicting` with them in `conflicting`, without `explained`; the problem of the sketch step is then `sketch_conflicting` with them as references. A single constraint against the shape of its curve (both ends of one line joined) stays `failed` with `sketch_unsolvable` and the curve. Any other failed solve keeps `failed` without `explain`.

## 26.3 `sketchSolveResult`: new answer fields

| Field | Meaning |
|---|---|
| `explained` | The ids of the smallest set, in sketch order, without the explained constraint itself. It only names what takes part and proposes nothing. Absent when the search ran out of time or found nothing. Also present with status `solved` when the redundancy shows only at the solution (26.2). |
| `dropped` | Only with `proposals`: the proposals the engine left out (empty when all stay), in the order of the request. Geometry, states and degrees of freedom of the answer are those of the sketch without them. |
| `proposalsCut` | Only with `proposals` and only true: the check took more than 2 s or more than its work (45.5); the proposals not checked by then are in `dropped`. |

The times are fixed values of the engine (chapter 27.3). A proposal stays only if the sketch with it is neither redundant nor conflicting nor partly redundant nor unsolvable. If something is wrong already without proposals (sketch redundant or conflicting), all proposals are dropped and the answer is that of the sketch without them.

## 26.4 Dragging

`drag` stays as described in chapter 19. New: a conflict that arose only because a drag target is out of reach does not count as a conflict. The engine then diagnoses the sketch again without the targets. If it is neither conflicting nor redundant then, it goes on dragging (the points move as far as the constraints allow). A sketch that is conflicting or redundant even without the targets is not dragged (status and geometry as sent).

## 26.5 Check after solving

The engine measures every solution again with plain formulas (`unsatisfiedBy` in `engine/src/sketch/sketch_solver.cpp`; the tolerance is `kSatisfiedTolerance = 1e-6`, in mm, rad or the sine of the angle for parallel and perpendicular). The reason: planegcs judges its own equations, and a degenerate solution can meet them without meeting the constraint (a perpendicular's product vanishes when a line shrinks to nearly nothing). Such a solution does not count as solved: the geometry is reset to the input, the constraints not met are in `conflicting`, and the result carries `unsatisfied` (`worst`, `residual`). If only internal equations of a curve are not met, the status is `failed`.

After that the engine checks whether the solution shrank an own curve to nothing that had a size in the input (`collapsedCurve`, same tolerance): a line whose ends met, a circle or arc whose radius, an ellipse or elliptical arc whose minor radius fell to 0, an arc or elliptical arc whose ends met, a spline whose poles and fit points all met in one point (only its two ends meeting is a loop, not nothing), a conic whose start and end met, a text whose anchor and direction point met (their distance is held to the advance, so this only guards). Such a solution is refused with `collapsed` (curve and description) and status `failed`; the searches of 26.2 turn it into `conflicting` when they find the constraints that do it.

# 27 Engine: curvature, explanation, proposals and joints

Files in the folder `engine/src/sketch/` (new or changed for the constraints):

| File | Content |
|---|---|
| `curvature_constraint.hpp/.cpp` | The own equation of curvature continuity. |
| `sketch_explain.hpp/.cpp` | `explainDependency`, `explainCollapse` and `checkProposals` (explanation and proposals). |
| `sketch_relations.hpp/.cpp` | How each constraint is mapped to equations of the solver; the joints. |
| `sketch_system.hpp` | `detail::JoinedPoints`, `TangentJoint`, `curveJoint`. |
| `sketch_solver.cpp` | Solving, the check (`unsatisfiedBy`), the clamp of the degrees of freedom. |
| `sketch_check.cpp` | Measuring each constraint with plain formulas (`checkConstraints`). |

## 27.1 The curvature class

Curvature continuity (G2) is an **own row** of the solver, not a composition of existing ones. `curvature_constraint.hpp` states the rule:

- The curvature vector at the end of a curve C is K = (C″ − (C″·t) t) / |C′|² with t = C′ / |C′|. It does not depend on the direction the curve runs. The row is r = (K_a − K_b) · n, n the normal of the shared tangent at the joint.
- The tangent itself is held by a second row (the locked angle 0 or π, as with `tangent` at a shared end point). So a curvature constraint gives the solver two rows.
- Two arcs do not run through this row but through the shared end point and “concentric”: two arcs with the same curvature at a smooth joint lie on one circle, whereas “equal radius and tangent” would also let an S-curve through.
- No new unknowns: the row only reads parameters the curves already have; the parameter block keeps its order and size (results depend on the memory addresses, see chapter 19.2).
- The gradient is exact (forward mode with dual numbers, one pass per parameter of an end), never a difference. `rescale()` keeps the factor 1.
- It is one ordinary equation solved together with all others. There is no multigrid solver, no knots or points added, no control point moved by thresholds and no curve whose curvature is a polynomial of its arc length. (These are fixed build rules; chapter 28.8.)

The kinds of curve supported are listed in `CurveEndKind`: line, arc, elliptical arc, spline, conic. For spline and conic the row reads the three poles nearest the joint (a conic is the rational quadratic spline).

## 27.2 Joints: one fixed rule

For `tangent` and `curvature` the engine asks where two curves meet at an end point. There is **one** rule for it, `detail::JoinedPoints` (`sketch_system.hpp`; implemented in `sketch_relations.cpp`): a union-find over point ids that follows all driving `coincident` constraints through chains. Fixed references and projected points take part like any point. `curveJoint(s, a, b)` applies, in this order:

1. An end of a and an end of b are the same point id (ends of a in the order start, end; of b likewise).
2. An end of a and an end of b are joined directly by a driving `coincident` constraint, the first in sketch order.
3. An end of a and an end of b lie in one group of points that `coincident` constraints join through chains (three curves at a corner, each joined to the same point). The first pair in the order of rule 1.

Rule 3 came with the code review of the sketch dependencies; sketches from before keep the joints of rules 1 and 2. Two curves can meet at both ends (a D of an arc and a spline); the solver holds the constraint at **one** place, and the check (`sketch_check.cpp`) measures at the same one. The planning of the offset (`planOffset`) uses the same rule. The app judges “these curves share an end point” the same way (`app/src/model/constraint-check.ts`).

## 27.3 Explanation and proposals

Both are in `sketch_explain.hpp/.cpp` and are called only by `solve()`. They change exactly one thing: they leave constraints **out** in order to diagnose. They swap none, show no preview and choose no replacement (fixed build rule, chapter 28.8).

**`explainDependency`** looks for the smallest set of the other constraints and driving dimensions that, together with the explained one, is redundant (status `Redundant`) or conflicting (`Conflicting`).

- Candidates are the constraints and driving dimensions of the connected group of the explained one (geometry joined through constraints, curves and patterns; fixed references and fixed geometry join nothing). The internal equations of curves and the patterns belong to every diagnosis, constraints outside the group to none.
- Procedure: a deletion search with halving (like QuickXplain): leave a block of candidates out and diagnose whether the explained one with the rest still depends on them; if so, the block stays out, otherwise it is split. This needs O(k log n) diagnoses for k of n candidates.
- “Depends” means for `Conflicting` a list `conflicting`, for `Redundant` any list (redundant, conflicting, or partly redundant beyond what the group without the explained one had already).
- `bySolving` applies to a conflict that `solve()` found only by measuring the solution (`unsatisfied`) or to a failed solve without a named constraint: each subset is then solved as `solve()` solves it instead of diagnosed, and the group without the explained one must solve cleanly.
- Time budget `kExplainBudgetMs = 1000` (1 s), and the work limit of 45.5. Past it there is no `explained`, and the app names the constraints as before. `options.cancelled` is polled between two diagnoses (`EngineError "cancelled"`).
- Nothing is returned when the group without the explained one is redundant or conflicting already, or no constraint of the user takes part (only internal equations).
- A solved sketch whose second diagnosis (at the solved geometry) names a redundancy is searched on the solved geometry with status `Redundant`; the status of the answer stays `Solved`.

**`explainCollapse`** is the search without an explained constraint, for a solve without drag whose solution collapsed a curve (`SolveOptions::nameCollapse`, on by default; the trials of both searches switch it off). Candidates are the driving constraints of the connected group of the curve; each subset is solved, and it collapses when it is refused (`failed` or `conflicting`). The same deletion search with halving gives a set from which none can be left out; two or more turn the answer into `conflicting` with the set in `conflicting`. A single one contradicts only the shape of the curve and is not named. A subset that shrank a line only because of its start (a vertical on a line lying exactly horizontal) is solved once more with the line turned by half a radian (`turnedLine`); if it solves from there, it does not count, in both searches. Same time budget, polled for cancelling the same way.

**`checkProposals`** returns what stays (`kept`), what was left out (`dropped`) and whether the time ran out (`cut`). Every trial is solved as `solve()` solves it and judged by the diagnosis that goes with its status, at the solved geometry.

1. Solve the sketch without any proposal; if `solve()` refuses it or cannot solve it, every proposal is dropped.
2. Solve with every proposal; if it is solved and no list names anything new, every proposal stays.
3. Otherwise drop the ones planegcs names as redundant or partly redundant and solve again (at most 3 rounds). If planegcs names a conflict, its list holds the whole group that cannot hold together, also proposals that fit without the others. The proposals are then halved in the order of priority: a half that keeps the sketch clean stays, another is split again, and a single proposal that does not keep it clean is dropped.
4. “New” ignores what the solved sketch without the proposals already names.

The trials list the user's constraints in sketch order and then the proposals in the order of priority; of equally popular rows planegcs names the last, so proposals of a lower priority come first. Time budget `kProposalsBudgetMs = 2000`, and the work limit of 45.5; the proposals not checked by then count as left out (`proposalsCut`). `options.cancelled` is polled here as well.

## 27.4 Angle row for parallel and perpendicular

`parallel` and `perpendicular` run as an angle row (`lockedLineAngle`, `addLineAngle` in `sketch_relations.cpp`). The measure is the sine of the angle. A line without length never meets either (the check of 26.5 refuses the solution).

## 27.5 Degrees of freedom

With full rank planegcs counts degrees of freedom = parameters − non-redundant rows. An internal group of arc rules that depend on each other (two arcs forming a full circle) is never resolved by it; the count is then one too low (−1). Without a conflict the rank is full here, so the true value is 0: `sketch_solver.cpp` (around line 976) clamps `dof < 0` without a conflict to 0. A sketch with a conflict keeps planegcs' count. What planegcs names as partly redundant is in `partiallyRedundant`; the app shows it as “Partly determined already” (chapter 28.7).

## 27.6 Tests

`engine/tests/unit/sketch_explain_test.cpp` (explanation and proposals) and `engine/tests/unit/sketch_satisfied_test.cpp` (the check). The engine tests run with the target `halfcube-engine-tests`.

# 28 App: constraints as a registry, symbols, automatic setting and diagnosis

## 28.1 One module per tool (`screens/sketch/constraints/`)

Every constraint tool is a file `app/src/screens/sketch/constraints/*.ts` that default-exports a `DrawToolModule`. `draw-registry.ts` finds them with `import.meta.glob("./constraints/*.ts")`; a new tool therefore needs only a new file. The ids are added to the interface `ConstraintToolIds` (and the prompts and notices to `DrawPromptIds` and `ConstraintNoticeIds`) in the module itself.

```ts
const tangent: DrawToolModule<"tangent"> = {
  id: "tangent", glyph: "cTangent", draws: false,
  order: 1045, repeatable: true,
  toolbar: { group: "constraints", button: true },
  create: (ctx) => new ConstraintTool(ctx, "tangent"),
};
```

A module only says where the tool stands: `order` (rank in the group and in the order of the Space bar), `toolbar.button` (a small button of the group) or `toolbar.family` (an entry of the group menu, separated by family), `repeatable`. All constraint tools are `repeatable` and have no key. The order: coincident 1010, horizontal 1020, vertical 1030, fix 1040, tangent 1045, parallel 1050, perpendicular 1060, equal 1070, pointOnCurve 1080, midpoint 1100, concentric 1110, collinear 1120, symmetric 1130, curvature 1140, auto 1200. Eight of them have a button, the others are in the menu.

The rules of picking and the call to the engine are in `constraint-tool.ts`:

- One specification per tool says which pick fits next (`judgePick`; the view highlights only what fits, a click on anything else changes nothing), what the hint line asks at each step and in which order the engine wants the references (`makeConstraint`).
- `constraintMadeFromSelection` applies the same rules to a selection that is there already: if it fits, the constraint is set at once, the selection is cleared afterwards and the tool stays on; if it does not fit, the tool is switched on.
- `applyConstraint` adds, and it handles two special cases: `toggleFix` (fix toggles; if everything picked is fixed already it is released, otherwise the ones not fixed are fixed, one Undo step) and `replaceTangent` (curvature replaces a tangent on the same curves; removing and adding run as **one** edit through `changeConstraints`, so Undo needs one step).
- The rules of the geometry (which curves have ends, which meet) are in `constraint-ends.ts`; `model/constraint-check.ts` uses the same joint rule as the engine (27.2).
- Right-click or Esc calls `cancelStep` and takes back only the last pick.

The tool “Add constraints automatically” (`constraints/auto.ts`, `AutoConstrainTool`) picks nothing: its `launch()` runs `autoConstrainSketch`, and the tool ends itself.

## 28.2 Picking rules at a glance

The rules are in the code; the most important ones:

- Tangent: a line with a circle, arc, ellipse or elliptical arc and a circle/arc with a circle/arc work anywhere; every other pair only at a shared end point, and both curves need ends. Two lines do not work.
- Curvature: only curves with ends at the shared end point; two lines and a line with an arc, elliptical arc or conic do not work, a line with a spline does.
- Coincident: point and point, or point and curve (which becomes `pointOnCurve`). Horizontal and vertical: one line.
- Symmetry: two points or two curves of the same kind, the mirror line last; with a pre-selection it may stand anywhere.
- Concentric refuses pairs that have the same centre already.

## 28.3 Symbols in the sketch

The symbols are HTML buttons in the overlay (`SketchOverlay.tsx`). `constraint-badge.ts` sets state and frame, `viewport/sketch/anchors.ts` the placement (two anchors, `#2`, for parallel, perpendicular, equal, collinear and symmetric; the polygon has one in the middle of its construction circle). The states: fine (narrow frame), partly redundant (dashed frame in the notice colour), conflicting or duplicate (strong red frame and corner mark), selected (ring), pointer over it (dark frame).

The pointer over a symbol highlights the elements involved (`setRelated`); over a curve or a point it darkens the symbols that belong to it. The symbols accept pointer and click **only in selection mode**: a click selects, Delete removes. With an active tool, clicks go through to the geometry. The symbol drawings are our own (`app/src/ui/glyphs/`, chapter 28.8).

## 28.4 Directions while drawing lines

`auto-constraints.ts` (choosing the direction), `snap.ts` (`inferLineEnd`) and `draw/line.ts` set the matching constraint while drawing:

- Order: horizontal/vertical, tangent, perpendicular, parallel; the first that fits applies.
- References: the previous segment or the line that ends at the start point, and the reference line (the line passed over last).
- The snap distance is `DIRECTION_TOLERANCE_PX = 7` pixels, a fixed value, **never** derived from the zoom (`matchDirection` calculates with `pxPerMm` but compares in pixels).
- The line and its constraint are **one** Undo step. If the engine refuses the constraint, the line stays and there is no message.
- Nothing applies with a typed length or angle or when the end lies on a point or a curve. Known consequence: at the end of an arc with a horizontal or vertical tangent, horizontal/vertical wins.

## 28.5 The polygon as one constraint

The shape (`model/sketch-shapes/polygon.ts`) writes a single constraint `polygon` with the references `[circle, lines …]`. There is no tool for it. Deleting a side, a corner or the construction circle removes the rule completely; the other sides stay (`tests/unit/model/sketch-polygon-bundle.test.ts`).

## 28.6 “Add constraints automatically”

A run is `autoConstrainSketch(editor)` (`model/auto-constrain-run.ts`). It is the same for three things: the command `sketch.autoConstrain` (`commands/builtin-sketch.ts`), the tool of the group and the setting “when finishing”.

1. `proposeAutoConstraints` (`model/auto-constrain.ts`) is a pure function: a sketch in, a list of proposals out; no engine, no document, no zoom. The tolerances are fixed numbers: `AUTO_POINT_TOLERANCE_MM = 0.05` and `AUTO_ANGLE_TOLERANCE_DEG = 0.5`. No value depends on the zoom or the size of the sketch, and no setting changes them.
2. The order of the proposals is their priority: coincident, point on curve, horizontal/vertical, tangent, perpendicular, parallel (as a chain, not every one with every other), concentric. Never proposed are equal, symmetric, midpoint, curvature, fix and dimensions. Origin, axes, projected geometry and pattern copies are no targets. The module also leaves out what the constraints already there and earlier proposals say anyway.
3. `SketchEditor.propose` (`model/sketch-editor.ts`) puts all proposals into **one** draft and calls `sketch.solve` with `proposals`; the rest runs like any edit and ends as **one** Undo step. Answer: `ProposeOutcome` with `added`, `dropped` and `proposalsCut`. No proposal, no request.
4. Notices: “n constraints added.”, “No matching constraints found.”, “Not everything was checked, run the command again.” (`autoNone`, `autoCut`). If the editor has no `propose` (the stand-in in the unit tests), the tool reports `autoUnavailable`, the command `fail("unavailable")`.

The setting `sketchAutoOnFinish` (`prefs/settings.ts`, default `"off"`; an On/Off switch in the tab “Sketch” of `SettingsDialog.tsx`): `workspace.finishSketch()` runs the command before finishing (`provideAutoConstrainOnFinish` in `commands/index.ts`); the status line says “Sketch finished. n constraints added automatically.” An error in the run does not stop the finish. The constraints are a step of their own for Undo (`SketchEditor.propose`), which the document's Undo takes back after finishing. If a group of edits is open at that moment (for example the value field of a dimension), the step belongs to that group, because `finishSketch` cannot close a group it did not open (`workspace.ts`, `autoConstrainBeforeFinish`). `finishSketch({ auto: false })` leaves the run out; the file flow uses it when another document replaces the open one.

## 28.7 Diagnosis: refusal and “Partly determined already”

- `reject-model.ts` builds the dialog “Constraint not applied” and names the ones involved from `explained`: “Contradicts:” or “Already determined by:”. The new constraint is called “this constraint”. If `explained` is missing (time ran out), the engine's list stands there as before. The dialog only shows; “Add as reference dimension” exists only for dimensions. There is no preview with a swapped constraint and no replacement proposal.
- `SketchPartlyFixed.tsx` shows the field “Partly determined already: {list}. The sketch is still solved.” under the sketch palette. The list is `partiallyRedundant` of the answer (`status-model.ts`, line 36); the field appears only while there are entries, and the symbol of the constraint gets the dashed frame (28.3). The texts are in `translations/{de,en}/sketch.json`.
- `SketchEditor.addConstraint` and `addDimension` pass `explain` with the id of the new constraint or dimension to the engine; `opts.explain: false` leaves the search out (the automatic constraint while drawing a line and the dimension tool, which handle the refusal themselves). `changeConstraints` explains only when `explain` names an index in `add`, for example when swapping a tangent for curvature. The ids arrive as `explained` in the `rejected` outcome.
- Scripts get the same: `expectOk` (`commands/common.ts`) puts `explained` into the details of the `refused` error and appends the ones involved to the English message. This concerns `sketch.constraint.add` and `sketch.dimension.add`; commands without a new constraint have no `explained`.
- A constraint that would shrink a curve to nothing (Horizontal and Vertical on one line, all poles of a spline in one point) is detected by the engine after solving (`collapsedCurve`, `sketch_solver.cpp`) and refused: `conflicting` with the constraints that do it (with `explain` also `explained`; without it, as in a rebuild, `explainCollapse` finds them), `sketch_unsolvable` with the curve when a single constraint does it. While dragging, a step that would collapse a curve counts as not taken.
- A redundancy that shows only at the solution comes with status `solved` and, with `explain`, with `explained`; the editor commits such a sketch and does not show `explained` (the refusal dialog is only for a refused sketch).
- A horizontal, vertical, parallel or perpendicular that does not hold at the input (by more than 1e-4 rad, `kTurnStartRadians`) is also solved from a start with its line turned into place, keeping its length (`turnedStart`, `sketch_solver.cpp`). Horizontal and vertical come first (`turnAlongAxis`), because they are absolute: the line turns the short way to the nearer of the two directions along the axis, about its one held end, else about its one end something else hangs on (another curve, another constraint; the end a chain of lines goes on from), else about its middle; when it lies exactly across the axis, its moving end (the second one about the middle) goes to +v for a vertical and to +u for a horizontal. Then parallel and perpendicular: the line the constraint alone can turn, else the one fewer other constraints name (the second one on a tie), about the end it shares with the other line, else about its one held end, else about its middle. That solution is kept when it is solved and changes the lengths of the lines less than the solve from the input; a line that only has to turn keeps its length exactly. Without it the angle row lets a line that turns a quarter turn grow to about 1.6 times its length, and a vertical on a (nearly) horizontal line moves only the x coordinates of its ends: lying exactly horizontal it collapsed to a point (`failed`, the line named), 0.3° off a 10 mm line shrank to 0.05 mm; a horizontal on a vertical line likewise. Horizontal and vertical together on one line collapse it from every start and stay a conflict naming both (`explainCollapse`). A line whose constraints hold already (a saved sketch on a rebuild) gets no second start; dragging (`dragSteps`) does not take this path.

## 28.8 Fixed build rules of the constraints

These rules apply to every change to this part; the code keeps them:

| Rule | Where |
|---|---|
| All constraints are two-sided equations without a direction. | Solver, chapter 27.1 |
| Curvature is an ordinary equation: no multigrid solver, no knots or points added, no control points moved by thresholds. | `curvature_constraint.hpp` |
| Thresholds for snapping and the automatic setting are fixed numbers in pixels or mm/degrees, never derived from the zoom, calculated locally. | `auto-constraints.ts`, `auto-constrain.ts` |
| Automatic setting is a command of its own and sets only ordinary constraints. | `sketch.autoConstrain` |
| The refusal only shows the ones involved, without preview, without chosen replacement candidates. | `reject-model.ts`, `sketch_explain.hpp` |
| Symbol drawings and their placement are our own. | `app/src/ui/glyphs/`, `anchors.ts` |

# 29 Protocol: body steps

The body steps added twenty step kinds: `revolve`, `sweep`, `loft`, `rib`, `web`, `emboss`, `hole`, `thread`, `box`, `cylinder`, `sphere`, `torus`, `coil`, `pipe`, `pattern`, `mirror`, `thicken`, `constructionPlane`, `constructionAxis` and `constructionPoint`. `extrude` got new fields. All of it is in protocol 9: the version number stayed, as with the sketch kinds (6.4); the kinds belong to `documentFormat` 3 (29.5). The source is the parts under `protocol/parts/` (6.1).

## 29.1 Parts and step kinds

| Part | Types | New problem codes |
|---|---|---|
| `solid/body-operation.json` | field group `BodyOperation` | `unsupported_feature`, `cut_misses`, `intersect_empty`, `taper_closes`, `taper_unsupported`, `to_object_misses` |
| `solid/geom-ref.json` | `GeomRef` and its variants, `ConstructionPlaneRef`, `BodyVertexRef`, `OriginAxisRef`, `OriginPointRef` | `reference_unsuitable`, `datum_degenerate` |
| `solid/extrude.json` | `ExtrudeFeature` with `extent` `twoSides`/`toObject`, `taper`, `taper2`, `distance2`, `startOffset`, `regions`, `toObject` | (see `body-operation`) |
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
| `construction/plane.json`, `axis.json`, `point.json` | `ConstructionPlaneFeature`, `ConstructionAxisFeature`, `ConstructionPointFeature`, each with one definition per method (nine planes, five axes, six points, see 33.1) | `datum_point_beyond_curve` (warning) |
| `construction/coordinate-system.json` | `CoordinateSystemFeature`, `CoordinateSystemAxesDefinition`, `CoordinateSystemThreePointsDefinition`, `CoordinateSystemGeomRef`, `CoordinateSystemPlaneRef` | |
| `construction/path-position.json` | `PathPosition` with `PathFractionPosition` and `PathDistancePosition` | |
| `sketch/sketch-project.json` | `SketchProjection`, `ProjectionSource`, `WholeBodyRef`, `ProjectedOrigin` | `projection_empty` |

Every kind is a variant of the union `Feature` with `include: ["TimelineStep"]` and `type` as a constant (6.2).

## 29.2 The field group BodyOperation

Kinds that make bodies take `BodyOperation` over with `include`. It says what the step does with the body it creates (its tool body):

| Field | Meaning |
|---|---|
| `operation` | `newBody`, `join`, `cut` or `intersect`. |
| `body` | With `newBody` the id of the new body, otherwise the id of the (first) target body from an earlier step. |
| `moreTargets` | Only with `cut` and `intersect`: further target bodies. With `newBody` and `join` the field is `bad_document`: joining with several bodies would repeat its material in each of them or merge the bodies, and only the Combine step does that. |

`join`, `cut` and `intersect` never end a target body. A target body that the tool does not reach stays as it is. If it reaches none, the step fails with `cut_misses`; with `intersect` with `intersect_empty` when nothing would be left. A target body that falls into several pieces when cut stays one body.

## 29.3 GeomRef

`GeomRef` names a plane, an axis or a point on which a step builds. The variants:

- an origin element (`OriginAxisRef`, `OriginPointRef`, an origin plane),
- a construction step (`ConstructionGeomRef`),
- a part of a body by its persistent name: face, edge, vertex (`BodyFaceGeomRef`, `BodyEdgeGeomRef`, `BodyVertexGeomRef`),
- an element of a sketch: curve or point (`SketchCurveGeomRef`, `SketchPointGeomRef`),
- a part of a coordinate system: plane, axis or origin (`CoordinateSystemGeomRef` with `step` and `part`).

`ConstructionPlaneRef` is the plane of a sketch on a construction plane, `CoordinateSystemPlaneRef` that on a plane of a coordinate system; both are variants of `PlaneRef`.

The engine checks a reference in three stages (`engine/src/features/geom_ref.hpp`), matching the three questions of the rebuild (7.3):

1. `checkGeomRef` in `checkDocument`: what the document alone can say. A kind of reference that never fits (an origin axis as a plane, a vertex as an axis), and a reference to a step or element that does not exist or does not come earlier, are `bad_document`.
2. `geomNeeds`: which earlier steps the reference needs (for `needs`).
3. `resolveGeom` at every rebuild: the geometry as the steps before it left it. Parts of bodies are found by their persistent name (chapter 8). If the part does not fit what the step needs, `reference_unsuitable` results; if it is missing or ambiguous, `reference_lost` or `reference_ambiguous`. The engine never guesses what was meant.

`datum_degenerate` reports a construction element that does not result from its references. The cause is in the field `Problem.reason` as a stable name by which the app picks its sentence (never by the English text); the numbers of the sentence are in `values`. The names (28): `axis_tilted_out_of_plane`, `axis_beside_plane`, `planes_identical`, `planes_parallel`, `points_coincide`, `points_collinear`, `axis_points_coincide`, `curve_in_plane`, `line_parallel_to_plane`, `curve_misses_plane`, `curve_misses_plane_unmeasured`, `crossing_number_too_large`, `point_at_curve_centre`, `point_no_foot_on_face`, `path_no_length`, `fraction_off_path`, `distance_off_path`, `position_not_found`, `plane_perpendicular_to_axis`, `three_planes_two_parallel`, `three_planes_parallel_to_line`, `curves_identical`, `curves_parallel`, `curves_skew`, `curves_miss`, `lines_skew`, `lines_identical` and `axes_nearly_parallel`. A cause the engine does not name yet comes without `reason`; the app then says the general sentence of the code. The texts are in `translations/{de,en}/model.json` under `datum_degenerate_<reason>`.

**Roles that exist only as a set.** The faces of the groove of a modelled thread (`flank+`, `flank-`, `root`, `start`, `end`) come in pieces whose number changes with the values of the thread. Another step may therefore name them only as a set, with the name without a piece number (`threadSetName` in `app/src/document/kinds/thread.ts`; the app applies it at every click in the view, `storedFaceName` in `steps/common/part-name.ts`). `StepData::setOnlyRole` (`feature.hpp`) says which roles are like that. A single reference to one of them as a plane, for example for the coil, is `reference_unsuitable` with the field `plane.face` (`geom_ref.cpp`, test `coil_plane_test.cpp`); a piece that does not exist stays `reference_lost`.

## 29.4 Projections of a sketch

`SketchFeature.projections` (type `SketchProjection`) holds the sources that are projected into the sketch: an edge, a face or a whole body (`WholeBodyRef`). Only the sources are stored. The engine works out the projected geometry at every rebuild and sends it as `ProjectedGeometry`. Every element carries a `ProjectedOrigin` with the index of the projection (`projection`) and of the source in it (`source`), from which the app sees where it comes from; without both fields it is an edge or vertex of the face the sketch lies on. The geometry is fixed in the solver (5.5): every value is a constant, never an unknown. `projection_empty` reports a source that gives nothing new.

The edges of the face the sketch lies on are worked out by `model::projectFaceEdges` (`engine/src/model/face_geometry.cpp`) on its own: it knows only lines, circles and circular arcs. Ellipses and splines on the border of the face only come in through a projection with the source `project` (`sketch_project.cpp` knows them and skips only the edges that `projectFaceEdges` already delivered).

**The "Project" command.** The tool writes a picked edge or face with the mode `project`, a whole body with `silhouette` (`modeFor` in `app/src/model/sketch-projections.ts`). Edges may lie off the sketch plane: `projectEdge` projects them perpendicularly and exactly (a line stays a line, a circle parallel to the plane stays a circle, tilted it becomes an ellipse, seen edge-on a line, an edge along the normal a point; B-splines keep their knots with projected poles, rational ones are replaced by non-rational ones within 1e-7 mm where the kernel can). The outline of a body (`outlineOf`) comes from the exact hidden-line removal `HLRBRep_Algo`, never from the display mesh: the visible edges split a helper plane into cells, a cell lies in the shadow when the line along the normal through it meets the body, and the boundary of the merged shadow cells is the outline. Measured (spike `spikes/block4/src/project_spike.cpp`, doctests `sketch_project_body_test.cpp`): a box with every edge filleted r 5, seen from above, 5.5 ms for the whole chain, 4 lines and 4 arcs, 1.8e-15 mm from the true outline; a cylinder lying on its side 1.4 ms, 4 lines. Polygon HLR on the mesh misses the same box by 0.019 mm (mesh 0.05 mm / 20°) or 0.0012 mm (0.005 mm / 5°, 38 ms) and gives only polylines with dozens to hundreds of edges instead of radii and centres. Lines, circles and arcs are fixed geometry in the solver. Ellipses, ellipse arcs and splines stay exact: they are drawn, snapped to, bound regions and are fixed curves of the solver as far as its rules allow (5.5, "Arcs, ellipses, splines"). An approximation by lines and arcs would be inexact and would give other pieces at every rebuild.

The ids follow the persistent names (header of `sketch_project.hpp`). When a step before the sketch changes a value, the next rebuild works the geometry out again under the same ids. When a source is gone, the step reports `reference_lost` with the source's field as a warning and works out the rest; nothing is guessed in its place. No new `documentFormat` was needed: `projections` is optional and belongs to version 3 already (29.5).

## 29.5 documentFormat

The body steps came with `documentFormat` **3** (since 2026-12-11). Today `documentFormat` is **11**; always the smallest version that is enough is written, at least **4** (3.14). The description of the constant in `protocol/engine-protocol.json` lists what each version brings over the one before, among it all kinds of the body steps in version 3. A program that reads only an older version refuses a file of a newer one as too new (`newer_format`, `HC-FILE-005`), not as damaged; files of older versions still open and are saved with the smallest one that is enough (3.14).

# 30 Engine: body steps

Every kind is a module under `engine/src/features/` (chapter 7): `<kind>.cpp` with the class of `FeatureKind` and `HC_REGISTER_FEATURE`, and `<kind>_ops.cpp` with the kernel work without a document, so that it can be measured on its own.

## 30.1 The way of a step

A kind that makes bodies builds its **tool body** and hands it to `applyBodyOperations` (`body_operation.cpp`). There `BodyOperation` (29.2) decides what becomes of it; joining, cutting and intersecting themselves are done by `combine_ops.cpp`. When a tool consists of several solids that touch or overlap (emboss with regions sharing a curve; mirror or pattern with overlapping copies), `combine_ops.cpp` hands each solid to the boolean operation as a tool of its own, which then treats them as their union; OCCT does not intersect the parts of one argument with each other. Solids lying apart stay one tool, so results and names do not change. When such a tool becomes a new body (`newBody`), `uniteMeetingSolids` in `combine_ops.cpp` fuses the solids that touch or overlap into one valid body whose volume is their union; the face names follow the history of that fuse as with a join, and when all solids lie apart the body stays unchanged. So the four choices exist only once for all kinds. `ToolBodyData` holds what a step made before joining; the pattern with `source: "steps"` needs that.

`replicate.cpp` is the shared part of pattern and mirror: a kind only says where the copies go (one `gp_Trsf` per place); collecting the sources, the copies with their names (`naming::transformedCopy`, every name gets `@<copy word>`) and their check (valid, the same faces and bodies, volume times the scale factor cubed) are the same for all.

## 30.2 Ways in the geometry kernel

What is in the code, not the original plan:

| Kind | Way | Files |
|---|---|---|
| `extrude` with taper | `BRepOffsetAPI_DraftAngle` on the side faces; where that does not work (free curves), a `BRepOffsetAPI_ThruSections` | `extrude_taper.cpp` |
| `extrude` with several regions | Each region is built on its own (`extrudeShapedRegions`), then the pieces that touch are joined into one body; every join is checked on the whole body so far. Two regions touch when the same piece of a curve (`LoopCurve::id`) bounds both. Limits: `maxExtrudeRegions` = 5000 (profile and `regions` together; more is refused by the check of the step as `bad_document`, `extrude.cpp`; the app checks it too, `MAX_EXTRUDE_REGIONS`) and `maxTouchingExtrudeRegions` = 256 for the largest group that hangs together (`largestTouchingGroup`, before building). The time grows with the square of that number (100 regions about 6 s, 255 about 46 s, as stated at the protocol constant); regions that stay apart cost under a millisecond each. A larger group makes the step fail with the problem `extrude_too_many_touching` (`values`: `regions`, `allowed`); nothing is built. Text in the app: `translations/en/model.json` | `extrude_taper.cpp`, `extrude.cpp` |
| `revolve` | `BRepPrimAPI_MakeRevol` | `revolve_ops.cpp` |
| `hole` | The tool body is made with `BRepPrimAPI_MakeRevol` from the hole profile | `hole_ops.cpp` |
| `sweep`, `pipe` | `BRepOffsetAPI_MakePipeShell` | `sweep_ops.cpp`, `pipe_ops.cpp` |
| `loft` | `BRepOffsetAPI_ThruSections`; with rails, sections of its own (`loft_rails.cpp`) | `loft_ops.cpp` |
| `coil` | Helix from `HelixBRep_BuilderHelix`, wire with `BRepOffsetAPI_MakePipeShell` | `helix.cpp`, `coil_ops.cpp` |
| `thread` (modelled) | Thread groove from the helix, then `BRepAlgoAPI_Common` with the body | `thread_model.cpp`, `helix.cpp` |
| `rib`, `web` | A boolean way of its own, wall by wall. Not `BRepFeat_MakeLinearForm`: with an arc it ends the process (measured in the spike) | `rib_ops.cpp` |
| `emboss` | Plate with the depth, cut with a prism: `BRepAlgoAPI_Common` | `emboss_ops.cpp` |
| `thicken` | `BRepOffset_MakeOffset` in thickening mode with join type "intersection"; beforehand `thicken_net.cpp` checks the edges and corners of the chosen faces, and a value above the radius of curvature, or a case the kernel cannot do, is refused as `thicken_failed`, because the kernel would otherwise return a wrong body without an error. Faces that meet at an angle are built from pieces by `thicken_pieces.cpp` (33.6) | `thicken_ops.cpp`, `thicken_net.cpp`, `thicken_pieces.cpp` |
| `pattern`, `mirror` | Copies with `gp_Trsf` (30.1) | `replicate.cpp`, `pattern_ops.cpp`, `mirror_ops.cpp` |
| `constructionPlane`, `constructionAxis`, `constructionPoint` | Pure geometry, no body; one file per method (33.2) | `construction_def_<method>.cpp`, `datum_geometry.cpp`, `curve_contacts.cpp` |
| `coordinateSystem` | Pure geometry: origin and three axes (33.4) | `coordinate_system.cpp` |
| Projections of the sketch | `project`: edge exact, face as its edges; `silhouette`: outline through `HLRBRep_Algo`; `intersect`: `BRepAlgoAPI_Section` | `sketch_project.cpp` |

`thread_model.cpp`, `helix.cpp` and `sketch_project.hpp` explain in their heads why they are built this way and which cases were measured.

## 30.3 Naming

Names follow `<step id>:<role>[:<origin>]`, for example `f5:base:<face>` with thicken, where `<face>` is the persistent name of the chosen face. So a reference to the result follows the names of the body (chapter 8). The copies of pattern and mirror append `@<copy word>`. The faces of the groove of a modelled thread carry the roles from 29.3; their pieces are numbered `#1`, `#2` and so on.

# 31 App: body steps, dialogs and construction display

## 31.1 One folder per kind, rules per kind

Every kind has a folder `app/src/steps/<kind>/` with `index.ts`, a UI module `ui.tsx` and the helper files (command, editor, form, messages, `<kind>-start.ts`, 10.5). Built together are the basic bodies (`primitive-common`: `box`, `cylinder`, `sphere`, `torus`), rib and web (`wall-common`) and the construction steps (`construction-common`). The descriptors are made with `defineStepFromRules` (`app/src/steps/from-rules.ts`): the questions which bodies a step makes and needs are answered by the rules of the kind in `app/src/document/kinds/<kind>.ts` (10.4), and only there. The folder supplies only symbol, toolbar, commands and dialog. The texts are in `translations/{de,en}/steps/<kind>.json` under `steps.<kind>.*`.

`app/src/document/kinds/` also holds the shared rules: `body-operation.ts` (the choice and the target bodies), `geom-ref.ts` and `refs.ts` (checking references), `plane-ref.ts` (sketch planes), `derive.ts` (what a step makes and needs, derived from the rules) and `reconcile.ts`.

## 31.2 The dialog frame

`app/src/ui/feature-dialog/` is the shared frame (12.1). The body steps added:

- `operation.ts`: the Result row (`newBody`, `join`, `cut`, `intersect`); a kind only reports which ones it offers. The words are under `featureDialog.operation.*`.
- `targets.ts`: the choice of the target bodies. Join takes exactly one, cut and intersect one or more (`toggledTargets`, `targetsForOperation`).
- `geom-pick.ts`: choosing a reference in the view.
- `keys.ts`: Enter confirms, Esc cancels (`useEscapeToCancel`).
- `failure.ts`: the `FeatureFailure` (12.1). Every kind builds it in its messages file (`<kind>-messages.ts`, `messages.ts`, in the dialog itself for Hole, Coil and Pipe, and in `construction-common/datum-dialog.ts` for the construction tools) and names its headlines for the room that is kept free with `failureReserve(t, kind)` (the construction tools call `failureReserveOf` themselves). The words are under `steps.<kind>.*` (`previewFailedTitle`, `commitFailedTitle`, `previewFailedLead`, `engineTitle`, `invalidTitle` and so on, for the construction tools `failedTitle` and `failedEditTitle`), the codes read `HC-<KIND>-…` (Rib and Web `HC-WALL-`, the basic bodies `HC-PRIMITIVE-`, the construction tools `HC-CONSTRUCT-`).
- `app/src/steps/common/message-reserve.ts`: the texts the room is kept free for: `failureReserve` for the box and, for the message line, the building blocks `quantityReserve` (what a number field says about a text it cannot read, with all formula errors through `expressionReserve`), `namedTexts` and `inUseText` (names of a realistic length for the placeholders).
- A message of its own for the Coil: if the calculation refuses the plane of the coil as a reference (`reference_unsuitable` at the field `plane.face`, for example a single face of the groove of a modelled thread), `failureText` in `CoilDialog.tsx` takes `steps.coil.planeUnsuitable` instead of the catalogue text, because the catalogue text talks about axes of revolution.
- Thread pitches: `app/src/steps/common/metric-pitches.ts` holds the fine pitches per size, the designation by the standard (`threadDesignation`) and the largest pitch that leaves a core (`maxPitch`: a tenth of the nominal diameter); thread and hole share it. The step stores size (`M12`) and pitch separately; the designation is only shown. In the form (`steps/thread/form.ts`) the pitch is either one of the table (`tablePitch`) or the field `pitch` (`customPitch`); a stored value outside the table or a formula opens as a custom pitch and stays unchanged as long as its text does. `tests/unit/engine/thread-pitch-native.test.ts` builds the limits with the engine. The engine checks the same limit (`largestPitch`, `pitchProblem` in `features/thread_ops`), for a cosmetic thread and the thread of a hole too (`CosmeticThread.diameter` is its nominal diameter): when a pitch grows later through a formula, the step fails with `thread_size_mismatch` and the value `allowed`, which picks the text of its own `thread_size_mismatch_pitch`.

A lost reference is shown by the frame as the row "Reference lost" with "Choose again" (`featureDialog.lost`, `featureDialog.repick`). The row for the target bodies is called `featureDialog.targets.labelJoin` with Join, otherwise `featureDialog.targets.labelMany`. Message, box and scrolling: 12.1.

## 31.3 Toolbar and symbols

Every descriptor has a `toolbar` entry with group, `rank`, `button` and `repeatable` (12.2, chapter 16). In this version the group `create` has four buttons (`MAX_GROUP_BUTTONS`): Sketch (`rank` 10), Extrude (20), Revolve (30) and Hole (40). The others are in the menu, ordered by `rank`: Sweep 45, Loft 50, Box to Torus 60 to 63, Coil 70, Pipe 71, Pattern 75, Mirror 77, Rib 80, Web 81, Emboss 85, Thread 90, Thicken 95. The construction tools are in `screens/main/toolbar/construction.ts`, group `construct`: one method per tool, with the button "Offset plane" (`rank` 10); the menu follows with plane at angle 20, midplane 30, tangent 31, tangent at angle 32, normal to curve 33, through two lines 34, through three points 35, along path 36, then the axes (40, 50, 55, 56, 57) and the points (60 to 65). The coordinate system is in `toolbar/coordinate-system.ts` (`rank` 70). `toolbar/planned.ts` holds only the tools that do not exist yet: today Fillet.

Every kind has a symbol of its own (`glyph`, the drawings under `app/src/ui/glyphs/`). If the symbol depends on how a single step was made, `glyphOf(feature)` in the descriptor gives it, and `glyphOfStep` in `steps/registry.ts` asks for it first: the pattern has one per layout (`steps/pattern/glyphs.ts`: rectangular, circular, along a path), the construction plane one per method.

## 31.4 Construction display and tree

`app/src/viewport/construction.ts` determines, as pure functions, which lines and faces a construction plane, axis and point consist of and in which colour (line type `datum`) in the three states rest, pointer and selection; `three-construction.ts` puts it on the screen, `construction-pick.ts` and `construction-extent.ts` supply picking and size. The tree (`screens/main/tree-model.ts`) has the folder `folder:construction` with an eye that shows and hides all of them, and one row per step. A coordinate system has seven part rows (three planes, three axes, origin) and one eye for the whole system; a click on a row of the construction highlights it in the view. The drawing of the coordinate system is in `viewport/coordinate-system-view.ts` and `CoordinateSystemLabels.tsx`, the rings of the crossings are in `crossing-marks.ts` and `CrossingLabels.tsx`.

## 31.5 Projection tools

`app/src/screens/sketch/project/` has the tools "Project" and "Intersect" (`tools/project.ts`, `tools/intersect.ts`, both through `ProjectionPickTool` in `projection-tool.ts`) and "Break link" (`unlink.ts`, `UnlinkCard.tsx`). Every click writes a source into `SketchFeature.projections` through `model/sketch-projections.ts`, with one step for undo. "Break link" turns the curves of a source into geometry of their own, held by `fix` constraints, and lets every constraint that referred to them name the copy. "Remove projection" (`SketchEditor.removeProjected`, command `sketch.projection.remove`) takes the source of a projected element out of the projections. With it go its curves, its points that no curve of another source needs (`idsOfSource`), and the constraints and dimensions on them (`constraintsOn`), in one step for undo. It is refused for the edges of the face (`removeNotProjected`) and for a dimension that formulas use. `remove()` still skips projected ids. The interface calls `removeProjected`: the card "Remove projection" (`RemoveProjectionCardView` in `UnlinkCard.tsx`, `SketchSession.removeSelectedProjections`) and the Delete key (`SketchSession.removeSelection`) both go through `project/remove.ts`. `deleteSelection` takes the own elements and the sources of the selected projected elements (one per source, `onePerSource` in `unlink.ts`) in one `editor.group`, so with one step for undo. If a source refuses, what went through before it stays in the same step, as with every group. With only edges of the face selected, the refusal `removeNotProjected` comes in the window titled "Projection not changed".

## 31.6 Pattern: copies left out

The field `skipped` of `PatternFeature` (29.1) holds the places (`PatternPlace`: `index1`, `index2` from 0) where the engine makes no copy; the source's own place (0, 0) is never in it. The app keeps what it knows about this in `app/src/steps/pattern/pattern-skip.ts` (pure functions, run in Node):

- `toggledPlace` adds a place or takes it out again. `copiesLeft` counts what is left to copy; if that would be nothing, `PatternCommand.toggleSkipped` does not take the click and returns `"last"`, and `ui.tsx` shows the line `steps.pattern.skippedLast`. The document also refuses a pattern without a copy (`patternCopies` in `document/kinds/pattern.ts`).
- Which place a click in the view means is read by `placeOfName` from the name of the face or edge: the copies carry their place in the name (`<source name>@<step>.<index1>[.<index2>]`, `engine/src/features/replicate.hpp`). `copyOfFace` thus recognises the copy of the step and the copy of its ghost, `facesOfCopy` returns all faces of the copy for the highlight on hover.
- The preview shows the copies left out as outlines: `PatternEditor` builds a second step next to the step, the ghost (`ghost`, `ghostSkips`), which copies exactly the places left out as new bodies and stands right before the step in the timeline of the preview. Its bodies (`ghostBodies`) are drawn by the view as outlines (`setPreviewOutline`). They never reach the committed document: commit and the checks build the document without them.
- If the number of copies changes or the second direction goes, the document keeps only the places that still exist (`livePatternSkips`). In the dialog the others wait in the stash (`splitPlaces`, `stashed` in `pattern-command.ts`) until a count has them again; a change of the layout (`setLayout`) empties the skips and the stash.

The row "Left out" in `PatternPanel.tsx` shows "None" or the number and offers "Copy all again". The column captions of the number fields ("Count" / "Spacing", "Total length", "Angle") are under `steps.pattern.*`.

## 31.7 Tests

For every kind there is `tests/unit/steps/<kind>.test.ts` (Node, no window). Besides: `registry.test.ts` (all kinds are registered), `switchover.test.ts`, `node-safe.test.ts` (no module of the document level calls `import.meta.glob`) and `construction.test.ts`. The engine tests are under `engine/tests/unit/`.


# 32 App: Copy and paste (Ctrl + C, Ctrl + V)

Ctrl + C and Ctrl + V work with the program's own clipboard. There is no dialog, no preview and no setting. The rules live in the commands; the window only listens for the keys and shows what happened.

## 32.1 Files

| File | Job |
|---|---|
| `app/src/commands/builtin-clipboard.ts` | The commands `clipboard.copy` and `clipboard.paste` with all rules and refusals. |
| `app/src/clipboard/store.ts` | `ClipboardStore`: holds **what** was copied (ids), never the copy itself. One per `DocumentStore` (`clipboardOf`), emptied when the store loads another document (open, new). Nothing goes to the Windows clipboard. |
| `app/src/clipboard/place.ts` | Pure arithmetic: where the copy of a body goes (`placeCopy`, `placeCentre`). |
| `app/src/clipboard/sketch-bounds.ts` | The rectangle around copied sketch elements and its centre (the anchor). |
| `app/src/clipboard/keys.ts` | `clipboardKeyAction`: which key events are ours (pure, no DOM). |
| `app/src/clipboard/use-clipboard.ts` | Joins the keys to the main window: reads the selection and the pointer, runs the commands, reports result and refusal. |
| `app/src/clipboard/notice.ts`, `ClipboardNotice.tsx` | Turn the reason of a refusal (`details.reason`) into the calm notice over the view. |
| `app/src/viewport/paste-target.ts`, `three-paste-target.ts` | The marking of the target face and the anchor cross. |
| `translations/{de,en}/steps/clipboard.json` | All texts (`steps.clipboard.*`). |

## 32.2 The commands

| Command | Parameters | Effect |
|---|---|---|
| `clipboard.copy` | exactly one of `bodies` (body ids) and `elements` (ids of points, curves and patterns of the open sketch) | Puts the selection on the clipboard; what was there is gone. Does not change the document (`undo: "none"`). Projected geometry is not copied. Dimensions and constraints do not count as elements: they go along with the elements. |
| `clipboard.paste` | bodies: `point` (required, mm) and optional `normal`; sketch elements: `at` (required, mm) | Pastes in **one** undo step. |

- **Bodies.** The paste is a `move` step with `copy: true`, built with the same building blocks as `move.create` (`commitMotion`, `moveDraftFrom`), not by calling that command: a command that calls another one while it runs would wait for it for ever (`CommandRegistry.run`). The anchor is the centre of the box (`bbox`) of all copied bodies as they are when pasted. Without `normal` the centre of the box goes to `point`. With `normal` (the outward direction of the face at `point`) the box rests with its facing side on the tangent plane, moved only and not turned. In free space (pointer over nothing) the window intersects the pointer's line with the plane parallel to the ground through the anchor of the original; only X and Y change.
- **Sketch elements.** Only into the open sketch they came from (`other_sketch` otherwise). The paste runs through the sketch editor's modification `copy` (`editor.modify("copy", { ids, dx, dy })`), the path of the Move tool with its switch "copy" (`model/sketch-modify/copy.ts`): one undo step of the sketch; dimensions and constraints among the copied elements go along. The anchor is the centre of the rectangle around the elements.
- The clipboard holds references. `clipboard.paste` reads the document as it is then: a body that changed after the copy is pasted as it is now; one that is gone is named calmly and nothing is pasted.
- Moves are written with at most 1e-6 mm (`tidy` in `place.ts`).

## 32.3 Refusals

Every refusal carries `details.reason`. `notice.ts` turns it into the sentence from `steps.clipboard.notice…`. A refusal with no reason of ours (the engine does not answer, a step fails) has no notice: the window shows its usual failure dialog (titles `failCopyTitle` / `failPasteTitle`).

| `reason` | When |
|---|---|
| `nothing_chosen` | `clipboard.copy` with nothing chosen (window only). |
| `clipboard_empty` | `clipboard.paste` with nothing on the clipboard. |
| `no_open_sketch`, `sketch_open` | Sketch elements with no open sketch; bodies while a sketch is open. |
| `other_sketch` | The elements come from another sketch (`details.sketch`). |
| `source_gone` | The original is no longer there at the paste (`details.ids`, `details.names`). |
| `copy_source_gone` | What was chosen is no longer there at the copy. |
| `on_original` | The copy would lie exactly on its original. |
| `out_of_range` | The target lies outside the model limit (`withinModelExtent`). |
| `projected_only`, `constraints_only` | The selection is only projected geometry, or only dimensions and constraints. |
| `not_copyable` | The sketch cannot copy the selection (`invalidCode`, `invalidParams` of the sketch error, if any). |

Only the window adds "the pointer is not over the view", "no point in space" (view parallel to the ground) and "a change is still running".

## 32.4 The keys

`clipboardKeyAction` decides as it does for the Space bar (chapter 16): only with the focus on the page or in the 3D view, never in a text field, a select, a menu or a dialog; `Ctrl` or `Cmd`, exactly one of them; `Shift` and `Alt` (AltGr too) make another shortcut; a key held down pastes once; events of an earlier handler and of an input method are never ours. The window reads the selection only at the key press, never while rendering. A pasted body stays chosen in the view, the tree and the timeline (`select`, `selectStep`). The marking of the target face stays `MARK_MS` (2.5 s) or until the next mouse press or key press; a notice stays `NOTICE_MS` (5 s).

Tests: `tests/unit/clipboard/`, `tests/unit/commands/clipboard.test.ts` and `tests/unit/engine/clipboard-engine.test.ts`.

# 33 Construction: planes, axes, points, coordinate system

Twelve construction methods and the coordinate system were added. The protocol stayed at version 9; the new kinds belong to `documentFormat` 3 (3.14). Everything here is in the code; where something is not checked, the text says so.

## 33.1 Methods in the protocol

Each method is a variant of the definition union (`kind` is the tag) in `protocol/parts/construction/`:

| Kind | New methods (`kind`) |
|---|---|
| `constructionPlane` | `tangent` (`face`, `point`), `tangentAngle` (`face`, `plane`, `angle`), `normalToCurve` (`curve`, `point`), `twoLines` (`line1`, `line2`), `planeAlongPath` (`path`, `position`, `flip`) |
| `constructionAxis` | `normalToFace` (`face`, `point`), `twoPlanes` (`plane1`, `plane2`) |
| `constructionPoint` | `at` (`point`), `twoCurves` (`curve1`, `curve2`, `which`), `threePlanes` (`planes`), `curvePlane` (`curve`, `plane`, `which`), `pointAlongPath` (`path`, `position`, `flip`) |
| `coordinateSystem` | `axes` (`origin`, `xAxis`, `second`, `secondAxis`, `flipX`, `flipSecond`) and `threePoints` (`origin`, `xPoint`, `planePoint`) |

- **Path:** `PathPosition` is a union with the tag `mode`: `fraction` (share 0 to 1 of the length of the chain) or `distance` (mm from the start). `flip` turns the chain round before measuring. The chain is a list of `GeomRef` (sketch curves and body edges). Several curves run in their order, a single one in its own direction, a closed one starts at its seam. Values outside are `datum_degenerate` with the reasons `fraction_off_path`, `distance_off_path` and `path_no_length`.
- **`which`** counts from 0 along the first curve; the dialog counts from 1. The step reports in `StepStatus.datum.crossings` how many crossings there are (`twoCurves` and `curvePlane`; the field is absent otherwise). A `which` beyond it is `datum_degenerate` with `crossing_number_too_large`; the values `count` and `crossing` name both numbers.
- **Warning:** If, with `normalToCurve`, the point lies beyond the end of the curve, the engine builds the plane at the end point, square to the curve, and reports `datum_point_beyond_curve`. That is a warning: the step has the state `warning` (`StepStatus.state`), not `error`, and `values.distance` gives the distance in mm.
- **Coordinate system:** `StepStatus.frame` holds, for a `coordinateSystem` step that worked, the origin (`origin`) and the axes (`u` = X, `v` = Y, `normal` = Z). References to a part go through `CoordinateSystemGeomRef` (`step`, `part`: planes `xy`, `xz`, `yz`, axes `x`, `y`, `z`, the origin); as the plane of a sketch, a basic body or a coil, through `CoordinateSystemPlaneRef`. Its frame is that of the origin plane of the same name, carried over into the system.

## 33.2 Engine: one file per method

`engine/src/features/construction_def_<method>.cpp` resolves the references (`geom_ref.hpp`), hands faces, edges and planes to `datum_geometry.cpp` and returns the result or `datum_degenerate`; they are registered in `construction_defs.cpp` (`construction_defs.hpp` explains the contract). `construction_ops.cpp` holds the shared measures: the length below which two places count as one is `kLinearTolMm` (1e-6 mm). `datum_geometry.cpp` is pure geometry without a document, so that `datum_geometry_test.cpp` can check it on its own; its functions only say what the kernel found, and the calling definition makes the reason and the numbers of it.

The perpendicular onto a face (`tangent`, `normalToFace`): planes, cylinders, cones, spheres and tori count with their whole surface without the bounds, other faces only within their own parameter range. The foot counts only if the line from the foot to the point stands square on the face (tolerance `kLinearTolMm`); a kernel answer on the boundary of a free-form face is refused that way. No foot or no normal (a point on the axis of a cylinder or cone, the centre of a sphere, the apex of a cone) is `point_no_foot_on_face`.

`curve_length.cpp` (under `engine/src/kernel/`) measures the length of a chain; `planeAlongPath` and `pointAlongPath` convert share and distance with it.

## 33.3 Counting crossings

`curve_contacts.cpp` delivers every place where a curve meets another curve or a plane, each exactly once. The number of a crossing has to be stable: a missed place shifts all later numbers, and the kernel's distance function misses places on wavy curves. So the method does not guess:

1. The curves are halved. For each piece it is worked out how far it can lie at most from the straight line between its ends (poles of a spline, bend of a conic).
2. Pairs whose strips lie too far apart drop out.
3. What remains is searched from every pair that cannot be told from straight pieces any more.

**What counts as one place:** a stretch of the first curve all of which lies no farther than `tol` (`kLinearTolMm`) from the other. Two curves that only touch, overlap a little or miss each other by less than `tol` give **one** place, the middle of that stretch. If the first curve goes over to the other side, the place is the crossing itself. The order is the one along the first curve, in the direction it keeps under its name (33.5). Curves that lie on each other all along, and a curve in the plane, are `curves_identical` and `curve_in_plane`.

Every curve counts as the **whole** curve it is a piece of. Lines and circles are extended beyond their ends, ellipses and splines only as far as they reach. So a crossing keeps its number when a step before cuts an end off. Skew lines have no crossing (`curves_skew`, `lines_skew`); the engine does not take the point of closest approach.

**Not checked:** whether the numbers stay stable for two closed curves with several hits and for closed wavy splines with several entries when the shape changes. The manual says so openly (9.30, "Limits").

## 33.4 The coordinate system

`coordinate_system.cpp` builds the frame. With `axes`, the X axis stays exactly the given direction (reversed with `flipX`); the second axis (`second`: `y` or `z`) is made perpendicular to X by the Gram-Schmidt method, and the third follows from both by the right-hand rule. If X and the second axis lie less than 1° apart (whichever way round they point), that is `axes_nearly_parallel`. With `threePoints`, X runs from the origin to `xPoint`, and `planePoint` fixes the XY plane and the side of Y; three points on a line are `points_collinear`, two in one place `points_coincide`.

The app (`app/src/steps/coordinateSystem/`) has a dialog of its own because it has more fields and the choice of the kind. The switch `COORDINATE_SYSTEM_READY` in `ready.ts` is on, and the `commands.ts` there refuses the command with `not_ready` as long as it is off. The twelve methods hang on the lists in `steps/construction-common/ready-planes.ts`, `ready-axes.ts` and `ready-points.ts` (all entered): a method missing there is left out of the toolbar, and `use-datum-step.tsx` does not start it.

The view draws the planes of a coordinate system only on pointing, on selection or when a tool asks for a plane (`viewport/coordinate-system-view.ts`). A sketch, basic body or coil on a plane of the system takes its origin as zero point; such a sketch shows no projected geometry of body faces.

## 33.5 The direction stays with the name

An axis or a chain has two directions, and the kernel keeps neither with the name. An edge has the direction that the step which made it gave it; a merge (`ShapeUpgrade_UnifySameDomain`), an offset or an intersection picks a new one. So the direction is kept **with the name** (`Named::against`), and the kernel's geometry is not turned round:

- `naming/edge_direction.*`: an edge that keeps its name keeps its direction (`carriedAgainstCurve`). An edge that a step makes from scratch runs the way its first face by name goes round it (`directByFaces`: counter-clockwise seen from outside, the material on the left). A seam keeps the direction of its curve.
- `naming/face_direction.*`: the same for the axis of a round face. The wall an extrusion makes of a circle or an arc runs round the sketch's normal by the right-hand rule, whichever way it was extruded. The face of a revolution runs like the axis it was made around; a round or a chamfer runs like the edge.

It is used for the direction of `axisThroughFace` and `axisAlongEdge`, the start and direction of a path, the number of a crossing, the X direction of a coordinate system, the direction of a pattern and the start of a fillet with a varying radius. A rule "the side of a fixed direction" would have a place where it changes sides, and an axis tilted further and further arrives there.

## 33.6 Thickening from pieces

For connected faces, `thicken_ops.cpp` first asks the kernel (`BRepOffset_MakeOffset`, join type "intersection"). Where two chosen faces meet at an angle, the mitre has to end where the border of the set crosses the edge. The kernel can only do that when both border walls lie in one plane; otherwise it gives no solid or an invalid one, runs without end or ends the process (an offset edge on a circle stays without a vertex, and the general fuse reads a list that does not exist). So:

- **Check beforehand** (`thicken_net.cpp`, `endsFit`): the kernel is not asked where its answer would be wrong: an edge that shrinks to nothing and turns round, a border that runs into a hole, walls in one plane with faces on both sides. Two faces folded closer than about 2.6° have a mitre that runs away and are refused.
- **From pieces** (`thicken_pieces.cpp`): the set is cut into parts along the edges where two faces meet at an angle, each part is thickened by the kernel on its own, and the parts are fused. Where they stand apart, the mitre fills the gap (its cross section, swept along the edge); where they overlap, the fuse is the mitre. Where three flat faces meet at a corner with a gap, the corner is filled up to the three offset planes. This is exact for a straight edge between flat faces and for a circular edge between faces turned around its axis (plane, cylinder, cone); every other edge is refused.
- **Volume check:** the volume of the result is compared with the sum of its pieces less what they share. Parts that reach into each other elsewhere, or overlap only partly, fail that.

The message is `thicken_failed` with the reason in the text; the app shows the box "No preview possible". `thicken_net.cpp` cannot check free-form and torus faces completely beforehand (manual 9.29).

## 33.7 App: dialog, browse bar, warning

- `construction-common/methods.ts` is the table of the methods: fields, picking rules, symbols and toolbar entry per `kind`. `datum-dialog.ts` builds the dialog from it (fields, the line with the next step, box); `pick.ts` and `commands.ts` take clicks in the view and the tree, `use-datum-step.tsx` keeps the step in the dialog.
- `crossing-model.ts` works out the browse bar (field "Crossing", "3 of 10", in a circle) and `viewport/crossing-marks.ts` the rings in the view; only the chosen crossing is marked. Before the first answer of the engine it says "1 of –" and the arrows are off.
- The warning is shown by the box with `ErrorNotice` in the tone `warning`; the headline is `<warnedTitle>: <first sentence>`, the code `HC-CONSTRUCT-DATUM_POINT_BEYOND_CURVE`. It does not block OK. In the timeline a triangle sits at the corner of the step (`timeline-warning-mark`), in the tree one stands behind the row; both have the warning colour of the colour theme.
- Long menus fade their edge and show an arrow (`ui/ScrollArea.tsx`).
- Tests of the app: `tests/unit/steps/construction-*.test.ts`, `coordinate-system-*.test.ts`, `coordinateSystem.test.ts` and `datum-confirm.test.ts`; of the engine: `engine/tests/unit/features/datum_geometry_test.cpp`, `coordinate_system_*_test.cpp`, `thicken_*_test.cpp` and `curve_length_test.cpp`; the dialogs against the real engine: `tests/e2e/specs/construction-*.spec.ts`.

# 34 Inspecting: measuring, analyses, mesh bodies

Inspecting brought the Measure tool, eight new analysis kinds and the insertion of mesh files. The protocol stays at version 9; the new kinds belong to `documentFormat` 3 (3.14), so an older engine refuses a document with the new field `showEach` as too new rather than as faulty (the engine does not read unknown members, see 34.2), and a document with meshes needs the entry `meshes` in the container (34.1). Everything here is in the code; where something was not checked, the text says so.

## 34.1 Commands and answers

The parts are in `protocol/parts/inspect/` (one file per command and per analysis kind) and `protocol/parts/solid/mesh-import.json`.

| Command | Answer | Purpose |
|---|---|---|
| `inspect.measure` | `MeasureResult` | Values of one thing (`a`) or two (`a`, `b`): area, length, radius, volume, position and, for a pair, `MeasuredPair` with the shortest distance and both foot points (`from`, `to`), the angle (`angleDeg`) with `angleAt {apex, a, b}` (absent when there is no angle), `centerDistance` and `sharedEdgeLength`. |
| `inspect.sectionProperties` | `SectionPropertiesResult` | Exact section area per body (the bodies cut with a large flat face). |
| `inspect.interference` | `InterferenceResult` | Overlaps and touches per pair; at most `maxInterferencePairs` (2000) pairs after the bounding-box pre-filter, otherwise `limit_exceeded` (`interferencePairs`). |
| `inspect.minRadius` | `MinRadiusResult` | Smallest radius per side, sampled and refined on free-form faces. |
| `analysis.isocurves` | `IsocurvesResult` | Lines per face in the payload (see below). |
| `analysis.accessibility` | `AccessibilityResult` | A mesh of its own with free and covered (see below). |
| `analysis.meshFaceGroups` | `MeshFaceGroupsResult` | The groups of a mesh body with `areas`, `labelPoints` and `labelNormals`. There are no names such as “top”. |
| `mesh.load` | `MeshLoadResult` | Reads a mesh file (STL binary or ASCII, OBJ) and keeps it in the `MeshStore` under its checksum (SHA-256). Checksum, format, `triangleCount`, `vertexCount`, bounding box. |

**Errors and limits:** `unsuitable_body` (a mesh body where faces or a solid are needed, or the other way round for `analysis.meshFaceGroups`), `mesh_unreadable` with `reason` (`checksum`, `truncated`, `syntax`, `notFinite`, `badIndex`, `empty`), the problem `mesh_missing` (a `meshImport` step names a mesh the engine does not have; the application sends it again with `mesh.load`), `limit_exceeded` with `meshBytes` (`maxMeshBytes`, 256 MiB) and `meshTriangles` (`maxMeshTriangles`, 5,000,000). The engine no longer reports `unsupported_command` for any command; the entry in `protocol/engine-protocol.json` still describes the earlier stubs (not checked whether it will be removed).

**New analysis kinds in the document** (`Analysis` is a union over `kind`, `unionVariants` in the parts `analysis-<kind>.json`): `section`, `interference`, `centerOfMass`, `draft`, `minRadius`, `isocurves`, `environmentMap`, `accessibility`, `meshFaceGroups`. Their targets are in `analysis-targets.json`.

**The step `meshImport`** (`MeshImportFeature`): `checksum`, `format` (`stl`, `obj`), `unit` (`mm`, `cm`, `m`, `in`, `ft`), `placement` (`MeshPlacement`, three `Quantity`) and `body`. The file lies unchanged as `meshes/<checksum>.bin` in the container; `document.pack` and `document.unpack` carry it in the optional field `meshes` (each checksum once, each file at most `maxMeshBytes`, all together at most `maxUnpackedBytes`; every checksum a step names must be there, otherwise `bad_document`).

**`BodyResult`** has `kind` (`solid` or `mesh`) and `mass` (`BodyMass`: `center` and `inertia` with `xx`, `yy`, `zz`, `xy`, `xz`, `yz`, density 1, the products with the minus sign). A mesh body has exactly one face `<step>:mesh`, no edges and no corners; its volume is that of its closed surface, otherwise 0. `BodyResult.area` comes from the same exact computation as Measure.

## 34.2 Changes after the first packages

Five fields were added only during the review. All are optional; an old engine does not read what the application writes into the document with them:

| Field | Meaning |
|---|---|
| `CenterOfMassAnalysis.showEach` | With several target bodies, show the centre of each body too. Default `true`; an entry without the field counts as `true`. New entries of the application carry the field; an engine without it refuses a document that contains it (unknown member). |
| `model.sync.heldMeshes` | A list of `HeldMesh {meshKey, revision}`: the body meshes the application already has. A body whose mesh is among them comes without buffers, with `BodyMesh.held: true` and `BufferRef`s of length 0; everything else about the body (faces, edges) comes as always. The engine leaves buffers out only when the mesh it would send is exactly the same one: the key alone is no proof, because the same geometry can be cut into other triangles when it is meshed a second time (after a restart or with `noCache`). An entry that fits no body is no error: the body comes in full. So the application may name every mesh it holds and must name none it has dropped. |
| `model.sync.omitHeldBodies` | `true`: a held body also comes without everything else about it, with `BodyResult.held: true`. Only `bodyId`, `featureId`, `meshKey`, `preview` and `mesh` (counts, origin, `held`) count then; volume, area and box are 0, faces and edges empty, corners, kind and mass absent. Additive in protocol 10: without the field the answer is the one of before. |
| `BodyMesh.held` | See above. The counts (`vertexCount` and so on) are those of the buffers held. |
| `IsocurveFace.failedLines` | How many of the `2 · count` lines of the face are missing wholly or in part because the kernel could not compute them (a surface without finite points there, a damaged boundary); `2 · count` when nothing of the face could be computed. A line that only runs outside the boundary of the face is not missing. Absent: none. `IsocurveFace.uLineCount` says how many of the lines from `lineStart` run along u (u changes, v stays); the rest run along v. |
| `BodyFace.absorbed` | Names of faces that went into this one when faces of the body became one and another name stayed (sorted, each once). See 34.5. |

`AccessibilityResult` now carries a mesh of its own: `mesh` (`AccessibilityMesh`: `positions`, `normals`, `indices`, `free` in the payload; the triangles are cut where the answer changes, every triangle is wholly free or wholly covered, a border has its points twice), `freeArea`, `coveredArea` (mm²) and `borderTolerance` (mm). The earlier fields `vertexCount` and `free` are gone; the protocol version stayed 9 because inspecting is not published yet.

## 34.3 Engine: files

| Place | Contents |
|---|---|
| `engine/src/inspect/` | One command per file: `measure.cpp`, `section.cpp`, `interference.cpp`, `min_radius.cpp`, `isocurves.cpp`, `accessibility.cpp`, `mesh_groups.cpp`; plus `mesh_store.cpp` (the store of loaded meshes), `sight.*` (34.4), `surface_integral.*` (integrals over faces for mass and inertia), `inspect_geometry.*` (`massOf`, `lengthOf`, `areaOf`, triangles, a bounding-volume tree `TriangleBvh`), `inspect_context.*`. The signatures are in `commands.hpp`. |
| `engine/src/mesh/` | Our own readers for STL and OBJ (`stl_reader.cpp`, `obj_reader.cpp`, no OCCT reader), `mesh_builder.*` (triangles, points at the same place are joined, limits), `mesh_body.*`, `mesh_data.*`. |
| `engine/src/features/mesh_import.cpp` | The step kind `meshImport`. The sum of all meshes of a document is limited to `2 · maxMeshTriangles` (10 million triangles); more is a `kernel_failed` with `meshTriangles` and `allowed`. |
| `engine/src/file/project_file.cpp`, `zip_writer.*`, `zip_reader.*` | Meshes in the container (34.7). |

`InspectContext` (`inspect_context.hpp`) is the commands' view of the bodies of the last `model.sync`: `find`, `body`, `solid`, `meshBody` (they throw `unknown_body` or `unsuitable_body`), `face`, `edge`, `vertex`, `faces`, `revision`, `accuracy`, `stopIfCancelled`. Commands only read: a command that needs another mesh works on a copy, and boolean operations run with `SetNonDestructive(true)`. Every answer carries `revision` and the `meshKey`s of its bodies, so that the application recognises an out-of-date answer.

**Ways of computing (deliberate):** Mass, centre and inertia are computed by `massOf` with an integrator of our own (`surface_integral`), not with the adaptive rule of `shape_check.cpp`, which gives wrong centre and inertia without the switches `CGFlag` and `IFlag`. Lengths and areas come from `lengthOf` and `areaOf` with a tolerance, not from `GCPnts_AbscissaPoint::Length` without one. The section computes the area with `BRepAlgoAPI_Common` against a large flat face (not with `BRepAlgoAPI_Section`, which fills holes as faces of their own); the caps of the view are cut by the application from its display mesh. The isocurves are computed by `Geom2dHatch_Hatcher` on the boundary of the face; pieces at the seam of a closed face are joined. Mesh face groups grow over shared edges up to the crease angle.

## 34.4 Accessibility: cutting along the shadow borders

`inspect/sight.*` decides which part of a triangle can be seen from a direction. One ray per triangle gives only “free” or “covered” for the whole triangle at a border; the border would then run along triangle edges instead of where the straight line really ends. So:

1. The covered part of a triangle is the **shadow** the covering surfaces throw on it against the direction. Within a triangle the answer can change only along the shadow of the rims of those surfaces (the edges where they end, seen along the direction) and along the lines where one of them passes through the triangle.
2. The triangles are cut exactly along these lines. A point that cuts an edge belongs to the triangles on both sides, so the picture has no gaps.
3. One ray decides for each piece.

An obstacle that covers no corner of a triangle, or is smaller than any triangle, is found like every other. `SightSettings::maxCuts` (500,000) limits the cuts; beyond it everything is cut again with a larger tolerance. The answer carries its own mesh, `freeArea`, `coveredArea` and `borderTolerance`: the border of flat against flat is off by about 0.0002 mm, with a curved target by 0.02 or 0.005 mm more, with a curved obstacle by 0.05 mm more. The own triangles have the same accuracy as the analysis mesh; a ray starts about 1 µm inside its own face (otherwise the rim of an opening would be a false undercut). Measured: a plate with 400 holes needs 4.0 to 6.0 s for the first look in the program and about 0.25 s to reverse the direction. Not checked: grazing lines at curved walls and the peak memory.

## 34.5 Names: order, `absorbed`, `combine_many`

**Many tools.** A pattern or a hole with many points, and Combine with many tools, used to cut each copy from the growing body one by one; the time grew with the square of the number (100 holes 5 s, 600 holes 4 minutes). `features/combine_many.*` replaces that:

- `combineInTurn(target, tools, op, misses, paramsOf, oneByOne)` joins or cuts the tools one after the other in the order given. Runs of tools that lie clear of each other it makes **together** in one boolean, in rounds when some of them overlap or nearly touch (bounding boxes). A tool that divides an edge, one that fails and the tools beside them it takes alone. `oneByOne` switches the runs off. It is used from 3 tools on (`hole.cpp`, `body_operation.cpp`).
- `InTurn::together` says that the body comes from at least one common run.

**The names must come out the same**, because documents refer to parts by them. A run is taken only if no part of a body is cut into pieces whose numbers depend on the order of the cuts (`f2:end#2#1`) and no parts of different bodies become one. Where the order of the lists of the body (the order of the parts in the kernel) stays decisive, it is counted: `naming::decidedByOrder()` (`naming/carry.hpp`) counts every decision a list made because no rule said whose name wins, or because pieces of the same name lie in one place (`sortByPlace`). A run with such a decision is not taken; one that comes after a run starts the whole again without runs.

**Following steps.** If the order decided a name and steps before it combined their tools together, `Model::sync` builds those steps once more one tool after the other, `StepContext::inTurn()`, and everything that depends on them (`model/model.cpp`). So the names of a document are always those of the one-by-one way.

**`putInOrder(body, target, tools)`** puts the parts of a body in an order that depends only on what went in and on the names. A face that the target or a tool brought along unchanged stays as it is. A face that the combining built keeps the order of the face it comes from (the one of its name or the one it is a piece of): a wire with the edges of that face keeps their order, any other wire runs from the first edge of that face still in it, else from the smallest name; the outer wire first, then those that go back to a wire of that face, then the new ones. The faces of a shell, and the shells and solids, go by the place of the face they come from (the target's first, then each tool's), then by name. Geometry, names and directions stay. Reason: One boolean for many tools and one for each give the same faces in other orders, and later kernel operations depend on it (a fillet that failed on one way crashed on the other). So `combineInTurn` puts every body from 3 tools on into this order. One-by-one and fast way are BRep-identical afterwards (200 of 200 cases), the time rises by 2 % at most.

> [!WARNING]
> For steps with 3 or more tools the order of the sub-shapes differs from the old kernel. A following step that depends on the order (a fillet or chamfer) can turn out differently in existing files than before. Not checked: how many real files it affects.

**`absorbed`.** When several parts of a body become one, the part keeps the names that did **not** win (`Named::absorbed`), so that a reference to one of them still finds it. Not taken over are the names of the step's own parts and of a tool (no reference can know them) and names that ran the other way. The answer carries the list as `BodyFace.absorbed` (sorted, each once; absent when the face took up no name).

**Resolving** (`naming/resolve.hpp`) has four rules in this order: (1) a part carries exactly this name; (2) no part carries it, but there are pieces of it (`#1`, `#2` …): a set takes all, a single reference only if there is exactly one piece, otherwise `reference_ambiguous`; (3) neither, but the part or pieces of it went into other parts (`absorbed`): those take its place, for a set all, for a single reference the one if there is exactly one, otherwise `reference_ambiguous` (`f2:end` finds a face that took up `f2:end#2`); (4) otherwise the reference is lost. Nothing is guessed. Compared with the state before inspecting on 6339 references: 0 lost, 7 newly found.

**App.** A face found through `absorbed` is highlighted by the application (Split face, Split along silhouette). For set and single reference `isNamedBy` in `app/src/model/reference-names.ts` applies.

Two regions of one step that would carry the same name are told apart by the suffix `+<hash>` (8.1).

## 34.6 App: analysis kinds

A kind lives in `app/src/analyses/<kind>/` with these files:

| File | Contents |
|---|---|
| `ready.ts` | `READY`: whether the kind is offered in the menu (entries in the document are kept in any case). |
| `rules.ts` | `defineAnalysisRules`: menu group (`faces`, `bodies`, `curves`) and rank, `shows` (`colours`, `cut` or `own`: what happens to others when it is shown), the target family, the defaults (`defaults()`), optionally `settingIssues` for limits between two fields. |
| `index.ts` | `plan(ctx, entry)` returns requests `{channel, key, ask(service)}` (the key contains the `meshKey`s of the bodies); `build(ctx, entry)` returns `{status, range?, surfaces?, combs?, lines?, markers?, volumes?, sections?}` for the view. Answers come from `ctx.answer(want)`, costly things from `ctx.memo`, numbers for the properties in `status.facts`. Optional `entryName`, `noTarget`, `startSettings`, `onPreview` for live values while dragging without an engine request. |
| `ui.tsx` | `defineAnalysisUi<"<kind>">({kind, Target, Settings, More?, Legend?, Active?})`; shared parts in `analyses/common/` (rows, number fields, targets, picks, surfaces). |
| Texts | `translations/{de,en}/main/analysis.json`. |

The register (`registry.ts`, `ui-registry.ts`) collects the kinds; the document layer (`app/src/document/analyses.ts`, `analysis-rules.ts`) only asks the rules, never the name of a kind. **Import rule:** nothing behind the `index.ts` of a kind imports values from `model/index.ts`, `screens/main/analysis-model.ts` or the register (a test watches). Colours live only in `app/src/theme/` (one object per colour series), never in view files. The view (`app/src/viewport/`) has a drawing module each: `section-clip.ts`, `section-cap.ts`, `section-handle.ts`, `three-section.ts` (section), `analysis-interference.ts`, `analysis-marker.ts` (centre of mass and touching points), `analysis-lines.ts`, `analysis-envmap.ts`, `analysis-scalar.ts` (kinds with a value scale), `analysis-guides.ts` (arrows and rings), `analysis-groups.ts`, `analysis-mesh-lines.ts`. `analyses/requests.ts` runs the requests; `document/measured.ts` has the one number format of all inspect tools; `model/mass-combine.ts` (`combineMass(parts)` with `density?`) is the place where a material will put in its density (`densityOf(body)` in `analyses/centerOfMass/content.ts`).

**The section in the view.** The section applies to the body and to the displays of the components of its target (zebra, maps, marks, threads, previews); a part the plane cuts off can be neither picked nor chosen by window or paint selection. Centre-of-mass marks and the arrows of the draft angle stay, touching marks and the ring of the minimum radius disappear with the removed side. With several views each one turns the section off for itself (`PaneHeader.tsx`, `view-group.ts` sends `view` also after a resize).

## 34.7 Mesh bodies: files, held meshes, container

**Entry in the container.** `meshes/<checksum>.bin` (34.1). Meshes are packed with deflate at the fastest level (1): a higher level takes about three times as long and hardly makes them smaller. Measured, packing costs about 1 s per 24 MB; whether “stored” (no compression) would be better is not decided. `document.unpack` checks every checksum the history names against the file and otherwise reports a damaged file.

**Zip reader.** `ZipReader::extract` (`engine/src/file/zip_reader.cpp`) occasionally reported `HC-FILE-004` (“unpacks to more than its declared …”) when the output buffer was exactly full. About every 8th to 10th saved file could not be opened again, since `3f464e0`. Cause: Beast refills more bits in the state LEN than the last code has; if the stream ends with a code and padding bits shorter than the first table (up to 15 bits), it stops as if it wanted more. Fix: after the data the reader pushes **four zero bytes**, and whether the stream really ended inside the data it checks from the bits taken and not used (`data_type`) and `total_in` (the real input length). 30,000 random streams without an error; a doctest is red against the old state.

**Held meshes.** `model.sync` used to send every mesh again with every answer (88 bytes per triangle: 2 million triangles 704 MB and 755 ms). `model/held-meshes.ts` holds the meshes of the last answer and those of the last answer for the document itself (those are shown again when a dialog is cancelled) and names them in `model.sync.heldMeshes`. If a body comes without buffers that the application does not hold, `MeshNotHeldError` is thrown and everything is asked for in full. Measured: a change beside a mesh of 1 million triangles 400.9 ms → 5.7 ms and 352 MB → 0.001 MB (Node, without the view).

**Held names and values.** With `omitHeldBodies` the names of the faces, edges and corners and the values of a held body stay away too. With many bodies they are most of an answer: measured on an assembly with 1321 steps and 419 bodies, one dimension changed, the text of the answer 14.0 MB → 0.5 MB, the engine round trip 532 ms → 367 ms (Node, without the view) and the time until the new picture 1304 ms → 1079 ms.

- **Never stale.** The mesh key is a hash of the step's key, and that holds everything a name is made from: the id of the step, the ids of the sketch elements, the bodies, the names and keys of what it reads. The same geometry from another line, another step or another reference therefore has another key and comes in full. A rename by the user changes no name of the engine; the order of the bodies is always that of the answer. A new step kind has to keep to this (`StepKey::text` in `engine/src/features/feature.hpp`).
- **The key alone is not enough.** Two results of a step can share a key (`StepKey::reportOnly`, the cosmetic thread of a hole), and a body can be meshed again. `Model::answered_` therefore remembers per mesh key which mesh the last answers gave (`CachedBody::made`) and since which revision; a body counts as held only when the revision the application names is not older than that. A new engine has given nothing yet and sends everything.
- **Whole before anyone reads it.** `HeldMeshes.name()` returns the list for a request together with `complete()`, which fills the bodies of its answer in from exactly what was named, mesh and description as a pair. `ModelSync` calls it before the request settles, because not only the view reads the answer (fillet and chamfer take the tangent chains from `message.bodies`). When something does not fit, the same state is asked for once more with nothing named. An engine that does not know the field refuses the command; the list is then not sent any more and everything comes in full.
- **Tests.** `held_meshes_test.cpp` and `held-meshes-engine.test.ts` take a row of changes (undo, moved and switched-off steps, other links, preview, accuracy, another document, engine restart) once with and once without held bodies and compare the bodies after each one.

**App side.** `app/src/steps/meshImport/` has `index.ts`, `commands.ts`, `ui.tsx`, `Dialog.tsx`, `form.ts`, `spec.ts` (units and `guessUnit`: a mesh that is nowhere longer than 1 is guessed to be in metres), `messages.ts` and `pick-guard.ts`; texts in `translations/{de,en}/steps/meshImport.json`. `steps/measure/` has `session.ts` (the running measurement, never a stale number), `pick.ts` (what a click means), `format.ts`, `draw.ts`, `Panel.tsx`, `Layer.tsx`, `card-place.ts`; “measure” is in `COMMANDS_WITHOUT_KIND` because it is no step kind. Files: `app/src/files/pack.ts` throws `MeshFileMissing` (then `HC-FILE-015` with `missingMeshes`); backups up to 8 MiB are packed by the page itself, and if a mesh file is missing the backup writes a placeholder with the checksum (normal saving still refuses). The automatic backup waits longer after a large backup: one second per 2.4 MiB, at most `maxWaitMs` (60 s).

## 34.8 Tests and open points

- Engine: `engine/tests/unit/inspect/*_test.cpp` (one file per command, `inspect_fixture.hpp` as a helper), `mesh/*`, `features/combine_many_test.cpp`, `naming_order_test.cpp`, `project_file_test.cpp`. State: doctest 1637 green on Windows; on Linux (GCC 13) 1634 of 1636, red only `registry_test` and `sketch_curves_test:66`, both red before inspecting.
- App: `tests/unit/analyses/`, `tests/unit/steps/`; Vitest 10061 green.
- E2E: `measure.spec.ts`, `section.spec.ts`, `inspect-more.spec.ts`, `mesh-import.spec.ts`, `inspect-section.spec.ts` (section with ten analysis kinds), `inspect-layout.spec.ts`. Full run: 1802 green, 2 red (`main-window-navigation:551`, `viewport-camera:213`), each green 3 of 3 on its own; cause timing, no program error proved.
- **Open:** Patterns that share faces or edges, overlapping chains, intersections, holes over the cylinder seam and “Combine” with very many bodies are still slow. Picking on meshes is linear (`rayMesh`). A mesh inserted right before a reload can get lost. Undo above 512 MiB drops the oldest file. The `MeshStore` never frees (5 million triangles need about 440 MB).

# 35 Material and appearance (material, appearance, bill of materials, export)

Bodies get a physical material and an appearance, masses are worked out from them, all bodies are listed in a bill of materials, and it is written as a CSV file. The protocol stayed at version 9; the new fields belong to `documentFormat` 3 (3.14). All new document fields are optional: a document without them stays valid and does not change on loading. The engine **computes nothing** from material and appearance. It only checks the fields and, as before, returns volume and `BodyMass` at density 1 per body. Weighting is done in the app.

## 35.1 Data model and protocol

The parts are in `protocol/parts/document/materials.json`; the constants are in `engine-protocol.json`.

| Type or field | Content |
|---|---|
| `PhysicalMaterial` | `id` (letter `x`), `name`, `density` (g/cm³, more than 0, at most `maxMaterialDensity` = 25), `source` (`library` or `custom`), `libraryId?`, `appearance?` (reference to an `Appearance`). |
| `Appearance` | `id` (letter `y`), `name`, `baseColor` (`#rrggbb`), `metalness` (0 to 1), `roughness` (0 to 1), `source`, `libraryId?`, `texture?`, `clearcoat?`, `glow?` (pictures, clear coat and glow, 67.11). There is deliberately no opacity (transparency stays `Body.transparency`). Whether a body looks like glass follows from these values (section 35.5). |
| `HalfCubeDocument.materials`, `.appearances` | Two optional lists with at most `maxMaterialEntries` (4096) entries each. |
| `Body.material`, `Body.appearance` | Optional references to an `id`. |
| `Body.faceAppearances` | Optional list `{face, appearance}`. `face` is the face name (see chapters 29 and 34). A name the body no longer has is never guessed: the entry stays and has no effect. |
| `DocumentSettings.massUnit` | `g`, `kg` or `lb`. Default `g`. |

**Names:** `maxMaterialNameChars` = 200. A name is unique per kind. **Ids:** an id names exactly one thing (`app/src/document/id-rules.ts`): the letters `x` and `y` are new, bodies, sketches and steps keep theirs.

**Check in the engine:** `engine/src/model/document.cpp` (around line 719) checks the lists, the density, the names, the references and the limits and answers `bad_document` with a path. It computes nothing. The fields `materials`, `appearances` and `massUnit` are in `MODEL_FREE_FIELDS` (`app/src/model/model-sync.ts`): a change to them triggers **no rebuild**. `Body.material`, `Body.appearance` and `Body.faceAppearances` do not change the shape either, so they count as model-free.

**Library:** `app/src/materials/library.json` (version 1) has 20 materials and 17 appearances. Each entry carries a name in `de` and `en` and a source line of its own. A library entry is copied into the document on assigning (`libraryId` keeps the origin). A copy that was already made and not changed is reused. The library stays read-only.

## 35.2 Mass and the parallel-axis theorem

**Units:** the engine returns the volume in mm³ and `BodyResult.mass` (`BodyMass`: `center` and `inertia` with `xx`, `yy`, `zz`, `xy`, `xz`, `yz`) at density 1. The products carry a minus sign, so they are entries of the tensor. The app computes in grams:

- Mass of a body: `m = V[mm³] · ρ[g/cm³] · 1e-3` in grams (`massInGrams`, `app/src/materials/physical.ts`).
- `fromGrams` converts to the mass unit: 1 lb = 453.59237 g. The inertia has the units g·mm², kg·m² and lb·in² (1 in = 25.4 mm).
- Density in g/mm³ = g/cm³ · 1e-3. With it `combineMass` (`app/src/model/mass-combine.ts`) weights the tensor of each body.

**Combining with the parallel-axis theorem (Steiner):** `combineMass` takes a list of `MassPart` (mass, centre, inertia about its own centre) and returns the total mass, the common centre `C = Σ mᵢ·cᵢ / M` and the inertia about `C`: to the weighted tensor `ρᵢ·Iᵢ` of each body the term `mᵢ·(|d|²·E − d·dᵀ)` with `d = cᵢ − C` is added (`E` is the identity matrix).

**Display:** `summarizeMass` and `physicalTotal` (`materials/physical.ts`) build the numbers for the dialog, Measure and the bill of materials. A number has as many decimals as `lengthDecimals` (3, not settable), at least three significant digits and no trailing zeros.

**Rules that are never broken:**

- The mass is that of a **solid body**. Voids and infill do not count.
- No material means “–”. A density is never guessed.
- A sum is empty as soon as one body has no material or no volume. The display says how many bodies are missing. There is never a sum that looks complete when it is not, and never the number 0 for “nothing weighed”.

**Centre-of-mass analysis:** if every body has a material, it is the **centre of mass** (mass in the card, inertia in mass units). If a body lacks a material, it is the **centre of volume** (density 1). The text says so and names the bodies without a material. The texts are in `translations/{de,en}/main/analysis.json`.

## 35.3 Bill of materials and CSV

`materials/bom-model.ts` builds the table from the document and the model: one row per body that exists after the last rebuild (bodies without a volume in the model and preview bodies are missing), grouped by component in the order of the tree (`inTreeOrder`); a group has its `level`, and its total covers the components in it too (`nested`). A top component without bodies of its own has no row. Hidden bodies are rows with a mark. The quantity is the number of places of the component (`placesByComponent`, 52.6), hidden ones counted; volume and mass are those of all of them. Equal bodies are not merged because they look alike. A component that lies in several others stands once, below the first one, and the sum of a group is that of the rows below it. Sorting is a pure function (`BomSort`, default column `nr` ascending).

`materials/bom-csv.ts` writes the file from the same model, so dialog and file have the same numbers and sums:

- The last column “Path” holds the way to the component from the top; the columns before it are unchanged.
- Line ends CRLF, quoting rules after RFC 4180.
- Decimal sign after the interface language, units in the heads (`Mass [g]`).
- **Formula guard:** if a text field (after spaces, tab or CR) starts with `=`, `+`, `-` or `@`, a `'` is put before it, so a spreadsheet does not read it as a formula.
- Separator: semicolon, comma or tab (default `;` in the German, `,` in the English interface); the UTF-8 byte order mark is optional (default on).
- At most `MAX_EXPORT_BYTES` (16 MiB) per file.

## 35.4 Export: paths and security rules

Export is a command of its own (`export.open`, `export.run`) with one dialog for all formats. The formats are in a fixed table (`EXPORT_FORMATS` in `app/src/files/export-types.ts`). Each entry has its extension, its kind (`mesh`, `cad`, `sketch`, `table`) and its size limit. The page builds the bill of materials `bom-csv` (`app/src/export/export-file.ts`), the engine builds the geometry formats (chapter 48). A new format is a new entry, not a new dialog.

**The page never sends a path.** The main process (`desktop/src/files/export-ipc.ts`, `export-main.ts`, reached from the page through the preload interface `exporter`) receives only:

1. a format from the fixed table,
2. a name suggestion without a folder part,
3. the bytes.

The main process opens the system save dialog, appends the extension of the format itself (`withExportExtension`) and writes **only** what the user chose there. Without his choice nothing is written.

**Checking the request** (`parseExportRequest`):

- Strict argument check, unknown keys are refused (`refuseUnknownKeys`). Only the trusted main frame may ask.
- The bytes are a non-empty `Uint8Array` of at most the format's `maxBytes` (256 MiB for geometry, 16 MiB for the bill of materials). Their frame must fit the format (`checkContent`): CSV and OBJ valid UTF-8 without NUL, DXF text from “0 SECTION” to “0 EOF”, STEP text from `ISO-10303-21;`, IGES text with `S` in column 73 of the first line, STL binary (80-byte header that does not start with `solid`, triangle count, 50 bytes per triangle, length exactly right), 3MF a ZIP (`PK\3\4`).
- In the name, `\ / : * ? " < > |`, bidi control characters, “.” and “..” are forbidden.
- Windows device names, data streams and paths of the form `\\.\` or `\\?\` are refused (`isUnsafeTarget`).
- Writing is atomic (`writeFileAtomically`): first a file beside the target, then replace.

**Error codes:** `HC-EXPORT-001` no disk space, `-002` no permission to write, `-003` name or path not valid or too long or folder gone, `-004` file in use, `-005` the system refuses for another reason (system code in the message), `-006` the export could not be prepared (also too large), `-007` the engine built no file (chapter 48), nothing written. `-001` to `-005` are the file errors of saving, `HC-FILE-010` to `-014`, under another name. The texts are in `translations/{de,en}/steps/export.json`.

## 35.5 Appearance in the picture: preview sphere and environment

**Precedence:** face before body before material before colour of the theme. A body with an appearance looks the same in all seven colour themes, light and dark. Selection, hover, analyses, `transparency`, the AltGr see-through and the pale display of the inactive component lie over it.

**View:** `viewport/three-appearance.ts` gives each body material slots and face groups (`faceGroups`) when faces have an appearance of their own. `viewport/three-body-material.ts` has `BodyMaterial` (a `MeshStandardNodeMaterial` with the project’s tone curve). There is no shader per colour.

**Metal:** metallic appearances mirror a fixed, generated studio environment (`materials/look-environment.ts`: sky and soft light boxes). The view and the preview sphere use the same function, so both look the same. A body without an appearance is not affected by the graphics option for the environment.

**Reflections and roughness:** The reflections in the rest image are a sharp mirror picture, which only a smooth surface shows. `reflectionShare` (`viewport/graphics.ts`) therefore returns the share of the theme's reflection strength that a surface keeps by its `roughness`: full up to 0.3, faded out up to 0.6 (smooth blend, `REFLECTING_ROUGHNESS`), none above. `ThreeViewport.paintBody` sets it with `setReflect` for every material of the body; a body without an appearance of its own keeps the full strength. The library's rubber (0.6) and wood (0.7) therefore do not reflect, metals and glass fully.

**Glass and clear plastic:** the data has no field for it. `materials/glass.ts` (`glassTraits`) derives it: the library entries `glass` and `acrylic` and their copies (`libraryId`) are clear by themselves (`CLEAR_OPACITY` 0.12, times the opacity of the body). Any other appearance with `roughness` ≤ 0.2 and `metalness` ≤ 0.05 is glass as soon as the body is transparent. A material density below 1.8 g/cm³ makes it acrylic.

- **Computation:** `viewport/glass.ts` has the formulas and numbers as pure functions, `viewport/three-glass.ts` the same as shader nodes. `BodyMaterial.glass` (`""`, `"full"`, `"simple"`) chooses the branch when the shader is built; a body without glass gets the unchanged shader. Glass is drawn in the transparent pass, both sides one after the other. The colour of the pane is a transmission colour and multiplies the picture behind it: black behind it stays black, white gets a faint tint. Only the mirrored light is added, and the scattered light of frosted glass. One blend does both (`setGlassBlending`: picture = (background + light) · transmission). There is no refraction and no additional pass.
- **Reflection:** it rises from 0.045 (straight on) to 0.4 (flat) and shows a computed room of lights that stands still in the world. Without the environment light (level Standard) it has the wide lights only.
- **Cut edges:** `edgeShares` measures with rays how deep the matter behind each face is, once per mesh, and keeps the share as the vertex attribute `hcGlassEdge`.
- **Shadow:** a body of glass is not in the shadow map of the solid bodies. `viewport/three-glass-shadow.ts` has a second light with a map of its own that sums up the share of the light taken away (`glassShadow`). Both exist only while there is a body of glass; the map is drawn again only when the ground changes.
- **Plain look:** with the AltGr see-through and for pale bodies, glass is drawn like any other body.

**Rim:** hover and selection draw their lines with a narrow black or white rim, chosen by body colour so the line stays visible at least 3:1 (`viewport/selection-rim.ts`).

**Preview sphere:** `ui/appearance-preview/render-sphere.ts` computes the sphere in software, without WebGL. The result is in the cache `sphere-cache.ts`, separately for a light and a dark ground. So a list with many entries costs nothing, and the dialog and the management window show the same sphere as the view. Glass is a see-through sphere with the same surface as in the view (`SphereLook.seeThrough`): clear library entries always are, any other smooth appearance only when a transparent body of the document shows it as glass (`ballOf` and `glassInUse` in `materials/appearance.ts`).

## 35.6 Inheritance

`document/kinds/reconcile.ts` (`inheritLook`) gives a new body the material and appearance of the body it is made from, but **not** the face appearances. This holds for pattern and mirror with `newBody` from bodies, for move and align with a copy and for `splitBody` (through `copySources`). Existing records keep their fields. The reconciliation takes existing bodies over unchanged (`before.find(...) ?? inheritLook(...)`).

## 35.7 Commands, tools and dialogs

| Command | Purpose |
|---|---|
| `body.setMaterial` | `{bodies?, components?, material?` or `library?, language?}`: assigns a document material or a library material (with its appearance). Without `material` and `library` it takes the material away. One step for undo. |
| `body.setAppearance` | `{bodies/components` or `bodies + faces, appearance?` or `library?}`. |
| `body.setSurface` | A surface with a pattern, or only its size, rotation and strength (67.11). |
| `appearance.delete` | `{appearance}`: takes an appearance out of the document and off everything that shows it (67.12). |
| `document.setMassUnit` | `{unit}`. |
| `material.open`, `appearance.open`, `export.open`, `export.run` | Opening the two dialogs, opening the export and running the export. |

The tools of the group “Modify” (Physical material, Appearance, Materials, Bill of materials) are in the group menu (ranks 910, 915, 920, 940; files `app/src/screens/main/toolbar/{material,appearance,materials,bom}.ts`); Materials and Bill of materials have no command of their own, only the tool entry. They change only the document, no timeline step. The dialogs are in `app/src/screens/main/` (`MaterialDialog`, `AppearanceDialog`, `AppearanceList`, `MaterialsDialog`, `BomDialog`, `ExportDialog`, `MassUnitChip`, `AppearanceDot`, `MaterialMenuEntries`).

**Dialog host:** each host claims the work area with `claimDialog`. The toolbar then locks with the tip `main.toolbar.dialogOpen`, and undo waits. The Space bar repeats Physical material and Appearance, not Materials and Bill of materials.

**Other places:** the measure card has a row “Mass”, the browser has a colour dot per body (`AppearanceDot`) and the row “Mass unit” under “Document settings” (`MassUnitChip`), the context menu of a body or component has two entries (`MaterialMenuEntries`).

## 35.8 Tests and open points

- App: `tests/unit/materials/` (`appearance`, `assign`, `bom-csv`, `bom-model`, `dialog-model`, `dialog-render`, `glass`, `library`, `look-environment`, `mass-rows`, `mass-unit-chip`, `physical`, `shipped-library`), for glass also `tests/unit/viewport/glass.test.ts` and `tests/unit/ui/appearance-preview.test.ts`, in the real program `tests/e2e/specs/viewport-glass.spec.ts` and `glass-bodies.spec.ts`, and the checks of the data shape under `tests/unit/document` and `tests/unit/commands`.
- Desktop: `tests/unit/files/export-ipc.test.ts` (names, devices, size, UTF-8).
- E2E: `materials.spec.ts`, `bom.spec.ts` and the picture specifications `manual-screenshots-material.spec.ts` (manual pictures) and `block8-review-shots.spec.ts`.
- **Not checked:** how an older engine behaves with a document that has the new fields.
- **Open:** Further export formats (geometry) are missing. Infill and voids do not enter the mass.

# 36 Program settings (SQLite in the data folder)

The program's settings (colour theme, light/dark, language, every entry of the settings dialog, "do not show the welcome screen again", the time of the last update check, the last "What's new" shown) live in an SQLite file that the main process owns. They survive updates, uninstalling (unless the user ticks **Also remove settings** in the setup, section 36.7) and a new installation.

## 36.1 Location and binding

- **File:** `<userData>\settings.sqlite`. In the installed program `userData` is `%APPDATA%\HalfCube` (Electron, `app.setName`); `recovery\` (chapter 3.15) and `setup-choices.json` lie next to it. On uninstall Velopack deletes only `%LOCALAPPDATA%\HalfCube` (program folder and the Chromium data under `session\`) and leaves `%APPDATA%\HalfCube` alone; on request the setup deletes the settings files there (36.7).
- `HALFCUBE_USER_DATA` redirects the folder: `scripts/dev.ps1` uses `_build\dev-data`, the E2E tests a temporary folder per program. Development and tests never touch the installed program's file.
- **Binding:** `node:sqlite` (`DatabaseSync`) from Electron's Node, no third-party native module. Electron 45.5 ships Node 24.22 with SQLite 3.54; from Node 24.15 the module works without a flag ("Stability: 1.2 - Release candidate", https://nodejs.org/docs/latest-v24.x/api/sqlite.html). The unit tests run with the system Node and real files.

## 36.2 Schema

| Table | Columns | Content |
|---|---|---|
| `settings` | `key TEXT PRIMARY KEY`, `value TEXT` | one text per key; what it means is checked by the page's store when it reads it |
| `meta` | `key TEXT PRIMARY KEY`, `value TEXT` | `legacyImported = "1"` once localStorage was taken over |

Both `STRICT, WITHOUT ROWID`. `PRAGMA application_id = 0x48437562` ("HCub"), `PRAGMA user_version = 1`, `journal_mode = WAL`, `synchronous = NORMAL`, `busy_timeout` 2 s. Every request is one transaction (`BEGIN IMMEDIATE`). The `settings` table is a fixed contract: later versions may add tables but never change it incompatibly. A file with a higher `user_version` is used as it is; keys this version does not know stay in the file and are not handed to the page.

## 36.3 IPC contract

Channels (`app/src/prefs/settings-bridge.ts`), prefix `halfcube:`:

| Channel | Kind | Content |
|---|---|---|
| `settings-load` | `sendSync` when the page loads | `{ values, legacyImported, problem }` |
| `settings-write` | `invoke` | `{ set: {key: text}, remove: [key] }` → `SettingsWriteResult` |
| `settings-import` | `invoke` | `{key: text}` from localStorage → `SettingsWriteResult` |
| `settings-problem-seen` | `send` | the page has shown the start problem |

- `desktop/src/settings/settings-ipc.ts` accepts only the main frame of the program's own page and checks every request again: only known fields, only keys from `app/src/prefs/setting-keys.ts`, values as text of 1 to 1024 characters without control characters (the panel arrangement `panels.layout` up to 4096 characters and only as a valid arrangement, chapter 37.3; the line styles `lines.<theme>.<mode>` up to 2048 characters and only as valid line styles, chapter 40.3; the key map `keys.preset` and `keys.overrides` only as a valid preset and valid own keys, chapter 41.6), at most one entry per key, no key both set and removed. Refused requests are logged and nothing of them is written. The page never names a path.
- **Synchronous at the start:** the preload reads the values with `sendSync` before the page's scripts run. `theme/runtime.ts` and `i18n/runtime.ts` read on import, so the first frame already has the theme and language from the file.
- **Preload** (`app/src/prefs/settings-client.ts`): holds the page's values; `get` answers synchronously, `set`/`remove` change them at once and collect all changes of one task into one request (microtask). The settings dialog's `setMany` thus becomes one transaction.
- **Page** (`app/src/prefs/preferences.ts`): with the desktop bridge every store goes through `bridge.settings` (keys without a prefix); without it (bare dev page, unit tests) through localStorage with the prefix `halfcube.` as before.
- **A new key** needs its entry in `setting-keys.ts`. `tests/unit/prefs/setting-keys.test.ts` compares the list with the keys the stores really use.

## 36.4 Damage and errors

| Case | Behaviour | Code |
|---|---|---|
| SQLite reports `SQLITE_CORRUPT` or `SQLITE_NOTADB`, `quick_check` ≠ ok, another `application_id`, a `settings` table of another shape | the file with its `-wal`/`-shm` is renamed to `settings.damaged-YYYYMMDD-hhmmss.sqlite`, a new file, defaults | HC-SETTINGS-001 |
| file or folder unusable (rights, disk full, locked) or the rename fails | a `:memory:` database with the same schema for this run, the file is left untouched | HC-SETTINGS-002 |
| a write fails while running | answer `{ ok: false, problem }`, the value applies in the page until exit | HC-SETTINGS-002 |

- When SQLite closes a damaged file it deletes a WAL it cannot use. `SettingsDb.open` therefore copies an existing, non-empty `-wal` before the check (`settings.sqlite-wal.before-check`) and puts the copy aside with a damaged file; otherwise the copy is deleted.
- `settings-load` delivers the start problem with every load until the page sends `settings-problem-seen`. It is shown with `useReportFailure` after the loading and welcome screens (`app/src/prefs/use-settings-problems.tsx`), each code at most once per page.

## 36.5 Moving localStorage

While `legacyImported` is not in the file, the page reads the `halfcube.*` entries of localStorage at the start, keeps allowed keys with a valid text and sends them to `settings-import`. The main process writes them only where the file has no value yet (`INSERT OR IGNORE`) and sets `legacyImported` in the same transaction. Only when the answer says `persisted: true` does the page delete the moved entries from localStorage: after a damaged or deleted file the announced defaults are to apply, and no old values may come back. When the program runs in memory only, localStorage stays and the move is repeated at the next start.

## 36.6 Tests

- Unit: `tests/unit/prefs/settings-db.test.ts` (real files: create, restart, transaction, move, newer version, damage with WAL, foreign file, memory mode), `settings-ipc.test.ts` (frames, shape, limits, start problem), `settings-client.test.ts` (preload, move, notices), `setting-keys.test.ts`.
- E2E: `settings-store.spec.ts` (restart, first frame, data folder, move, damaged file). Before every test the fixture empties the `settings` table of the program under test; helpers and specs read and write the file from the test process (`tests/e2e/support/settings.ts`, `app.open(search, settings, session)`).
- **Not checked:** a real install, uninstall and reinstall run with this version; a data folder on a redirected roaming profile (network drive, where WAL is not meant to be used).

## 36.7 Uninstalling: the box "Also remove settings"

Owner decision (2026-12-11): the setup's uninstall window (`installer/setup/UninstallWindow.cs`) has a box **Also remove settings**, **unticked by default**. Without the tick everything stays as in 36.1.

- **What the tick removes** (`installer/setup/SettingsCleanup.cs`, known file names only, never a folder with its content): `settings.sqlite` with `-wal`, `-shm`, `-journal` and `-wal.before-check`, the copies `settings.damaged-<date>-<time>[-<n>].sqlite` (with `-wal`/`-shm`) and `setup-choices.json` (with `.tmp`); also, for “3D print” (chapter 51), the slicer file `print-slicer.json` (with the temporary file `~print-slicer.json.<8 hex>.tmp` of an interrupted write, `desktop/src/print/print-store.ts`) and in the folder `print-cache\` (`desktop/src/print/print-cache.ts`) every plain file directly inside it, as emptying the cache in the program does; then the folder when it is empty. A sub-folder or a link inside `print-cache\` is not touched and is reported. The data folder `%APPDATA%\HalfCube` is deleted only when it is empty afterwards.
- **`recovery\` is left alone while it holds an entry** (`<id>.json` or `<id>.<8 hex>.hcube`, chapter 3.15): that is unsaved work after a crash, and HalfCube offers it again after a reinstall. The tick does not delete it (the box's hint says so). If no entry is in it, only the housekeeping files go (instance markers `instances\<32 hex>.json`, interrupted `~*.tmp`) and then the empty folders.
- **Order and errors:** `UninstallEngine.RunAsync(…, removeSettings)` cleans up only after Velopack's `Update.exe --uninstall --silent` has ended with code 0 and the program folder is gone. If Velopack fails, the settings stay. A file that cannot be deleted (locked, read-only without the right) goes into `SettingsRemoval.NotRemoved`; the done page names it in a second card, and the uninstall still counts as done (exit code 0).
- **Links:** a symbolic link or junction in place of `recovery\`, `instances\`, `print-cache\` or one of the files is not entered and not deleted, but reported. If the data folder itself is a junction (the user moved it), only the known names are deleted in it and the junction stays.
- **Uninstalling through "Apps" in Windows:** Velopack registers `UninstallString` = `"<program folder>\Update.exe" --uninstall` and `QuietUninstallString` = `… --uninstall --silent` (Velopack 1.2.161, `src/bins/src/windows/registry.rs`, `commands/uninstall.rs`). That route goes straight to Velopack, not through our window: Velopack's own system dialog, no box, the settings always stay. The handbook says so (section 17.4).
- **Checks:** `HalfCube-Setup.exe --test-layout <folder>` checks the box (off by default, keyboard, colours, every language with setup texts, light and dark, 100/150/200 %), the removal on real files in a temp folder (known names, `recovery` with and without an entry, `print-cache` with a sub-folder, a locked file, a junction) and the interplay with the window (the value reaches the engine, a leftover does not turn the uninstall into a failure). `--selftest-gui <folder> --uninstall --remove-settings` runs the same path with the real engine and takes pictures; `--headless --uninstall --remove-settings` runs without a window. A run that really uninstalls also gets `--localappdata <folder>`, otherwise it clears the session data of the computer, and `--selftest-gui` counts and deletes its films.
- **Several windows:** panels in windows of their own (chapter 37.5) run in the same page and the same renderer as the main window (a React portal), without a preload of their own. No second state of the settings comes about, no change message to other windows is needed.

## 36.8 Calculated films: outside the program folder, named first and then removed on uninstall

Films (chapter 67.13) are user data that may have taken hours. Installed, they lie in `%LOCALAPPDATA%\HalfCube Data\films`, **beside** the program folder (`localDataDir` in `desktop/src/engine-path.ts`, `SetupLayout.DataDir`; development and tests: `films` below the session data). They must not lie in the program folder: Velopack 1.2.161 replaces it as a whole when the setup installs over an installation (`src/bins/src/commands/install.rs`) and empties it on uninstall (`commands/uninstall.rs`). An update by the program swaps only `current`.

- **Install, update, repair:** do not touch the data folder. The setup also refuses it, and everything in it, as a program folder (`SetupLayout.IsSafeProgramFolder`).
- **Removed only after being named:** `UninstallEngine.RunAsync(…, namedFilms)` removes films only when the page before showed their number and size. Without a page (`--headless`, the list "Apps" in Windows, which starts Velopack's `Update.exe --uninstall` directly) they stay. The uninstall hook does not touch them.
- **Only under the product's own app id** (`SetupLayout.OwnsFilms`): a test installation with another pack id uses the same data folder and counts and deletes nothing in it. A release therefore has to be packed with the product name as its pack id (the default in `scripts/build-installer.ps1`).
- **What is removed** (`installer/setup/FilmCleanup.cs`): only folders of 32 hex digits (also `.gone`), in them only the file names of `film-disk.ts`; a folder goes only once it is empty, the data folder likewise. No link is followed. A film whose named pipe (`film-lock.ts`) a running program holds stays whole.
- **Page before uninstalling:** counted as the program lists films (`film.json` or at least one finished picture). If there are films, the "Removed" card names number and size. What did not work is said by the last page.
- **Checks:** `--test-layout` (temp folders) and `tests/unit/installer/films-folder.test.ts`. Not checked with a real installation.

# 37 App: Moving and docking panels

The browser and the sketch palette can be pulled out by their header, float freely and dock in side columns (inside the program window). A panel can also go into a window of its own outside the program window, even on another monitor (section 37.5; desktop program only). The code lives in `app/src/screens/main/panels/`, the main-process part in `desktop/src/panel-windows.ts`.

## 37.1 Files

| File | Content |
|---|---|
| `panel-layout-schema.ts` | Shape of the arrangement, limits, default, strict check `parsePanelLayout` and `formatPanelLayout`. Without imports: `prefs/setting-keys.ts` uses the check, and that list is bundled into the preload and the main process. |
| `panel-layout.ts` | pure operations: `placePanel` (drop at a zone), `togglePanel` (double-click), `setColumnWidth`, `setActiveTab`, `setFloatRect`, `visibleArrangement`, `columnWidth`, `isDefaultArrangement` |
| `dock-zones.ts` | geometry while dragging: columns and groups, the symbols, `hitTest` and the preview rectangle `previewRect` |
| `panel-store.ts`, `panel-runtime.ts` | store on top of the settings (`createPanelLayoutStore`, `usePanelLayout`) and its one instance |
| `PanelDock.tsx` | work area with columns, dividers, floating frames, preview, header `PanelHead`, tabs and the menu "Dock at …"; dragging across window bounds, the hint "Own window" at the edge |
| `PanelWindow.tsx` | a panel in its own window: `window.open`, React portal, mirrored styles and `<html>` attributes, register of the open windows (`panelWindowOf`, `panelWindowDocuments`) |
| `panel-window-bridge.ts` | without React and DOM, also bundled into the main process: IPC channels, window name, `panelWindowFeatures` (page) and the strict check `parsePanelWindowRequest` (main process) |
| `ui/host-window.tsx` | `HostWindowProvider`, `useHostWindow`, `windowOf`: menus and popovers open in the window of the panel they come from |
| `desktop/src/panel-windows.ts` | main process: the main window's open handler, options and place of the child windows, messages "bounds" and "closed" to the page, the main window's content rectangle (`IPC_PANEL_MAIN_BOUNDS`) |
| `desktop/src/panel-window-place.ts` | pure: `placePanelWindow` (stored monitor, else the fallback monitor; rectangle inside its work area) |

`MainWindow.tsx` describes the panels as `PanelSpec` (name, title, `present`, `render(head)`). At its home place the palette is drawn by `SketchMode` (`SketchColumn` with `placement: "home"`), elsewhere inside the dock's frame (`placement: "panel"`).

## 37.2 The state

```ts
interface PanelLayout {
  left: DockGroup[];            // groups of the left column, top to bottom
  right: DockGroup[];
  widths: { left: number | null; right: number | null }; // null = default width
  floating: Partial<Record<PanelId, FloatRect>>;          // work-area pixels
  lastDock: Partial<Record<PanelId, DockSpot>>;           // for double-click and pin
  lastFloat: Partial<Record<PanelId, FloatRect>>;
  windows: Partial<Record<PanelId, WindowRect>>;          // window: screen DIPs, monitor id
  lastWindow: Partial<Record<PanelId, WindowRect>>;       // for "Own window" in the menu
}
interface WindowRect { x: number; y: number; w: number; h: number; display?: string }
```

- A panel is at exactly one place: in a group (`DockGroup { tabs, active }`), floating, in a window of its own, or at its home place. Only the palette has a home place; a panel that is neither docked nor floating is there. The browser must always have a place.
- Groups of a column share its height equally. A column that becomes empty goes away and forgets its width.
- Width: default 252 px, from a window width of 1100 px 280 px for a column with the browser (like the former fixed column). Stored 220 to 480 px, drawn never wider than 45 % of the work area.
- Floating rectangles are stored in whole pixels, at least 220 × 150, and pushed into the work area when drawn (`fitRect`).
- Window rectangles: x and y within ±32768, width and height 220 × 150 to 16384, monitor id 1 to 32 characters `[A-Za-z0-9_-]`. `windowRectOf` takes `lastWindow`, else the rectangle of the drop, else one next to the panel. Without the desktop bridge (the development page in a browser) `windowsAsFloating` shows window panels floating.
- Without an open sketch the palette is not there: `visibleArrangement` leaves it out when drawing, the stored arrangement stays. When a sketch opens, the palette's tab is shown.

## 37.3 Storing

- Key `panels.layout` in `settings.sqlite` (chapter 36), value as JSON with `"v": 2`. Version 1 (without `windows` and `lastWindow`) is still read; version 2 is always written. The limit of 4096 characters also holds with two windows (a full arrangement is about 700 characters).
- The page's check (`parsePanelLayout`) and the main process's are the same function: `setting-keys.ts` has a rule of its own for this key (`isSettingValue(value, key)`): at most 4096 characters and a valid arrangement. Every other key stays at 1 to 1024 characters. Refused are unknown fields, unknown or duplicate panels, values outside the limits, non-integers and an arrangement without the browser.
- A stored value that cannot be read counts as absent: the default applies.
- Gestures (divider, moving and resizing a floating panel) change the state with `persist: false` and store only with `commit()` on release. Dropping, the menu and the double-click store at once. Equal values are not written again.
- "Reset arrangement" in the settings dialog (tab "Display") calls `reset()`: the default, and the key is removed. Own windows close with it, because their `PanelWindow` is no longer drawn.

## 37.4 Dragging, preview, keyboard

- A drag starts after 4 px on the grip (`panel-handle-<id>`) or a tab, with pointer capture. Until the release nothing changes but the preview. Esc cancels.
- Zones (`hitTest`): edge band of 72 px at a free edge → new column; inside a group the header or the middle (25 to 75 %) → tab, upper/lower quarter → above/below; else floating. The symbols (38 px) give the same zones. The dragged panel's own single group has no cross; over it everything stays as it is (`none`).
- The preview computes its rectangle by playing the arrangement through with the zone (`previewRect`), so the size below it is the real one. While dragging no menu opens and nothing unfolds; only zones and symbols in zones.
- Keyboard: Enter, Space, the menu key or Shift+F10 on the grip opens "Dock at …" (`menuitemradio`, current place ticked); afterwards the focus returns to the grip. Divider: `role="separator"`, arrows ±8 px, Shift ±32 px, Home/End, double-click = default width.
- Contrast: pair `u23` in `theme/contrast.ts` (the preview's frame on its tint over a surface and over the view), plus `tests/e2e/specs/panels-dock.spec.ts` with measured colours.

## 37.5 Panels in windows of their own

- **One renderer, one React tree.** `PanelWindow` opens `window.open("about:blank", "halfcube-panel-<id>-<page>", features)` and draws the panel into it with `createPortal`. A same-origin `about:blank` child window runs in the opener's renderer and inherits its origin and CSP (Electron docs `docs/api/window-open.md`, source `lib/browser/guest-window-manager.ts` in 45.5.0). State, stores, language and settings are the same; there are no messages between windows. `<page>` is a random tag of the page: a reloaded page never reaches a still closing window of the old page by its name.
- **Styles and theme:** `mirrorDocument` copies `link[rel=stylesheet]` (with an absolute address), `<style>` and `meta[name=color-scheme]` and the attributes `lang`, `dir`, `class`, `data-theme`, `data-mode` of `<html>`; MutationObservers keep them equal, also on a switch in the settings dialog and for styles the dev server swaps. The window's background colour (`bg` in the features) is `--c-surface` at the time it opens.
- **Main process** (`installPanelWindows` in `main.ts`): the main window's `setWindowOpenHandler` allows only what `parsePanelWindowRequest` accepts (only `about:blank`, a panel's name with the page tag, only the keys `popup,left,top,width,height,display,bg`, each at most once, integers within limits, at most 200 characters), `disposition` `new-window`, no second window of the same panel and no request while the main window navigates. Every other web contents keeps "deny". Options: `parent` = main window (stays above it, closes with it), `skipTaskbar`, not minimizable, maximizable or fullscreen, `show: false` and `showInactive()`, `focusable: false` in the background modes, the same web preferences as the main window (context isolation, sandbox, no Node integration, `webSecurity`). A `window.open` child does not inherit the preload (checked with 45.5.0: `getLastWebPreferences().preload` empty, the bridge `undefined` in the child).
- **Place:** `placePanelWindow` puts the rectangle on the stored monitor (pushed into its work area). If it is missing, centred on the primary monitor; in the background modes of the tests the fallback and the only allowed monitor is the main window's, so no test window lands on the primary monitor. With mixed scale factors `applyRect` sets the rectangle again up to three times.
- **Messages:** "move" and "resize" settle for 250 ms and go to the page as `{kind: "bounds", id, rect}` with `screen.getDisplayMatching(...).id` (`setWindowRect`). "close" (close button, Alt+F4) sends `{kind: "closed"}`; the page docks the panel at its last place with `closePanelWindow`, the never docked palette goes to its home place. No "closed" when quitting (`before-quit`) and when Electron closes children with the main window (`CloseImmediately` emits no "close", `shell/browser/api/electron_api_browser_window.cc`): the panel then stays stored in its window and opens again at the next start.
- **Reloading:** the page closes its windows on `pagehide`; the main process refuses new windows between `did-start-navigation` and `did-navigate` and clears leftover windows afterwards. A `window.open` of the old page in that gap crashed the renderer (Electron 45.5.0, exit code -36861). A refusal puts the panel back only after 1 s and only if the page is still there.
- **Dragging across window bounds:** the pointer is computed in screen coordinates with the main window's content rectangle from `IPC_PANEL_MAIN_BOUNDS` (not with the event's `screenX`). Outside the main window the zone is `window`: a line at the edge dragged across and the card `dock-window-hint` "Own window · W × H px"; no frame is drawn on the desktop. From the child window back over the main window the zones and the preview inside the program window apply. A panel already in a window is only moved outside (`moveTo`).
- **Menus in the child window:** `FloatingMenu` and the panels' popovers (units, mass, transparency, sketch plane, analyses, timeline, views) take window and document from `useHostWindow`; menus opened from a panel pass `windowOf(event.currentTarget)`. Modal dialogs (for example a delete question) open in the main window.
- **Limits:** global shortcuts listen to the main window only. A real second monitor and mixed scale factors are checked only through `placePanelWindow` in unit tests and through the monitor of the test run.## 37.6 Tests

- Unit: `tests/unit/screens/panels/panel-layout.test.ts` (shape, check, versions 1 and 2, operations with windows, store), `dock-zones.test.ts` (symbols, zones, preview), `panel-window-bridge.test.ts` (window name, features, refused requests), `tests/unit/engine/panel-window-place.test.ts` (choice of monitor and fallback), `tests/unit/prefs/setting-keys.test.ts` and `settings-ipc.test.ts` (the key's own limit, refusal in the main process).
- E2E: `tests/e2e/specs/panels-dock.spec.ts` (pulling out, docking at every place, Esc, keyboard, divider, restart, reset, contrast in Präzision and Kontrast, light and dark), `panels-window.spec.ts` (pulling out into an own window with the hint, the menu in the window, dragging back with the preview, theme and language live, closing, restart with place and monitor, missing monitor, reset; every window without focus). Manual figure: `manual-screenshots-panels.spec.ts`.

# 38 App: Ring menu (holding the right mouse button)

Holding the right mouse button in the 3D view opens a ring with six tools, the centre “Repeat last action” and a list below it. The code is in `app/src/screens/main/ring/`. A **short** right-click stays as it was: on a body it opens the transparency menu, and in a sketch it cancels what is not confirmed.

## 38.1 Files

| File | Content |
|---|---|
| `ring-model.ts` | pure, without React and DOM: the constants (`RING_HOLD_MS` 300 ms, `RING_SLOP_PX` 24 px, the ring's sizes), the state machine `stepMachine` (pressed, stroke, ring), the geometry (`sectorOf`, `hitRing`, `strokeField`), the placement `placeRing` (ring and list in the window) and the key order `stepTarget` |
| `ring-content.ts` | what the ring and the list hold and what a choice does: `buildBodyRing` (the toolbar's tools through `toolViews`, the list of the body menu) and `buildSketchRing` (the sketch tools through `session.setTool`, the sketch's list); `repeatEntry` for the centre |
| `RingMenu.tsx` | drawing only: `RingMenu` (ring as SVG, name tag, list) and `RingStroke` (the line with a name tag while the quick stroke is under way) |
| `use-ring-menu.tsx` | the glue: the listeners, the timers, opening and closing, the keyboard, the focus |
| `app/src/ui/glyphs/ring.ts` | the icons `repeat`, `focusCentered`, `circleDashed` |
| `translations/{de,en}/main/ring.json` | the texts (`main.ring.*`) |

The window (`MainWindow.tsx`) uses `useRingMenu({ area, viewport, inSketch, build, t, show })`; `area` is the element `[data-view-area]`. The centre uses `RepeatControl` (`peek`, `run`) from `use-repeat-last.ts`, the same decision `decideRepeat` as the Space bar. The body list uses `BodyTransparency.targetOfView`, `openForView` and `dialogForView` (`use-body-transparency.tsx`).

## 38.2 The rules for the right button

Before, the right button in the view had only the `contextmenu` event. On Windows it comes on the **release**; everything that existed builds on that. The listener in `use-ring-menu.tsx` therefore touches neither the press nor the `contextmenu` of a short click:

| Sequence | Effect |
|---|---|
| Press, release before 300 ms, path under 24 px | click: nothing of ours, `contextmenu` runs as before |
| Press, path of 24 px or more, release before 300 ms | stroke: chooses the field in the stroke's direction (`strokeField`), the ring does not open; the `contextmenu` that follows is swallowed |
| Press, hold 300 ms | the ring opens at the press point (moved inside the window edge if needed) |
| Ring open, release over a field or an entry after a move of 24 px or more | chooses it |
| Ring open, release over the centre, over nothing or without a move | the ring stays open (click and keyboard); `contextmenu` is swallowed |

It listens in the **capture phase** on the element `[data-view-area]`, an ancestor of the cell and the canvas. That way it runs before the sketch's listener (`useSketchInput` in `SketchMode.tsx`, capture phase for `contextmenu`) and before the view's. Moving, releasing and the timer run on `window`, **without pointer capture**: a capture on an ancestor would take the `contextmenu` away from the canvas. A press counts only for a mouse (`pointerType === "mouse"`), with the button of the ring menu alone (`mousePressOf`, action `ring`, the right one by default, see section 15.3; `buttons` contains only it, so that cancelling a drag with the right button during a left-button drag stays), over a `canvas`, with `#root` not inert and no menu open. Esc, a press outside, a second press, `blur`, the window size and the change between body and sketch close the ring; Esc and `blur` while the button is still held also swallow the later `contextmenu` (`swallowRelease`).

**Platforms:** On Linux and macOS `contextmenu` comes on the press. Swallowing is not built for that; the ring menu has been checked on Windows only.

**Settings:** The hold time and the stroke length are constants in `ring-model.ts`, not a setting. If one is needed, it belongs in the settings dialog (`prefs/setting-keys.ts`, `desktop/src/settings/settings-ipc.ts`).

## 38.3 Keyboard and accessibility

The ring is a `role="menu"` with `tabIndex=-1` and gets the focus when it opens; the entries are `role="menuitem"` with `aria-activedescendant`. An entry that cannot be used stays in the tree, carries `aria-disabled` and the reason in its name (`main.ring.unavailableName`); the reason is the same text as the toolbar's hint (`state.unavailable`) or the repeat decision. A listener on `document` (capture phase) handles Esc, Tab, the arrows, Home, End, Enter and the Space bar while the ring is open. Because the focus is inside a `role="menu"`, the sketch keys (`keysBelongToTarget`) and the repeat Space bar (`menuIsOpen`) stay out. On closing, the focus returns to the element that had it before the ring opened, else it stays on the page (the Space bar then works again). The colours are the theme's tokens (`--c-surface`, `--c-line-strong`, `--c-primary`, `--c-primary-soft`, `--c-muted`) and follow the contrast rules of `theme/contrast.ts`.

## 38.4 Tests

- Unit: `tests/unit/screens/ring/ring-model.test.ts` (state machine, geometry, placement, key order) and `ring-content.test.ts` (contents and effect of a choice for both rings, reasons, the centre).
- E2E: `tests/e2e/specs/ring-menu.spec.ts` (holding opens, a short click still opens the body menu and cancels in a sketch, choosing by release, click and keyboard, Esc and focus, the centre, greyed entries, the quick stroke, contrast in Präzision and Kontrast, light and dark). Manual figure: `manual-screenshots-ring.spec.ts`.

# 39 App: Command search (key S and the field in the title bar)

The command search is a plain list that the key S opens at the mouse pointer and a click in the search field of the title bar opens below that field. It finds commands of the toolbar, entries of the File menu with Undo and Redo, and rows of the settings, never objects of the document. The code is in `app/src/screens/main/search/`.

## 39.1 Files

| File | Contents |
|---|---|
| `search-model.ts` | pure, no React and no DOM: `matchName` (word start: every word of the input is the start of a word of its own in the name, ignoring case and accents, with backtracking), `markParts` (the marked part of the name), `searchList` (groups and order), `stepSelection`, `isSearchKey` (the gate of the key S) and the placement `placeAtPointer` and `placeAtField` |
| `search-catalog.ts` | `buildCatalog`: turns the toolbar's registers (`toolViews("body")` and `toolViews("sketch")`), the draw tools (`drawTools`), `FILE_MENU` and `SETTINGS_INDEX` into the list of `SearchEntry` (name, place "Tab › Group", icon, key, reason, `run`) |
| `settings-index.ts` | the rows of the settings dialog: page, `testId` of the row, name; the graphics options come from `graphicsOptionRows` |
| `search-store.ts` | the state (open at the pointer or at the field, text, selection) as an external store |
| `CommandSearch.tsx`, `CommandSearchField.tsx` | the drawing: the list (portal at `body`) and the field of the title bar |
| `recents-schema.ts`, `recents.ts`, `recents-runtime.ts` | the recently used commands: key, check, store |
| `app/src/ui/glyphs/search.ts`, `translations/{de,en}/main/search.json` | icons and texts (`main.search.*`) |

The window (`MainWindow.tsx`) builds the catalogue fresh every time the list opens (`buildSearch`) so the reasons belong to the state of now, and gives the ring of both contexts the entry "Search all commands" (`actions.search`), which opens the list at the place of the ring.

## 39.2 One source for place, icon and key

There is no second list kept by hand. The place "Tab › Group", the icon, the name and the reason come from the same `ToolView` as the toolbar button; the key from the key map (`keyLabelOf`, chapter 41), for the tools of the Body tab through the field `key` of `ToolView`. A tool of the body toolbar is grey in an open sketch with the reason "Finish the sketch first" (`main.toolbar.finishFirst`), except the parameters dialog, which the Sketch tab has too. A sketch tool outside a sketch is grey with "Needs an open sketch." The test `search-catalog.test.ts` makes sure that every tool of the toolbar and every draw tool is found by the start of its name in both languages; a new tool therefore needs nothing in the search.

Choosing runs like a click on the button: `state.run(anchor)` of the view (already wrapped with `onToolStarted` for the repeat), `session.setTool(id)` for sketch tools, `files.run(FILE_COMMAND[key])` for the menu. Parameterised commands of the `CommandRegistry` without a button or menu entry are not in the search; they have no place and no text for people.

Settings open the settings dialog on the page of the row (`openSettingsFor` in `MainWindow.tsx`); a graphics option in the folded group unfolds it through `individualOptionsMemory`. `SettingsDialog` gets `focusRow` and marks the row for 2.4 s with the attribute `data-found` (`useFoundRow`); `SettingsRow.tsx` draws a tint and a 3 px line on the left, inside. The test `settings-index.test.ts` reads the `testId`s of the dialog files and checks that the index holds exactly these rows.

## 39.3 One query, no learning model

The search makes one query, and nothing is merged into a second automatic query. It is built like this:

- The list is the result of **one** query (`searchList`): hits of the text in the name in the interface language. Whether an entry can be used now **only filters and greys**; it changes neither place nor selection (the test `search-model.test.ts` compares the order with and without grey). A rule "what fits the state stands on top" is not built.
- "Recently used" are only the ids of the entries chosen last (at most ten), kept locally in the settings file under `search.recents`, as one text of ids separated by commas. No counting, no model, no weighting except "last first". With an empty field this is the whole list, with a text they stand first in their group.
- The key is in `prefs/setting-keys.ts` (`OTHER_KEYS`) with its own rule in `VALUE_RULES` (`isRecentsText`, at most `MAX_RECENTS_LENGTH` characters). Because `desktop/src/settings/settings-ipc.ts` reads the same rules from `setting-keys.ts`, the main process needs no change of its own. A damaged value is ignored when read (`parseRecents`), never repaired.

## 39.4 Key, focus, keyboard

`isSearchKey` applies to the key the key map gives the search (default S, by the character, chapter 41), without further modifiers, not while held, not while composing, not when the event is already handled, not when `#root` is `inert` (a dialog is open), not in fields and menus (`keysBelongToTarget`, `menuIsOpen` from `ui/typing-target.ts`, the same gates as the Space bar and the digit keys). The list remembers the element that had the focus; Esc, Tab or a choice give the focus back. The arrows move the selection round, Enter runs. An entry that cannot be used stays in the tree with `aria-disabled` and the reason in its name (`main.search.unavailableName`); Enter and a click on it do nothing, and the reason stands in full in its row. The list is a `listbox` with `aria-activedescendant` on the input; a hidden `role="status"` announces the number of hits.

## 39.5 Tests

- Unit: `tests/unit/screens/search/search-model.test.ts` (hits, marking, order, groups, only greying instead of reordering, the key S, placement), `search-catalog.test.ts` (every tool of the toolbar findable in both languages, places, keys, reasons, effect), `settings-index.test.ts`, `recents.test.ts` (check, limits, settings file) and `tests/unit/screens/ring/ring-content.test.ts` (the entry in the ring).
- E2E: `tests/e2e/specs/command-search.spec.ts` (S at the pointer and kept in the window, not in fields and dialogs, the title bar field, filtering and marking, grey entries without effect, Enter opens the Extrude dialog, a settings row, recently used after a reload, the entry in the ring, contrast in Präzision and Kontrast, light and dark; all seven themes with `HALFCUBE_CONTRAST_ALL=1`). Manual figure: `manual-screenshots-search.spec.ts`.

# 40 App: Line styles (settings “Display → Lines”)

The page “Lines” of the settings dialog lets the user change colour, weight, dash style and opacity of 26 line types per colour theme and per light and dark. Everything that draws one of these lines reads from **one source**: the colour theme's value, overridden by the user's setting.

## 40.1 Files

| File | Content |
|---|---|
| `app/src/prefs/line-styles-schema.ts` | import-free (the preload and the main process bundle it): the 26 line types `LINE_STYLE_IDS`, their capabilities `LINE_CAPABILITIES` (group, weight yes/no, allowed dash styles, opacity key), the keys `lines.<theme>.<mode>` (`LINE_STYLES_KEYS`, 14), the strict check `parseLineOverrides` and `formatLineOverrides` |
| `app/src/theme/line-styles.ts` | the source, pure: `lineDefaults` (the theme's value), `lineValues` (with the override), `normaliseOverride` (fields equal to the theme are dropped), `themeLook` (the theme's colours, weights, dash patterns and opacities with all overrides), `lineCssVars` (the CSS variables of the changed line types), `lineContrast` (the worse value against `viewport` and `viewport2`) |
| `app/src/prefs/line-styles-store.ts` | the store: reads all 14 keys at the start, a change applies at once (listeners), it is written after 250 ms of rest or with `flush` |
| `app/src/theme/line-styles-runtime.ts` | the store on the program's preferences, the hooks `useLineOverrides`, `useViewTokens`, `useViewAreaLineVars`; writes the CSS variables of the changed line types onto `<html>` (on import, so before the first frame) |
| `app/src/screens/main/LinesSettings.tsx`, `LinesPreview.tsx`, `lines-settings-model.ts` | the page, its sample scenes (SVG) and its pure rules (groups, contrast warning, swatches, reasons for a fixed dash style, input) |
| `translations/{de,en}/main/lines.json` | texts `main.lines.*` |

## 40.2 One source

- **Renderer:** `styleFromTheme(theme, mode, overrides?)` (`app/src/viewport/style.ts`) takes colours, weights, dash patterns and opacities from `themeLook`. Derived from them, the sketch's bands (from the sketch line colours), the profile fill (`profileFill`), the dimension text and, of the analyses, the edge of a closed cut (body edge) and the frame of the section plane (plane, hover) follow too. `ViewportView` reads the overrides with `useLineOverrides` and calls `group.setStyle` on every change; new views get them in `options()`.
- **HTML on top of the view:** dimension texts, constraint symbols, the measure layer and the palette's state samples read `var(--c-…)`. Changed line types are therefore variables on `<html>`. Exception **Error**: `--c-error` is also the colour of error texts in panels and dialogs, so a changed error line applies only at the element `data-view-area` (`useViewAreaLineVars` in `MainWindow.tsx`).
- **Components with colours of their own:** the axis navigator, the labels of the coordinate system and the crossing marks take `useViewTokens()` instead of `getTheme(theme).tokens[mode]`.
- A colour of its own for “fully constrained” applies to both choices of the sketch setting (green and blue): `themeLook` and `lineCssVars` then also set `sketchFullBlue`.
- **Not through this source:** the colours of the analyses themselves (zebra, curvature, draft, their own researched values, `analysis-style.ts`) and the stroke width of the measure layer (its own look per setting “Measure: look”, its colour from `--c-dim-line`).

## 40.3 Storage and check

- One key per theme and mode, `lines.<theme>.<mode>`, the value a JSON object with only the changed line types, per line type only the changed fields: `c` (`#rrggbb`, lower case), `w` (0.5 to 6 on a 0.1 grid), `d` (`solid`, `dashed`, `dotted`, `dashdot`, only those allowed for the line type), `o` (opacity in whole percent, only for line types with a fill). With no change the key is removed.
- `setting-keys.ts` lists the keys in `OTHER_KEYS` with a rule of their own in `VALUE_RULES` (`isLineStylesText`, at most `MAX_LINE_STYLES_LENGTH` = 2048 characters). `desktop/src/settings/settings-ipc.ts` checks the same rule through `isSettingValue`; an unknown line type, a field the line type does not take or a value outside the limits refuses the whole text. On reading, an invalid value is ignored, never repaired.
- `LINE_THEME_KEYS` is a copy of `themeKeys` (the schema must not import anything); `line-styles-schema.test.ts` compares the two.

## 40.4 Dash style

Only line types whose dash style means nothing else have a choice: hidden edges, isocurves, construction line, centre line, projected geometry. Sketch lines are always solid, so are dimension lines and body edges. The grid has no dash style (the shader in `three-grid.ts` knows only colour and width). Axes, planes, construction geometry, highlights and error keep the theme's dash style: “Colour-safe” uses it to tell axes and highlights apart without colour. When the user picks the style the theme already has, the theme's pattern stays (`dashPatternOf`), otherwise `DASH_PATTERNS` applies.

## 40.5 The dialog

- The settings dialog has one fixed size for all pages (`Dialog size="page"`: up to 1000 × 800 px, smaller only in a smaller window); the content of a normal page scrolls in a `ScrollArea` of its own, the page “Lines” has two (list and details).
- Tabs and pages are listed in `SETTINGS_AREAS` (`SettingsDialog.tsx`): an area with more than one page shows sub-tabs. A new tab is one entry there, its text and its value in `settingsTabs` (`url-state.ts`). The page “Lines” is `settings=lines`, the chosen line type `line=<id>`.
- The command search finds the page and every line type (`settings-index.ts`); every line type has extra search words (`main.lines.alias.*`, field `alias` of `SearchEntry`), so “Kante” also finds “Körperkanten”. A hit by these words marks nothing and stands after the hits by name.

## 40.6 Tests

- Unit: `tests/unit/prefs/line-styles-schema.test.ts`, `line-styles-store.test.ts`, `setting-keys.test.ts`, `tests/unit/theme/line-styles.test.ts` (the source, defaults at 3 : 1 or more, `styleFromTheme` with overrides), `tests/unit/screens/lines-settings-model.test.ts`, `url-state.test.ts`, `search/search-model.test.ts`, `search/settings-index.test.ts`.
- E2E: `tests/e2e/specs/settings-lines.spec.ts` (colour and weight change the line in the view, contrast warning, reset per line type and all with a confirmation, light and dark separate, sketch lines fixed solid, fixed dialog size, restart). Manual figure: `manual-screenshots-settings.spec.ts` (`einstellungen-linien`).

# 41 App: Keyboard shortcuts (settings “Keyboard”)

The page “Keyboard” of the settings dialog decides which key starts which command. Every key handler that starts a command with a single key reads from **one source**, the key map in `app/src/keys/`. Without a change the program behaves as before (preset “HalfCube”).

## 41.1 Files

| File | Content |
|---|---|
| `app/src/keys/chord.ts` | import-free: what a key press is (`readChord`, `chordOf`), the text form (`parseChord`, `formatChord`, “Ctrl+Shift+S”) |
| `app/src/keys/keymap-schema.ts` | no imports except `chord.ts` (main process and preload bundle it): the keys `keys.preset` and `keys.overrides`, the preset ids, the fixed keys (`reservedOf`, `FIXED_CHORD`), the strict check `parseKeyOverrides` |
| `app/src/keys/presets.ts` | the two presets as fixed tables from command id to key; “HalfCube” also holds the sketch letters A, P, B, T, O, M, F, J |
| `app/src/keys/keymap.ts` | the pure model: `keyOf`, `bindingsOf`, `commandAt`, `checkKey`, `setKey`, `resolveConflict` (take away, swap), `resetKey`, `switchPreset`, `droppedPresetKeys`; keys held for the mouse (`mouse`, section 15.3) start no command |
| `app/src/keys/keymap-store.ts`, `keymap-runtime.ts` | the store on the program settings; `keymap` (`commandOf`, `chordOf`) for the key handlers, `keyLabelOf`, `useKeymap` |
| `app/src/keys/key-commands.ts` | the list of commands (`keyCommands()`, built lazily from `toolbarTools()` and `drawTools`) and of the fixed keys (`FIXED_KEYS`) |
| `app/src/keys/key-recording.ts` | the recording: one listener on `window` in the capture phase, before all others (`installKeyRecording` in `main.tsx` before the first render) |
| `app/src/keys/chord-label.ts`, `app/src/ui/KeyCap.tsx` | words of the keys per language (“Strg”, “Umschalt”), key caps, `tipWithKey` (“… · Key E”) |
| `app/src/screens/main/body-tool-keys.ts` | the key handler of every tool of the Body tab except Extrude |
| `app/src/screens/main/KeysSettings.tsx`, `keys-settings-model.ts` | the page and its pure rules (search by word start and key, filters, groups) |
| `translations/{de,en}/main/keys.json` | texts `main.keys.*` |

## 41.2 What a key is

- **Letters by the character** (`event.key`, upper case): the key is named as it is labelled. On the German QWERTZ keyboard “Ctrl+Z” is therefore the key with the Z (code `KeyY`), and the key cap on the page is right. Ä, Ö and Ü are keys. If the layout types no Latin letter (Cyrillic), the place counts (`KeyE` → “E”).
- **Digits by the place** (`Digit3`, `Numpad3`): Shift types a sign there on the German keyboard; the saved views (`view-keys.ts`) stay on `event.code` unchanged.
- **Punctuation by the character**, also when typed with AltGr: Chromium reports AltGr as Ctrl and Alt together; punctuation typed that way (“[” on the German keyboard) counts without modifiers.
- **Modifiers** in the fixed order Ctrl, Shift, Alt; Meta counts as Ctrl. A key with Shift is a key of its own: in a sketch Shift+L no longer starts the line (Shift was ignored before).
- The Space bar (`repeat-last-model.ts`), the digits, holding AltGr (`see-through-key.ts`) and the Ctrl shortcuts stay fixed keys with their own code; files, undo and copy/paste now compare `chordOf` with `FIXED_CHORD`, though. Ctrl+Shift+Y therefore no longer redoes (only Ctrl+Y and Ctrl+Shift+Z).

## 41.3 Commands and scopes

- Command ids: `body:<tool id>`, `sketch:<tool id>`, `select:<action>`, `search:open`. Every built tool of the Body tab (no planned ones) and every sketch tool of the register can get a key; a new tool needs nothing for it.
- Scopes: `body` (3D view without an open sketch), `sketch` (open sketch), `global` (both). Extrude and the command search are `global` (E finishes the sketch from inside it and extrudes), the selection keys `body`.
- A conflict exists only between our own commands with overlapping scopes (`scopesOverlap`); 3D and sketch may share a key. There is no check against other programs or the system and no automatic assignment by menus or rules.
- Own changes lie on top of the preset (`overrides`: id → key, `""` = no key). A change equal to the preset is dropped. If an own change takes a key the preset gives to another command, it stays free there (`keyOf`); the page names that after a preset switch (`droppedPresetKeys`).

## 41.4 Who reads the key map

| Key handler | File | Scope |
|---|---|---|
| Extrude | `steps/extrude/extrude-key.ts` (`isExtrudeKey`) | `body` (the sketch passes E on itself) |
| other tools of the Body tab | `screens/main/body-tool-keys.ts` (`useBodyToolKeys` in `MainWindow.tsx`) | `body`; runs `state.run` like a click, anchored at the pointer, otherwise a warning in the status line |
| sketch tools | `screens/sketch/session.ts` (`toolKey`), `tools.ts` (`sketchToolOfKey`) | `sketch` |
| selection (W, Shift+F, Shift+X, [ and ]) | `screens/main/select-bar-model.ts` (`selectKeyAction`) | `body` |
| command search | `screens/main/search/search-model.ts` (`isSearchKey`) | `body` (not from inside a sketch, as before) |

The keys in the hints of the toolbar (`toolbar-registry.ts`, `SketchToolbar.tsx`, `NavBar.tsx`), in the ring menu (`ring-content.ts`) and in the command search (`search-catalog.ts`, `CommandSearchField.tsx`) come from `keyLabelOf`; `useKeymap()` redraws them after a change. The sketch tool modules and `ToolbarSlot` no longer have a field `key`.

## 41.5 Recording

`recordKeys(onKey)` hands every key press to the page until the returned function runs. The capture-phase listener on `window` calls `preventDefault` and `stopImmediatePropagation`: no command starts, Esc does not close the dialog, the Space bar presses no button, and the matching `keyup` is swallowed even after the recording ended. A fixed key is refused with its reason and the recording goes on; a modifier alone is ignored; Esc cancels; a click elsewhere ends it.

## 41.6 Storage and checks

- `keys.preset` (`standard` or `fusion`) and `keys.overrides` (JSON object, sorted, at most 300 entries; without a change the key is removed) are in `setting-keys.ts` (`OTHER_KEYS`, `VALUE_RULES` with `isKeyPresetText` and `isKeyOverridesText`, at most `MAX_KEY_OVERRIDES_LENGTH` characters). `settings-ipc.ts` checks the same rule through `isSettingValue`; a fixed key, an unknown kind of id or a broken text rejects the whole value. When reading, an invalid value is ignored, never repaired.
- The key map stays in the local settings file. There is no account, no server and no translation of key tables from the network.

## 41.7 The preset “Fusion-like”

It adds H (Hole), Q (Press/Pull), F (Fillet), M (Move/Copy), I (Measure), to the preset “HalfCube”, only for commands HalfCube has, under our own names. Which keys Fusion really uses by default is **not checked against a source**; the owner confirms the list from normal use, never by copying help pages. The trademark notice stands under the choice (`main.keys.brandNotice`). A new key of a preset is one line in `presets.ts`; the test `keymap.test.ts` checks that every preset names only real commands, uses no fixed key and has no conflict.

## 41.8 Tests

- Unit: `tests/unit/keys/chord.test.ts` (QWERTZ, AltGr, Cyrillic, digits by place, modifier alone), `keymap.test.ts` (presets, conflicts per scope, take away and swap, reset with a question, preset switch keeps own changes, fixed keys), `keymap-store.test.ts`, `key-recording.test.ts`, `tests/unit/screens/keys-settings-model.test.ts` (search, filters, keys of the Body tools), `prefs/setting-keys.test.ts`, `search/settings-index.test.ts`.
- E2E: `tests/e2e/specs/settings-keys.spec.ts` (recording, Space refused, Esc, take away, swap, reset per row and all with a confirmation, preset switch, a new key starts its command and shows in the hint, restart). Manual figure: `manual-screenshots-settings.spec.ts` (`einstellungen-tastatur`).

# 42 App: Performance of the 3D view

“Smooth view”: how the view is measured, what costs time while orbiting and when the bodies are handed over, and the rules that follow from it.

## 42.1 Measurement (opt-in)

`tests/e2e/specs/viewport-perf.spec.ts` orbits the reference scenes of the demo page on a fixed path (one full turn, the elevation swinging twice), with WebGPU and with the forced WebGL2 fallback. Without `HALFCUBE_PERF=1` the test is skipped; it always runs in one worker, because no other test program may share the graphics card.

```powershell
$env:HALFCUBE_PERF = "1"
node tests/e2e/run.mjs viewport-perf --workers=1
```

| Variable | Effect |
|---|---|
| `HALFCUBE_PERF_FRAMES` | frames of the path, default 360 |
| `HALFCUBE_PERF_RUN` | name of the output folder under `_build/perf/` (default: date and time) |
| `HALFCUBE_PERF_GRAPHICS` | graphics level (`standard`, `high`, `maximum`), default `high` as in the program |
| `HALFCUBE_PERF_PROFILE=1` | also a CPU profile (DevTools protocol) of each orbit, hand-over and style switch as `.cpuprofile`, and the 25 functions with the most self time in the JSON |
| `HALFCUBE_E2E_NO_MINIFY=1` | builds the web UI for the tests without minification (`tests/e2e/support/prepare.ts`), so the profiles have readable names |

**Preview computations and orbiting (`preview-smooth.spec.ts`).** A preview belongs to its document: `ModelSync` drops it as soon as another one is loaded. Every preview of a step dialog goes through `ModelSync.setPreview` into the same lane as the rebuild (`LatestOnly`, `app/src/model/latest-only.ts`): at most one request runs and one waits, a newer one replaces the waiting one, a stale answer is dropped, and the running request is cancelled in the engine after `cancelAfterMs` (250 ms) once a newer one waits; there is deliberately no cancel per keystroke. So `supersedeKey` of the engine client (`app/src/engine/client.ts`) has no caller in the app and would change nothing in this lane: two `model.sync` requests are never alive at once, and a shared key could make requests of different models on one client cancel each other. It is measured with `HALFCUBE_PERF=1 node tests/e2e/run.mjs preview-smooth --workers=1` (a plate with a grid of cylinder cuts, size through `HALFCUBE_PERF_HOLES`, default 12 by 12): a camera turn alone against the same turn while a new preview (height of the first step) is requested every 30 ms. The result (frame gaps, previews sent against dropped, answer time of the last value) is in `_build/perf/<run>/preview-smooth.json`; the frame-time limits only apply on a real GPU.

The reference scenes live in `app/src/dev/viewport-sample.ts` (`referenceScene`): 96 bodies in 12 coloured components (boxes, cylinders, tori, plates, rings), two translucent bodies, a second face colour with metalness, the demo's sketches with every line kind; 174,000 triangles in all. `reference-heavy` adds two tori of 500,000 triangles each. The demo page opens them with `?demo=viewport&bodies=reference` or `reference-heavy`; `&gputime=1` switches the GPU timestamps on, `&display=<style>` the display style, `&graphics=<level>` the graphics level. `window.__viewportDemo.perf` (`makePerfHandle` in `viewport-demo.tsx`) holds the measuring hooks.

Measured per scene, backend and display style (`shadedEdges`, `shadedHidden`):

- **Work per frame:** `Viewport.perfFrames(path)` (`three-viewport.ts`) draws every frame of the path on its own, waits for the GPU (`device.queue.onSubmittedWorkDone()`, under WebGL2 a one-pixel read) and returns the CPU time, the time until the GPU reported back and the GPU time of the render passes. “Work” is CPU plus GPU of the frame, without overlap; the columns “> 16.7 / 8.3 / 6.9 ms” count the frames over the budget of 60, 120 and 144 Hz. While `perfFrames` runs, the view draws no frames of its own.
- **GPU time:** `ViewportOptions.gpuTiming` (tests only) creates the renderer with `trackTimestamp`; after every frame `perfFrames` reads `renderer.resolveTimestampsAsync("render")` and sums the frame's values. WebGL2 needs `EXT_disjoint_timer_query_webgl2` for it; `BackendInfo.gpuTiming` says whether timestamps are there.
- **Screen:** the same path, one step per `requestAnimationFrame`; intervals and missed refreshes (over 1.5 times the median). The monitor's refresh caps this measurement (60 Hz on the development PC); 120 and 144 Hz come only from the work per frame.
- **One-off costs:** hand-over of the bodies as new arrays (main-thread time, first frame, until idle), a colour change of every component, the first frame after a style switch, 200 clicks (`pick`), window selection in both directions, the silhouette search of all bodies as a pure function.

Output: `_build/perf/<run>/<scene>-<backend>.json` per test and `summary.md` (tables in German) plus `summary.json` per run. Every file names the device: “NVIDIA” is the real graphics card, “SwiftShader”, “Basic Render Driver” or “llvmpipe” is software rendering and shows the processor side only. The checks in the test are sanity limits (every frame measured, median under 100 ms, no console errors); in addition the owner's binding budget applies (“60 Hz, 120 as the target”). The monitor sets the rate that is shown; the budget is the test limit for the compute time per frame. On scene `reference`, in the styles “With edges” and “Hidden edges”, with both backends and only on a detected real graphics card (otherwise the values are only recorded) the test requires: work per frame p95 under 16.7 ms, no frame over 33 ms, first frame after a colour change under 100 ms. Only reported, never failing: the first frame after a style switch and after a hand-over of new body arrays (against 100 ms) and 120 Hz (p95 under 8.3 ms), marked in `summary.md` as “Ziel erreicht / nicht erreicht” (target reached / not reached).

## 42.2 Anti-aliasing of the lines

The lines (edges, silhouettes, hidden edges: `Line2NodeMaterial` in `three-lines.ts`) smooth their round ends with alpha to coverage. That works only while they are drawn into a multisampled target: under WebGPU three.js sets `alphaToCoverageEnabled` only with `sampleCount > 1` (`WebGPUPipelineUtils.js`), under WebGL2 `SAMPLE_ALPHA_TO_COVERAGE` only with `renderer.currentSamples > 0` (`WebGLState.js`). Both hold: without the rest image the renderer draws into its MSAA 4x intermediate target (colour-space conversion, `Renderer._getFrameBufferTarget`), with the rest image into the MSAA 4x target of `RestPipeline`. A translucent line (the axes beyond the origin planes) is blended on purpose instead. The check is `tests/e2e/specs/viewport-msaa.spec.ts` (both backends, with and without the rest image; demo hook `perf.coverage`, which watches the draw calls or the pipelines created without changing anything).

## 42.3 Rules for smooth orbiting

- **One node graph for all materials.** three.js tells node programs apart by the ids of their nodes (`Node.customCacheKey`). A graph built anew per material (such as `vec4(...)` per body) gives every body its own program, generated on the main thread at its first frame (about 4 ms per object). So the vertex node of the depth slot (`three-depth-bias.ts`, `depthSlotVertex`) and the nodes of the silhouettes and of the per-segment opacity (`three-lines.ts`, `lineNodes`) are built once and shared by all materials; `materialReference` reads the per-body values from the material being drawn. A new node on a material must be shared the same way.
- **The same renderer context in every frame.** The orbiting frames and the rest frames share their render objects (the screen target and the MSAA target have the same attachments, `RenderContexts`), and a render object is rebuilt whenever `renderer.contextNode` differs from the one it was built with (`RenderObject.getDynamicCacheKey`). With ambient occlusion on, `RestPipeline.renderScene` therefore draws every pass of the scene with the occlusion context, at strength 0 and without computing GTAO while orbiting (`RestGTAONode.updateBefore` then returns `false`, so a later pass in the same frame still computes the occlusion). Before, the first frame of every orbit and of every rest image rebuilt all programs.
- **No allocations per point.** The dash phases of the silhouettes (`SilhouetteDashPhases`) project thousands of points in every moving frame; `screenProjector` (`camera.ts`) computes the same as `worldToScreen` without allocating, and `updateDashScales` works out the camera key, the viewer and the projector once per frame for all bodies.

## 42.4 Silhouette candidates in a worker

`silhouetteCandidates` (`silhouette.ts`) finds the edges a silhouette can lie on. Since 2026-12-12 with number hash tables instead of text keys (the same candidates in the same order, checked against the earlier search in `tests/unit/viewport/silhouette-fast.test.ts`), about three times faster.

`silhouette-jobs.ts` (`silhouetteJobs`, one instance per window) decides where the search runs:

- Bodies below `SILHOUETTE_WORKER_FROM` (5,000 triangles) at once on the main thread (the search costs about a millisecond there at most, the round trip through the worker more).
- Larger ones in the module worker `silhouette.worker.ts`; the meshes are copied, the results come back without a copy. The body is drawn at once without its outline; `ThreeViewport.attachSilhouette` adds the lines as soon as the result is there, with the body's style, display style and translucency. Until then `whenIdle` does not report idle (`pendingSilhouettes`).
- Every result is kept per mesh (its arrays): a body that comes again with the same arrays (a new colour, a rebuild that kept the mesh) costs nothing.
- Without a worker (Node, a worker that fails to start) the search runs on the main thread, one body per task, so the view draws in between.

For this the security policy (`config/security.ts`) allows `worker-src 'self'`: workers only from the bundle's own scripts, never from `blob:` or `data:` URLs. `vite.config.ts` builds workers as ES modules (`worker.format: "es"`).

## 42.5 Clicks and window selection on large models

Clicks and hover on large bodies (from 20,000 triangles) go through an own bounding-volume tree (`mesh-tree.ts`, `meshTrees`, built in time slices), see `pick-solid.ts`; no library is needed for it. The window selection (`region-targets.ts`) rasterises every visible triangle into a software depth buffer; it runs once per selection.

## 42.6 Forcing WebGL2 in the real program

The environment variable `HALFCUBE_RENDERER=webgl2` (read in `desktop/src/main.ts`, evaluated in `desktop/src/renderer-choice.ts`) appends `?renderer=webgl2` to the main window's address; `MainWindow.tsx` passes the value on to the view. Empty or `auto` = WebGPU when available; any other value is logged and ignored. It is deliberately not a setting: the switch is for testing on other hardware (AMD and Intel) and for diagnosis.

```powershell
$env:HALFCUBE_RENDERER = "webgl2"
.\scripts\dev.ps1
```

Which backend runs is shown in dev-channel builds in the console object `window.__halfcube.viewport.backend` (`backend`, `requested`).

## 42.7 Many bodies in few draw calls

Every draw call costs processor time, however small the body is, and a body needs up to three: faces, edges, outline. From `BATCH_FROM_BODIES` (64) bodies on, the view therefore merges them into chunks. `viewport/batch.ts` has the pure part (which bodies share a chunk, the merged buffers), `viewport/three-batch.ts` the part on the graphics card, and `ThreeViewport.syncBatches` decides who may join.

- **Only drawing knows the chunks.** Picking, highlighting, the section and the analyses keep working with the bodies. A body in a chunk keeps its own mesh; it hangs in `restingGroup` meanwhile and is not drawn.
- **The same shader, values from a table.** Colour, roughness, metalness, reflection strength and depth layer are in a small texture with one row per material (`MaterialTable`); every vertex carries the number of its row. A new colour changes only the row.
- **Bodies with pictures** (67.11) are in chunks of their own, one per set of pictures and lie of the pattern. Only these chunks also carry the place of every vertex in the body (`hcBodyPoint`); the turn of the body is in the table. The shaders and buffers of the other chunks stay as they are. Bodies of which only some faces have a picture are drawn alone, and with see-through all with a picture.
- **What stays single:** glass and other translucent bodies, previews, bodies whose faces reflect different environments, visible edges with a dash pattern and pale lines, bodies covered by an analysis. Bodies in a section have chunks of their own under the section plane.
- **Leaving at once, joining later.** When a body no longer fits, its chunk is made again without it in the same frame. Single new bodies are drawn alone first and join in slices after a short rest (`buildBatches`), never while the view turns. `whenIdle` waits for it. When many come at once (from `BATCH_FROM_BODIES` on: a file is opened, a view is added), they are merged before they are first drawn; their outlines, which get ready by and by, wait for the same rest.
- **Precision:** a chunk holds only bodies from one cell of `BATCH_CELL_MM` and has its own anchor point, like a single body far from the origin.
- **Graphics memory:** a body in a chunk has nothing of its own on the graphics card. What it got while it was drawn alone is freed by `freeResting` after `FREE_DELAY_MS`; it is uploaded again when the body is next drawn alone. Measured with 1,115 bodies: many small buffers take far more graphics memory than their data (about 64 KB per buffer), and the browser does not return memory to the system at once. So it matters that they are never made.
- **The see-through look (AltGr) and hidden edges come from the chunks.** In the see-through look the faces of the bodies have to be drawn one body after the other, from the back to the front; `placePart` therefore draws them one by one, but from the buffers of the chunk (`facesOf`: start and length). The two depth passes and the hidden lines are drawn by the chunk at once. So that the dashes are as long as with a line layer per body, every segment carries the point its scale is taken at (`LayerGeometry.dashFrom`).
- **Several views** have a renderer each and therefore chunks of their own.
- **Moving bodies** (`setLivePlacements`) leave their chunk in the window. In the view for single pictures (videos, see 52.16) the chunks follow them (`BatchHost.follow`): `moveIn` writes only the vertices of the moved bodies into the same buffers again. A picture there consists of 32 samples with two passes each; writing once is far less work than 64 times a call per body. With hidden edges and in the see-through look moving bodies stay single there too.

## 42.8 Tests

- Unit: `tests/unit/viewport/silhouette-fast.test.ts` (new against earlier search, exactly equal), `silhouette-jobs.test.ts` (small at once, large in the worker, kept per mesh, shared request, without a worker and after a worker error on the main thread), `screen-projector.test.ts` (exactly like `worldToScreen`), `batch.test.ts`, `three-batch.test.ts` (which bodies share a chunk, the merged buffers), `tests/unit/engine/renderer-choice.test.ts`.
- E2E: `viewport-perf.spec.ts` (opt-in, above), `viewport-msaa.spec.ts`, `renderer-switch.spec.ts` (real program with `HALFCUBE_RENDERER=webgl2` and without), `viewport-batch.spec.ts` (same picture and same hits with and without chunks, freeing the graphics memory), `components-pale-themes.spec.ts` (pale components in all themes).

# 43 Engine: Sandbox (Windows)

The engine reads files from elsewhere: project files, STL and OBJ meshes, later STEP. A bug in a reader (own code or OCCT) could be exploited with a crafted file. So that such a bug cannot reach the user's files, programs and network, the Windows program starts the engine in a sandbox. The engine needs nothing for that but its pipes: it opens no path itself; the main process reads and writes every file and passes the bytes in frames (chapter 3).

## 43.1 Structure

Next to `halfcube-engine.exe` lies `halfcube-engine-sandbox.exe` (the launcher, `engine/src/platform/sandbox_main.cpp`, rules in `engine/src/sandbox/`). The main process starts the launcher instead of the engine (`desktop/src/engine-path.ts`: `resolveEngineSandbox`, `desktop/src/native-transport.ts`: option `launcher`). The launcher

1. makes sure the AppContainer profile exists (`HalfCube.Engine` in the installed program, `HalfCube.Engine.Dev` in development and tests, 43.4) and the engine folder can be read,
2. finds the level with a **probe start** (`hc::sandbox::probe`, 43.2): the engine runs once with stdin, stdout and stderr on `NUL`, so it sees none of the main process's data, and ends with 0 at once at the end of its input,
3. creates a job object for the real start (limits below) and starts the engine **at exactly the probed level** with `STARTUPINFOEX`: only the three standard handles are inherited (`PROC_THREAD_ATTRIBUTE_HANDLE_LIST`), the engine is in the job from its creation (`PROC_THREAD_ATTRIBUTE_JOB_LIST`), without a console (`DETACHED_PROCESS`),
4. writes one line to stderr: `halfcube-engine-sandbox: level <level> pid <engine pid> memory-mb <limit> probe-ms <ms>`; `NativeTransport` reads it (`onSandbox`, `enginePid`), `EngineHost` logs it (a level below AppContainer as a warning) and sends it to the page (`{ kind: "sandbox" }`, 43.5),
5. waits for the engine and ends with its exit code. Crash codes (for example `0xC0000005`) reach the main process unchanged; watchdog and restart (chapter 2.5) work as without the launcher.

The pipes go straight from the main process to the engine; the launcher reads and writes nothing on them. When the main process ends the launcher (watchdog, `kill()`, program end), Windows closes the job and ends the engine with it (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`).

**The launcher's DLL search:** the launcher compiles the sandbox sources itself with the static C/C++ runtime (`MSVC_RUNTIME_LIBRARY MultiThreaded`, `engine/CMakeLists.txt`) and is linked with `/DEPENDENTLOADFLAG:0x800` (`LOAD_LIBRARY_SEARCH_SYSTEM32`): Windows resolves its imports from `System32` only, never from its own folder. Checked with `dumpbin`: `/dependents` lists only `ADVAPI32.dll`, `USERENV.dll`, `ole32.dll`, `KERNEL32.dll`, `/loadconfig` shows "0800 Dependent Load Flag". With the shared runtime this would not work: the installed program ships the VC++ runtime next to the engine, not in `System32` (`scripts/build-installer.ps1`). The engine itself loads OCCT and that runtime from its folder; it and the picture program are linked with `/DEPENDENTLOADFLAG:0xA00` and search only there and in `System32`, never in the current folder or in `PATH`. The launcher and the picture program are built with Control Flow Guard (`/guard:cf`). The engine is not: that guard ends a process at once, past the handlers that turn a fault of the kernel into an answer (exit code 12) and write the crash note. `tests/unit/engine/exe-hardening.test.ts` reads both from the finished files.

```mermaid
flowchart LR
  M["Main process<br/>(Electron)"] -->|"starts"| L["halfcube-engine-sandbox.exe<br/>user, medium integrity"]
  L -->|"CreateProcess into job<br/>and AppContainer"| E["halfcube-engine.exe<br/>LPAC, low integrity"]
  M <-->|"stdin/stdout frames<br/>(inherited pipes)"| E
  L -.->|"engine's exit code"| M
```

*Figure 43.1: Launcher and engine.*

## 43.2 Levels

The probe start alone decides the level. It begins with the strongest level and only goes one level down when Windows cannot create the engine there (`CreateProcess` fails, and not only for a moment, 43.4) or the probe dies while loading (`0xC0000022`, `0xC0000135`, `0xC0000142`); every level it drops is on stderr with its reason. Any other end of the probe (0 or another code) means Windows loaded the engine at that level. The launcher waits 60 s for all levels together (`kProbeTimeoutMs`), because at the first start after a restart Windows checks every DLL and loading took up to 43 s when measured; ending the probe would throw that work away. When the probe is still running then, nobody knows whether the engine loads there; the launcher uses that level, never a weaker one. Of the 120 s the program waits for the handshake (`ENGINE_START_LIMIT_MS`), at least half is left for the real start. When the probe dies while loading at every level, the launcher ends with code 70.

**Why a probe start:** before, the launcher started the real engine again one level weaker when it ended with a loader failure within 5 s, with the same pipes. An engine that a crafted file had taken over could trigger that itself: read a line of stdin, end with `0xC0000135`, and the next engine read the rest of the stream one level weaker; after three rounds it ran as `job-only` with the user's rights. Now:

- The probe sees only `NUL`; nothing a file can influence decides the level.
- The real start runs at exactly the probed level (`launch(..., afterProbe = true)`) and is **never** repeated weaker because of its exit code. A loader failure of the real start is a crash like any other: the main process reports it, restarts (with a probe again) and stops at the limit (chapter 2.5).
- There is no attempt without mitigations any more; `job-only` always runs with the job, the child process rule and the mitigations.
- The launcher closes its copy of stdin as soon as the real engine runs: when it ends, nobody reads the rest of the input.

```mermaid
sequenceDiagram
  participant M as Main process
  participant L as Launcher
  participant P as Probe (stdin/stdout/stderr = NUL)
  participant E as Engine
  M->>L: starts (pipes)
  L->>P: CreateProcess, strongest level first
  P-->>L: ends with 0 (loaded) or loader failure: probe the next level
  L->>E: CreateProcess at exactly the probed level
  L-->>M: stderr: level ... probe-ms ...
  M->>E: frames
  E-->>L: exit code (a loader failure too)
  L-->>M: the same exit code, no second start
```

*Figure 43.2: Probe start and real start.*

| Level | How | What the engine cannot do |
|---|---|---|
| `lpac` | less privileged AppContainer (`PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY`), capability `registryRead` | read or write the user's files, start programs, network (loopback too), what Windows grants only to "ALL APPLICATION PACKAGES" |
| `appcontainer` | AppContainer without capabilities | as above, but reads what Windows grants to "ALL APPLICATION PACKAGES" |
| `low-integrity` | `CreateRestrictedToken` (`DISABLE_MAX_PRIVILEGE`) and low integrity level | write where the user may write (almost everywhere), start programs; it **reads** the user's files though |
| `job-only` | only job and mitigations | start programs, use more than the memory limit |

Every level runs in a job with the same limits. Every level gets these mitigations (`PROC_THREAD_ATTRIBUTE_MITIGATION_POLICY`): ASLR (bottom-up, high entropy, forced relocation), strict handle checks, no extension points (AppInit DLLs), no dynamic code, no non-system fonts, no DLLs from network shares or with a low label, heap termination on corruption. Plus `PROCESS_CREATION_CHILD_PROCESS_RESTRICTED`.

**Why `registryRead`:** the OCCT libraries (`TK*.dll`) carry an embedded manifest (resource `RT_MANIFEST` #2, `asInvoker`). In an LPAC without capabilities, `LoadLibrary` of such DLLs fails with error 5 (measured on Windows 11 build 26300, not described by Microsoft); without the manifest or with `registryRead` they load. `registryRead` only allows reading registry keys that are granted for it; files and network stay closed.

## 43.3 Job object

- `JOB_OBJECT_LIMIT_ACTIVE_PROCESS` = 1: exactly one process, the engine. Together with the child process rule it starts nothing.
- `JOB_OBJECT_LIMIT_PROCESS_MEMORY`: by default three quarters of the physical memory, at least 2 GiB (or all of it when there is less), never below 256 MiB (`defaultMemoryLimit`). A file that makes the engine allocate without end does not bring the computer to a halt; the engine ends, the main process reports the crash and restarts it.
- `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, `JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION` (no error report window).
- All UI limits (`JOBOBJECT_BASIC_UI_RESTRICTIONS`): no desktop switch, no display settings, no logoff, no global atoms, no handles of other windows, no clipboard, no system parameters. For the engine a `win32k` lockdown is not possible because `TKernel.dll` imports `USER32`. The picture program has it (`mitigationFlags`): it can neither copy the screen nor listen to the keyboard, and none of its DLLs may import `USER32` or `GDI32`.

## 43.4 Folder right and AppContainer profile

- **Read right on the engine folder:** an AppContainer reads only what is granted to it. The launcher gives the engine folder once the inherited right "read, execute" for "ALL RESTRICTED APPLICATION PACKAGES" (`S-1-15-2-2`), as the DLLs in `System32` carry it. A right for the container's own SID is not enough: a low-integrity process (the fallback level) cannot read a folder whose DACL names a package SID unless it also has one of these two entries (measured, build 26300). Files carrying their own non-inherited entries (a tool that rewrites a file in place leaves that) are set back to inheritance. When the right is there already, the launcher changes nothing (`folderAccessGranted`).
- **Profile:** `CreateProcess` into an AppContainer fails with error 2 as long as the profile does not exist. The launcher creates it at the first start (a registry entry and a folder under `%LOCALAPPDATA%\Packages`). There are **two profiles**: the installed program passes `--installed` (`resolveEngineSandbox` when `packaged`) and uses `HalfCube.Engine`; development, Vitest, doctest and E2E pass nothing and use `HalfCube.Engine.Dev` (`containerName(installed)`). On uninstall, `installer/app/entry.cjs` deletes only the installed program's profile in the Velopack hook `onBeforeUninstallFastCallback` with `halfcube-engine-sandbox.exe --delete-profile --installed`; a test run on the same account keeps its own. The folder right (above) names no container and serves both profiles; the setup itself (`installer/setup/`) touches neither the profile nor the folder right.
- **`CreateAppContainerProfile` under load:** when many launchers start at once (16 in parallel, reproduced), the function now and then returns unrelated errors (`0x8007000A`, `0x80070003`, `0x8000FFFF`), also when the profile exists already. So `ensureProfile` first checks whether the profile is there (`profileExists`) and otherwise tries to create it up to five times; the real start after the probe does not set up the profile and the folder right, it only derives the SID. When creating fails because another process is just creating the same profile, Windows also takes away the profile that the other one was just told it has (measured: two at once, 66 of 80 rounds). So only one launcher at a time changes the profile and the folder right (`SetupLock`, a named mutex of the session, waiting 5 s at most).
- **Failures of `CreateProcess` that pass** (`whatFailed`, `launch`): the launcher waits them out **at the same level**, with at most ten more tries in 1.1 s together. This covers a missing profile (error 2, while it is created or deleted also 31; it is created again), a program file that another process has open without sharing it (error 32), and for a moment also error 5 (three tries). A held or missing program file never leads to a weaker level but to code 70. The program has not run yet when such a call fails, so the new try does not open the way of H1 (43.7). stderr names the call, the error number and its name, but no folder.
- Installed (Velopack, `%LOCALAPPDATA%\HalfCube\current\resources\engine`), the folder belongs to the user; setting the right needs no administrator rights. After an update the first start sets it on the new folder.

**Saved steps and the sandbox.** The engine has no file access to them: only the main process reads and writes the folder `saved-steps` (`desktop/src/steps/steps-store.ts`); the engine only receives and gives bytes through `model.loadSteps` and `model.saveSteps` (6.8). A file that some program of the user puts there is therefore checked by the engine like any outside input (7.3.1).

## 43.5 Switches

| Where | What |
|---|---|
| `HALFCUBE_ENGINE_SANDBOX=0` or `off` | development only: start the engine directly (debugger, comparison). No effect in the installed program |
| `HALFCUBE_ENGINE_SANDBOX=low` | development only: without AppContainer (`--no-appcontainer`, level `low-integrity`) |
| `HALFCUBE_ENGINE_SANDBOX_MEMORY_MB=<MiB>` | development only: memory limit (256 to 1048576) |
| `--memory-mb=<MiB>`, `--no-appcontainer`, `--installed`, `--delete-profile` | the launcher's arguments; anything else ends with code 64 and a line on stderr. `--delete-profile` only alone (development profile) or with `--installed` |
| `HC_ENGINE_NO_SANDBOX=1` | Vitest: engine tests without the launcher |

When the launcher is missing from the installed program, the engine does not start; the message names the expected path and advises a reinstall. In development, an engine without a launcher next to it starts directly (reason in the log). When the launcher cannot start the engine, it ends with code 70; its last line names the reason, and the program's message takes it over (`describeEnd`). At the first start the user then sees the error page with "Try again"; after a crash the program restarts the engine by itself (at most three times a minute).

**A weaker level is visible:** when the engine runs weaker than in an AppContainer (`low-integrity`, `job-only` or an unknown name), the main process logs a warning and the window shows it: in the status bar, next to the version, the chip "Less protection" (`status-sandbox`, opens "About HalfCube"), there, below the early-access note, an explanation of what this means for the user's files and what to do (`about-sandbox-notice`), and in the technical details the line "Kernel isolation" (`about-sandbox`). "Copy version" includes the level (`sandbox <level>`). Path: `EngineHost` → `{ kind: "sandbox", level }` on the engine port (`app/src/engine/bridge.ts`) → `DesktopTransport` → `sandboxLevelStore` (`app/src/engine/sandbox-level.ts`, keeps the weakest level of the program run: the engine shares stderr with the launcher and could add a stronger line) → `app/src/about/sandbox-view.ts`. This holds in development too (`HALFCUBE_ENGINE_SANDBOX=low` shows the notice).

## 43.6 Linux

Not done yet (`TODO(sandbox-linux)` in `sandbox_policy.hpp` and `engine/CMakeLists.txt`). Planned: own namespaces (user, mount, network, PID) and a seccomp filter allowing only the system calls for pipes and memory. Until then the engine starts directly on Linux; the code builds there without the Windows part.

## 43.7 Tests

- doctest `engine/tests/unit/sandbox_test.cpp`: arguments (`--installed` too), memory limit, both container names, level order, loader failures; on Windows, with the probe program `halfcube-sandbox-probe-tests.exe`, every level (LPAC: reading, writing, starting, connecting refused; AppContainer reads only "ALL APPLICATION PACKAGES"; low integrity neither writes nor starts), job limits, folder right, creating and deleting the profile, the probe start on `NUL`, the launcher with the real engine (exactly one `level` line, with `probe-ms`).
- doctest with the substitute engine `halfcube-sandbox-fake-engine-tests.exe` (`engine/tests/sandbox_fake_engine_main.cpp`), which the test puts as `halfcube-engine.exe` next to a copy of the real launcher: **H1** (`read-then-loader`: reads one byte, ends with `0xC0000135`) gives exactly one start at `lpac`, the exit code `0xC0000135`, no second start and no reader left for the rest of stdin; with `--no-appcontainer` exactly one start at `low-integrity` and no `job-only`. A level whose **probe** dies while loading (`loader-in-lpac`, `loader-in-appcontainer`) is skipped at probe time, and the real engine gets the next level and the whole input.
- doctest for failures that pass, with profiles of their own (`LaunchOptions::container`, for tests only): profile deleted between the probe and the real start, 100 starts from four threads while a fifth keeps deleting the profile (all at `lpac`), program file held for a moment and for good, program file missing.
- Vitest `tests/unit/engine/sandbox-native.test.ts`: level `lpac` and probe line with the real engine, crash codes through the launcher, ending the launcher ends the engine, code 64. Every other engine test runs through the launcher when it lies next to the engine (`launcherFor`). `engine-host.test.ts`: the level reaches the page; `sandbox-level.test.ts`, `desktop-transport.test.ts`: the weakest level stays; `engine-path.test.ts`: `--installed` only in the installed program.
- E2E `tests/e2e/specs/engine-sandbox.spec.ts`: in the real program, the probe line for a folder in the user's home, a new engine after a crash in the sandbox again, no notice at `lpac`, the notice in the status bar and "About" with `HALFCUBE_ENGINE_SANDBOX=low`, the control run with `HALFCUBE_ENGINE_SANDBOX=0`.
- Only an engine with test commands prints the probe line (`engine/src/sandbox/probe.hpp`), and only with `HALFCUBE_TEST_SANDBOX_PROBE`.

## 43.8 Measurements

Windows 11 build 26300, release build, 12 alternating runs each, median:

| | direct | with launcher |
|---|---|---|
| Start to the first answer (`ping`) | 20.0 ms | 33.2 ms |
| `diagnostics.kernelSelftest` | 5.4 ms | 5.3 ms |
| 5 × 27 contract cases and 3 × 38 step kinds rebuilt | 1664 ms | 1670 ms |

The first start after installing takes longer (creating the profile, setting the folder right; measured up to 143 ms).

**Cost of the probe start** (2026-12-12, release build, launcher with stdin closed until it ends, 40 runs each, two rounds alternating old and new, script in the working folder, not in the repository):

| | first measurement, median | first measurement, 90 % | final state, median | final state, 90 % |
|---|---|---|---|---|
| Engine directly | 19.9 ms | – | 17.9 ms | 19.0 ms |
| Launcher without probe (before) | 33.8 / 34.0 ms | 36.4 to 139.8 ms | 32.1 / 32.2 ms | 34.7 to 130.9 ms |
| Launcher with probe | 51.8 / 52.0 ms | 67.9 to 160.0 ms | 39.7 / 39.4 ms | 42.7 to 43.8 ms |
| `probe-ms` from the launcher's line | 20 to 21 ms | – | 14 ms | – |

"First measurement": build `windows-sandbox`; "final state": the finished launcher with the static runtime in `windows-release`. So an engine start costs about 7 to 18 ms more (one engine that loads every DLL and ends at once). The very first start with a new profile took 965 ms (profile `HalfCube.Engine.Dev` created, folder right checked). 16 launchers at once, 8 rounds: 128 of 128 at `lpac`, no failure.
## 43.9 Exit codes of the engine

Every end of the engine from the inside has an exit code of its own and leaves its reason as the **last line on stderr**: `halfcube-engine: exits with code <N>: <reason>`. The codes and the line prefix (`kLinePrefix`) are in `engine/src/core/exit_code.hpp`; `endEngine` in `engine/src/platform/main_native.cpp` writes the line. Two threads can arrive there at once (the input and the output break together when the main process goes): the first one speaks, the other one waits for the end. Static destructors do not run (`std::_Exit`), because the reader thread may be in the middle of a read.

| Code | Constant | When |
|---|---|---|
| 0 | `kAsked` | After `shutdown`, or the input ended between two commands and nothing was left to do. |
| 2 | `kBrokenFrames` | The input is not a valid frame stream. |
| 3 | – | `std::abort`: a C++ exception nobody caught. `onTerminate` writes “halfcube-engine: ended by an error nobody handled: …” first; that line does not have the prefix with the code. |
| 10 | `kInputLost` | The input ended inside a message or while commands were still running, or could not be read. When a command runs, the reason names it with its id and running time. |
| 11 | `kOutputLost` | An answer could not be written to the main process (`pipe_write.*`, see below). The reason is in the line ("writing to the parent process failed (…)"). |
| 12 | `kReaderFaulted` | A reader of the kernel had a memory fault (50.4). The answer was sent before. |
| 13 | `kUnexpectedExit` | A library called `exit()` (`std::atexit` handler `onLibraryExit`). The engine itself never does. |
| 64 | – | Unknown command-line argument. |
| 70 | – | The sandbox launcher could not start the engine; its last line on stderr names the call and the error (43.4). |

**Writing to the pipe.** `FrameOutput::send` (`engine/src/platform/main_native.cpp`) writes prefix, header and payload with `DescriptorWriter` (`engine/src/core/pipe_write.*`, `writeWhole`). The reason: on Windows a write to a pipe in non-waiting mode (`PIPE_NOWAIT`) reports success with 0 bytes as long as the buffer has less room than the piece has bytes; the C runtime turns that into "error 28, no space on device" although nothing is lost, because the main process has only not read yet. The engine therefore writes past the runtime (`WriteFile`), sets a pipe in non-waiting mode back to waiting (`makeBlocking`; once a line on stderr: "the output pipe was in non-blocking mode; set back to blocking, nothing was lost") and writes in pieces of at most 1 MiB (`kLargestPiece`). If the pipe takes nothing, it counts as full, not as lost: the piece is halved and the engine waits (`waitForReader`: first only `yield`, from the 11th try in a row 1 ms, from the 201st 10 ms), without an end, because whoever stops reading closes the pipe. Only these count as lost (`Lost`): the other end is closed (`ERROR_BROKEN_PIPE`, `ERROR_NO_DATA`), another error, or something that is no pipe and takes nothing. If the system lacks memory or resources (`Busy`), the engine waits at most `kBusyLimitMs` = 30,000 ms without a single byte going through; then it is lost as well. Only a lost write ends the engine with code 11. On Linux the same rule applies to `EAGAIN` and `O_NONBLOCK`. Test: `engine/tests/unit/pipe_write_test.cpp`.

A hardware crash (access violation, division by zero) is not turned into an exception: the process ends, the crash note (`core/crash_note.hpp`) is written to stderr before, and the line with the code is missing. The note does not change the exit.

**The main process.** `describeEnd` in `desktop/src/native-transport.ts` turns code, signal and stderr into the text of the exit report (`kind: "exit"`) that `EngineHost` writes to the log as “engine N ended: …”. `knownExitCodes` names the codes (the Windows crash codes too); when the engine's last line is in stderr, `describeEnd` appends its reason. An exit code 0 **without** that line means **ended from outside**. A process that another process ends, or whose job is closed, can write nothing, and Windows then reports the code that was asked for, often 0. The text says so (“without saying why, so it was ended from outside”) so it does not look like an orderly end.

Tests: `tests/unit/engine/exit-native.test.ts` (the real engine: 0, 2, 10 with and without a running command, 12, 13 and the exit report), plus the launcher's cases in `tests/unit/engine/sandbox-native.test.ts`.


# 44 Meshes with a float64 origin per body (protocol 10)

A float32 holds about seven digits. At 500 000 mm (`maxModelExtentMm`) its smallest step is 1/32 mm, at 5 000 000 mm 0.5 mm. Up to protocol 9 the engine sent meshes as float32 model coordinates; a body at the edge of the model space was then up to 1/64 mm off its geometry, and picking, measuring, silhouettes and analyses inherited the error. Since protocol 10 every mesh comes as float32 relative to a float64 origin.

## 44.1 Protocol

| Field | Applies to |
|---|---|
| `BodyMesh.origin` | `positions` and `edgePoints` of the body (one shared origin) |
| `CurvatureMesh.origin` | `positions` of the mesh of `surfaceCurvatureResult` (surface analyses) |
| `CombSamples.origin` | `points` of the curvature comb |
| `InspectMesh.origin` | `positions` of an overlap body (`interferenceResult`) |
| `IsocurveLines.origin` | `points` of the isocurves |
| `AccessibilityMesh.origin` | `positions` of accessibility |
| `MeshFaceGroupsResult.labelOrigin` | `labelPoints` of the face groups |

All fields are required (`Vec3`, mm). Model coordinate = `origin` + value, computed in 64 bits. Directions (`normals`, `labelNormals`, `directions`) and scalars have no origin.

**Rule (`localOriginFreeMm` = 16 384 = 2^14).** Per axis the origin is 0 as long as all points of the set lie within ±16 384 mm; there a float32 is finer than 0.5 um (half step 2^-11 mm). Otherwise it is the middle of the points' bounding box, rounded to whole mm. For a normal model everything stays as before: origin zero, the same bytes in the payload (the recorded meshes under `tests/fixtures/meshes/*.bin` stayed byte-identical).

**Why version 10.** The meaning of `positions` changes: a user interface speaking protocol 9 would draw a far body in the wrong place. The document format is unchanged (`document.schema.json` without changes).

**`FacePlane.point`** is described anew in the source the way `planeOfFace` really finds it (4, table of fields): the centroid; otherwise the cell centre of a 32 x 32 grid nearest to the centroid that lies on the face; for sliver faces a step across from the middle of an outer wire edge.

## 44.2 Engine

`engine/src/model/local_points.hpp` (`LocalPoints`) collects points in `double`, keeps the bounding box and rounds once when writing: `relativeTo(origin)` returns `float(p - origin)`. `LocalPoints::originOf({&a, &b})` gives one origin for several sets (body mesh and edge points). Used in `model/mesh.cpp` (`encodeMesh`), `mesh/mesh_body.cpp` (`describeMeshBody`), `model/analysis.cpp` (surface analyses, comb), `inspect/interference.cpp`, `inspect/isocurves.cpp`, `inspect/sight.cpp` with `inspect/accessibility.cpp`, and `inspect/mesh_groups.cpp`.

Measured (`engine/tests/unit/mesh/local_origin_test.cpp`, distance of the sent mesh nodes from the exact cylinder surface R 40, h 30): at 499 900 mm before (float32 model coordinates) 0.0179 mm, now 1.66e-6 mm; at 5 000 000 mm before 0.302 mm, now 1.66e-6 mm. Through `model.sync` (disc R 25 at 499 000 / -499 000) 1.06e-6 mm instead of 0.0183 mm, and edges, curvature mesh, comb and isocurves below 1e-5 mm as well.

## 44.3 App

`app/src/viewport/render-origin.ts`:

| Name | Task |
|---|---|
| `XyzArray` | `Float32Array \| Float64Array`: xyz triples in model coordinates |
| `withOrigin(local, origin)` | origin zero: the float32 buffer itself (no copy). Otherwise a `Float64Array` of `origin + local` |
| `xyzLike(like, n)`, `xyzFor(n, reach)`, `xyzFrom(values)` | new buffers of the same kind, or of the kind the coordinates need (`FLOAT32_EXACT_MM` = `LOCAL_ORIGIN_FREE_MM`) |

`model/payload.ts` (`xyzWithOrigin`) reads bodies with it, `model/analysis-service.ts` the surface analyses and the comb, the analysis contents under `app/src/analyses/` (isocurves, accessibility, interference, face groups) their points.

**Rule:** whatever is derived from a body buffer (edge segments, section lines, silhouette candidates, outlines, highlights, region selection, analysis lines) creates its buffer with `xyzLike`/`xyzFrom`, never with `new Float32Array` for model coordinates. Otherwise a far body would be rounded to the float32 grid again.

The CPU paths (picking in `picking.ts` and `mesh-tree.ts`, section, silhouettes, region selection) compute on these 64-bit coordinates. The GPU still gets `rebase()` (anchor near the middle, local float32 data, camera-relative drawing). The silhouette worker accepts `Float64Array`. Held meshes (`held-meshes.ts`): the same mesh key means the same origin; the app holds the reconstructed buffers, `releaseWaste` groups by the buffer of the normals (for far bodies the positions no longer live in the payload).

**Not covered:** the regions of the sketch (`Region` loops and triangles in u, v of the sketch plane) stay float32 in plane coordinates. Their conversion to model coordinates (`profileWorldPositions` in `viewport/profiles.ts`) is 64-bit and does not round a second time. The origin of a sketch plane, however, is the model origin brought perpendicularly onto the plane (`faceSketchFrame` in `engine/src/model/sketch_plane.cpp`); a region far from it within the plane (such as on the top face of a far body) keeps the float32 grid of its plane coordinates. That would be a protocol step of its own (an origin per region).

**Tests:** `engine/tests/unit/mesh/local_origin_test.cpp`, `tests/unit/viewport/local-origin.test.ts`, `tests/e2e/specs/far-bodies.spec.ts` (bodies at 499 000.37 mm: mesh, edges, picking and measuring exact).

# 45 Engine: Solver regression tests

The earlier solver catalogue (86 cases) runs as a test program of its own against the engine, not against planegcs alone. Every case takes the real path `sketch.solve` (protocol, `model::solveSketch`, `sketch::solve`, `features::solveProblem`); an independent checker recomputes every constraint from the solved coordinates and contains no solver code.

## 45.1 Layout

Everything is in `engine/tests/regression/` and is one program, `halfcube-solver-regression-tests` (included from `engine/CMakeLists.txt` inside `HALFCUBE_BUILD_TESTS`), so the unit tests stay quick.

| File | Content |
|---|---|
| `data/solver-catalogue/` | `cases.json` and the three large sketches `large-p01-grid-50.json`, `large-p02-grid-200.json`, `large-p03-grid-1000.json`: the project's own solver-neutral data (vocabulary: `spikes/solvertest/CASES.md`). The program does not depend on the ignored `spikes/solvertest/_deps/`. |
| `solver_harness.*` | `Harness` (an engine with `hello`; `solve` returns the answer and the wall-clock time), `SketchBuilder`, generators for rectangle grids and rectangle copies (for the measurement). |
| `solver_run.cpp` | Converts a case to protocol sketches and runs its steps (`runCase`): fixed elements and the `fix` constraint become a `fix` constraint on the point, horizontal and vertical between two points a construction line, `tangent_at` and `curvature` a coincident plus the constraint, a rational spline with three poles a conic. The helper ids (`fix/…`, `hv/…`, `…/1`) are mapped back to the case ids. |
| `solver_check.cpp` | The checker: a C++ port of `spikes/solvertest/check/` (residual of every constraint, extra checks, id sets, follow-up steps, soft expectations). |
| `solver_catalogue_test.cpp` | The catalogue test, the self-tests of the checker (a wrong result must fail) and a probe. The table `kDeviations` lists every deviation with its reason. |
| `solver_performance_test.cpp` | The timing tests P01 to P05. |
| `solver_large_group_test.cpp` | The measurement of large connected groups (on demand only). |

The engine solves with DogLeg only. The 14 runs with Levenberg-Marquardt and BFGS of the catalogue (100 entries, 86 cases) therefore do not apply.

## 45.2 Running

```
powershell -NoProfile -ExecutionPolicy Bypass -File engine/scripts/run-solver-regression.ps1 [-BuildName <n>] [-NoBuild] [-Large [-LargeOut <file>]]
```

The script builds with `build-windows.ps1 -NoTests` and runs the catalogue and the timing tests; `-Large` adds the measurement. In a build folder of your own (`cmake -S engine -B <dir>`, Release, `-DHALFCUBE_BUILD_TESTS=ON`), `ctest -R solver` runs the two entries `solver-catalogue` and `solver-performance`. The program itself:

- `halfcube-solver-regression-tests -tc="*catalogue*"`: catalogue and checker self-tests; one line per case (PASS, FAIL, XFAIL or SKIP) and a summary.
- `-tc="*performance*"`: P01 to P05 with the measured time and the threshold.
- `-tc="*large group*" --no-skip`: the measurement of large groups (minutes); `HC_LARGE_OUT=<file>` writes the table, `HC_LARGE_MAX_SECONDS` (default 600) stops after the first size that took longer.
- `HC_SOLVER_DUMP=<case id>` prints request and answer of every step of that case to `stderr`. `HC_SOLVER_SKETCH_FILE=<file>` with `-tc="*probe*" --no-skip` solves the `SketchData` of a file and prints the answer. `HC_SOLVER_RESULT_FILE=<file>` writes the results in the format of the JS checker (`node spikes/solvertest/check/check.mjs <cases.json> <file>`); its verdict differs from the C++ checker's exactly at the cases of 45.3 (it does not know the refusal of redundant sketches).

## 45.3 Deviations from the earlier result

The earlier test passed 98 of 100 entries (N11 failed, B06 could not run). Result here: **83 passed, 3 not run, 0 failures** (86 cases). The test fails when a case ends differently from what `kDeviations` says, in both directions (a fixed known defect has to leave the table).

| Case | Result | Reason |
|---|---|---|
| N11 | passes | Reference dimensions are measured after solving and never given to the solver; raw planegcs moved the points by 0.75 mm. |
| N08 | passes | A reference diameter comes back from the engine as a diameter; the earlier driver had to double the value. |
| T02 (step 6), C05 | pass as a refusal | The engine does not solve a sketch with redundant constraints: status `redundant`, the constraint named, geometry unchanged (checker: "Converged" with `refused`, the geometry is not checked). planegcs reported "Converged". The engine does solve C04 (the redundancy is named in `redundant`). |
| C02b | passes against a changed expectation | Horizontal and vertical on one free line make it collapse to a point. planegcs solves that; the engine refuses a collapsed curve and answers `conflicting` naming both constraints (dof 2). |
| C03 | passes against a changed expectation | Sides 3, 4 and 10 break the triangle inequality, but the three rows are independent at the drawn geometry: planegcs names nothing, the engine answers `failed` (`sketch_unsolvable`) naming no constraint (the catalogue only expected a soft hint). With the constraint just added as `explain` it answers `conflicting` naming all three (test in `sketch_explain_test.cpp`); there is no search over the whole sketch for every failed solve. |
| C06 | passes (fixed 2026-12-13) | Symmetric plus midpoint on a fixed axis, start off the solution: the engine answered `failed` / `sketch_unsolvable`. Cause: planegcs (`GCS.cpp`, `System::solve`) checks the equations its diagnosis sets aside as redundant after solving the subsystems but before `applySolution`, that is at the start geometry; a start that does not meet the set-aside equation gives `Converged` although the solution meets everything. `solveSystem` (`sketch_solver.cpp`) therefore solves a `Converged` once more from its own solution (the diagnosis stays); `Success` there is the answer, otherwise the first result stands. The same holds for every drag step. Checking this found a second bug: a partly redundant, solved sketch could not be dragged, because the diagnosis with the target out of reach found a false conflict and set nothing aside; the diagnosis of a drag now runs with the targets on their points (like FreeCAD's `initMove`). Test: `engine/tests/unit/sketch_solver_test.cpp` (`(C06)`). |
| B04, B05, B06 | not run | `tangent_at_knot` (a line touches a spline at an inner knot): the protocol's tangent joins curves at their ends only. |

## 45.4 Timing tests and thresholds

P01 to P03 each measure one `sketch.solve` with diagnosis (reading the sketch, building, solving, diagnosis, freedom analysis, answer); P04 is the drag sequence of a chain of 40 links, 100 mouse steps, one `sketch.solve` with `drag` each. The time is the wall-clock time of the call (median of five runs after one warm-up, P04 in total). The threshold is about three times the measurement on a fast desktop PC (Release, 2026-12-13), rounded up; it catches a several-fold slowdown, not a few percent. A slower or loaded machine may need larger values. In a build without optimisation the tests skip themselves.

| Test | Measured | Threshold |
|---|---:|---:|
| P01 (grid, 48 elements) | 1.9 ms | 6 ms |
| P02 (grid, 200 elements) | 50 ms | 160 ms |
| P03 (grid, 1000 elements) | 225 ms | 700 ms |
| P04 (drag, 101 solves) | 535 ms (5.3 ms a step) | 1600 ms |
| P05 solve (pattern, 500 places of a rectangle) | 101 ms | 320 ms |
| P05 drag of the last copy | 69 ms | 220 ms |

The thresholds are `kP01` to `kP05Drag` in `solver_performance_test.cpp`. P05 is no catalogue case: one source rectangle and a rectangular pattern with the most places allowed, whose copies nothing holds; the engine places them after the solve (19.3), and the time is mostly reading and writing 4000 elements. Measured again after the C06 fix and the placing of copies (2026-12-13): P01 2.0 ms, P02 50 ms, P03 216 ms, P04 539 ms; the fix costs nothing measurable.

**Dragging like FreeCAD.** FreeCAD's `Sketch::initMove` (`Sketch.cpp`) builds the system once when a drag begins, sets the move parameters onto the points, calls `initSolution` (diagnosis) once and then only solves per mouse move (`moveGeometries`, `solve` from the reference state). The engine stays stateless between two commands (`model.cpp`, `solveSketch`); within one drag request `dragSteps` already works that way: one system, one diagnosis, then the sub-steps. Taken over is that the diagnosis runs with the targets on their points (45.3, C06). Whether a system kept across requests would pay off shows in the breakdown of P04 (3 × 100 requests, one sub-step each, because no mouse step is longer than `maxDragStepMm` = 10 mm): of 4.7 ms in `solveDrag`, 4.2 ms (90 %) are the one SQP solve, 0.31 ms (6.5 %) the diagnosis, 0.06 ms (1.3 %) building the system, 0.02 ms the freedom analysis; about 0.7 ms more go to the protocol and the answer. A kept system would save at most building and diagnosis, about 7 % a step, and FreeCAD also solves once per mouse move. So no state between requests is built; the time is in the solve itself.

## 45.5 Large connected groups and the `solverGroup` limit

**One system per group.** From `kGroupsApartFrom` = 200 unknowns on (points, radii and arc angles; `PlanegcsModel` in `sketch_solver.cpp`), each connected group of the sketch gets a planegcs system of its own. `connectedElements` (`engine/src/sketch/sketch_groups.*`) forms the groups with a union-find over elements, points, driving constraints and patterns; fixed references and fixed geometry (ids with `@`) are constants of the solver and join nothing. The reason, according to the comment in the code: the diagnosis of planegcs decomposes one matrix over all unknowns of a system, so its time grows with the third power of the whole sketch although the groups do not depend on each other; with a system per group it grows with the number of groups. planegcs solves group by group in any case (`System::initSolution`), the unknowns and equations keep their order within a group, so the solution is the same to the last bit. Smaller sketches stay one system; the gain would be milliseconds. Constraints between fixed geometry alone belong to no unknown; then the sketch is built as one system, so that they are named as planegcs names them. If a group has a conflict or a redundancy, a sketch with fewer than `kNamesFromWholeBelow` = 1000 unknowns is diagnosed once more as one system, because the choice of the named constraint depends on the decomposition of the whole matrix; above that the names come from the group. Only tests change `groupsApartFrom()`, to compare both ways (`sketch_groups_test.cpp`, `solver_catalogue_test.cpp`). Whether the measurements below were taken before or after this split is not checked; the limit `maxSolverGroupSize` still counts the size of one group.

planegcs solves a connected group as one system with dense decompositions of the whole group; its time therefore grows steeply with the group size, and how many iterations it needs cannot be told from the size; the work limit below covers that. The measurement (`solver_large_group_test.cpp`) measures `sketch.solve` with and without the diagnosis and one drag step of 10 mm. Measured on 2026-12-13 on a fast desktop PC (Release); every sketch is fully determined and is solved. "Grid": rectangles coupled at a corner, horizontal and vertical, with width and height as dimensions. "Copies": one source rectangle and copies whose points are tied to the source by distance dimensions (`distanceX`, `distanceY`; the same matrix structure as a pattern whose copies a constraint holds). "After merging": the values left after planegcs' substitutions (below); "size": what the limit counts.

| Kind | Rectangles | Unknowns | After merging | Size | With diagnosis | Solve only | Drag step |
|---|---:|---:|---:|---:|---:|---:|---:|
| Grid 7×9 | 63 | 502 | 128 | 254 | 0.21 s | 0.15 s | 0.09 s |
| Grid 5×25 | 125 | 998 | 252 | 502 | 0.27 s | 0.22 s | 0.12 s |
| Grid 10×25 | 250 | 1998 | 502 | 1002 | 1.6 s | 1.2 s | 0.68 s |
| Grid 20×25 | 500 | 3998 | 1002 | 2002 | 12 s | 9.1 s | 5.4 s |
| Copies | 100 | 798 | 796 | 996 | 2.1 s | 1.7 s | 1.6 s |
| Copies | 150 | 1198 | 1196 | 1496 | 4.5 s | 4.8 s | 4.0 s |
| Copies | 200 | 1598 | 1596 | 1996 | 11 s | 11 s | 11 s |
| Copies | 250 | 1998 | 1996 | 2496 | 25 s | 17 s | 21 s |

An engine pattern of the same rectangles whose copies nothing holds places its copies after the solve (19.3): 100, 200 and 300 places answer in 11, 25 and 45 ms with diagnosis (formerly 1.5 s for 100 places; 200 and 300 were refused by the old limit of 800 copied values).

**Why unknowns alone are not enough.** At the same number of unknowns, the grid with 1998 unknowns (1.6 s) is more than ten times faster than the copies with 1998 (25 s). planegcs substitutes values that an equality ties together (two coincident points, the ends of a horizontal or vertical line, concentric centres, equal radii) before it factorises (`System::initSolution`, `reductionmaps` in `GCS.cpp`) and factorises only what is left; the grid keeps a quarter of its values that way, the copies almost all. The diagnosis, however, works on all unknowns. The size of a group is therefore **the values after merging plus a quarter of all unknowns** (rounded up). With this weight both kinds take about the same time at the same size (1002 and 996: 1.6 and 2.1 s; 2002 and 1996: 12 and 11 s); the weight is fitted to this measurement, not derived.

**The limit.** `maxSolverGroupSize` = **1500**: a solve and a drag step stay within about 5 s (copies of size 1496: 4.5 s). It is counted from the sketch before solving, without the places whose copies are placed after the solve: `largestSolverGroup` (`sketch_solver.cpp`, a union-find over the unknowns and a second one over the substituted values), `checkSolverGroups` (with `detachCopies`). `solve()` checks the sketch it hands to the solver, `solveDrag` too, and `readSketch` (`document.cpp`) checks every sketch of a document, so `model.sync` refuses a group that is too large before the rebuild. The answer is `limit_exceeded` with `limit.what` = `solverGroup`, `actual` the size, `allowed` the limit; the message names the first element of the group, the values after merging and the unknowns. The 20×25 grid (size 2002) and copies from about 151 rectangles on are refused, the 10×25 grid and P03 (size 502) are not.

In the app the limit is called `files.limit.solverGroup` when a file is opened, with the advice `files.limit.solverGroupHint` (`files/problem.ts`). When the engine refuses an edit in the sketch because the group would become too large, sketch mode shows its own message `HC-SKETCH-SOLVER-GROUP` (`screens/sketch/reject-model.ts`, keys `sketch.reject.solverGroup*`, with the advice of the file message); the sketch stays unchanged.

**The work limit.** planegcs makes up to 100 iterations per run, each with a dense LU factorisation of the whole group, in the solve, in the test for redundant constraints and in every retry. `solver_work.*` counts this work and gives up beyond `kMostSolverWork` = 2 × 10¹⁰ multiplications, on the development PC after at most about 12 s. Arithmetic is counted, not time: the same sketch gets the same answer on every machine; one four times slower takes about 50 s to get there, still below the 60 s limit of a command. Measured on 2026-12-31 for sketches close to `maxSolverGroupSize`:

| Sketch | Work | Time |
|---|---:|---:|
| Chain of 580 lines | 8.1 × 10⁹ | 4.8 s |
| Copies, 150 rectangles | 6.6 × 10⁹ | 3.6 s |
| Grid 10×25 | 4.5 × 10⁹ | 1.3 s |
| Drag step, 170 tangent arcs | 1.3 × 10¹⁰ | 7.0 s |

- planegcs stays unchanged. `third_party_shims/planegcs/SolverWork.*` reads the line DogLeg writes to its log for every iteration (`debugMode` = `IterationLevel`) and, while dragging, stands in front of `qp_eq` (the name is replaced when `GCS.cpp` is compiled). The diagnosis runs in one piece; its work is estimated beforehand from equations and unknowns (`diagnosisWork`).
- When the work is used up, the answer is `failed` with `sketch_unsolvable` and `values.stopped` = 1, the geometry stays as sent. In `model.sync` only that sketch step turns red. The app shows `model.problem.sketch_unsolvable_stopped`. Whether the sketch has a solution, or which constraints contradict each other, stays open then.
- A drag keeps the last good step (`drag.complete` = false). Far drags in one go on very large groups therefore end earlier.
- What has been found stays: when the work does not last for a further pass after the direct solve (turned start, steps, second diagnosis), the solution or the named conflict is the answer. Degrees of freedom and states are then those of the geometry as sent.
- When only dimensions changed, the direct solve gets at most 80 % (`kDirectShare`), so that leading them in steps can still start. This is needed: on chains of lines with tangent roundings a far jump takes all 100 iterations without a solution (1.7 × 10¹⁰ at size 1006), and the steps then solve it with 4 × 10⁸.
- `explain` may take at most half of it (`kMostSearchWork`). The check of the proposals (`proposals`) runs before the solve and has work of its own, 3 × 10⁹ (`kMostProposalWork`); the solve therefore answers the same with and without proposals.
- A cancel also acts between two large iterations; only the decompositions of the diagnosis run to their end.
- Tests: `engine/tests/unit/solver_work_test.cpp`.

## 45.6 Notes

- The catalogue is the project's own material; the source references in the notes of `cases.json` point to public source code only (file name and line), no third-party text is copied.
- New cases go into `cases.json` (the generator is `spikes/solvertest/cases/build-cases.mjs`); update the number 86 in `solver_catalogue_test.cpp` and every deviation in `kDeviations` with them.
- Tests: `engine/tests/regression/`; script: `engine/scripts/run-solver-regression.ps1`.

# 46 Engine: naming regression set and performance test with many steps

## 46.1 The closed naming set

`engine/tests/unit/naming_regression_test.cpp` has the frame `cases()` (a model before, the same model after, the same names on every face and edge) and the **closed set** ("change a sketch dimension; fillet, chamfer and hole stay"). It is part of the program `halfcube-engine-tests`, so it runs with every engine build and in CI (`build-windows.ps1` starts it), not only on request.

The model (`plateSet`): a plate W x D x 10 mm from a sketch with the two dimensions width and depth (`f1`, `f2`); a sketch on the top face with a circle at (30, 20) (`f3`) and a blind hole of 6 mm diameter and 4 mm depth from it (`f4`); the vertical edge at the far corner rounded with r = 4 mm (`f5`); the top front edge chamfered by 2 mm (`f6`). Then three steps that stand on what those made: an axis through the fillet face (`f7`), a cut 2 mm deeper from the floor of the hole (`f8`) and a sketch on the chamfer face (`f9`).

| Case | Expectation |
|---|---|
| Frame: W and D 60 x 40 to 85 x 55, and 60 x 40 to 50 x 30 | the same names on every face and edge, a different mesh |
| Set: W and D run through (80 x 40, 60 x 55, 85 x 55, 120 x 90, 50 x 30, back to 60 x 40) | every step `ok`, no `reference_lost`, `reference_ambiguous` or any other problem; names unchanged; volume = plate - fillet (r^2 (1 - pi/4) times height) - chamfer (d^2/2 times edge length) - hole (pi r^2 times 6 mm), to 1e-9 relative; the axis of the fillet at (W - 4, D - 4) |
| Loss: hole made through all | the cut from the floor is `reference_lost` with step and field; fillet, chamfer and their later steps stay `ok` |
| Loss: fillet suppressed | the axis on it is `upstream_suppressed` and names `f5`; chamfer, hole and their later steps stay `ok` |

Every new step kind that stores references adds its case to the set or the frame (the rules of each kind are in `engine/tests/unit/features/<kind>_naming_test.cpp`). The proof through the real program is `tests/e2e/specs/naming-survives.spec.ts` (fillet, chamfer and hole, German and English): change a sketch dimension, insert a groove before (the edge falls into two pieces, both are worked, `#1` and `#2`), put a block before that swallows the edge (the step turns red, the dialog says "Reference lost", nothing else is taken in its place). The volumes come from the engine.

## 46.2 Performance test with many steps

`engine/tests/regression/model_performance_test.cpp` is the program `halfcube-model-performance-tests` of its own (CTest entry `model-performance`; not part of `halfcube-engine-tests`, so the unit tests stay quick, and not in CI, because time thresholds vary on shared machines). The model has 262 steps: a plate 340 x 220 x 10 mm, 120 blind holes (a sketch on the top face and a hole step each), six rows of a sketch, a cut and a pattern (8 places), four rounded top and four chamfered bottom outer edges. What is measured is the whole answer to `model.sync`.

| Measurement | measured (fast PC, Release, 2026-12-13, two runs) | Threshold |
|---|---|---|
| First build (fresh engine, all 262 steps) | 13.2 to 17.4 s | 40 s |
| Late change (radius of the fillet at the end; 260 steps from the cache) | 1.5 to 1.9 s | 4.5 s |
| Middle change (diameter of hole 60) | 10.3 to 15.7 s | 35 s |
| Early change (diameter of hole 1; every step after it built again) | 14.3 to 16.6 s | 50 s |
| Back to the document used just before (every step from the cache) | 0.6 to 1.1 s | 3.5 s |

The thresholds are about three times what was measured; they catch a rebuild that becomes several times slower or builds steps that should come from the cache (the test also checks `cached` of every step), not a few percent. A slower or loaded machine needs larger values. A build without optimisation skips the test. The test also checks that after many incremental changes the answer (body, names, mesh key, volume) is that of a fresh engine for the same document. The time of a step grows with the holes already in the plate (a boolean on a body of many faces), so a change in the middle costs almost as much as a full build.

Run: `engine/_build/<build>/bin/halfcube-model-performance-tests.exe` (about 2 minutes) or `ctest -R model-performance` in the build folder.

Meshing on several cores (9.4) and the saved steps (7.3.1) shorten the opening of large documents. Measured times for them are not backed in this manual; the tests are `tests/unit/steps-store/steps-store.test.ts` and `tests/unit/engine/engine-host-steps.test.ts`.

# 47 Largest value of a step value (`model.maxValue`)

The dialogs of fillet, chamfer, shell, draft, offset face and the taper of an extrusion show a slider and "max. 17.07 mm · Edge 3 limits" under the value field. The engine finds the number by bisection; the app asks for it after every preview with the document of that preview and keeps the answer per choice.

## 47.1 Protocol

Additive in protocol 10: the command `model.maxValue` (`protocol/parts/model/max-value.json`), the reply `maxValueResult` and the type `MaxValueLimit` (`protocol/engine-protocol.json`).

| Field | Meaning |
|---|---|
| `document`, `displayAccuracy` | as in the last `model.sync`; the steps before the searched one come from the cache only |
| `step`, `field` | the step and the path to its quantity (`"sets[0].radius"`, `"thickness"`, `"angle"`, `"taper"`); it must be a quantity with `value` and `unit`, otherwise `bad_message` |
| `direction` | `up` searches positive values, `down` negative ones (an offset inward); the magnitude is searched from 0 |
| `isolate` | path to a list of edges or faces; when the step fails, each entry is tried alone (at most 16) to find the limiting place (`limit.element`) |
| `knownValid`, `knownInvalid` | known magnitudes, such as the value of the preview or the bracket of an interrupted search |
| `tolerance`, `maxTries`, `timeLimitMs` | the gap at which the search ends; at most this many builds (default 24); time limit (default 2000 ms), also inside a kernel call |

`state` of the reply: `found` (`valid` builds, `invalid` fails, at most `tolerance` apart), `unbounded` (nothing fails up to the upper bound `bound`: the diagonal of the bounding box of all bodies, 89.9° for angles), `none` (the step fails whatever the value, or the steps before are not in the cache: then `tries` is 0), `interrupted` (a newer command waits; `valid`/`invalid` are the bracket to go on from) and `timeLimit` (time or tries used up). `limit` names the problem of the failing build, the entry of the `isolate` list, the body, kind and name of the place and a point on it (middle of the edge, point in the face) for the mark.

## 47.2 Engine

`engine/src/model/max_value.cpp`. `Model::probe` (`model.hpp`) walks the timeline up to the searched step, takes every step before it from the cache only (the same keys as `sync`; nothing is built, stored, evicted or meshed) and then calls back with the `StepContext` at that place. In it, `maxValue` builds the step with changing values:

- First try at the upper bound (if it builds, the answer is `unbounded`), then bisection between the largest building and the smallest failing magnitude.
- Jumps from the problems: `offset_face_through` names the allowed distance in `values.allowed`, `shell_too_thick` the smallest radius of curvature in `values.radius`. Problems that do not depend on the value (lost references, `step_crashed`, `draft_unsupported` ...) end the search with `none`.
- Stopping: the command's cancel check, the time limit and `yield` reach the kernel calls through `kernel::Interrupt`. `yield` is true as soon as a newer command is queued (`Engine::queued_`); the search then answers `interrupted` at once. A preview therefore never waits for a search.
- The compute thread runs at a lower priority during the search (`core/thread_priority.hpp`, `THREAD_PRIORITY_BELOW_NORMAL` on Windows, nothing elsewhere).
- Crashes: steps before the searched one are never built. The searched step runs in `crash_note::Scope` as in the rebuild; the app does not ask when the preview reported `step_crashed`.

Tests: `engine/tests/unit/features/max_value_test.cpp` (MV1 to MV8: edge of a box and of a cylinder, shell, the place among two edges, offset inward with `allowed` and outward `unbounded`, interrupting and going on, time limit, cancel, cold cache, wrong paths). Every limit found is checked again: the rounded-down value builds, `invalid` fails.

## 47.3 App

- `app/src/model/max-value.ts`: `MaxValueService` (on the model as `maxValues`). The key of a search is `modelKey` of the document with the searched value set to 0, plus field, list, direction and tolerance: typing or dragging asks nothing new. One search at a time; one nobody watches any more is cancelled in the engine. After `interrupted` it goes on with the bracket after 150 ms, until 2 s of engine time per choice are used (`unknown`, reason `time`).
- `app/src/steps/common/use-max-value.ts`: `maxRequestOf` builds the request only when the shown answer is the preview of this step (`ModelSync.shownDocument()`), never on `step_crashed`; the value of the preview goes along as `knownValid`. `absentUnit` puts a missing quantity (the taper 0) into the searched step only.
- `app/src/steps/common/max-value-texts.ts`: rounding down to the shown digits (`shownLimit`), line and slider (`limitRow`, field type `limit` of the dialog frame, `ui/feature-dialog/LimitField.tsx`), the check while typing (`limitProblem`), tolerance a quarter of the last digit, the hole's slider without a maximum (`boundSlider`).
- `app/src/steps/common/use-limit-ui.tsx` and `LimitMark.tsx`: ring, line and label at `limit.point` while the value is too large, stands exactly at the maximum, or the pointer is on "Edge 3 limits".

Tests: `tests/unit/model/max-value-service.test.ts`, `tests/unit/steps/max-value-texts.test.ts`, `tests/e2e/specs/max-value.spec.ts`. Whether the view turns smoothly during the search is measured by the same spec with `HALFCUBE_PERF=1 node tests/e2e/run.mjs max-value --workers=1` (result in `_build/perf/<run>/max-value-smooth.json`).

## 47.4 More values, the sketch fillet, gaps (rest)

**Which values have a search.** One search per number along its own value, the other numbers of the step as typed:

| Dialog | searched | slider | `isolate` |
|---|---|---|---|
| Fillet, same radius | `sets[i].radius` | yes | `sets[i].edges` |
| Fillet, linear | the larger of the two end radii | no (line only) | `sets[i].edges` |
| Fillet, support points | the radius at the ends and the radius of each point (`sets[i].variable.points[k].radius`) | no | `sets[i].edges` |
| Chamfer | first distance (every kind), second distance (`distance2`), angle (`angle`, bound 89.9°, where the second leg `d1 · tan(angle)` grows with the angle, so it is well defined) | the first distance only | `sets[i].edges` |
| Draft | `angle`, with both sides `twoSided.angle2` (`down: "whenNegative"`) | the first angle only | `faces` |
| Extrude | `taper`, with two sides also `taper2` (`absentUnit: "deg"`, `down: "always"`) | one side without a second only | none |

Why the slider stays where it was: the key of a search is the document with the searched value set to 0, so the other fields of the step are part of the key. A slider on the second value would change the key of every other search at each step, and each would start over. The new values therefore get the line only (text, clickable "max."). The consequence, also in the user manual: the maximum of one number holds for the other numbers as they stand and is computed again as soon as another one changes (the second distance that fits a first of 8 mm is another than the one that fits 2 mm). Several numbers in one dialog are a flat list (`useMaxValues` with one search per entry; `useFieldLimits` in `steps/common/use-limit-ui.tsx` for dialogs with fixed fields); the mark in the view shows the place of the number the pointer or the too large value is at. The check sentences name the number ("Distance 2: Too large: …", with sets "Set 2: …", `namedProblem`); the room for them is in `limitReserve(…, names)`. The lines of the two-sided taper carry "Side 1:" / "Side 2:" in front (`LimitFieldSpec.lead`).

**Taper with a face as input.** There is none: the engine refuses taper, `taper2`, `distance2` and start offset for a face input (`engine/src/features/extrude.cpp:252`), and the dialog does not draw the rows. So no search has anything to do.

**Time limit.** `MaxRequest.budgetMs` (`app/src/model/max-value.ts`) is an additional field that is not part of the key and does not go into the protocol: for this request it replaces the 2 s of engine time per selection. The interface does not use it; `tests/unit/model/max-value-engine.test.ts` sets it to 20 s because the search there runs against the real engine under the load of the full test run, where the wall-clock limit of 2 s gave `unknown/time` twice. The assertion stayed the same (`found`).

**Fillet in the sketch.** The engine does not compute it: `planFillets` in `app/src/model/fillet-math.ts` is pure TypeScript geometry. `largestFilletRadius` bisects on the same plans: smallest probe (if the corner refuses it, the answer is `none` with the corner and the refusal), upper bound 1000 times the extent of the corner's curves (if it builds, `unbounded`), otherwise bisection (at most 48 tries, 80 ms). `corner` is the first corner that refuses the larger value (for "Corner 2 limits"). The tool (`screens/sketch/corner-tool.ts`, `modify/fillet.ts`) delivers it as `Tool.limit()`, the session as `SessionState.limit`, the card `SketchLimitCard.tsx` (line and slider under the hint line) writes into the tool's field through `session.setTyped`; a value is only set on a click.

**Gaps below the maximum.** `engine/tests/unit/features/max_value_gaps_test.cpp` (MG tests) scans fillets (box, ring, cylinder, L block), chamfers (equal, second distance, angle), shell, draft (inward, outward, second angle), offset and taper (one side, two sides, outward) on grids from 0.1 to 0.5 mm, 0.01 mm near the limit, and far above it up to 75 mm. Result: **no real gap**, that is no range where a smaller value fails although a larger one builds. Only single values that fail at a coincidence were found (example in the test: a plate with a hole whose edge is rounded with exactly 1.5 mm, because the arc only touches the neighbouring edge: `result_invalid`, 1.4999 and 1.5001 build). The interface says so honestly: the button stays "max.", its tooltip says "largest value found" and that a smaller value can still fail at a special place (the preview then names the reason). The same observation holds for the sketch fillet (`tests/unit/model/fillet-largest.test.ts`: two arcs, radius equal to the radius of one arc).

Tests: `tests/unit/model/fillet-largest.test.ts`, `tests/unit/sketch/modify-corner-tools.test.ts` (section "largest radius"), `tests/unit/steps/max-value-texts.test.ts`, `tests/unit/model/max-value-service.test.ts`, E2E `max-value.spec.ts`, `extrude.spec.ts` (taper), `sketch-modify-corner.spec.ts`.

# 48 Export of geometry: 3MF, STL, OBJ, STEP, IGES, DXF

The geometry formats run through the same dialog and the same path as the bill of materials (section 35.4). The engine builds the content from its last `model.sync` and answers the bytes; the page hands them to the main process, which writes them. The engine opens no path (chapter 43).

## 48.1 Protocol

Additive in protocol 10: the commands `export.bodies` and `export.sketch` (`protocol/parts/model/export.json`), the answer `exportResult`, the types `ExportBody` and `ExportedBody`, the constant `maxExportBytes` (256 MiB), the errors `export_failed` and `unknown_sketch` and the limit `exportBytes` of `LimitDetail.what` (`protocol/engine-protocol.json`).

| Field | Meaning |
|---|---|
| `export.bodies.format` | `step`, `iges`, `stl`, `3mf`, `obj` |
| `bodies[]` | `body` (id in the last `model.sync`, each at most once, or once per place, 52.6), `name` (at most 200 characters, no control characters; empty: the id), `color` (`#rrggbb`, sRGB), `component` (name of the component), `componentId` (id of the component: STEP groups by it, so two components of one name stay two assemblies; without it by name). The engine knows no names and colours: the app sends what the document holds. |
| `components[]` | Optional, the tree the bodies lie in: `id`, `name`, `parent` (id, absent at the top), each after the one it lies in, at most `maxComponentDepth` deep and `maxImportComponents` long. With it, STEP nests the assemblies, 3MF makes an object with `components` for each, OBJ writes the path as a group; STL and IGES do not use it. Without it the file is as before. |
| `quality` | `coarse` (0.1 mm / 20°), `normal` (0.02 mm / 10°, default), `fine` (0.005 mm / 5°): absolute chord deviation and angle, mesh formats only |
| `title` | Name of the file (the top component): STEP header, 3MF metadata, OBJ comment |
| `export.sketch` | `format: "dxf"`, `sketch`: id of a sketch step solved in the last `model.sync`; otherwise `unknown_sketch` with `revision` |
| `exportResult` | `file` (the bytes in the payload), `bodies[]` with `meshKey` (the app checks with it that the file has the shown state), `skipped` (mesh bodies STEP and IGES leave out), `triangleCount`, `entityCount`, `timeMs` |

Errors: `unknown_body`, `bad_message` (empty list, duplicate id, name, colour), `unsuitable_body` (STEP/IGES with mesh bodies only), `export_failed` (the writer failed, raw text in `detail`), `limit_exceeded` with `exportBytes` (after every body the size of the file is bounded from the counts of points and triangles, for STL, 3MF and OBJ, so a too large file stops before it is built), `cancelled`.

## 48.2 Engine

`engine/src/export/`, namespace `hc::exporting`; dispatch in `core/engine.cpp`. `export.bodies` reads the bodies through `Model::inspectContext` like the analyses, `export.sketch` the solved sketch through `Model::builtSketch` (`model.hpp`, from the last walk only).

- **Mesh** (`export_bodies.cpp`, `meshOfSolid`): on a copy (`BRepBuilderAPI_Copy`) so the display triangulation of the body stays; `kernel::meshSurfaces` as for the display, absolute, not parallel, with `kernel::Interrupt`; equal points merged, triangles of reversed faces turned, degenerate ones dropped. Mesh bodies take their own triangles.
- **STL** binary, header “HalfCube binary STL, units: millimetres” (never starts with `solid`), normals from the cross product. **OBJ** one `o` per body (with the tree: `g` with the path of its component), without MTL (the save dialog writes one file), so without colours. **3MF** (`export_mesh.cpp`) an own writer after the 3MF core specification (namespace 2015/02, `unit="millimeter"`), one `object` per body with its name (with the tree: one `object` of `components` per component, only for components that hold a body), colours as `basematerials` with `displaycolor`, packed with the engine's ZIP writer (`file/zip_writer.hpp`). No new dependency: OCCT 8 has no 3MF writer, and lib3mf would be a whole library for three XML files.
- **STEP/IGES** (`export_cad.cpp`): one XCAF document per file (length in mm), one shape per body with `TDataStd_Name` and surface colour (`XCAFDoc_ColorSurf`, sRGB), in STEP the bodies of a component under an assembly of its name, nested when the command names the tree (`addNested`). STEP: `STEPCAFControl_Writer` with `DESTEP_Parameters` (AP242 DIS, mm), header set afterwards (name, empty author and empty organisation, `HalfCube` as the system). IGES: `IGESCAFControl_Writer` (5.3, mm); the global section is set in full **before** the transfer (`igesHeader`): OCCT fills it from a template, and in one process only the first writer got a complete one, every later one an empty one with unit flag 0, so unit value 0 and `INF` as coordinates. Mesh bodies are left out (`skipped`).
- **Privacy of the headers:** OCCT's IGES template puts the login name of the operating system in as the author, the STEP header “Author”/“Open CASCADE”, the AP203 context user name and IP. AP242 does not use the AP203 context; author, company and file name are overwritten. The tests check that neither `USERNAME` nor `USER` is in a file.
- **DXF** (`export_dxf.cpp`): an own writer, R12 (`AC1009`) as text with CRLF. The header holds only `$ACADVER`, `$EXTMIN` and `$EXTMAX`: R12 has no unit variable (`$INSUNITS` came with R2000), the file is in mm and the manual tells the user. Lines, circles, arcs and free points exact (`LINE`, `CIRCLE`, `ARC`, `POINT`); ellipse, ellipse arc, spline, conic and text outlines as `POLYLINE` with at most 0.01 mm deviation (`GCPnts_QuasiUniformDeflection` on the edge from `sketchCurveEdge`, Bézier pieces of text through a bound of the second derivative). Construction geometry on the layer `CONSTRUCTION` (colour 8), projected geometry not. Why not OCCT: OCCT 8 has no DXF writer; R12 is the level laser and milling programs read for sure. Exact splines (`SPLINE` from R2000) would be the next step.

Tests: `engine/tests/unit/export/export_test.cpp` (read back with readers that share nothing with the writer: STEP with `STEPCAFControl_Reader` (volumes, names, colours, assembly, AP242, no login name), IGES with `IGESCAFControl_Reader` (sewn volumes, colours, three files in a row with a complete global section), STL with `RWStl` and the engine's mesh reader (triangle count, bounding box, closed, coarse < normal < fine), 3MF with the engine's ZIP reader (objects, names, colours, unit, closed), OBJ with `RWObj`, DXF as a group code sequence (count per kind, layer, arc, deviation of the ellipse), errors, the limit, the unchanged display triangulation, the writers on plain data).

## 48.3 App and main process

- `app/src/files/export-types.ts`: `EXPORT_FORMATS` in the order of the dialog (3MF, STL, OBJ, STEP, IGES, DXF, bill of materials), `MESH_QUALITIES`, `HC-EXPORT-007`.
- `app/src/export/engine-export.ts`: which bodies without a choice (`defaultExportBodies`: the shown ones, all when every body is hidden), the request with name, colour (`bodyLookOf`: appearance of the body or of its material) and component, the sketches on offer (`exportableSketches`: state `ok` or `warning`), `buildEngineExport` with the check of the answer (bytes inside the payload, `meshKey` equal to the shown one, otherwise `model_changed`) and the causes of `HC-EXPORT-007` (`no_engine`, `only_meshes`, `model_changed`, `sketch_failed`, `other`).
- `app/src/commands/builtin-export.ts`: `export.run` with `quality` (mesh formats only) and `sketch` (only and required for DXF); the engine is asked through `AnalysisService.request` (time limit of the analyses). The file name of a DXF file carries the name of the sketch.
- `app/src/screens/main/export-model.ts`, `ExportDialog.tsx`: starting choice (geometry: shown bodies; bill of materials: all), mesh quality as `Segmented`, for DXF the sketch list in the same row style as the formats (`ChoiceRow`), a line on unit and content for STEP, IGES and DXF, “N mesh bodies left out” after saving.
- `desktop/src/files/export-ipc.ts`: `checkContent` per format, limit `min(maxBytes, EXPORT_FORMATS[format].maxBytes)`.

Tests: `tests/unit/export/engine-export.test.ts`, `tests/unit/commands/export-commands.test.ts`, `tests/unit/screens/export-model.test.ts`, `tests/unit/files/export-ipc.test.ts`, `tests/unit/errors/error-catalogue.test.ts`, `tests/e2e/specs/export-geometry.spec.ts` (every format from the real program, the content of the files checked).

# 49 3D curves

A 3D curve is a step of its own in the timeline: a fixed curve in space that stays linked to its sources and is made anew at every rebuild. It has no body and no constraints of its own. Later steps take it whole as a path (sweep, pipe) or a rail (loft); it is never part of a profile.

## 49.1 Document and protocol

Additive in protocol 10, without a new protocol version; the new kind belongs to `documentFormat` 3 (3.14), older files need no conversion. Everything is in `protocol/parts/construction/curve3d.json`:

| Type | Content |
|---|---|
| `Curve3dFeature` | `type: "curve3d"`, `name`, `component`, `visible`, `definition` |
| `Curve3dDefinition` | union over `kind`: `intersection` (`first`, `second`: `Curve3dSurfaceRef`), `projection` (`curves`: sketch curves, `faces`: body faces, `direction`: `sketch` or `normal`), `edges` (`edges`: edges and sketch curves in the order chosen), `points` (`points`, at least 2; `closed` optional, then at least 3) |
| `Curve3dSurfaceRef` | origin plane, construction plane, plane of a coordinate system, body face or whole body |
| `Curve3dGeomRef` | `{ kind: "curve3d", step }`: the whole curve as a path, rail or centre line, a new variant of `GeomRef` |
| `StepStatus.curve` (`Curve3dShape`) | pieces (`Curve3dPiece`: `name`, `points` as a polyline in model coordinates, at most 2000 points, within 0.01 mm and 3 degrees), `chains`, `closed`, `length` |

Failures and reasons: `curve3d_empty` with the reasons `surfaces_miss` (an intersection that meets nowhere) and `projection_misses` (the curves miss every face); `reference_unsuitable` with `curve3d_points_coincide` (two points in one place, values `first`, `second`), `curve3d_pieces` (one curve is needed and it has several pieces) and `curve3d_separate` (in a chain, a curve of separate parts). Two planes as an intersection are refused by the engine with `bad_document` and by the app already in the command (`definitionFrom`, path `second`). A missing source goes through the usual broken references (9.9 in the user manual); a curve step that failed fails later steps with `upstream_failed`.

## 49.2 Engine

| File | Content |
|---|---|
| `engine/src/features/curve3d.cpp` | registration of the kind and the flow per kind |
| `engine/src/features/curve3d_ops.cpp`, `.hpp` | intersection (`BRepAlgoAPI_Section`), projection (`BRepProj_Projection` along the sketch normal both ways, `BRepOffsetAPI_NormalProjection` perpendicular to the faces), chain, spline through points (`GeomAPI_Interpolate`, periodic when closed), ordering the pieces into chains, names |
| `engine/src/features/curve3d_data.hpp` | the curve of a step as later steps read it |
| `engine/src/features/geom_ref.cpp`, `.hpp` | `Curve3dGeomRef` as a curve and as a chain |

Piece names: intersection `<step>:x:<faceA>+<faceB>` (a plane is called `plane`), projection `<step>:p:<sketch>/<curve>`, chain `<step>:e:<link>`, points `<step>:s`; several pieces of one name get `#1`, `#2` … by the position of their middle (x, then y, then z). An open chain runs from the end that comes first by x, y, z. When the kernel names no ancestor face for an intersection edge (for example the seam of a cylinder lying in a plane), `ancestorName` takes the face that touches the edge's middle within tolerance (`BRepExtrema_DistShapeShape`), the one with the smallest name if several do. That keeps the names of the faces a sweep along the curve makes stable when something before it changes.

## 49.3 App

| File | Content |
|---|---|
| `app/src/document/kinds/curve3d.ts` | check and references of the kind in the document |
| `app/src/steps/curve3d/` | `commands.ts` (`curve3d.create`, `curve3d.edit`, `definitionFrom`), `command.ts` (dialog state: kind, fields, direction, closed), `fields.ts` (fields per kind, the kind bar), `pick.ts` (what a click gives per field), `messages.ts` (messages, `HC-CURVE3D-*`), `Dialog.tsx`, `ui.tsx` (picking in the view, status line), `names.ts` (Intersection curve 1, Projection 1 …), `glyph.ts` |
| `app/src/screens/main/toolbar/curve3d.ts` | group `construct`, `rank` 68, an entry of the group menu (no button: the row has no room at a window width of 960 px), repeatable |
| `app/src/screens/main/tree-model.ts` | folder `folder:curves3d` (“3D curves”, `CURVES_FOLDER_ID`) with an eye; `eyeStepsOfRow` |
| `app/src/steps/common/chain-pick.ts` | `ChainRef` knows `curve3d`; `ChainWorld.curves` (`curve3dLookup`) turns it on. Sweep and pipe take the curve as a path, loft as a rail (`loft/loft-pick.ts`) |
| `app/src/viewport/three-curves.ts`, `construction-pick.ts` | drawing and picking: line type `curve3d`; start dot and direction arrow (`curveMarks`) only on a hovered or selected curve |

The line type `curve3d` is the 26th (chapter 40), weight 2.6 px; its colour per theme is `accent2` mixed 85 % with `text` and reaches at least 3:1 against `viewport` and `viewport2` (`tests/unit/viewport/curve3d-view.test.ts`, `tests/e2e/specs/curve3d-contrast.spec.ts`).

Depth: a 3D curve lies on the faces it is made from, often in the corner where one face rises from another. The sides of a fat line stand up to about 1 % of the depth in front of or behind the curve there (see `AXIS_DEPTH_SLOT`), and the rising face would cover half the line. Line, halo and marks therefore lie in the depth slot `CURVE_DEPTH_SLOT` (−2600, `viewport/depth.ts`): pulled towards the eye by the share the axes are pushed back. The price: a face less than 1 % of the depth in front of the curve does not hide it. A negative slot pulls; every other slot is 0 or more.

## 49.4 Tests

- Engine: `engine/tests/unit/features/curve3d_test.cpp` (every kind, names, chains, sweep, pipe and loft along a curve, failures), `registry_test.cpp`.
- App: `tests/unit/steps/curve3d.test.ts`, `tests/unit/viewport/curve3d-view.test.ts`, `tests/unit/model/curve3d-reasons.test.ts`.
- Against the real engine: `tests/e2e/specs/curve3d.spec.ts` (intersection, projection, edges and points, pipe along a curve) and `tests/e2e/specs/curve3d-contrast.spec.ts` (7 themes, light and dark).

# 50 Import: STEP, IGES, 3MF, STL, OBJ and hardening of the readers

A STEP, IGES, 3MF, STL or OBJ file comes into the document through **File › Import…**: the window reads the file, shows what is in it and takes it over only with “Import” (see 50.7). **File › Open…** hands a file that is no project to the same window. The protocol grew additively only (protocol 10, the document format stays 3); the window needed no protocol change and no engine change.

## 50.1 Paths and files

- **Desktop:** `desktop/src/files/file-service.ts` recognises an import file by the extension of the chosen path (`IMPORT_FILE_EXTENSIONS` in `app/src/files/types.ts`), reads it without a token and without a lock up to `maxImportBytes` and returns `{kind: "imported", displayName, bytes}` (`IMPORT_FILE_EXTENSIONS` includes `stl` and `obj`). The open window has a second filter for it. With `importOnly: true` in the request (`FileOpenRequest`, `parseOpenRequest`, never together with a token) the window shows only that filter, and what is chosen is always read as an import file, whatever its extension; this is how **Import…** chooses (`FileFlow.pickImport`).
- **App:** `app/src/files/import.ts` detects the format by **content** (`detectImportKind`, the same rules as `format_detect.cpp`, also for STL and OBJ; the extension does not count and only leads to a note, `extensionMismatch`) and builds the documents (`cadImportDocument`, `threeMfDocument`, `meshFileDocument`). Reading and the rules of the window are in `app/src/files/import-model.ts` (50.7), the window in `app/src/screens/main/ImportDialog.tsx`. `FileFlow.importFile` (from “Open”) hands the file to the window (`importDialog`, target “new document”), `FileFlow.importAsNew` replaces the document. Errors come as `HC-FILE-009` (no import format) and `HC-FILE-017` (the engine refuses, with reason or limit); `HC-FILE-018` is the limit of all mesh files together.
- **Engine:** `engine/src/exchange/` – `format_detect.cpp` (detection by bytes), `cad_reader.cpp` (STEP and IGES through XCAF), `iges_check.cpp` (column check before the IGES reader), `iges_source.cpp` (the IGES reader reads only from a named file: the bytes come through a named pipe), `shape_file.cpp` (shape file and `ShapeStore`), `fault_guard.cpp`. Commands: `cad.read` (file → shape file and body list) and `shape.load` (shape file into the engine, with checksum).
- **Step kind** `cadImport` (`protocol/parts/solid/cad-import.json`, engine `features/cad_import.cpp`, app `document/kinds/cadImport.ts`, `steps/cadImport/index.ts`).

## 50.2 The base step `cadImport`

It holds `checksum` (SHA-256 of the shape file), `source` (`step` or `iges`) and the list of bodies. The shape file is stored in the project as `shapes/<checksum>.brep` (`file/project_file.cpp`, `namedFiles`); layout: `HCSHAPE1`, u32 layout 1, u32 body count, then a BinTools compound. If it is missing, the step reports `shape_missing` and the app sends it with `shape.load`. Faces, edges and vertices are named `<step>:face:<n>` and so on in the order of `TopExp::MapShapes`; the face colours of the file become `faceAppearances`.

The step has **no history**: no recognition of features, no rebuilding of steps, no silent healing. Loose faces (typical for IGES) are joined with `BRepBuilderAPI_Sewing`; a closed shell becomes a solid and carries `sewn`, which is listed in the report. A body that `BRepCheck` finds fault with stays unchanged and gets the warning `import_invalid`.

**Switch for later steps.** Whether later steps may work on imported bodies is decided in a single place: `engine/src/features/imported_bodies.hpp`, `kLaterStepsWorkOnImportedBodies`. Set to `false`, `Rebuild::body()` (`model/model.cpp`) no longer hands out such bodies and `missingBodyProblem` (`features/feature.cpp`) reports `reference_unsuitable` with a message of its own. The app has no counterpart for it yet.

**Assemblies** become components (50.8). The reader converts units to millimetres (`XCAFDoc_DocumentTool::SetLengthUnit`).

**3MF** takes the mesh path: `mesh/threemf_reader.cpp` on the own `zip_reader`; `mesh.load` returns `parts` (one per build item) and, when an item is put together from several objects, `pieces` with the `components` they lie in; the part numbers of the pieces follow those of the parts, so steps of older documents keep their meaning. The app makes one `meshImport` step with `part` per piece, or per part when there are no pieces (in a group when there are several). Meshes stay pure meshes.

## 50.3 Limits

| Constant | Value | Effect |
|---|---|---|
| `maxCadFileBytes` | 256 MiB | Largest STEP or IGES file, checked before reading |
| `maxShapeBytes` | 256 MiB | Largest shape file |
| `maxImportBodies` | 2000 | Bodies per import, parts per 3MF file |
| `maxImportFaces` | 500,000 | Faces of all bodies together |
| `maxImportAssemblyDepth` | 32 | Nesting of assemblies and 3MF components |
| `maxImportComponents` | 10,000 | Places of assemblies and parts together, every occurrence counted |
| `maxXmlDepth` | 64 | Nesting in the XML of a 3MF file |

The 3MF reader refuses DOCTYPE, unknown entities (also in text), self-references and unsupported required extensions. The path check of the zip reader (absolute paths, `..`, drive letters) also applies to 3MF.

## 50.4 Memory faults in the kernel's readers

The kernel's readers (STEP, IGES, BinTools) crash with an access violation on some changed files. On Windows `exchange::runGuarded` (SEH) catches access violations, bounds errors, division by zero, misalignment, illegal instructions and stack overflow and turns them into `cad_unreadable` with the detail "memory fault …". After that the memory is no longer trusted: the engine sends the answer and ends itself (`Engine::runNext` checks `exchange::kernelFaulted()`), and the app's session starts it anew.

An IGES reader fed wrong columns damages the heap without failing at once. So `iges_check.cpp` checks the fixed record structure first (80 characters, section letter, sequence number, number fields in the directory section, back pointers of the parameter records). A file that does not fit is `cad_unreadable` (`syntax`) with record and column; nothing is repaired.

## 50.5 Fuzzing

`engine/tests/fuzz/fuzz_main.cpp` (target `halfcube-engine-fuzz-tests`, CTest `engine-reader-fuzz` with 150 inputs per kind). Deterministic (seed 20261214): bit flips, edge values, truncation, erasing, repeating, huge numbers in text and as 4-byte values. Kinds: `step`, `iges`, `iges-inplace` (only changes that keep length and lines, so the parser behind the column check is reached), `3mf`, `stl-binary`, `stl-text`, `obj`, `project`, `shape`, `steps`, `detect`, and `places` and `places-inplace`: measuring, overlaps, sections and export with bodies at several places (`at`, 52.6), sent to a whole engine as lines of JSON; an answer `internal` fails the run. Each input has 10 s with cancel; a watchdog ends after 30 s and prints the stack of the hanging thread (Windows). The dates in the STEP and IGES files the run starts from are replaced, so a seed gives the same inputs on every day.

Each kind runs in a child process. After a caught memory fault the child ends like the engine, and the parent goes on with the next input in a new child. A child that ends without its report (crash or hang) fails the run. Usage: `halfcube-engine-fuzz-tests [inputs per kind] [seed] [kind]`; `HC_FUZZ_TRACE=1` names every input, `HC_FUZZ_DUMP=<folder>` writes the current input to `<kind>-current.bin` and keeps the one that ended a child as `<kind>-<seed>-<number>.bin`.

**Two hangs of the STEP reader, both inside the kernel and out of reach of a cancel:**

- *An entity number that is there twice* (`#337=` in two lines). Only then does the reader (`StepData_StepReaderData::SetEntityNumbers`) run a second search, over arrays whose end it never fills, so what it does depends on what was in the memory before: usually nothing, sometimes an endless loop or a read outside. Reading the same file in a fresh engine shows nothing. `exchange/step_check.cpp` looks for such numbers first and refuses the file (`cad_unreadable`, `syntax`, with the number); the standard allows each number once. Fixture: `tests/fixtures/engine/step-number-twice.stp`.
- *An edge with a broken curve in the plane of its face.* `ShapeAnalysis_Curve::Project` cuts it into points without end. No check sees that beforehand. The time limit of `cad.read` (`CAD_READ_TIMEOUT_MS`) or the cancel of the user ends the engine, which starts again: `EngineCrashedError` with the name of the command. Fixture: `step-endless-edge.stp`, test `tests/unit/engine/cad-read-endless.test.ts`. A long fuzz run can still report this one.

## 50.6 Tests and open points

- Engine: `engine/tests/unit/exchange/cad_import_test.cpp` (detection, round trip of STEP and IGES through the own export, assemblies, units, column check, shape file, `cad.read`/`shape.load`/`model.sync`, limits, project file), `threemf_test.cpp`, `registry_test.cpp`.
- App: `tests/unit/files/import.test.ts` (detection, documents, handing over from “Open”, `importAsNew`), `tests/unit/files/import-model.test.ts` (units, size, target, content, report), `tests/unit/screens/import-dialog.test.ts` (the drawn window), `tests/unit/model/meshes-shapes.test.ts`, `tests/unit/files/file-service.test.ts` and `files-ipc.test.ts` (`importOnly`).
- E2E: `tests/e2e/specs/cad-import.spec.ts` (STEP and 3MF through the open path, STEP in inches, STL without a unit, extension and unreadable file, dropping onto the window), `tests/e2e/specs/mesh-import.spec.ts` (mesh files through the window); the helpers are in `tests/e2e/support/import.ts`.
- **Open:** `iges_source.cpp` and `fault_guard.cpp` have only a simple branch on Linux (FIFO, no catching of signals), both untested. The STEP parser does not react to cancel. Later operations on a crafted shape file can still crash the sandboxed engine (then the restart applies). The base step has no symbol and no dialog of its own yet; there is no reimport. Parts that occur several times in a STEP file become occurrences when the nesting is kept (52.6); in IGES and 3MF files, with the nesting dissolved and with too many places or levels they become separate components. “Open” asks about unsaved changes before the file window comes, even when an import file is chosen afterwards; the window then does not ask again (`confirmed`).

## 50.7 The window “Import”

**Ways in.** The command `import.open` (`commands/builtin-document.ts`, service `FileService.importFile`, menu entry `FILE_MENU.import` above “Export…”, search through `MENU_GLYPH`) chooses a file (`FileFlow.pickImport`) and opens the window through the window event `OPEN_IMPORT_EVENT` (`materials/dialog-events.ts`, `showImportDialog` in `files/host.ts`). The host `ImportHost` hangs in the main window; it refuses while a dialog, a sketch or a running change holds the document (`workspace.claimBlock`). `ImportDrop.tsx` listens for files dropped onto the window, checks the size against the larger of the two file limits (`HC-FILE-002`) and calls the same. The start page (“Open or import”) uses the open path: a project is opened, everything else comes into the window with the target “new document”.

**Rules without a surface** (`files/import-model.ts`, tested in `tests/unit/files/import-model.test.ts`): `readImport` reads by format (STEP and IGES through `readCad`, 3MF through `readParts`, STL and OBJ through `read`) and returns a union `ImportRead`. `fileUnitOf` and `unitOfRead` turn the reader's text (“INCH”, “MM”) into the unit with the factor `MM_PER_FILE_UNIT`; a file that names a unit has been converted to millimetres by the engine already, so the window shows only unit and factor (“Inches, times 25.4”) and the size in both units. For STL and OBJ (no unit in the file) `suggestedMeshUnit` suggests millimetres (metres only if the mesh would be tiny otherwise, `guessUnit`); the choice `MESH_UNIT_CHOICES` (mm, cm, m, in) goes into the step `meshImport` as `unit`; `sizeText` and `sizeWarning` (over 1000 mm, or under 2 mm in every direction) give the size line. `defaultTarget` and `isEmptyUnsaved`: the open document is the target, an empty, never saved document is replaced. `contentOf` lists the bodies, `reportOf` turns what the engine reported into the list “Found while reading” (`ReportEntry` with tone, text key and values; only what the engine delivers, without line or position data), `joinedFaces` says whether faces were joined (then the text under the list says that only this was changed). `buildImport` builds the document from the open one or from an empty one (ids come from `max(doc.nextId, store.nextIdValue)`); the step is **one** commit (`store.commit`, one step back) or, for “new document”, `FileFlow.importAsNew`.

**The window** (`ImportView` draws from props only, `ImportDialog` holds state and engine calls): two columns like the window “Export” (`size="xl"`, `SectionHead`, `ChoiceRow`), on the left file, target, unit and size, on the right content, structure and the list. All rows have fixed heights, so nothing moves when a choice changes. The checksum of the mesh that was read is held with `ModelMeshes.hold` while the window is open. The switch `MESH_IMPORT_READY` (`steps/meshImport/ready.ts`) is `false`: the tool “Insert mesh” and its group “Insert” are gone from the toolbar, the step `meshImport` and its edit dialog stay. Texts: `translations/{de,en}/steps/import.json` (`steps.import.*`) and `translations/{de,en}/commands.json`.

**Limits of this state.** Nothing is recognised, repaired or turned back into steps: the report says only what the engine reported. Mesh files stay mesh bodies.

## 50.8 Assemblies become components

**Engine.** `cad.read` answers `components` (name, parent, `repeated`), and each body names the one it lies in (`component`); `exchange/component_tree.hpp` collects them, drops empty ones and orders them parents first. An assembly is a component; a part inside an assembly is one too, because other programs keep every part as a file or component of its own. In a file HalfCube wrote itself (known by the header's originating system) a part with one solid is a body of its assembly, so the tree comes back as it was. `repeated` marks every further place of the same assembly or part.

**Safety.** A few assemblies that each hold the next one twice are a few kilobytes of file and 2^n places, and the kernel places each of them while translating. `exchange/reference_count.cpp` therefore counts the places from the references alone, each thing once, before the translation: products and mapped shapes in STEP, subfigures and groups in IGES. More than `maxImportComponents` places, more than `maxImportAssemblyDepth` levels or a circle are `limit_exceeded` (`importComponents`, `assemblyDepth`). A file that simply holds many single shapes is not refused by it.

**App.** `files/import-tree.ts` holds the rules without a surface: `planComponents` turns the tree of the file and the choice of the window (`IMPORT_LAYOUTS`: `keep`, `one`, `flat`) into new components below the target, with names that fit (unique among siblings, at most 64 characters) and folded into the lowest possible level where the tree would be deeper than `MAX_COMPONENT_DEPTH`; `placeBodies` puts the bodies in. A single top assembly becomes `root` itself in a new document. `files/import.ts` builds the document with them, everything in one undo step.

Tests: `tests/unit/files/import-tree.test.ts`, the assembly cases in `cad_import_test.cpp`, `threemf_test.cpp` and `export_test.cpp`, and `tests/e2e/specs/component-exchange.spec.ts`.
## 50.9 References to other files

A STEP or IGES file can point to parts that are kept in other files. The engine reads only the bytes it is given and no file beside them. `engine/src/exchange/external_references.*` counts the references for the report and takes them away from the kernel; `cad_reader.cpp` calls the functions after parsing and before anything is translated.

**STEP (`dropStepReferences`).** `STEPCAFControl_Reader::Transfer` opens the files a STEP file names by itself, by the path in the file (network paths included), and has no switch for it. The kernel finds them only through `STEPConstruct_ExternRefs`, and it builds that list from two kinds of entries: `PRODUCT_DEFINITION_WITH_ASSOCIATED_DOCUMENTS` and `APPLIED_DOCUMENT_REFERENCE`. Every other way to name a file (`DOCUMENT_FILE`, `APPLIED_EXTERNAL_IDENTIFICATION_ASSIGNMENT`, `EXTERNAL_SOURCE`, the document of another product) is only followed from one of these two. So the function takes the documents out of these two, lets the kernel work out its reference graph again (`ComputeGraph`) and then asks the kernel itself. If its list still leads to a document, the file is refused (`cad_unreadable`, `syntax`) instead of translated. Every named file is counted once; a name nobody filled in does not count.

**IGES (`countIgesReferences`).** The kernel's IGES reader opens nothing but the file it is given. The reference kinds (`IGESBasic_ExternalRefFile`, `…FileName`, `…LibName`, `…ReferenceFile`) are only counted.

**Answer.** `cad.read` gives the number as `otherFiles` (only when greater than 0, never the names). When the file has no solid and no closed shell and only references, it is `cad_unreadable` with the reason `otherFiles`. In `files/problem.ts` the app turns that into the field `onlyOtherFiles` of `HC-FILE-017` and shows the text `textOtherFiles` of `e017` instead of the general one; the window's report has the line `otherFiles` (“References to other files: N”).

Tests: `engine/tests/unit/exchange/external_references_test.cpp` (relative and absolute paths, `\\server\share\name` connects to nothing, every file once, a file made only of references, IGES).

## 50.10 Files the kernel looks for by itself (`CSF_*`)

OCCT looks for files of its own that this program neither ships nor needs: message texts (`XSTEP.us`, `SHAPE.us`, in the folder `CSF_XSMessage` and `CSF_SHMessage` name, else in the current folder), resource and unit tables (`CSF_<name>Defaults`, `CSF_<name>UserDefaults`), and where `CSF_DEBUG_BOP` is set it even writes the shapes of a boolean operation that went wrong into that folder. The variables are those of any other program on the computer that uses OCCT, so they can lead anywhere, also into a network.

`hc::kernel::keepKernelFromFiles` (`engine/src/kernel/kernel_files.*`) removes them from the process environment at the start: every variable that begins with `CSF_`, and `CASROOT` (Windows does not tell names apart by case), in the C runtime's copy and in the process environment. Then it registers the messages the kernel would otherwise load from a missing file (`XSTEP_1`, `ShapeFix.FixSmallSolid.MSG0`); they are only its own protocol lines, which the program shows nowhere. It is called once in `main_native.cpp`, before the first use of the kernel and before other threads exist. Every other variable stays, also one with a similar name.

Test: the last case in `engine/tests/unit/exchange/external_references_test.cpp` (the variables are gone, others stay, no message file is missing).

## 50.11 Inserting a project as a component

**File › Import…** and dropping a file take a `.hcube` file too. The open window names it in its filter only with `importOnly`; `IMPORT_FILE_EXTENSIONS` does not include it, or **Open** would read a project as an import file. `ImportDialog.tsx` reads it with `FileFlow.readProject` (the same path and the same errors as opening, older formats are upgraded) and shows the parts from `ImportProject.tsx`. The document format does not change.

**Three layers:**

- `document/renumber.ts`: `renumberDocument` is a pure function. It walks the document by its **schema**, not by its text: every text field has a role (`fieldRole`: id, component, material or appearance, name with ids inside, formula, text). A field without a role throws, and a test goes over all text fields of the schema. **A new step kind with a new id field makes this test fail until the field is in `ROLES`.** The occurrences of the file (52.5) come along: what lay in its top component lies in the new one afterwards.
- `files/insert-project.ts`: `planInsertProject` builds the new document or names the reason why it cannot be done (`InsertRefusal`). A pure function too. The part from a file (52.17) uses its two halves as well: `embedProject` adds the content, `settledPlan` does everything the store would do with the commit and checks the result.
- `files/insert-project-run.ts`: `insertProject` lets the engine build the result once as a preview and takes it over only if the engine accepts the document. It is **one** commit, so one undo step.

**A mark instead of a higher number.** Every id gets the same mark between its letter and its number (`markOf`: a number from `nextId` in the letters a to y, with `z` at the end). The engine orders names as text and by letter and number, and the names and directions of edges depend on that order. A mark at the same place leaves both orders as they are, so the same geometry with the same names is made. A higher number would not do that: `f9` and `f10` change places as `f109` and `f110`. Dimensions keep their form `d<number>`, because formulas name them that way, and get new numbers.

**What other code may rely on:** Everything inserted lies under exactly **one** new component. It is closed: no step in it refers to anything outside, and nothing outside refers into it. Tests check both.

**Rules.** Steps go where a new step would go (`insertionIndex`); if the rollback marker stands inside a group, they join it. What stands behind the marker of the file comes in suppressed. Parameter names that are taken get `_2`, `_3`; formulas follow through `renameInText`. If the length units differ, `withUnitsWritten` makes the formulas independent of the document unit: bare numbers get the unit, and a rounded length becomes a rounded number (`round(a)` becomes `round(a / 1 mm) * 1 mm`), because `round`, `floor` and `ceil` round lengths in the document unit. Angles are always rounded in degrees and stay. If a formula gets longer than allowed by this, the file is refused with the name of the formula. Only materials and appearances that are used come along, equal ones are shared. Mesh and shape files are named by their checksum and need no new names. Parts from files inside the file stay parts of their files (52.17); their `folder` goes, and their materials are never shared. Settings, views and analyses are not taken over; selection sets only as long as the document has at most 100. Checked before any change: depth, number of materials and appearances, size of the history, entries of the project file, size of the mesh files, the document check and all formulas.

**Older program versions** with the same file format open and compute such a document correctly. Only single curves of inserted sketches cannot be clicked in the view there, because the number behind the mark is not read.

Tests: `tests/unit/document/renumber.test.ts`, `tests/unit/files/insert-project.test.ts`, `tests/unit/engine/insert-project-engine.test.ts` (the published parts, every step kind and older formats into an empty document, twice and into itself, against the real engine), `tests/e2e/specs/insert-project.spec.ts`.


# 51 3D printing: 3MF to the slicer

“3D print” writes the chosen bodies as 3MF (the export's file, chapter 48, without the tree of components: `nested: false`, so every body is an object of its own in the slicer) into a cache folder of its own and starts the chosen slicer with it. Print preparation (orienting, supports, slicing) stays in the slicer. The document does not change; none of the commands makes an undo step.

## 51.1 Path and split of responsibility

1. The page asks the main process for the state (`print.state`): slicers found, the chosen one, the cache folder. The first time, the main process looks for slicers once.
2. If none is chosen, the page asks (dialog “Which slicer?” or “No slicer found”) before anything is built.
3. `print.run` builds the file with `buildEngineExport({ format: "3mf" })` (the same `meshKey` check as the export) and hands the bytes with the document name to `print.send`.
4. The main process makes the file name from it, writes atomically (`writeFileAtomically`) into `userData/print-cache` and starts the program with the path as the only argument.

The page **never** names a program or a path: a slicer is an id (`bambu`, `orca`, `prusa`, `custom`). Only what the main process found itself or what the user picked in the main process's native file dialog has a path. This is remembered in `userData/print-slicer.json` (`print-store.ts`, version 1, strictly checked), not in the settings the page can write. The page stores only the mesh quality (`settings.printQuality`, default `normal`).

## 51.2 Finding the slicers (`desktop/src/print/slicer-detect.ts`)

- **Look once, then remember.** It looks again only while the last look found nothing and no own program is chosen, or on “Search again” (`print.rescan`).
- **Windows:** the uninstall entries (`HKLM`, `HKLM\…\WOW6432Node`, `HKCU`) through `%SystemRoot%\System32\reg.exe query <root> /s` (`execFile`, no shell, arguments as an array, 15 s time limit). If `DisplayName` matches (`^bambu\s*studio`, `^orca\s*slicer`, `^prusa\s*slicer`), `InstallLocation` and the folders of `DisplayIcon` and `UninstallString` are searched for the program file. After that the standard folders (`ProgramW6432`, `ProgramFiles`, `ProgramFiles(x86)`, `%LOCALAPPDATA%\Programs`) with the usual sub-folders. A slicer counts as found only when its program file exists.
- **Program files:** `bambu-studio.exe`, `orca-slicer.exe`, `prusa-slicer.exe` (the `OUTPUT_NAME` of the slicers' sources; OrcaSlicer's CPack settings also name the folder `OrcaSlicer` and the uninstall key). The installers of Bambu Studio and PrusaSlicer are not part of their sources; their folders therefore come from the uninstall entry, the standard folders are only a fallback.
- **Linux and macOS:** no search (`detection: false` in the state, the page says so). TODO when these platforms are taken up: AppImage, Flatpak and `/usr/bin` on Linux, `.app` bundles on macOS (started through `open -a` there, not as a file). “Choose another program…” works everywhere.
- `reg.exe` writes in the OEM code page: paths with characters outside it arrive garbled, the `isFile` check then fails, and the slicer is looked for in the standard folders.

## 51.3 Starting the program (`desktop/src/print/launcher.ts`)

`spawn(program, [file], { shell: false, detached: true, stdio: "ignore", cwd: dirname(program), windowsHide: false })`, `unref()` after the `spawn` event; the answer comes as soon as the process exists or the system refuses (`error`, also a synchronous throw). The environment loses `ELECTRON_*` and `NODE_OPTIONS` (`ELECTRON_RUN_AS_NODE` would make another Electron program run as Node). Nothing brings the slicer's window to the front, nothing waits for it to end. On Windows an own program must be an absolute path to an `.exe` (`isProgramPath`): `.bat`/`.cmd` would need a shell. The document name never goes through as an argument, only the file name made from it inside the own folder.

## 51.4 Cache folder (`desktop/src/print/print-cache.ts`)

- **File name** (`printFileName`): the document name without `.hcube`; control and direction characters and the characters Windows refuses become `_`, white space is collapsed, at most 100 characters, no dot, dash or blank at the start (a program could read `-x.3mf` as an option), no dot or blank at the end, device names (`CON`, `LPT1` …) get `_`, fallback `HalfCube`. `isPrintFileName` checks a name the page sends to be shown.
- **Clean-up** at start (`removeOldFiles`, older than 30 days) and “Empty” (`removeAllFiles`): only plain files directly in the folder, via `lstat` (never following a link or junction), nothing when the folder itself is not a real folder.

## 51.6 Saved steps: storage (`desktop/src/steps/steps-store.ts`, `steps-main.ts`)

Derived from the cache above (`removeAllFiles` is shared). The page never names a file to the store.

- **Place:** folder `saved-steps` below the folder for session data of Electron (`SAVED_STEPS_FOLDER`; installed `%LOCALAPPDATA%\HalfCube\session\saved-steps`, see `sessionDataDir` in `engine-path.ts`). One file per document and display accuracy, ending `.steps`.
- **Name:** HMAC-SHA-256 over accuracy and document id with the key of the folder, 40 hex characters. No name of a document or folder is visible.
- **Protection:** every file is encrypted and sealed with AES-256-GCM. The key (32 random bytes, file `key`, rights 0600) is made once per folder. Sealed with it are the name and an identifier of the engine (SHA-256 over the program and the libraries next to it by name, size and time). A file that was cut off, changed, renamed, copied from another computer or written by another engine does not open, is deleted, and the document is computed as always. A program that also reads the key could write a file of its own; so the engine checks everything again (7.3.1) and runs in the sandbox (43).
- **Writing:** never onto something that is there (`open` with `wx`, rights 0600), first `.tmp`, `sync`, then rename. Encryption runs in pieces of 8 MiB with a pause between them. Nothing is written when the bytes are empty or larger than `maxSavedStepsBytes`, when less than 2 GiB would stay free, or when the folder is a link (`lstat`; a junction too).
- **Reading:** the file is taken aside (`.open`), read and checked; if the engine takes the bytes it is put back (`done(true)`), otherwise deleted. So a file the engine choked on is never given to it twice.
- **Limits:** all files together at most 2 GiB (`STEPS_FOLDER_LIMIT`; what was not used for longest goes first); at program start (`tidy`) files not used for 90 days go, and half-written ones (`.tmp`, `.open`) after an hour.
- **Page and host:** before the first rebuild of a document the app says `loadSteps` (`bridge.ts`), and the host (`desktop/src/engine-host.ts`) gives the engine the bytes ahead of everything the page sends after that. The app says `saveSteps` (`ModelSync.planSaving`) when the computing since the last time has cost at least `SAVE_STEPS_AFTER_MS` = 1500 and nothing came from the engine for `SAVE_STEPS_IDLE_MS` = 3000, only for a committed state. If the engine is too busy, the host asks again after 3 s. The page never sees the bytes.
- **Setting:** row "Remembered calculations" on the Graphics tab (`SavedStepsRow.tsx`; IPC `IPC_STEPS_STATE` and `IPC_STEPS_CLEAR`, only from the program's own window). "Empty" deletes everything including the key (`clear`) and counts the clearings, so nothing asked for before is written after it. If that fails, `HC-STEPS-001` appears ("The remembered calculations could not be deleted completely") with the system code and text; the documents are not affected.
- **Uninstalling:** every uninstall removes the folder, whatever the box of 36.7 says, because everything in it can be computed again. Velopack's hook in `installer/app/entry.cjs` calls `remove-saved-steps.cjs`; it runs when uninstalling through the setup and through "Apps" in Windows. The setup cleans up after it with `SessionCleanup.cs`. Both delete only the file names of the store and follow no link; an error does not hold up the uninstall. An update deletes nothing. Checked in temp folders, not with a real uninstall.

## 51.5 IPC (`desktop/src/print/print-ipc.ts`, `app/src/print/print-types.ts`)

Seven channels, each only from the main frame of the own page (`isTrustedFrame`), every argument checked again in the main process as in `files-ipc.ts` (`refuseUnknownKeys`, `parseText`):

| Channel | Argument | Answer |
|---|---|---|
| `print-state` | none | `PrintState` (`detection`, `slicers` with id, name, path for display, `chosen`, `cacheDir`) |
| `print-choose` | `{ slicer }` (known id, else `TypeError`) | `PrintState` |
| `print-pick` | `{ labels }` or nothing | `picked`, `cancelled` or `refused` (no `.exe`, file missing) |
| `print-rescan` | none | `PrintState` |
| `print-send` | `{ bytes, documentName, slicer? }`: `Uint8Array`, not empty, at most 256 MiB, starts with `PK\x03\x04`; name at most 200 characters | `sent`, `choose`, `none` or `error` with `PrintError` |
| `print-reveal` | `{ target: "folder" }` or `{ target: "file", fileName }` | `ok` or a message; the name must pass `isPrintFileName` and be in the folder |
| `print-clear` | none | `cleared` with a count, or `error` |

A second `print-send` of the same window while the first runs is refused.

## 51.6 Error codes

| Code | Case |
|---|---|
| `HC-PRINT-001` to `-005` | Writing into the cache folder: no space, no permission, invalid path, file in use, other reason (mapped from `HC-FILE-010` to `-014` of `classifyWriteError`; when the slicer holds the last file open, that is “in use”) |
| `HC-PRINT-006` | Start failed (program file missing: `ENOENT`, or `spawn` refuses); the file is written, the message names both paths |
| `HC-PRINT-007` | File not built (engine, `meshKey`, too large) or not handed over |
| `HC-PRINT-008` | “Empty” could not delete everything |

Texts: `app/src/print/print-model.ts` (`printFailureText`), `translations/{de,en}/steps/print.json` (`steps.print.error.e00N`).

## 51.7 Page

- `app/src/commands/builtin-print.ts`: `print.open` (window event, dialog “Bodies and quality”), `print.run` (`bodies?`, `quality?`, `slicer?`, `documentName?`; without a chosen slicer `{ sent: false, reason: "choose" | "none" }`, without building anything).
- `app/src/print/PrintButton.tsx`: split button on the right of the toolbar's tab row (`Toolbar` → `tabRowEnd`, takes no width from the tool row); the arrow's menu with “Open in”, “Choose another program…”, “Bodies and quality…”, “Settings…”. Symbol: Tabler “printer” (`ui/glyphs/print.ts`).
- `app/src/print/PrintHost.tsx`: window event `<slug>:print` (`print-events.ts`), the three dialogs, the notices at the bottom right (after sending with the hidden bodies left out and, for Bambu Studio, the note about the colour mapping; failures with `ErrorNotice`). “Save 3MF…” is `export.run` with `format: "3mf"`.
- `app/src/print/PrintSettings.tsx`: tab “Printing” (`settingsTabs`: `print`).
- `app/src/print/print-runtime.ts`: the last known state for button, menu, dialogs and settings.
- File menu: entry `print` → `print.open` (`files/menu-model.ts`), and through it in the command search.

Deliberately not: no per-object list with an assignment to programs, no assignment of nozzles or AMS slots, one colour per body, no print preparation.

## 51.8 Tests

`tests/unit/print/slicer-detect.test.ts` (fake registry and fake file system), `print-cache.test.ts` (file name, clean-up only in the own folder, links and sub-folders stay), `print-service.test.ts` (look once, the first send asks, write and start failures with codes, own program, show, empty), `print-ipc.test.ts` (foreign frames, unknown fields, no path, ZIP check; start with a stand-in for `spawn`: no shell, arguments as an array, detached), `print-commands.test.ts`; `tests/e2e/specs/print.spec.ts` (960 px, German and English). **No test starts a real slicer:** every E2E launch sets `HALFCUBE_PRINT_PROGRAMS_DIR` (searched only there, never in the registry) and `HALFCUBE_PRINT_SPAWN_LOG` (instead of a start, one JSON line with program, arguments and options); both apply only to unpackaged builds and only with an absolute path.

Open: a run with real Bambu Studio, OrcaSlicer and PrusaSlicer (installer folders, behaviour with the handed file); the program file of PrusaSlicer 3.0 is not checked.

# 52 Components

A component is a place bodies and steps belong to. Components form a tree with `root` at the top. They never change the geometry and never the order of the steps: there is one timeline for the whole document. A component can lie at several places (occurrences, 52.5); the program has no controls for it yet. There are no joints.

## 52.1 Data model

`HalfCubeDocument.components` is a flat list with `root` first. Ids start with `h`. All new fields are optional, and absent is the normal case.

| Field | Meaning |
|---|---|
| `Component.parent` | Id of the component it lies in. Absent: directly below `root`. `root` has none, nor has a component with occurrences (52.5). |
| `Component.color` | Number of the colour in the colour row of the theme (0 to 63 in the schema, 12 colours in the app). Absent: automatic. The document never holds colour values. |
| `Component.hidden` | `true`: the eye of the component is off. It hides everything in it and below it; the eyes inside stay as they are. |
| `Body.place` | Place of the body among the bodies of its step, from 0 (52.2). |
| `Feature.component` | Component of the step. The field has existed since version 1; up to version 3 it always was `root`. |

The rules are checked by `componentProblems` (`app/src/document/components.ts`) and by `checkComponentTree` with `checkBodyPlaces` (`engine/src/model/document.cpp`): known parents, no circle, at most `maxComponentDepth` (32) levels below `root`, every step in a known component, complete places. Equal names among siblings are refused by the commands only, not by the check of the file.

`app/src/document/components.ts` answers every question about the tree: `parentOf`, `childrenOf`, `componentPath`, `subtreeIds`, `bodiesInSubtree`, `stepsInSubtree`, `componentOfBody`, `hiddenComponentIds`, `hiddenBodyIds`, `componentColors`. `component-steps.ts` beside it tells which components a step touches (`componentsOfStep`) and which bodies it is there for (`servedBodies`).

**A component as a target means the whole subtree.** Transparency, material, the eye of the bodies, isolating, copying, removing and the analyses mean the component and everything below it; `root` is therefore the whole document. Whether a body is shown is always answered by `hiddenBodyIds`, never by `Body.visible` alone.

## 52.2 The order of the bodies of a step

A step with several bodies (pattern, mirror, copies, split) gives its k-th result to the k-th body. While all of them lie in one component, its list says which one is the k-th. When they lie in several, no list says it any more; each of them then has `place`. Without this rule a moved body would silently get the shape of another one.

- **`bodiesOfStep(components, stepId)`** returns the bodies of a step in the right order. Never search the lists themselves.
- **`settleBodyPlaces`** runs with every `commit` of the store (`store.ts`, after `settleStepGroups`): it gives out places as soon as the bodies of a step are spread, closes gaps, and drops the places as soon as all are together again.
- **`replaceStepBodies`** (`kinds/reconcile.ts`) leaves existing bodies in their component; new ones go to the component of the step, not to the active one.

## 52.3 What the engine gets

`withoutComponents` turns the document into what the engine builds: one component `root` with all bodies, ordered by step and place, and every step in it. `forEngine` (`engine-input.ts`) applies it to `model.sync` and `model.maxValue`, and `model-sync.ts` compares the same version. Creating, renaming, nesting, colouring, hiding and moving therefore give the same input, and no request is sent. The project file holds the whole document with the tree; the app checks the tree of an opened file (`documentProblems`). When the engine itself is given a document with several components, it wants the bodies of a step in the order of their places and refuses any other with `bad_document` instead of swapping shapes.

## 52.4 Active component and commands

The active component belongs to the window, not to the document: `DocumentStore.activeComponent`, `activateComponent(id)`, `subscribeActive`. After loading it is `root`, and also when the active component disappears. A new step takes it through `newStepBase(store)` (`model/doc-edit.ts`); `withBody` puts a new body into the component of the step that makes it. `tests/unit/document/active-component-scan.test.ts` allows `ROOT_COMPONENT` in a few files only.

The commands are in `commands/builtin-component.ts`, the rules as pure functions in `model/component-edit.ts`. Every command is exactly one undo step, except `component.activate` (none).

| Command | What it does |
|---|---|
| `component.create` | Makes a component in `parent` (absent: in the active one), gives it the next free colour, takes bodies along on request (`bodies`) and activates it. |
| `component.rename` | New name, also for `root`; unique among siblings, at most 64 characters. |
| `component.setParent` | Puts it with its subtree into another one. `parentRefusal` tells beforehand whether that works. |
| `component.setVisible`, `component.setColor` | Eye and colour (`null`: automatic; `root` has none). |
| `component.moveBodies` | Moves bodies. Steps and sketches of the source component that serve these bodies only go along; shared ones stay. The answer names both (`steps`, `sharedSteps`). |
| `component.fromGroup` | Turns a group of the timeline into a component; the group goes, the name stays. |
| `component.dissolve` | Takes it apart: bodies, steps and components below it go one level up. Duplicate names get a number (`renamed`). |
| `component.delete` | Deletes it with its content and everything that builds on it, in other components too (`foreignSteps`, `foreignBodies`). `planDeleteComponent` gives the same information beforehand for the question. |

When a deleted component holds a single copy of a pattern that also makes bodies outside, the pattern stays and the copy returns to the pattern's component (`returnedBodies`).

**“As a new component” in the dialogs.** The box and its name are one field of the frame (`NewComponentRow` in `ui/feature-dialog/fields.tsx`), placed under the result by the frame itself. The state is in `steps/common/use-new-component.ts`; the editor commits through `commitStep` (`model/new-component.ts`), which runs `withNewComponent` (`model/component-edit.ts`) on the finished document, so step, sketches only it needs, bodies and component are one undo step. The `*.create` commands take the same as the optional parameter `newComponent`. A step that makes no new body, or an edited one, is refused. When a body is split, only the pieces split off go along. `tests/unit/engine/new-component-engine.test.ts` runs it for every kind that makes bodies.

Refusals have `code: "refused"` and the reason in `details.reason`: `root`, `name_empty`, `name_tooLong`, `name_control`, `name_duplicate`, `cycle`, `too_deep`, `placed` (the component has occurrences), `formula_in_use`. Unknown ids are `not_found`.

## 52.5 Occurrences: one component at several places

Without occurrences a component lies once in the space of the component around it and shares its coordinate system. With its first occurrence it gets a **space of its own**, shared by everything below it: its geometry is computed once, in its own coordinates, and stands at every place. The types are in `protocol/parts/document/occurrences.json`.

| Field of `Occurrence` | Meaning |
|---|---|
| `id` | Starts with `i`; without `/` and `@`, because a place is written as a path. |
| `component` | The component that lies here. Never `root`; it has no `parent` then. |
| `in` | The component it lies in here. A component, not an occurrence: what lies in an assembly that is used twice is in both. |
| `place` | Where it lies in `in`: `move` (mm) and `turn` (a quaternion of length 1). A point p lies at `move + turn · p`. Absent: neither moved nor turned. |
| `name` | Absent: the name of the component with a number, "Bracket:1", "Bracket:2", in the order of the list. |
| `hidden`, `fixed` | Eye off; stands still. Only with `true`. |
| `explode` | Offset of the exploded view set by hand (52.13): `{x, y, z}` in mm, in the space of `in`. Absent: none. |

`app/src/document/occurrences.ts` is the one place for this, pure functions only: `hasOwnSpace`, `spaceOf` and `spacesOf`; `expandPlaces` (every place with its path "i7/i3" and where it lies in the document, computed with `assembly/placement.ts`) and `countPlaces` (the same number without laying them out); `occurrenceNames`; `closednessOf`; and the changes `giveOwnSpace`, `takeOwnSpace`, `addOccurrence`, `removeOccurrence`, `changeOccurrence`, which give a new document or the reason of a refusal. In the tree (`components.ts`) a component with occurrences stands once, at its first one (`parentOf`); depth, circles and deletes count all of them (`containersOf`, `containmentOf`, `isWithin`, `goneWith`).

**No step connects two spaces.** Only a **closed** component gets a space of its own: no step in it uses anything outside, none outside uses anything in it. `closednessOf` names the steps that hold it (`holding`) and the smallest set of components that is closed together (`together`; `null` when `root` would have to be in it). Formulas and parameters are numbers and hold in the whole document. A place is no step of the timeline, and no step sees what it moves.

**Rules of the check.** `occurrenceProblems` (`app/src/document/occurrence-rules.ts`) and `checkOccurrences` (`engine/src/model/occurrences.cpp`) check the same with the same sentences: known components, never `root`, no `parent`, a turn of length 1 (within 10⁻⁶), a move within the limits of the model (`limit_exceeded`), no circle, at most `maxComponentDepth` levels on the longest way, at most `maxOccurrencePlaces` (10,000) places and as many bodies shown, and every step with everything it needs and makes in one space. For that the check asks each step kind what it depends on (`stepNeeds`, `FeatureKind::needs`); a new kind needs nothing of its own. Places are counted without laying them out and with an upper limit, and walked with lists instead of calls: thirty levels with three occurrences each are refused at once. Because the document store checks every `commit`, the rule of the spaces holds for every new step too.

**Both checks read one list:** `tests/fixtures/engine/occurrence-cases.json` (a base document, and for each case a change and the expected sentence). A new rule gets its cases there.

Occurrences are no input of the engine: `withoutComponents` takes them away and sets `format` to 4, so no change of them changes a key or sends a request. Deleting a component takes its occurrences and those in it along; what also lies elsewhere stays there. Dissolving works only with exactly one occurrence that is neither moved nor turned, because the content would lie elsewhere otherwise.

**In the 3D view** (`app/src/viewport/`) everything is shown at every place of its space.

| File | Job |
|---|---|
| `screens/main/scene-places.ts` | `scenePlaces(doc)`: at which places a body, a step or a component is shown, which space it lies in and which eyes are off (that of an occurrence hides its place, that of a component all of them). Also the places an isolation leaves. |
| `viewport/scene-id.ts` | The id in the view: `b12@i7/i3`, or plain `b12` in the space of the document. `SceneId` is no string for the compiler, so none gets into a step, a command or the engine. Only this file puts id and path together or takes them apart. |
| `viewport/document-view.ts` | `DocumentView`, the view in the ids of the document: what goes in goes to every place (`placed-content.ts`), what comes out is named without its place, with points in the coordinates of its space. Steps and analyses use it; the selection of the window uses the view below it (`scene`) and so knows which place was clicked. |
| `viewport/placed-frame.ts` | The view of a placed part: ray, camera, section plane and viewer go into the coordinates of the part, hits come back. |
| `viewport/three-mesh-share.ts` | `SharedMeshes`: bodies with the very same arrays draw the same buffers; the last one frees them. Edges and outlines share theirs the same way (`LineLayer.sharing`). |

- **One mesh, a placement per place.** `BodyData.at` is where the arrays lie in the world. Picking, frames, snap points, the section and its caps, the outline and the highlights work in the coordinates of the part; nothing turns the points of a mesh. Only three things do: a chunk (42.7), whose bodies share one buffer, the displays of an analysis, and the curves of sketches and construction geometry, which are small.
- **What already names its place stays there.** What the checks draw for one place comes under the scene id and in the coordinates of the document; `placesOf` (`screens/main/scene-places.ts`) gives it exactly one place without a placement, also while a command works in another own space, and hides it with its place.
- **Moving without the document.** `DocumentView.showMoved(places by path)` or `Viewport.setLivePlacements(placements by scene id)` draw places somewhere else for the moment, with everything that lies in them; `null` puts them back. No vertex and no index buffer is written while it lasts. A part in a chunk leaves it at the first step, which makes that chunk once more, and joins again at rest. `Viewport.setLiveFades(shares by id)` draws bodies fainter for the moment in the same way: the share (0 to 1) holds for faces and lines and is multiplied with the body's own opacity; at 0 the body is gone, for shadows and picking too. `null` and `setBodies` take both back.
- **What a step takes lies in its own space.** The rule stands in two places, one per source: `DocumentView.setRoom` for everything picked in the view (the window sets it while a step, a sketch or the choice of a plane runs; the view then neither hovers nor picks anything else), and `bodiesBefore(doc, featureId, newIn)` in `document/extrude-input.ts` for everything chosen from the document, in dialogs and in commands. `newIn` is the component a new step goes to; dialogs get it from `useNewStepComponent`. What is selected when a function starts goes through `withinSpaceOf` (`useSelectionForSteps`). The origin planes belong to the space of the document.

## 52.6 Computing and files with places

Everything that computes with more than one body takes **a body at a place**: `PlacedBody` in `app/src/assembly/placed-bodies.ts`, the id, the path and where it lies. `placesOfTarget` gives those of an analysis entry, `placesOfBodies` those of bodies (with or without the hidden ones, or only those in a component), `placedKey` the name `b1@i7/i3`, `placedName` the one for people ("Plate (Bracket:2)"). Without occurrences every body is there once without a place, and every command, key and file is the one it was.

**Commands.** `inspect.measure` has `aAt` and `bAt`, `inspect.interference` and `inspect.sectionProperties` have `at`, one place per entry of `bodies`; a body can then be named once per place. `interferenceResult` names the entries of a pair (`aEntry`, `bEntry`). A place has the shape of `Occurrence.place`; `engine/src/model/placement.cpp` (`locationsOf`) checks it, and the engine only gives the shape another location (`Moved`), so nothing is computed anew. The same body twice at the very same place overlaps with its whole volume. The limit of pairs counts entries.

- **Overlaps** (`analyses/interference`): every place against every other one, also of the same part. The key of the request holds the places, so an answer is not used after a move.
- **Section:** the areas name the body at its place. A cut of everything leaves nothing out, whatever is shown later.
- **Centre of mass:** no request. `placedPart` (`model/mass-combine.ts`) moves the centre of a part and turns its tensor, R · I · Rᵀ.
- **Measure tool:** a pick remembers its path; geometry in coordinates (an axis, a sketch line) is moved by the app, a body by the engine. Nothing of it is stored in the document.
- `assembly/scene-adapter.ts` is the only file that knows how the view names a place (52.5): the id something is drawn under, the mark at one place, the place of a click.

**Export.** `ExportBody.at` places a body, `ExportComponent.at` a component in the one it lies in. `ExportComponent.of` says what it is a place of: entries with the same text and the same content are one part. `placeName` is the name of the place.

| Format | What is in the file |
|---|---|
| STEP | Each part and each assembly once, with one `NEXT_ASSEMBLY_USAGE_OCCURRENCE` per place, its location and its name |
| 3MF | Each object once, a `transform` in the `component` or the `item` per place; also for the slicer, where nothing is nested |
| STL, OBJ, IGES | A moved copy per place; OBJ groups have the name of the place |
| DXF | The sketch in its own coordinates, so a place changes nothing |

The file has the places that are shown; a body that is shown nowhere and was chosen all the same goes in at all of them. At most `maxOccurrencePlaces` entries. `triangleCount` counts a 3MF object once, in STL and OBJ every copy.

**Import of STEP.** `cad.read` with `places: true` reads a part that is there several times once: `components` has it once without `parent`, `occurrences` has its places, `spaces` one shape file for each part with places and one for the rest. A place that is mirrored or scaled is no placement and comes as a body of its own, as ever. `withPlaces` (`files/import-model.ts`) asks for it when the file repeats parts and its nesting is kept; the import then makes one base step per part, in one group. A document that would have too many places or levels is imported without occurrences.

**Refusals.** `screens/main/occurrence-text.ts` has a sentence for every `OccurrenceRefusal`, with what the user can do (`steps.occurrence.*`, six languages).

Tests: `tests/unit/assembly/placed-bodies.test.ts`, `tests/unit/engine/placed-engine.test.ts` (against the real engine, among them a turned part beside the same part really turned by a step, and twenty places through a STEP file and back), `engine/tests/unit/inspect/placed_bodies_test.cpp`, `engine/tests/unit/export/placed_export_test.cpp`, `tests/unit/screens/occurrence-text.test.ts`.

## 52.7 Tests

`tests/unit/document/components.test.ts` (tree, check, places, the version for the engine, colours), `tests/unit/commands/component.test.ts` (commands, refusals, one undo step each), `engine/tests/unit/features/components_test.cpp` (the check of the engine) and `tests/unit/engine/component-bodies-engine.test.ts`: pattern, mirror, move with copies and split with bodies in two components against the real engine. After every change each body still has its name, its volume and its place. Occurrences: `tests/unit/document/occurrences.test.ts`, `tests/unit/model/occurrences-edit.test.ts`, `engine/tests/unit/occurrences_test.cpp` and `tests/unit/engine/occurrences-engine.test.ts` (600 randomly changed documents, the app and the real engine say the same). In the view: `tests/unit/viewport/{scene-id,placed-frame,placed-picks,document-view,mesh-share}.test.ts` and `tests/unit/screens/scene-places.test.ts`; E2E `viewport-placed.spec.ts` (picture, picking and frames against the same parts with moved points, uploads during a move) and `component-places.spec.ts` (in the whole program).

## 52.8 Solving joints

A joint is a frame on each of two parts and a type that says what may move between them: rigid, revolute, slider, cylindrical, pin-slot, planar, ball. The place of B follows from that of A: place A · frame A · flip · (offset and angle, or the kept position) · motion(values) · inverse of frame B. This section describes the calculation; how joints are stored in the document is in 52.10.

**Who calculates.** `solveAssembly` in `app/src/assembly/solve.ts` is the one place. When the joints form no loop, `solveTree` (`tree.ts`) places the parts one after the other, at once and without the engine. Every group with a loop, and the group something is dragged in, goes to the engine as `assembly.solve` (`solve-request.ts`); a group ends at parts that stand still. The result `AssemblyAnswer` is the same in both cases: places, values, limits that were reached, degrees of freedom and the status.

| `status` | Meaning |
|---|---|
| `solved` | Everything holds, every wanted value is reached. |
| `redundant` | The same, but the loops have more equations than they need without contradicting themselves. No error: every flat four-bar linkage is like this. |
| `unreachable` | Everything holds, a wanted value is not possible; `unreached` says how far it got. |
| `contradictory` | `conflicting` names joints that do not fit together. Leave out any one of them and the others fit. The parts of this group stay where they were. |
| `unfinished` | The limit of steps came first. The places are valid or those of the request. |

**The calculation** (`engine/src/assembly/`, Eigen only). Every part that is not fixed has six unknowns and every joint brings its own equations, the rigid one its six as well. Lengths are divided by the size of the group, so millimetres and radians weigh about the same, and every group is calculated near its parts and not at the origin of the document.

| File | Job |
|---|---|
| `request.cpp` | Checks the request and sorts it by ids. That is why the order of the lists does not change a single bit. |
| `loops.cpp` | Which joints are in loops, and which loops do not depend on each other (blocks). |
| `joint_equations.cpp` | The equations of the seven types, their derivatives, the limits and reading the values. |
| `block_cholesky.cpp` | Solves the sparse system of equations in blocks of 6 × 6. |
| `group_solver.cpp` | `fit` (Levenberg-Marquardt), `drive` (changes values in small steps), `drag` (a point follows a target). |
| `rank_check.cpp` | Counts the independent equations and the motions that are left. |
| `solve.cpp` | The sequence, the search for the contradiction, the degrees of freedom, the answer. |

- **Start and branch.** It begins at the present places, and every step is the smallest movement that is enough. `drive` turns at most 0.1 rad a step and goes on in the direction of the last one; when the result is off that, the step does not count and is quartered. So a four-bar linkage does not jump to its other position. When it starts exactly where the two positions meet, the joints do not determine the direction.
- **Dragging.** The point comes as near to the target as the joints let it; after every step they hold again. A limit stops the movement or lets it slide along. While dragging, send `diagnose: false` and set a `supersedeKey`.
- **What is in no loop** keeps its values and goes along. Places that are right already come back with the same numbers.
- **Limits.** `maxAssemblyParts` (500) and `maxAssemblyJoints` (1000) a request, 20,000 steps, can be cancelled at any time. Above 200 parts in a single block the degrees of freedom are not counted.

**A new joint type** needs an entry on both sides: `joint-types.ts` and `joint-motion.ts` in the app, `infoOf` in `joint_equations.cpp`, and the protocol (`AssemblyJoint.type`). The tests go through all types.

Tests: `engine/tests/unit/assembly/` (four-bar linkage, slider-crank, parallelogram and Bennett linkage against their formulas; derivatives against differences; contradictions, limits, dragging, random input), `tests/unit/assembly/solve.test.ts` (who calculates) and `tests/unit/engine/assembly-engine.test.ts` (trees the same both ways).

## 52.9 Editing a part at its place

The active component can be active at one of its places: `activePlace` in the document store (`document/active-place.ts`), a path such as "i3/i4". It is window state, never part of the document, and no step for undo. If the path no longer fits after a change (place deleted, component dissolved), the first place of the space or the assembly applies.

**The view computes in the coordinates of the part.** `ScenePlaces.view` (`screens/main/scene-places.ts`) names the path, the placement `at` and its inverse. Everything else is drawn relative to it (`placed-content.ts`); the origin belongs to the space of the view. So sketch, projection, previews, handles, dimensions, snap points, construction geometry and 3D curves are right without any step knowing a placement: they compute in the coordinates of their space, and those are the view's.

- **No jump.** `DocumentView.setPlaces` calls the view's `changeFrame(at, sky)`: camera, pivot, start direction and the view history are converted (`viewport/view-frame.ts`: `viewIn`, `poseIn`, `startDirectionIn`), so the picture stands still. A placement without a turn does not change the angles, not even in the last digit.
- **Light.** `setSky(turn)` turns sky and environment along; the light keeps coming from above in the document. With a turned placement the ground lies under the bodies that are not pale.
- **Document coordinates.** What is stored in the document or applies across parts goes through `inDocument(viewport)`: named views, start view, camera bridge, measuring, section plane (an origin plane chosen in the part is stored as a free plane), interference, the displays of the analyses. The camera before a sketch (`viewBeforeSketch`) is in document coordinates too.
- **Size of construction geometry.** `constructionPickablesOf` measures planes, axes and coordinate systems only against the bodies of their own space; a part placed far away does not make them huge.
- **Pale** is what does not lie under the active place. While a step of another space is edited, that space applies (`roomOf = editingFeature?.component ?? stepIn`).
- **Picking.** `setRoom` allows only the own space (`liesInRoom(ref, room, places)`) and, when that is the space of the view, only the active place: the same part at its other places is pale like any other. `pickAnywhere(x, y)` also names what the rule leaves out: `{ ref, path, shown, foreign }`. It is for looking only, never for a step.

**Copy from another part.** `model/sketch-foreign.ts`: `withForeignCurves(doc, source, frame)` builds a trial document with three steps at the sketch's index that are never stored: a copy of the body, moved with a free matrix so the sketch plane becomes XY; the sketch with the projection; the removal of the copy. The curves come into the sketch as its own fixed geometry (`SketchEditor.copyForeign`), without a reference to the source. Rational curves are refused with `copyRational`, as when breaking a link. Only the **Project** tool offers other parts, whole bodies not.

**Limits.** Draft and accessibility directions are not converted between spaces. Zebra and environment pattern may shift when the placement changes. After free orbiting in a slanted part the assembly may appear slanted afterwards; the start view levels it.

Tests: `tests/unit/viewport/view-frame.test.ts`, `tests/unit/viewport/document-view.test.ts`, `tests/unit/screens/scene-places.test.ts`, `tests/unit/sketch/foreign-copy-engine.test.ts` (against the real engine: the copy stays when the source changes), `tests/e2e/specs/edit-at-place.spec.ts` (switching without a jump, a sketch in a turned place against a computed placement, copy) and `tests/e2e/specs/edit-at-place-kinds.spec.ts` (every step kind in a turned place against the same document without places; other parts cannot be chosen in any dialog), both on both graphics ways.

## 52.10 Joints in the document

A joint (`Joint`) is a joint of 52.8 that is stored in the document: two sides on two different parts of one space, a kind, the side that moves, and the values it stands at. The types are in `protocol/parts/document/joints.json`; the list is `HalfCubeDocument.joints` (at most `maxDocumentJoints`, 10,000). With it the document has format 6 (3.14).

| Field of `Joint` | Meaning |
|---|---|
| `id`, `name` | Id with `j` from `nextId`; name of the joint, unique in the "Joints" folder of a component (like steps, ignoring case). |
| `in` | The component whose folder holds the joint. It works in the space of that component (`spaceOf`); any component may hold it. |
| `kind` | `rigid`, `revolute`, `slider`, `cylindrical`, `pinSlot`, `planar`, `ball`, as `AssemblyJoint.type`. Rigid is solved like every other kind. |
| `a`, `b` | The sides (`JointSide`): `path`, the occurrences from the joint's space down to the part (empty: the space's own geometry, which stands still), `ref`, a `GeomRef` on that part in its own coordinates, and optionally `x`, the direction X of the frame, so it never turns about its axis later. |
| `moves` | `a` or `b`: which part jumps when the joint is made. After that the direction only matters when no side is fixed. |
| `flip`, `offset`, `angle` | The second position (Z axes facing each other, Tab key), offset along Z in mm and angle about Z in degrees. |
| `asBuilt` | As built: the place of frame B in frame A when the joint was made (the form of `Occurrence.place`). Excludes `offset` and `angle`. |
| `values` | Where the motion stands, as many values as the kind has (0, 1, 1, 2, 2, 3, 3), lengths in mm, angles in degrees; for the ball the turn as axis times angle in degrees. |

**A reference never names a part at its first position.** A side names geometry only through its path: the part it lies on, and in it the geometry in that part's coordinates. What would be a reference into another space is no reference but "reference missing" (see below). So no joint ever reads another part where it was first built.

**Rules of the check.** `jointProblems` (`app/src/document/joint-rules.ts`) and `checkJoints` (`engine/src/model/joints.cpp`) check the same with the same sentences: format 6, at most 10,000 entries, a non-empty id, the number of values per kind, finite numbers, `asBuilt` not together with `offset` or `angle`, a turn of length 1, `x` not zero, lengths within the model limits (`limit_exceeded`), a known component in `in`, a path of at most `maxComponentDepth`, every occurrence of the path in the space before it, and the two sides on different parts (not both on the space's geometry either). Neither checks whether the geometry is there: that depends on the last rebuild. Both read `tests/fixtures/engine/joint-cases.json`.

Joints are no input of the engine: `withoutComponents` takes them out, so none of their changes changes a rebuild key.

**What happens to them** (`app/src/document/joints.ts`):

| Change | Joints |
|---|---|
| An occurrence or a component goes | Every joint whose path or folder then points at nothing goes with it (`settleJoints`, in `withOccurrences` and at every `commit` of the store). |
| Own space given / taken | `jointsWithOwnSpace` puts the new occurrence into every path that leads into it; a joint with both sides inside moves into the new space. `jointsWithoutOwnSpace` takes it out again. Nothing moves. |
| Component dissolved | Its folder goes to the component above (`withJointsMoved`). |
| Project inserted | The joints come along, renumbered (`renumber.ts`: `path` is a list of ids). |
| Part copied | Only joints entirely in the copy come along; one to anything outside stays with the original. Another occurrence (Ctrl + V) shares the joints in it by itself. |

**From reference to frame** (`app/src/assembly/joint-frames.ts`). `lookUpSide` walks the path and reads the geometry from the last rebuild in the coordinates of its space: origin, construction step (`StepStatus.datum`), coordinate system (`StepStatus.frame`), planar face (`FacePlane`), straight edge (middle and direction), corner, sketch point and curve (a line as an axis, circle, arc and ellipse at the centre about the sketch normal). The centre and axis of a curved face or a circular edge are asked of the engine by `resolveJointFrames` (`inspect.measure`), once per body, `meshKey` and name (`ExactCache`). The occurrences after the first carry the frame into the part's coordinates. `doc-vectors.ts` converts `{x, y, z}` and tuples.

A reference without a frame is `lost` with a reason: `missing` (not in the rebuild), `ambiguous`, `otherSpace`, `unsuitable` (3D curve, free-form face, mesh body) or `path`. Its joint is not applied and its parts stay where they are; nothing is guessed.

**Applying** (`app/src/assembly/apply-joints.ts`). `applyJoints` makes one assembly per space: the occurrences of the space and its own geometry as a fixed part with the id of the space's component. A fixed occurrence is an anchor. Degrees become radians here and only here. Every assembly goes through `solveAssembly` (52.8): the app computes trees, the engine loops. Outside a loop a joint always stands at its values; in a loop the loop gives them, starting from the current places, because the stored values of a loop only agree as far as the last solve left them. Only a joint just made or changed with given values is driven there (`drive`). The answer gives per joint `applied` (with values), `lostReference` (with side and reason), `conflicting` or `skipped`; `withJointResults` writes new places and, for loops only, new values. The stored place of a led part is only the last one; `followJoints` (`model/joint-edit.ts`) computes it again after a rebuild, so a changed dimension takes the parts along.

**Editing** (`app/src/model/joint-edit.ts`). `addJoint`, `changeJoint`, `renameJoint` and `removeJoints` are one undo step each. Making and changing move the part in the same step; they wait for the frames and write only if the document did not change meanwhile (`changed`). A side without a frame refuses a new joint (`lost`). "As built" (`asBuilt`) stores `asBuiltResidual` of the current places; nothing jumps. A side without `x` gets that of its current frame when the joint is made. Commands, error texts, the folder in the tree and the signs in the view are in 52.11.

Tests: `tests/unit/document/joints.test.ts` (cases, format, round trip, spaces, deleting, inserting, copying), `tests/unit/assembly/joint-frames.test.ts` (every reference kind, paths, exact geometry, lost references), `tests/unit/assembly/apply-joints.test.ts` (cabinet door on two hinges, drawer on two slides, changed dimension, missing reference, undo), `engine/tests/unit/joints_test.cpp` and `tests/unit/engine/joints-engine.test.ts` (400 randomly changed documents, project file, the loops of the cabinet door in the real engine).

## 52.11 The user interface of joints

The tool **Connect** (group "Assembly", symbol `fnJoint`) is a command without a step kind, like Measure: `app/src/steps/joint/ui.tsx` registers it with `defineStepUi`, `screens/main/toolbar/joint.ts` adds the button. Fixed rules: a joint only comes from two clicks and "Connect", never on its own; the preview shows exactly one position, Tab switches to the other; rigid joints are solved like all others, parts are never merged; there are no colours per rigid group.

| File | Task |
|---|---|
| `steps/joint/pick.ts` | `jointPick`: a click as a side (`JointSide`) in the space of the active component. Flat and round faces, straight and round edges, vertices; free-form faces, 3D curves and mesh bodies are `unsuitable`, what lies outside is `outside`. `pairOf`: the first point moves; if its part is held, the other one comes (`moves: "a"`). |
| `steps/joint/session.ts` | State of the window (`JointToolSession`): kind, two points, position, "As built", preview. `requestOf` turns it into a `NewJoint` (a = point it goes to, b = point on the moving part). |
| `steps/joint/JointWindow.tsx` | The small window with the corner tab: kind (three large, four under "More" with one sentence each), two steps, one line for hints and reasons (room for two lines so nothing jumps), buttons. |
| `steps/joint/texts.ts` | The reasons of `JointRefusal`, `LostReason` and `NameError` in words. |
| `commands/builtin-joint.ts` | `joint.create`, `joint.rename`, `joint.delete`; `uniqueName` adds a number to a name that is taken. Refusals come as `fail` with `details.refusal`. |
| `model/joint-edit.ts` | `previewJoint` works out the position without a step; `modelJointSolver` gives the command the engine. |
| `screens/main/use-joints.ts` | `useJointsInView`: after every finished rebuild `followJoints`, without an undo step; the view draws the parts at these places, the states go to the tree, the frames to the signs. |
| `screens/main/tree-model.ts`, `TreeDocumentRow.tsx`, `JointsNode.tsx`, `use-joint-rows.tsx` | The folder `folder:joints` of each component after its parts (folded with a count), rows `joint:<id>` with the symbol of the kind, trouble ("Reference missing", "Does not fit") or value (52.12), context menu, F2, Del with a question. |
| `screens/main/joint-signs.ts`, `JointSigns.tsx` | The signs in the view: at the point of side a (if it is lost, side b), in screen lengths. Quiet: ring, dot and short axis; clear on hover or selection: card with symbol, whole axis, arc or arrows. A click chooses the row. |

Making a joint is one undo step (joint and jump together). Esc, right-click and "Cancel" end the tool, the preview (`viewport.showMoved`) goes away. Enter connects, also when the focus is on "Other position" or "As built"; Space toggles those two. Error code: `HC-MAIN-053`.

Tests: `tests/unit/steps/joint-tool.test.ts` (click, pair, steps, request, preview, name, folder, signs), `tests/e2e/specs/joints.spec.ts` (door with Turn, Tab, undo, drawer with "As built", cancel, "More", "Reference missing", rename, delete, save and open; both graphics paths), manual figures `tests/e2e/specs/manual-screenshots-joints.spec.ts` with the bedside cabinet of `tests/e2e/support/manual-device.ts`.

## 52.12 Moving parts

A chosen joint (row in the browser, sign in the view or a part it moves) gets a bar at the top left and, in the view, its way with two diamonds for the limits. Fixed rules as in 52.11: purely geometric (no mass, no force), exactly one position, at a limit the part stops; nothing happens on its own.

**Document** (`protocol/parts/document/joints.json`, format 6): `Joint.limits?: JointLimit[]` per value `{min?, max?, rest?}` in mm or degrees like `values`, `suppressed?: true`, `hidden?: true` (the sign only), `link?: {joint, ratio}` (follows another joint, `ratio` ≠ 0). Rules in `document/joint-rules.ts` and the same in `engine/src/model/joints.cpp` (`checkLinks`): limits only for kinds with values, `min ≤ max`, `rest` between the limits, lengths at most the size of the model (`model-limits.ts`); a link only between joints with one value (Turn, Slide), without chains and not to itself. `withoutLostLinks` drops links to deleted joints. Shared cases: `tests/fixtures/engine/joint-cases.json`. A suppressed joint holds nothing (`JointState` `suppressed`), its parts stay where they stand.

| File | Task |
|---|---|
| `assembly/joint-drive.ts` | The arithmetic without UI: `rangeOf`, `clampToLimits`, `restValuesOf`, `atRest`, `movable`; links: `leaderOf`, `followersOf`, `linkable`, `reachableRange` (the limits of the group together), `drivenValues`; `tidyValue` rounds to 1e-6; `shownRange` (the range of the slider without limits); `storedLimits`. |
| `model/joint-edit.ts` | `moveJoint`, `restJoints`, `setJointLimits`, `setJointsSuppressed`, `setJointsVisible`, `linkJoint`: one `commit` each, so one undo step, followers in the same step; `previewValues` works out a position without a step. |
| `model/motion-check.ts` | `checkMotion`: runs a joint from limit to limit (`stepCount`: Turn every 2°, Slide in 60 steps, 8 to 120), asks `inspect.interference` per step and collects stretches per pair. Only pairs whose relative position changes count. Cancellable, the document stays unchanged. |
| `commands/builtin-joint.ts` | `joint.move` (`values`), `joint.toRest` (`ids`), `joint.setLimits` (`limits`, per value or `null`), `joint.setSuppressed`, `joint.setVisible`, `joint.link` (`follows` or `null`, `ratio`, default 1). Without an engine `unavailable`. |
| `screens/main/use-joint-motion.ts` | State of the bar: preview while dragging (only one request at a time), write on release or Enter, Esc resets, check, play (there and back, preview only, `requestAnimationFrame`). |
| `screens/main/JointBar.tsx` | The bar (`joint-bar`): slider and field per value, rest position, check motion, play with From, To and Duration (0.5 to 60 s), progress with Cancel, one line for messages. |
| `screens/main/joint-motion-marks.ts`, `JointLimitMarks.tsx` | Arc or rail in the space of side a, radius up to the farthest corner of the moving part; diamonds to drag and type, hollow and dashed without a limit. `jointOfPart`: which joint a click on a part shows (side b first). |
| `screens/main/joint-motion-text.ts` | Numbers with unit and the decimal sign of the language, `readNumber`. |
| `screens/main/JointLinkDialog.tsx` | The "Link" window: list of the possible joints and ratio. |

In the browser, the row of a joint shows its value instead of the kind when it is not at rest, plus a **Rest position** button and an eye (`hidden`); the context menu has **Suppress**/**Switch on** and **Link …**/**Remove link**. Error codes: `HC-MAIN-053` (a change failed), `HC-MAIN-054` (check motion failed).

Tests: `tests/unit/assembly/joint-motion.test.ts` (limits, rest, link, suppress, eye, rounding, preview, check with a fake engine, cancel), `tests/e2e/specs/joint-motion.spec.ts` (the door opens to the front with positive values, slider, field and limits, check motion finds where it hits the side, rest, play, drawer with check motion; both graphics paths; eye, suppress, save and open; dark picture), manual figures in `manual-screenshots-joints.spec.ts`.

## 52.13 Exploded view

The button **Exploded view** of the view bar pulls everything apart that the active component holds: parts and bodies. It is a view only. Nothing but the matrices of the drawn bodies moves; meshes, document and engine stay untouched. The slider (0 to 1, `t`) is state of the window and no undo step.

**The plan** (`assembly/explode.ts`, without UI, once per state of the document): every thing has a centre, half edge lengths, a parent and is free or fixed. On each level:

- **Without a joint:** 0.6 × (centre − centre of the level). The centre of the level is that of the fixed parts, otherwise that of all. Things with the same centre are lined up along +Z; the fixed or biggest one stays.
- **With a joint:** away from the partner by 0.6 × (half diagonal of the part + that of the partner); a thing that comes apart itself counts 1.6 times. Chains add up.
- **Direction of a joint:** slider, cylindrical and rigid along Z of the joint frame, pin-slot along X, planar and ball away from the partner's centre.
- **Revolute:** the axis counts only when the distance of the part's centre from it is at most `TURN_AXIS_SHARE` = 0.5 times the reach of the part across the axis. A bolt or wheel is at about 0, a door on its hinge at about 1; 0.5 is the middle between them. Otherwise the part moves away from its partner across the axis.
- **Small on big** (`carriersOf`): what has no joint and is not fixed belongs to a big thing of the same level when its volume is at most `SMALL_VOLUME` = 1/10 of that, its middle edge length at most `SMALL_WIDTH` = 0.4 times as long (a thin board has little volume but is not small), its centre lies outside the other's box along exactly one axis, and the gap is at most its own length. Several: the nearest, then the biggest, then by id. It makes the motion of that thing too (`partner`) and also moves away along that axis, by the overlap of the boxes plus the way a joint would give the two. It does not count for the centre of the level, so the other things come apart as if the handle were not there.
- **Fixed:** stays, its bodies come apart all the same. A child makes the motion of its parent too.

Nothing checks whether something is hidden or in the way; there is no order and there are no steps. Everything moves at the same time and linearly with `t`.

**Document** (format 7): `Occurrence.explode?` and `Body.explode?`, each `{x, y, z}` in mm for `t` = 1, in the space of the component the thing lies in. A fixed occurrence may have no offset. Rules in `document/explode-offsets.ts` and the same in `engine/src/model/document.cpp` and `joints.cpp`; shared cases in `tests/fixtures/engine/occurrence-cases.json`. A component without a place of its own stores nothing itself; its offset goes to each thing in it. A body has one offset for all places of its component.

| File | Task |
|---|---|
| `assembly/explode.ts` | `planExplosion`, `displacementsAt` (slider), `guideLinesOf`, `hangingOn` (what comes along), `jointExplodeAxis`. |
| `assembly/explode-scene.ts` | `explodeSceneOf`: document, places and boxes of the bodies → plan; `depth` "one" (the first level with several things) or "all"; `draggedOffsets` turns a drag into the stored offset. |
| `model/explode-edit.ts` | `setExplodeOffsets`, `resetExplodeOffsets`: one `commit` each. |
| `commands/builtin-explode.ts` | `explode.setOffsets` (`occurrences`, `bodies`, each `offset` or `null`) and `explode.reset`. The slider is no command. |
| `screens/main/explode-view.ts` | `ExplodeView`: state outside React, so the slider does not redraw the window; gliding (none with reduced motion), `collapse` closes at once. |
| `screens/main/ExplodePanel.tsx`, `ExplodeHandles.tsx`, `ExplodeStatus.tsx`, `use-explode.ts` | The panel above the bar, the arrows (moving only) with their value, the status line, the wiring. |
| `viewport/three-guide-lines.ts` | `setGuideLines`: all dashed lines as one layer, one upload per move. |

**Real places:** everything that works with places uses the document, never the view. `buildKeyOf` notices changes of steps, parameters, joints and places and closes the view, as does every function (measuring too), an open sketch, picking a plane, a running motion and activating another component. Analyses, section, sketches, construction, joint signs and limits are off meanwhile, pasting is refused. The origin is off while the slider is above 0 (`isApart`, `use-origin-eyes.ts`); the eyes in the document stay. **Fit all** takes the bodies as they are drawn.

Tests: `tests/unit/assembly/explode.test.ts` (bolt, wheel, door, drawer, handles, bodies, fixed parts, taking along, 300 bodies), `explode-scene.test.ts`, `tests/unit/screens/explode-view.test.ts`, `tests/unit/model/explode-edit.test.ts`, `tests/e2e/specs/explosion.spec.ts` (both graphics paths, 300 bodies without a new model, dark picture). Manual figures in `manual-screenshots-joints.spec.ts`.

## 52.14 Animations

An animation is a named list of moves in time. It never changes the model: a move stores only what moves, when, for how long and where it is at the end. It starts from what holds when it begins. This section describes the document and the commands, 52.15 computing and playing.

**Document** (`protocol/parts/document/animations.json`, format 8): `HalfCubeDocument.animations?: Animation[]` with `{id, name, startView?, moves}`. Every move has `id`, `kind`, `start` and `duration` in whole milliseconds and `even?: true` (at an even speed; gently without the field). Ids carry the letter `z`; animations and moves share the counter `nextId`.

| `kind` | Fields | Moves |
|---|---|---|
| `joint` | `joint`, `index`, `unit` (`mm` or `deg`), `to` | a value of a joint |
| `place` | `part` (occurrence or body), `offset`, `turn` (unit quaternion) | a part no joint leads |
| `explode` | `to`, `from?` (0 to 1) | the exploded view |
| `fade` | `target` (occurrence or body), `hidden` | a part or body disappears or appears |
| `view` | `view` (saved view) | the camera |
| `turntable` | `by` in degrees | the camera, all around |
| `text` | `text` | a text at the bottom of the picture |

**Rules of the check.** `animationProblems` (`app/src/document/animations.ts`) and `checkAnimations` (`engine/src/model/animations.cpp`) check the same with the same sentences, only form and limits: format 8, at most 100 animations and 1000 moves per animation, a duration of 0.1 to 60 s, an end after 600 s at the latest, a name of 1 to 80 and a text of 1 to 200 characters (Unicode characters, not bytes), a turn of the length 1, an offset within the model extent, a start view that can be set. Shared cases: `tests/fixtures/engine/animation-cases.json`, read by `tests/unit/document/animations.test.ts` and `engine/tests/unit/animations_test.cpp`.

**No error** are a missing target, overlaps and values beyond the limit of a joint: a later change of the model can bring them about at any time. A move without its target stays stored and counts as lost (`lostMoves`); a suppressed joint is still there. `settleJoints` clears no moves away, and nothing looks for a new target by itself. That is why `unit` is in the move: even without its joint it is clear whether an angle or a distance was meant, and when a joint becomes another kind the move counts as lost instead of reading millimetres as degrees. `moveTargetKey` says which moves have the same target; linked joints are one.

**Start view.** The first move that leads the camera (`view`, `turntable`) keeps the camera of that moment in `startView`; after that it stays. It goes with the last one.

**No new model.** `animations` is in `MODEL_FREE_FIELDS` (`model/model-sync.ts`), and `withoutComponents` takes the field out of what the engine gets.

| Command | Effect (one undo step each) |
|---|---|
| `animation.create` | `name?`, `moves?`, `startView?`: an animation, empty or with its first moves. |
| `animation.rename`, `.duplicate`, `.delete` | `id`, and `name`. The copy is right behind the original and has ids of its own. |
| `animation.setStartView` | `id`, `startView?`: the given camera, else the current one. |
| `animation.addMoves` | `id`, `moves`: one or several moves at the end of the list. |
| `animation.editMoves` | `id`, `add?`, `ends?`: new moves and new end values of moves that are there, together, for what happens at one moment (rest position). |
| `animation.changeMove` | `move` and the fields that become different. |
| `animation.deleteMove` | `move` |
| `animation.retargetMove` | `move`, `target`, `index?`: a target of the same sort, for joints with the same unit. |

`model/animation-edit.ts` does the work: every function checks before the `commit` and names a reason (`AnimationRefusal`) when something is not possible; when nothing is different there is no undo step. When a project is inserted its animations stay behind (`InsertFacts.animations`), and the report says so in one line. Copying parts takes no moves along.

Tests: besides the ones named, `tests/unit/commands/animation-commands.test.ts` (undo steps, refusals, start view, no request to the engine) and `tests/unit/engine/animations-engine.test.ts` (the same verdicts on 400 changed documents, saving and opening, the same bytes without animations).

## 52.15 Computing and playing animations

`app/src/animation/` works out the picture of an animation at any time and plays it, without React and without writing into the document. Everything is in the coordinates of the document.

| File | Task |
|---|---|
| `stage.ts` | `stageOf({doc, frames, boxOf})`: what does not change while playing (places, bodies, joints per space, plan of the exploded view). Once per state of the document. `holdOf(part)` says why a part is not free: `fixed`, `joint` or `null`. |
| `motion.ts` | `motionOf(stage, animation, doc?)`: the animation with all start values and the notes for each move (`marks`). `frameAt(motion, time)`: numbers only. |
| `picture.ts` | `pictureOf(motion, frame, loops?)`: place and visibility of every body, the real values of the joints, camera and text. |
| `track.ts`, `camera.ts` | The value of a target over time; the camera from views and turntables. |
| `loops.ts` | Computing joints in loops in advance (`loopTasksOf`, `computeLoop`, `LoopCourse`). |
| `player.ts`, `target.ts` | `AnimationPlayer`, and the 3D view as its target (`animationTargetOf(documentView)`). |

**Order in each picture:** free places, joints, exploded view, fading, camera, text. Free places come first because other parts can hang on a free one.

**Rules**

- A move starts from the value that holds when it begins. When two of the same target overlap, the one that begins later counts; both carry `overlap`. Before the first move the model holds.
- Linked joints are one target and run in the unit of the leading one (`driveGroup` in `assembly/joint-drive.ts`). A value beyond the limit stops there (`limit`), and the next move starts from there. The stored value stays.
- A free part: its middle goes straight, and it turns about it the shortest way. When it is fixed or a joint leads it, the move has no effect (`fixed`, `jointed`).
- `from` of the exploded view counts only for the move that begins first, and holds from 0 on. The offset is added to the moved place; what lies in a part comes out in the direction the part is turned to at that moment.
- Fading of part and body and the body's own opacity are multiplied.
- A turntable adds its degrees to what the views do. A move to a view begins where the camera is and ends exactly at the view.
- Lost moves (`lost`), suppressed joints (`suppressed`) and those without a reference (`noReference`) have no effect and hold nothing up.

**Loops.** Only the engine knows where their parts lie, and its answer depends on where they lay just before. So they are computed in advance: 30 samples per second and at every beginning and end of a move, only while a joint of the loop moves, each from the result before. In between the samples are mixed. That way the picture of a time is the same forwards, backwards and in a video. A joint that already stands still is held as long as the loop allows it; otherwise only what moves now leads. When the loop can go no further it stops, and the move carries `reached` with the value it got to. `LoopTask.key` changes only with what moves the loop; a new text computes nothing again.

**Player.** `update(input)` on every change and after every `setBodies` (new bodies come at their place in the model), and `play`, `pause`, `toggle`, `seek`, `toStart`, `toEnd`, `setRepeat`, `dispose`. `subscribe`/`get` tell the state (`playing`, `waiting`, `computing`, `failed`, `cameraFree`, `marks` ...), `onTime` every picture that is drawn, for the play head, the clock and the text directly in the DOM. The time comes from the clock: when the computer is too slow, pictures are left out and the time runs true. `play` waits until the loops are computed. The camera is the user's until something is played or the play head is set, and again as soon as they turn the view. `animation: null` puts everything back; the camera stays. `AnimationInput` takes a document, never the store; a test checks that nothing here imports the store or a command.

**Left open.** Sketches and construction geometry do not go along with moved parts, as in the exploded view.

Tests: `tests/unit/animation/picture.test.ts` (every rule), `loops.test.ts` (a four-bar linkage with the real engine), `player.test.ts` (clock, camera, the store stays untouched), `tests/e2e/specs/viewport-fades.spec.ts` (fading in the real view, time per frame).

## 52.16 Exporting a video

The button “Export video” turns animations into an MP4 file (H.264, no sound). It is made frame by frame and not in real time: a slow computer takes longer, and the video is just as smooth.

| File | Task |
|---|---|
| `screens/main/animation/VideoButton.tsx`, `VideoHost.tsx`, `video-model.ts` | Button, window and what it works out: possible choices, estimated size, progress with the time left. |
| `screens/main/animation/video-export.ts` | `takeVideoSource(controller, view)` holds the document and the view of the moment of the click, `exportVideo` makes the video from them. |
| `animation/film.ts` | `filmOf(parts, fps)`: which moment each frame shows. |
| `viewport/picture-view.ts` | `openPictureView`: the invisible second 3D view. |
| `screens/main/animation/text-painter.ts` | Draws the text into the frame, with the look of `text-look.ts` that the view uses too. |
| `video/` | Encoder of the graphics card, else software (`run.ts`, `webcodecs.ts`), an MP4 writer of its own (`mp4.ts`), formats (`format.ts`), the pixels for the encoder (`video-picture.ts`). |
| `files/video-file.ts`, `desktop/src/files/video-main.ts` | The target file: save dialog, writing in pieces beside the file, put in its place only at the end. |

**The frames.** Frame i stands exactly at i / frames per second and is never counted up. The end of an animation gets a frame of its own, because a player goes on showing the last one: without it a door would stay a little open. It is left out when the next frame shown looks the same (the beginning of the next animation, after the last one the beginning of the video), so a turntable does not halt when it repeats. 10 s at 30 frames are 301 frames, as a closed round 300.

**The colours.** The file says BT.709 with limited range. From a canvas on the graphics card the browser engine makes such pixels itself (its frames are `RGBX`), and `canvasFrameOf` hands it over as it is. From anything in main memory it makes full-range pixels: the encoder of the graphics card then gives a video that is too bright, and the one of the processor is refused. That is the case without graphics acceleration, so `canvasFrameOf` works the pixels out itself there (`pixelFrameOf`: I420, limited range). When an encoder says all the same that it writes full range, `webcodecs.ts` counts it as failed, so no video with wrong colours is saved.

**The view.** `createPictureViewport` starts a 3D view without a place in the window. It draws only when `drawPicture` calls it, without `requestAnimationFrame` and without timers, so also while the window is minimized. `ViewGroup.shownContent()` gives what the visible view shows: style, sky, display style, bodies, looks, opacity, sketches, threads. Grid, origin, selection, handles, construction geometry, analyses and the motion trail are left out. Every frame is the finished rest image with all its samples, pixel by pixel as in the window; from 64 bodies on, single pixels are laid over each other differently where lines cross. The samples differ only in their shift: `prepareFrame` runs once per picture, `drawPrepared` per sample, and only the last one reaches the canvas. Every sample computes ambient occlusion and reflections again (`EVERY_SAMPLE` in `three-quality.ts`): the default of three.js counts the animation frames of the browser, and many samples are drawn here between two of them. The view is always 1280 × 720 CSS pixels large and is only drawn finer, with at most 3840 × 2160 pixels; so lines and texts take the same share of the picture in every size. From top to bottom it shows as much as the visible view, the sides follow from 16:9. When no move leads the camera, the one at the click counts.

**Cleaning up.** `exportVideo` always frees the view, the players and the target file at the end, also after cancelling and after a failure. The WebGL context is given back at once, because the browser allows only a few and the visible view would be lost otherwise. When the graphics device is lost, the video ends with an error: unlike the visible view this one does not build itself up again.

| Code | When |
|---|---|
| `HC-VIDEO-001` to `-008` | The file: space, permission, path, in use, other reason, too large, channel refused, ended before it was complete (texts in `files/video-failure.ts`) |
| `HC-VIDEO-009` | size, frame rate or length are not possible |
| `HC-VIDEO-010` | no H.264 encoder for the format |
| `HC-VIDEO-011` | the encoder without the graphics card failed too |
| `HC-VIDEO-012` | a frame could not be drawn, or the second view does not start |
| `HC-VIDEO-013` | the graphics device was lost |
| `HC-VIDEO-014` | the engine did not compute the motion of a loop |

Tests: `tests/unit/animation/film.test.ts`, `video-model.test.ts`, `tests/unit/viewport/picture-view.test.ts`, `tests/unit/video/`, `tests/e2e/specs/animation-video.spec.ts` (frames of the finished file beside the program, cancelling, a lost graphics device, a change of the document; `HALFCUBE_ANIMATION_SHOTS=<folder>` stores the pictures). `tests/e2e/support/video.ts` reads the file without the program's own writer.

## 52.17 Part from a file

A component can stay the part of another project file ("part from a file"). All of its content is embedded; the document opens, computes and exports without the file. It is changed in its file only: here its content is locked. In the code this is a **link** and a **linked part**; `JointLink` (coupled joints, 52.10) is something else.

**State:** putting a part in as the part of its file, taking over a newer state and letting go of the file are built. Whether a file has a newer state, and what the document says about its place, is in 52.18.

**Document** (`protocol/parts/document/links.json`, format 9): `HalfCubeDocument.links?: FileLink[]`.

| Field | Content |
|---|---|
| `component` | The component of the part. It has a space of its own (at least one occurrence). |
| `document` | `documentId` of the file. The file is recognised by it, not by its name. |
| `digest` | `historyDigest` from the manifest of the embedded state, 64 lowercase hex characters. |
| `file` | File name with its extension, never a path. |
| `folder` | Folder relative to this project, with `/`, at most two `..` and only at the start. Absent: the same folder. |
| `counter` | `nextId` of the file in this state: a lower value means older, or a state that went another way. |

**The ids say what belongs to the part.** When a project is inserted, everything gets a mark made of the number of the new component (50.11): `h12` makes `mz`, its step 3 is `fmz3`. The mark is not stored, `partMark` works it out. The same thing of the file therefore has the same id again after every newer state, and joints, moves and selection sets find it again. A part in a part carries both marks (`hmz4`, `fmzez3`). `linkedParts(doc)` in `document/links.ts` answers: `owner(id)` the innermost part, `outer(id)` the outermost, `home(component)` the part its content lies in.

**Rules of the check.** `linkProblems` (`app/src/document/links.ts`) and `checkLinks` (`engine/src/model/links.cpp`) check the same with the same sentences: format 9, at most 1000 links, one per component and never the top one, usable values, no path and no device name in `file`, `folder` only on links of the document itself. And: everything with the mark of a part lies in it, nothing else does, and neither side uses a material or an appearance of the other. Shared cases: `tests/fixtures/engine/link-cases.json`, read by `tests/unit/document/links.test.ts`, `tests/unit/engine/links-engine.test.ts` and `engine/tests/unit/links_test.cpp`. Two parts from the same file are no mistake. A circle (a file that holds itself) can only be seen when a part is put in.

### The lock

`DocumentStore.commit` calls `linkedChange(before, after)` (`document/link-lock.ts`) for every change. This is the **one** place that decides; it holds for commands, tools and dialogs, also when they did not ask. For a change that is not allowed it throws `LinkedPartLocked` with a `LinkedRefusal`, and the document stays as it was.

| Free | Locked |
|---|---|
| name, colour, eye and parent component of the part | every step, sketch, body, parameter and group in it |
| its occurrences: insert, move, name, hold, delete | components, occurrences and joints in it |
| eye, transparency and exploded offset of everything in it | its materials and appearances, also their use on other bodies |
| joints, animations, selection sets and analyses of the document that point at the part | putting something into it; reordering its steps or placing others between them |
| deleting the part as a whole, the link goes with it | the rollback marker between its steps |
| an independent copy (`occurrence.copy`, `.makeIndependent`), it has no link | its parameters and dimensions in formulas of the document |

- **Rounding does not lock.** Every commit calculates all formulas again. When a number of the part differs by rounding only (1e-9 relative), `linkedChange` puts the stored one back and the change goes through.
- **Undo, redo and loading** do not pass the lock: they bring back a state that was allowed.
- **The permit.** Whoever changes a part on purpose (newer state, letting go) passes `commit(doc, linkPermit(component))`. It holds for one commit and this one part. A test keeps the list of files that may use `linkPermit`.
- **Solved joints** store their result with `withStoredJointResults`, which leaves out places and values inside the part. The view still takes `withJointResults`, so joints in it can move without being stored.

**Asking first.** Menus, keys and dialogs should not have to fail:

| Question | Call |
|---|---|
| May this command run with these parameters? | `commands.linkedRefusal(id, params)` |
| Does this belong to a part from a file? | `lockedPart(doc, id)` |
| Would the store take this finished document? | `linkedRefusal(before, after)` |
| The sentence for it | `linkedText(t, refusal)`, texts in `main.linked.*` |

The registry asks `commands/linked-policy.ts` before every command. It says which commands may name a part. **A new command is refused as soon as its parameters name a part or something in it, until it is listed in `ALLOWED`**, and `tests/fixtures/links/linked-commands.ts` has to list it, or the test fails. The answer of a refused command is `refused` with `details.reason: "linked"` and `details.linked`; `commandErrorText` translates it.

**Materials** of a part are never shared. When the user picks one for another body, `materials/own-look.ts` makes an equal copy for the document and takes it again the next time.

### The three actions

Like the insertion (50.11) every action has two halves: a plan as a pure function (`files/link-project.ts`), and a run (`files/link-project-run.ts`) that lets the engine build the result as a preview and then commits it as **one** undo step. Letting go changes no geometry and needs no preview. The types are in `files/link-types.ts`, the commands in `commands/builtin-link.ts`.

| Action | Command | Plan | Result |
|---|---|---|---|
| Put in | `linkedPart.insert` | `PlanLink` | `LinkPlan`: document, component, occurrence, `notes` (already here, another state) |
| Take over a newer state | `linkedPart.takeOver` | `PlanTakeOver` | `TakeOverPlan`, then `TakeOverStep` with `report`, `accept()` and `cancel()` |
| Let go of the file | `linkedPart.detach` | `PlanDetach` | `DetachPlan`: document and the parts in it that stay parts of their files |

- **`TakeOverReport`** is the list before taking over: changed, added and removed bodies, inner parts that changed with it, `losses` and steps that are newly red. `losses` names what loses its target: a side of a joint, a deleted joint, the link to another joint (`jointLink`), moves, a selection set, an analysis (`deleted`: it goes too). Empty means every reference holds. `doubts` (absent when empty) names references that keep their target but **should be checked** (see "The same number, another thing"). Whether a loop of joints still closes with the new dimensions is not in the list.
- **`SourceState`** says how the file stands to the embedded state: `newer`, `same`, `sameContent`, `older` (a warning), `otherProject` (new component and mark, the occurrences move over).
- **`LinkRefusal`** are the reasons of the insertion and `itself`, `circle`, `unsafe_name`, `too_many_links`, `marker`, `not_linked`, `step_failed`.
- **Putting a part in as the part of its file** always makes the formulas independent of the document unit (`withUnitsWritten`, 50.11), leaves the joints of the file in the part exactly as they are, also those on the origin or with a missing reference, shares no materials with the document and leaves the selection sets of the file behind. Otherwise the document could change the part after all.

**Taking over a newer state, the plan.** `planTakeOver` takes the old content out and puts the new one in with the **same** component, at the same places of the lists and of the time line. That gives the same mark and the same ids.

| Stays | Comes from the file |
|---|---|
| name, colour and eye of the part, and its occurrences | steps, sketches, parameters, formulas, bodies |
| eye, transparency and manual offset of the things that are still there (`FREE` in `link-lock.ts`) | components, occurrences and joints inside |
| names given here (`Breite_2`) and dimension numbers, by id | materials and appearances |

- **Another project** (`otherProject`): the same number means another thing there. So there is a new component with a new mark; whatever pointed at the old content points at nothing, instead of at something by chance. Only the occurrences move over. A reference to the origin of an occurrence belongs to the document and goes on holding.
- **The same number, another thing** (`files/link-identity.ts`): two copies that went on apart give the same numbers to different things. Files of old versions did so after an undo too.
  - **Proven** (`otherThings`): all things share one counter. If a number is a box in one state and a sketch in the other, a body of another step or a line of another sketch, the states parted before it, because no edit changes that. Then **everything from that number on** is another thing, counted per mark. Every reference to it gets a number that will never exist, is in `losses`, and no later state brings it back to life.
  - **To be checked** (`doubtsBetween`): the same kind, but another name **and** another content, or the step stands on something else entirely, or the target was gone and is there again. The reference stays and is in `doubts`. Only renamed or only other dimensions triggers nothing.
  - **Not detectable:** the same kind, the same name, the same base and no contradiction before it. That looks like a change of dimensions.
- **Only the digest** (`sameContent`): when everything embedded is the same, the plan changes the link only and nothing is built.
- **Circle:** when the chosen file holds this project, directly or in another one, putting in and taking over refuse it. `through` names the files between.
- **Rollback marker before the part:** nothing behind it is built, so nobody could say what gets lost. The plan refuses with `marker`.
- **A part in a part:** it comes with the outer one and changes only with it. After letting go of the outer one it is a part of its own file and keeps its double mark.

**Taking over a newer state, the run.** `takeOver` builds the plan as a preview and compares both documents, together with what the engine built of them, in `files/link-report.ts`. A loss is what held before and does not after; what was broken already is not named again. The answer `ready` stands until `accept()` or `cancel()` is called, and **one of them has to come**. `accept()` answers `changed` and commits nothing when the document changed meanwhile.

**A red step** of the new state is one of two things. To know which, `takeOver` builds the file once on its own: if the step is red there too, it is in `failing` and the state can be taken over. If it is built there, the part would not be the one of the file, and the answer is `step_failed`. Red with `mesh_missing` or `shape_missing` does not count: the engine had dropped the mesh, so it is sent once more and the state is built again (three times at most, then `failed`).

**Commands.** `linkedPart.insert` and `linkedPart.takeOver` let the user choose the file (`FileService.pickProject`); a caller never names a path. `takeOver` answers with the `TakeOverStep`, also for a refusal; `insert` and `detach` then answer `refused` with `details.refusal`. With the source `ui` the window claims the preview itself (`claimDialog`), for all others the command does.

**Tests:** `tests/unit/files/link-project.test.ts` (the plans), `link-identity.test.ts` (numbers with another meaning, also as a random test), `embedded-formulas.test.ts` (the same values in every unit), `used-numbers.test.ts` (the counter when saving), `tests/unit/engine/link-meshes-engine.test.ts` (a dropped mesh), `tests/unit/commands/link-commands.test.ts` (the commands), `tests/unit/engine/link-project-engine.test.ts` (four joints outlast a newer state, every loss is in the list before), `tests/unit/document/link-lock.test.ts` (the lock in the store), `tests/unit/commands/linked-part.test.ts` (every command of the program against a part from a file), `linked-part-lock.test.ts` (the same commands without the question before), `tests/unit/engine/links-engine.test.ts` (the same verdicts on 400 changed documents, saving and opening, the same bytes without links). `tests/fixtures/links/linked-document.ts` builds the document for them.

## 52.18 Where the file of a part is

The document of a part from a file (52.17) knows the name of the file at most, and a folder nearby. Only the main process of this computer knows the full place. The page never names it and never learns it: it names a file by the fields of the link, or by a **key** (32 hex digits, per window) the main process gives out for a file it has just seen. A key stands for **one** state that was seen, with its size and time.

**State:** main process, bridge and the logic of the page are built: the program remembers the place of every project file that was chosen in the dialog and became the file of a part, writes `folder` into the document and looks by itself. The interface shows it (`screens/main/linked-part-model.ts`, `use-linked-parts.tsx`): the sign at the part and the quiet line at the bottom only for “newer”, “onlineOnly” and “missing”; every state has a sentence of its own in the properties and in the double-click window, and the import window says before linking what `writtenPlace` puts into the project. In the demo `links` is null.

| File (`desktop/src/files/`) | What it does |
|---|---|
| `source-path.ts` | Paths as text only: checks what a project names (`nearPlace`) and decides what may be written into it (`folderFor`) |
| `source-memory.ts` | The memory: `linked-files.json` with the session data, so in the local folder and never in a roaming profile. Every uninstall removes `linked-files.json` and what an interrupted write of it left, because it holds full paths (`remove-saved-steps.cjs`, `SessionCleanup.cs`); the `session` folder stays |
| `source-probe.ts` | Looking: every name of the path, size and time, then at most the start of the file |
| `source-files.ts` | Puts the three together and answers the requests |
| `user-input.ts` | The last input of the user in each window, as the main process sees it itself |
| `node-ports.ts` | `nodeProbeFs` and `nodeDrives` (kind of the drives, folders of cloud services) |

**The requests** (`app/src/files/source-types.ts`, `files.sources` of the bridge; absent in the demo):

| Call | Answer |
|---|---|
| `look({ token, links, asked })` | one `SourceLook` per link. `asked: true` only as the direct result of a click. |
| `remember({ source, document, digest })` | keeps the place and the state. Call it only when the manifest of the file names this very `document`. |
| `folders({ token, from?, files })` | per file what belongs into `FileLink.folder`. Touches no drive. |
| `read(source)` | the whole file. Only after a click. |
| `open(source)` | opens the file as the project of the window, with a token and a lock file like after the dialog. Only after a click. |

**Without a click** a file is only looked at when all of this holds: chosen or confirmed on this computer; the remembered place fits what the link says about the folder; a drive of this computer; no folder of a cloud service; no link of the file system on the way. Otherwise the answer is `notLooked` with the reason. A place that only the project names is **never** touched without a click. When a project was copied together with its files the remembered place does not fit any more, and the program asks instead of telling about the old file.

**After a click** these are tried in order: the remembered place, the one the project names, another remembered place of this file. Even then a link of the file system is only followed when the choice in the dialog already led through it.

**What counts as a click.** `asked: true`, `read` and `open` are what the page says, and a page that was taken over can say anything. So only an input counts that the main process sees itself (`user-input.ts`: `input-event` of the window and its panel windows, and a choice in the system's dialog). `element.click()` in a script makes none. A key or a mouse button counts for 10 s (`JUST_NOW_MS`). Otherwise `asked: true` becomes a look without a click, and `read` and `open` answer HC-FILE-001 with `ECANCELED`.

| For each input | Limit |
|---|---|
| looking with `asked` | 3 requests (`LOOKS_PER_INPUT`) |
| `open` | 1 file |
| `read` with a key from a look with a click or from the dialog | every key once, up to 10 min after the last input (`PRESENT_MS`). That is how one click fetches all new states: `takeOverAll` first looks for all of them. |
| `read` with any other key | 1 file |

**How far a project leads.** A place only a project names lies at most two folders above it (`surroundings`). When a project is opened from there, the same limit goes on for everything it names (`Observation.within`), or step by step the whole drive could be reached. The limit is also in the memory (`within`) and in the backup (`originalWithin`). When the user chooses the file in the dialog, it is gone.

**What remains:** the main process sees that there was a click, not what was clicked. A page that was taken over can use a real click for one file in these surroundings. When an assistive program triggers a button without a key or the mouse, the program only looks as it does without a click; choosing the file in the dialog always works.

**Two stages.** When size and time are those of the memory, nothing is read (`unchanged`, with the digest of that time). Otherwise the start of the file comes (`head`, 66 KiB). It always holds the whole `manifest.json`, which is the first entry and not compressed. It is read in the page, not in the main process.

**What a project may name** (`nearPlace`): at most two folders up, then only down, never above the root, extension `.hcube`. Every name is checked with `fileNameFault`, and `CONIN$` and `CONOUT$` are refused as well. `placeOf` takes paths apart by their characters, not with `node:path`: `path.win32.isAbsolute("C:x.hcube")` says `false`, and `resolve` lands elsewhere all the same.

**What is written into the project** (`folderFor`): only a way within a common folder. Not when only the drive or the share is common, when the common folder is the user's own folder or one above it, or when a name of the way holds the name of the user or the computer (also as part of a word) or is a short form like `ANNAMU~1`. Then only the name of the file stands in the project. **The file name itself is not checked**: whoever names a file after himself passes that name on.

**Drives that do not answer.** Node runs file access on a few shared threads, and a call that hangs only gives its thread back when the system gives up. So: at most two files at once; after 2 s the answer is `unreachable`; as long as one call to a drive hangs, no second one to it is started. When both slots hang, all others get `busy`.

**Kind of drive, and cloud.** Node shows a network drive with a letter only in the resolved path, after touching it. So `nodeDrives` asks Windows with a short PowerShell call (`GetDriveType`) and reads the folders of cloud services from `SyncRootManager` with it. The answer counts for ten minutes. Without one the program only looks after a click; outside Windows that is always so. A file whose content is only online is told by the space it takes (0 with a size over 4 KiB, in a cloud folder also less than the size) and is not read when looking (`onlineOnly`): a single byte can download the whole file.

**Exchange between checking and reading.** After opening, kind, size, time and id of the file have to be the checked ones, else the look starts once more. On servers the id does not count.

**Log and bug reports** name neither folders nor file names: messages carry the system's code only, `read` answers with an empty `path`, and the check of the requests repeats no value.

**Choosing the file.** `FileFlow.pickProject` calls `files.open({ projectOnly: true })`. The dialog shows project files only; another file typed in there is refused unread with HC-FILE-003. Size and time are taken **before** reading, so a change meanwhile is noticed later. The place is only remembered once the file is the one of a part: `linkProject` and `takeOver` then call `SourceFile.isFileOf(component)`. A file that was only looked at in the import window, or put in as a copy, is not remembered.

**Same name, another place.** Without `folder` the link does not say where the file is: next to the project, on another drive or on a server. A backup on `D:` would look just the same in the project. So a file that was read counts for a part only when its place is certain: it was read with the key the look got for this part, it was chosen for this part (`isFileOf`), or the link names a folder and `folders` names the same one for it. Two parts whose links are the same in document, file and folder share one entry; the place remembered last holds for both.

### The folder in the document

`FileLink.folder` is only a hint for the case that a project moves together with its files. Without it everything works just the same.

| When | What happens |
|---|---|
| File read (`FileFlow.readProject`) | `SourceFile.place` says what will stand in the project. `writtenPlace(source)` (`files/link-place.ts`) turns it into file name, folder and reason, to be shown **before** linking. |
| Linking, newer state | The plan takes `place` into the link at once. |
| first save, "Save as" | The place of the project is only known after the dialog. So `doSave` asks `folders({ token: new, from: old })` after writing, before the old key is let go. It asks for the links of **all states**, those only undo or redo bring back included, at most 1000 per request. Only when a folder is different the file is written **a second time**. When this computer does not know the place, `folder` goes. |
| Click on "look" | For the files that were found `folder` is put right in the document. The file gets it with the next save. |

`DocumentStore.settleLinkFolders` writes the folders. It can only change `folder` of links the document made itself, so it needs no permit of the lock (52.17). It makes no undo step, holds for every state in undo and redo, and a saved document stays saved. For listeners it is a `join`. When the second write fails there is a whole project on the disk all the same; the document then counts as changed, and the next save makes up for it.

### Looking

`LinkWatch` (`app/src/files/link-watch.ts`) knows how the files of the parts stand. `getFileServices(...).links` holds it, `useLinkWatch` reads it; in the demo it is `null`. It keeps **what was seen in a file**, not whether a part is up to date. That follows from the document: an undo after a newer state brings the hint back without another look.

- **By itself:** when the model of the opened document was computed and drawn (`whenShown` in `files/host.ts`), and when the window gets the focus, at most every 30 s. No file watcher. Without parts from files it never asks. Measured in the real program with ten parts from files, ten times each: picture after 497 ms with looking and 493 ms without (median).
- **After a click:** `look()` or the command `linkedPart.look`, for all parts together. The click confirms the places the project names.
- **Another document opened:** a late answer does not count any more.

| `state` | Meaning |
|---|---|
| `unseen` | nothing is known; `why` names the reason (`notYet` or one of `NotLooked`) |
| `current`, `newer` | the same state as in the part, another one |
| `onlineOnly` | changed, the content lies only in the cloud |
| `missing`, `unreachable`, `unreadable`, `refused` | no file, no answer from the drive, no right to read, a place that is refused |
| `damaged`, `otherProject` | no project, another project under this name |

**The start of the file** is read by `readSourceHead` (`files/source-head.ts`). It takes only exactly the form the program writes: first entry `manifest.json`, not compressed, not encrypted, at most 64 KiB, the right checksum, valid UTF-8 and JSON. Only `documentId` and `historyDigest` go any further. A forged start can cause a wrong hint at most, because the engine reads the whole file before anything is taken over.

**A newer state without a dialog:** `linkedPart.takeOver` with `known: true` reads the file the link names and answers as usual, or with `noFile` and the state of the part. Without `known` the user chooses the file; that is also the way to find a file again. When a file that was found has the same state but another name or folder, only the link changes (`sameContent`).

**Opening the file of a part:** `linkedPart.openFile` (`LinkWatch.openFile`, `FileFlow.openSource`) opens it in the place of the open document and answers with an `OpenFileStep`. It looks first: when the file is missing or something else lies there, the answer is `noFile` with the state of the part, before the question about saving. After that it goes on like "Open": question, lock file, reading. When it fails then, the program looks once more, and the open document stays. In the main process (`FileService.openSource`) every reading of this file checks the way name by name, also after "Open anyway", and where the full path stands otherwise there is only the name of the file, also after saving. The demo does not have the command.

**All newer states:** `takeOverAll(decide, stopped)` goes through the parts one after another. `decide` shows the list of one part and answers `accept`, `leave` or `stop`. Every part is an undo step of its own. When nothing of the part is different, only the digest is brought up to date, without asking. Several parts from one file read it once. `stopped` says whether the user has ended the run, also while no list is open. It is asked before and after every part and after its file was read; the part the run is at then stays as it is and is in `left`, and the result says `stopped: "user"`.

**Tests of the page:** `link-watch.test.ts` with `link-world.ts` (file flow, commands and main process are real, the drives are imaginary), `source-head.test.ts` (every wrong start), `tests/e2e/specs/linked-watch.spec.ts` (in the real program).

**Tests of the main process** (`tests/unit/files/`): `source-path.test.ts` (every way out, made-up paths, no user name), `source-probe.test.ts` (order, links, exchange, hanging drives), `source-files.test.ts` (without and after a click, memory, no places in answers and log), `source-disk.test.ts` (real disk, junction, real project), `files-ipc.test.ts` (check of the requests). `source-helpers.ts` builds the imaginary computer for them.

# 53 Manual and help in the program

The user manual exists three times: as a PDF, as an HTML page for reading offline and as the help in the program, which shows the same HTML page in a panel beside the 3D view. All three come from the same two Markdown files. This chapter describes the build, the delivery and the help in the program; what the manual should say is not regulated here.

## 53.1 Overview

```mermaid
flowchart LR
  MD["Markdown, images, clips<br/>docs/handbuch/de and en"] --> PDF["PDF<br/>scripts/docs-pdf"]
  MD --> HTML["HTML manual<br/>scripts/docs-html/build.mjs"]
  HTML --> DEV["_build/handbuch-html/de and en"]
  HTML --> INS["resources/handbuch/de and en<br/>in the installed program"]
  DEV --> SERVE["Main process<br/>app://halfcube/handbuch/language/"]
  INS --> SERVE
  SERVE --> FRAME["Panel beside the 3D view<br/>app/src/help/HelpPanel.tsx"]
  SERVE --> CARD["Cards at the tools<br/>fetch the clips"]
```

*Figure 53.1: From Markdown to the help in the program.*

| Part | Where | Job |
|---|---|---|
| Source | `docs/handbuch/de/HANDBUCH.md`, `docs/handbuch/en/HANDBOOK.md`, next to them `bilder/` and `clips/` | Text, images and the clips of the tools. Both languages number their sections alike. |
| Building HTML | `scripts/docs-html/` | `build.mjs`, `anchors.mjs`, `check-anchors.mjs`, `clip-figures.mjs`, `clips.mjs`, `cross-refs.mjs`, `page.mjs`, `README.md` (53.2 to 53.4). |
| Delivery | `desktop/src/manual-serve.ts`, `desktop/src/manual-path.ts`, `serveManual` in `desktop/src/main.ts`, the plug-in `manualFiles` in `vite.config.ts`, `manualResponseHeaders` in `config/security.ts` | The main process and the dev server hand the manual out to the program (53.5). |
| Help | `app/src/help/` | Panel, cards at the tools, intro and hints (53.6). |
| Tests | `tests/unit/docs/`, `tests/unit/help/`, `tests/e2e/specs/help-panel.spec.ts`, `live-helper.spec.ts`, `manual-clips.spec.ts` | 53.8. |

## 53.2 Building the HTML manual

| Command | Effect |
|---|---|
| `npm run build:manual` | `node scripts/docs-html/build.mjs`: writes `_build/handbuch-html/<de\|en>/`. Options: `--out-dir`, `--lang de\|en`, `--channel`, `--version-id` (five numbers), `--version-file`. |
| `npm run build:clips` | `node scripts/docs-html/clips.mjs`: makes the clips from the raw recordings (53.4). |
| `npm run check:manual-anchors` | `node scripts/docs-html/check-anchors.mjs`: checks the section ids (53.3). |
| `npm run check:manual` | `node scripts/docs-pdf/check-manual.mjs`: checks the user manual before it is rendered (images exist, both languages match, figure references carry the number, nothing internal in the public text). |

`build.mjs` takes the same Markdown file and the same renderer as the PDF (`renderBody` and `parseFrontMatter` from `scripts/docs-pdf/render.mjs`); version and date come from `version.txt` as there. Result per language, one folder that runs from disk (`file://`) without a server:

| File | Content |
|---|---|
| `index.html` | the whole manual on one page, with navigation at the side, light and dark |
| `anchors.json` | every id of a heading: `{ format, lang, version, anchors: [{ id, depth, number, title }] }` |
| `manual.css`, `manual.js` | style and a small script (contrast mode, open chapter of the navigation, the clips) |
| `fonts/`, `assets/` | Geist and Geist Mono with `OFL-LICENSE.txt`, the wordmark in both colour sets |
| `bilder/` | the images as they are; width and height of the PNG are attributes in the HTML (taken at scale 2, shown at half size; the title `1x` in the Markdown marks an image taken at scale 1) |
| `clips/` | `docs/handbuch/<language>/clips/<id>.webm`, only files `CLIP_NAME` allows (`^[A-Za-z0-9][A-Za-z0-9-]*\.webm$`) |

The run also writes `manifest.json` (languages, number of ids and images). The script stops when the page would load anything from outside its folder (`verifyPage`: references to the outside, CSS from the network, doubled or missing ids), when an image is a network reference or lies outside the manual folder, when a Mermaid diagram is in the text (the HTML build has no script for it) and when a clip marker has no file. The page carries its own Content-Security-Policy (`CONTENT_SECURITY_POLICY` in `page.mjs`: only its own folder, no `unsafe-inline`), so everything comes from `manual.css` and `manual.js`, nothing inline.

**Cross references.** References in the text such as “section 7.12”, “sections 7.3 and 7.4” or “chapter 9” (German “Abschnitt 7.12”, “Abschnitte 7.3 und 7.4”, “Kapitel 9”) become links to `#s-7-12` in the HTML through `cross-refs.mjs` (`linkCrossReferences`). Only the numbers are the link (`<a class="xref">`), and only in text: not in code, preformatted blocks, headings, existing links and quotations in quotation marks (“Section 2 added” is a message of the program, not a reference). The step runs in `renderManual` after `renderBody`; the PDF does not know it and stays as it is. A reference that names a section the manual does not have stops the build and names the place: the Markdown is wrong then, not the link. Inside the frame of the panel `<a href="#s-7-12">` just works: the address changes only inside the frame, and `HelpPanel.tsx` learns the new section through `hashchange` (`reportShown`). Tested in `tests/unit/docs/manual-cross-refs.test.ts`.

**Display.** `index.html?theme=light` and `?theme=dark` force a colour, otherwise the system setting counts. With `?embed=1` the page shows itself for the panel in the program: no side navigation (the program sets `data-toc` on the root element when the reader wants the contents) and narrower typography.

**In the installer.** `scripts/build-installer.ps1` calls `build.mjs --out-dir <…>/handbuch --channel <channel>` (and `--version-id` when set), checks that each language has `index.html` and `anchors.json`, and packs the folder with `--extra-resource` to `resources\handbuch\de` and `resources\handbuch\en` of the program folder; afterwards it checks that `resources\handbuch\<language>\index.html` is in the packed folder. `docs\handbuch`, `scripts\docs-html`, the fonts, `render.mjs` and `theme.json` of the PDF build and the wordmark go into the stamp of the program folder.

## 53.3 Section ids and the table of the program

The same rule for both languages, in `scripts/docs-html/anchors.mjs`:

| Heading | Id |
|---|---|
| `# 7 …` | `s-7` |
| `## 7.12 …` | `s-7-12` |
| `### Title` without a number under 7.12 | `s-7-12--title` (slug of the text, language-specific; code never refers to it) |

Repeated slugs below one section get `-2`, `-3` …; a number that occurs twice in one manual is an error. An id changes when a section gets another number.

`app/src/help/manual-anchors.ts` is the one table that maps help topics to ids (`MANUAL_ANCHORS`, `manualAnchor(topic)`). Code names a topic, never a number. The file must stay plain data (no import) because `check-anchors.mjs` loads it directly. `npm run check:manual-anchors` (and `tests/unit/docs/manual-anchors.test.ts`) fails when an id of the table is missing in one of the two manuals or when the numbered ids of the two languages are not the same. Renumbering a manual therefore means: adapt the table; the check shows what.

`app/src/help/help-context.ts` says which topic belongs to the moment (`helpTopicFor`): an open window first (settings, parameters, import, export), then a running command, then the sketch tool, then the sketch, then the Animation, Render and Drawing workspaces, otherwise the main window. `COMMAND_TOPIC` maps the commands of the body tools (a command without an entry shows the overview of its group, `bodyFunctions`), `SKETCH_TOOL_TOPIC` the sketch tools (a tool without an entry shows "Drawing", `drawing`). `help-context.ts` is pure; the main window hands in the facts.

`app/src/help/tool-topics.ts` (`furtherToolTopic`) knows the sections of the other tools of the toolbar: those of the group menus, of the construction geometry (prefixes `constructionPlane-`, `constructionAxis-`, `constructionPoint-`) and of the button “3D drucken”. Several tools may share one section (box, cylinder, sphere and torus in 9.21). `toolHelpTopic` asks `help-context.ts` first, then this table; what F1 shows while a command runs does not change.

## 53.4 Clips of the tools

Every tool with a card can have a short clip: `docs/handbuch/<language>/clips/<id>.webm`. It is recorded from the real program, never drawn.

**Recording.** `tests/e2e/specs/manual-clips.spec.ts` starts the built program in a fixed window of 1280 × 800, does the steps of the tool on made-up data with a visible pointer (helpers in `tests/e2e/support/manual-clips.ts`: `openClipWindow`, `glide`, `tap`, `typeSlowly`, `hold`, `recordClip`, `crop16x9`) and records the window. It also checks the result (sketch lines, volume of the part) and that no card or dialog is cut in half by the crop (`expectNothingCut`). The test runs only when `HALFCUBE_MANUAL_CLIPS` is set (`1` writes to `_build/clips-raw/<language>/`); `HALFCUBE_CLIPS=line,extrude` limits it to some clips. The raw recording has a `<id>.webm` and a `<id>.json` per clip (crop in CSS pixels, the seconds to skip and keep, the frame rate).

**Encoding.** `npm run build:clips` (`clips.mjs`) crops and encodes into `docs/handbuch/<language>/clips/`: VP9 in WebM, no sound, 640 × 360, 25 or 15 frames per second. The aim is about 50 kB per clip, the limit 120 kB (`CLIP.aim`, `CLIP.limit`): the encoder raises `crf` step by step from 34 to 44 and the run fails when a clip stays above. The crop must be 16:9. `ffmpeg` comes from Playwright's registry (`npx playwright install ffmpeg`), from `HALFCUBE_FFMPEG` or from `--ffmpeg`; it is a build tool only and never shipped. The same input gives the same file (no encoder version, no date in the container). `clips.json` in the source folder lists every clip with size, length, frame rate and `crf`; only the `.webm` files go into the manual. `npm run build:clips -- --check` checks size, index and that both languages have the same clips, without `ffmpeg`.

**In the text.** In the Markdown a marker stands alone on its line, with a blank line before and after, usually right under the heading of the tool: `<!--clip:line-->`. The PDF does not print the comment. `clip-figures.mjs` turns it into a figure with the clip and the caption "Short clip: …" or "Kurzer Clip: …" in the HTML. The room is reserved at 16:9 from the start (nothing moves); the video is muted, loops, has `playsinline` and `preload="none"`, never `autoplay`. `manual.js` loads the first picture when the clip comes within 600 px of the screen, plays it only while at least 40 % is in view and pauses it otherwise; with the system setting "reduce motion" nothing starts by itself. Without the script it is a plain video with the browser's controls. When printing, the clips are hidden. A marker without a file and a marker that does not stand alone on its line stop the build.

Three things belong together for every clip: the marker in both manuals, the name in `CLIP_TITLES` (German and English, `clip-figures.mjs`) and the id in `SKETCH_CLIPS` or `BODY_CLIPS` (sketch sections in chapters 4 to 8 use the first list, chapter 9 the second; `tests/unit/docs/manual-clip-figures.test.ts` checks it). The name is the id of the tool as the toolbar knows it; where a sketch tool and a body tool have the same id (`fillet`, `mirror`) the body tool keeps it and the sketch tool is called `sketch-fillet` or `sketch-mirror` (`clipFileOf` in `app/src/help/tool-help.ts`). The arcs by centre and by tangent have a card and no clip.

## 53.5 How the program delivers the manual

The program's page has a strict Content-Security-Policy (`config/security.ts`, `default-src 'self'`): a frame and a video may only come from the own origin. The panel therefore does not read the manual from `file://` but from the own scheme: `app://halfcube/handbuch/<language>/<file>` (the host is `branding.slug`).

- **`desktop/src/manual-serve.ts`** (pure, tested without Electron in `tests/unit/docs/manual-serve.test.ts`): `parseManualRequest(path)` recognises `/handbuch/<language>/…`; the language is `de` or `en`; the file is relative to the folder, without `..`, without an absolute path or drive, without backslash, colon and control characters, without a part that begins or ends with a space or a dot. `manualContentType` allows only what the manual consists of (`MANUAL_CONTENT_TYPES`: `.html`, `.css`, `.js`, `.json`, `.svg`, `.png`, `.woff2`, `.webm`, `.txt`). `manualFilePath` checks the path and `isInsideFolder` the real path after links are resolved. `parseByteRange` reads `Range: bytes=…` (one range, from the end `-N`; several ranges and other units get the whole file; an unsatisfiable range is `invalid`, answer 416). `clipsIndexOf` makes the list of the clips.
- **`desktop/src/manual-path.ts`** (pure): `resolveManualFolder` finds the folder. In the packaged program only `process.resourcesPath/handbuch/<language>`, otherwise `HALFCUBE_MANUAL_DIR/<language>` (the folder that holds the language folders), otherwise `_build/handbuch-html/<language>` of the repository. When `index.html` is missing, a message names the command to build it (or, in the program, the hint to reinstall). `manualUrl` builds the `file://` address for the system browser with a checked id and colour; `isManualAnchor` and `MANUAL_ANCHOR_PATTERN` are the same rule as in `anchors.mjs`; `parseOpenManualRequest` checks what the page sends (language `de`/`en`, id, colour `light`/`dark`).
- **`serveManual`** in `desktop/src/main.ts`: a request that `parseManualRequest` recognises gets the file from the folder of the language; everything else under `/handbuch/` is 404 and is never looked up in the web build. The answer carries `Cache-Control: no-store`, `Accept-Ranges: bytes` and `manualResponseHeaders` (the program's headers, only with `frame-ancestors 'self'` instead of `'none'`, so the main window may show the manual in a frame). A video asks for parts of its file (to play it, to loop it): `Range` is answered with 206 and `Content-Range`, an unsatisfiable range with 416, `HEAD` with `Content-Length`. The file `clips/index.json` does not exist on disk: the main process makes it from the folder `clips/` and always answers it, as an empty list without a manual or without clips, so the cards' question never ends in an error.
- **The scheme `app` and `stream`.** `protocol.registerSchemesAsPrivileged` in `main.ts` gives the scheme `app` the privileges `standard`, `secure`, `supportFetchAPI` and `stream`. `stream` is there because without it a video element can only play files of up to 64 KiB from this scheme (a larger one ends in a format error). That is what the comment at that place in the code says; a run without `stream` was not made for this manual. The privilege is needed because the clips come through this scheme.
- **The dev server** (`vite.config.ts`, plug-in `manualFiles`): the same functions from `manual-serve.ts` and `manual-path.ts`, the same list `clips/index.json`, the same headers, `Range`, 416 and `HEAD`, under `/handbuch/<language>/` of its own origin. The folder is the build (`npm run build:manual`) or `HALFCUBE_MANUAL_DIR`; when it is empty the server answers 404 and the panel shows the notice `HC-HELP-001`.
- **In the system browser.** The IPC channel `IPC_OPEN_MANUAL` (`desktop/src/external-ipc.ts`) opens the program's `index.html` as a `file://` address with `shell.openExternal`. It answers only the main frame of the own page, checks the request with `parseOpenManualRequest` and builds the address only from the own manual folder, the id and the colour; the page never names a file. The bridge is called `openManual` (`app/src/platform.ts`).

## 53.6 The help in the program (`app/src/help/`)

There are three parts: the panel with the manual, the cards at the tools and the live helper (intro and hints).

### The panel beside the 3D view

- **State** (`help-store.ts`, one store per window in `help-runtime.ts`): open or closed, the section the panel was last asked to show (`anchor`), the section the manual shows now (`shown`), a counter `jump` for "go there again" and the width. The book in the title bar and F1 call `press(contextId)`: closed, it opens at the section of the moment; open and elsewhere, it jumps there; open and already there, it closes. A card calls `openAt`. **The panel never follows the program by itself**; whoever is reading is not thrown to another page.
- **Address and width.** The open panel and its section are in the address of the window (`?help=s-4-6`, `help` in `screens/main/url-state.ts`, checked with `helpPattern`), so F5 leaves it as it was. The width is the setting `help.width` (`HELP_WIDTH_KEY`, 320 to 720 px, default 400, the default without a valid value); the window takes back what the 3D view needs (`panelWidthFor`, at least 480 px stay for it).
- **`HelpPanel.tsx`** draws the panel at a slot in the window's layout (the view gets narrower, nothing lies over the model), but from outside the root element of the page, so a modal window that makes the page behind it inert does not lock the manual that explains it. The page sits in an `iframe` of the same origin (`manualFrameAddress`: `/handbuch/<language>/index.html?embed=1&theme=<light|dark>#<id>`). A frame is the one way to show a page with its own styles, scripts and ids under the strict policy. Because it has the same origin, the panel reads the address in the frame (the reader's section, `reportShown`), sets colour and contents, forwards F1 and closes on Esc, and opens links to the Internet with the bridge `openExternal` in the system browser instead of in the frame. When the loaded page has no element `#content` (404, missing folder) the panel shows `HC-HELP-001`; when opening in the system browser fails, `HC-HELP-002`. The width can be dragged at the left edge, set with the arrow keys (Shift: bigger step, Home and End: smallest and largest) and reset to the default with a double click.

### Cards at the tools

Pointing at a tool for a while (or going to it with the keyboard) shows a card under the tool row: name, key, one or two sentences and the link "Mehr im Handbuch" ("More in the manual"); a little later a short clip of the tool unfolds, if there is one. The card lies over the view, never inside the toolbar, and takes no room.

- `tool-help.ts` lists the tools with a card (`TOOL_HELP_IDS`, per tab `body` and `sketch`), gives the key of the text (`main.helpTools.<tab>.<id>`), the topic for the link (`toolHelpTopic`, from `help-context.ts`) and the file name of the clip (`clipFileOf`).
- **Tools in a group menu and “3D drucken”.** Every tool of the toolbar catalogue has a card: the buttons, the entries of the group menus (`ToolMenuItem` in `Toolbar.tsx`; `MenuItem` takes `help` for it, the pointer events and `aria-describedby` of the card) and the small buttons of the constraints (`CompactTool`). The button “3D drucken” (`print/PrintButton.tsx`) has the id `print` in the tab `body` and is no tool of the catalogue (`OUTSIDE_THE_CATALOGUE` in the test). The card of a menu entry stands **beside the whole menu** at the height of the entry (`card-place.ts`: `placeBesideMenu` puts it right of the menu, else left, at the distance `MENU_GAP`; `placeBelowRow` is the place under the tool row), so it covers neither the entry nor a neighbour. In a window where neither side has 280 px of room (a menu of three columns in the smallest window) it stands at the window edge that is farther from the entry and covers the column there. An entry that cannot be used has no card; its reason stands in the menu. The card beside a menu is at `z-[91]` over the menu (`z-[90]`), the one under the row at `z-[55]`.
- **Esc and the menu.** `ToolHelpHost` never takes an Esc that is typed inside a menu (`[role="menu"]`): it only closes the card and lets the key through, and the menu (`FloatingMenu`) closes with the same press. When the entry goes away (the menu closes), `useMenuToolHelp` calls `CardController.release(key)` on unmount: the card goes at once, unless the pointer rests on it (a press on “More in the manual” closes the menu as a press outside, and the card must not vanish before that).
- **The way to the card.** On the way to the link “More in the manual” the pointer often crosses neighbouring entries. For the entries of one menu (`hold` in `CardRules`) the shown card therefore stays `HOLD_SWITCH_MS` (260 ms) when the pointer touches the next entry; only when the pointer rests there does that entry's card replace it, without a gap, and if the pointer reaches the card first, the card stays.
- `ToolHelp.tsx` (`ToolHelpHost`, `useToolHelp`, `useMenuToolHelp`) binds the tool buttons to the card; a tool that cannot be used keeps its small tooltip, which says why. `Toolbar.tsx` passes `help={{ tab, id, key }}` to every tool button, the rest follows from the list. The card asks once per language for the clips: `clips/index.json` (`clipIndexAddress`); a clip is shown only when its file is in that list (`clipAddress`).
- `card-timing.ts` is a state machine without DOM, tested with a fake clock: the card appears after `CARD_DELAY_MS` (600 ms) of rest on the tool, and after `FAST_DELAY_MS` (120) when a card just went away (`FAST_WITHIN_MS` 800). After `CLIP_DELAY_MS` (1400) the clip unfolds. On leaving, the card stays `LEAVE_GRACE_MS` (260) so the pointer can cross over to the card; Esc and a press on the tool close it until the pointer has left and come back.
- The settings `helpCards` ("Hilfe-Karten an Werkzeugen", default on) and `helpClips` (default on, matters only while `helpCards` is on) are in the settings dialog and stored as `settings.<key>` (`prefs/settings.ts`). With reduced motion (`prefers-reduced-motion`) a clip does not start by itself.

### Intro and hints (the live helper)

- **Intro** (`IntroDialog.tsx`, `IntroArt.tsx`): a dialog of one fixed size with six steps (`INTRO_STEPS`; `INTRO_CONTENT`: `welcome`, `sketch`, `draw`, `extrude`, `view`, `help`). It comes once by itself on the first start; the last step offers "Hinweise zeigen" ("Show hints"). The words are in `main.liveHelper.intro.steps.<name>` (`translations/{de,en}/main/liveHelper.json`).
- **Hints** (`HintsLayer.tsx`, `hint-place.ts`): the page is dimmed, a thin sharp frame stands round the real control, and a calm card with a title, one or two sentences, "step x of y", "next" and "skip" says what it does. The layer lies over the whole main window, over the help panel as well, and keeps the keyboard (Tab stays on the card, Esc ends, the arrow keys go on and back). It finds the controls by `data-hint="<id>"`; a control that is not on the page right now is skipped, so a hint never points at nothing. The frame follows the control while the window is resized or something scrolls (one measurement per frame, only while the hints are open). The last card has the button "Handbuch öffnen" ("Open manual").
- **Which hints there are** (`live-helper-model.ts`): two views (`HINT_VIEWS`: `main`, `sketch`). `HINT_ORDER.main` is `start`, `tools`, `browser`, `timeline`, `search`, `help`; `HINT_ORDER.sketch` is `draw`, `palette`, `browser`, `navigator`, `finish`, `timeline`, `help`. The words are in `main.liveHelper.hints.<view>.<id>`.
- **The `data-hint` marks** sit at: `start` at the tool "Sketch" (`Toolbar.tsx`, `ToolButton`), `tools` at the tool row (outside a sketch), `draw` at the group "Create" of the sketch tab (`Group`, property `hint`), `finish` at the button "Finish sketch", `browser` at the tree (`BrowserTree.tsx`), `timeline` at the timeline (`Timeline.tsx`), `search` at the search field (`CommandSearchField.tsx`), `help` at the group of book and question mark in the title bar (`TitleBar.tsx`), `palette` at the sketch palette (`SketchPalette.tsx`) and `navigator` at the axis navigator (`viewport/AxisNavigator.tsx`). `tests/unit/help/hint-marks.test.ts` checks that every id in `HINT_ORDER` occurs somewhere in `app/src/screens` or `app/src/viewport` as a mark (or as a property `hint`).
- **When something opens by itself** (`LiveHelperHost.tsx`, `autoStart` and `isFree` in `live-helper-model.ts`): the intro on the first start, the hints of the sketch view on its first visit, those of the main window never by themselves (they are offered at the end of the intro and stay behind the question mark). Nothing opens while something owns the screen: the loading and welcome screens, a dialog (also "What's new"), a running function command, a switched-on sketch tool (other than "Select"). After that the helper waits `SETTLE_MS` (450 ms) so the window before it has really gone. An open run of hints is hidden while a dialog is open; when the view changes under a run, it ends.
- **What has been seen: the setting `help.seen`** (`HELP_SEEN_KEY` in `prefs/setting-keys.ts`, `live-helper-store.ts`, `parseSeen` and `formatSeen`). The value is a list of names separated by commas: `intro`, `main`, `sketch` (allowed `^[a-z]+(,[a-z]+)*$`, at most 30 characters). A name counts as seen the moment the thing is shown (not only at its end): when a crash, an error or a reload closes the helper, it does not come back by itself. Showing the intro makes `intro` and `main` seen together. Unknown words are left out when it is read. When nothing is seen the key is removed. The question mark of the title bar (and the search command "Hinweise zeigen") shows the hints of the current view again and changes nothing in `help.seen`; the button under Settings → Help (`HelperRestart.tsx`, `restartAll`) removes the key and asks for the intro, so every view shows its hints by itself again.
- **How the end-to-end runs turn the helper off.** On a fresh data folder the intro and the hints would come over every main window and stand in the way of every other test. So the start of the test program writes `help.seen` = `intro,main,sketch` (`HELP_ALL_SEEN` in `tests/e2e/support/electron-app.ts`, `markHelpSeen`) into the settings file before the program starts, unless the file has a value already. And the fixture resets the settings before every test and writes `help.seen` = `HELP_ALL_SEEN` again (`tests/e2e/support/fixtures.ts`, `app.open(search, settings)`). A test that is about the helper brings its own value: `app.open(search, { "help.seen": "none" })` (the name `none` is none of the names, so nothing is seen; `tests/e2e/specs/live-helper.spec.ts`).

## 53.7 What you do when you add a tool

A new tool (body tool or sketch tool; for the step kind itself chapter 17 applies) needs these places, in this order:

1. **Manual, both languages.** A section in `docs/handbuch/de/HANDBUCH.md` and `docs/handbuch/en/HANDBOOK.md` with the same number; images from the capture script, never by hand. `npm run check:manual` and `npm run check:manual-anchors` show what is wrong.
2. **Id.** Every tool of the toolbar needs a section for the link of the card: a topic in `MANUAL_ANCHORS` (`app/src/help/manual-anchors.ts`) with the id of the section, then either an entry in `tool-topics.ts` (`furtherToolTopic`) or, when F1 should also jump there while the tool runs, an entry in `COMMAND_TOPIC` (body tool, the key is the command) or in `SKETCH_TOOL_TOPIC` (sketch tool, the key is the id) in `help-context.ts`. Without an entry F1 shows the overview of the group or "Drawing".
3. **Card.** The id in `TOOL_HELP_IDS` (`tool-help.ts`, in the tab of the tool) and the text under `main.helpTools.<tab>.<id>` in `translations/de/main/helpTools.json` and `translations/en/main/helpTools.json`: one or two sentences, 20 to 220 characters (`tests/unit/help/tool-help.test.ts`). This holds for every tool of the toolbar, also one that stands only in the group menu: `tests/unit/help/tool-catalogue.test.ts` walks the whole catalogue (buttons and menu entries of both tabs) and fails when a tool has no text in both languages or no section that exists in both manuals. When a sketch tool and a body tool share an id (`fillet`, `mirror`, `move`, `scale`), the clip of the sketch tool gets the prefix `sketch-` (`SKETCH_CLIP_PREFIXED`).
4. **Clip (optional).** A scene in `tests/e2e/specs/manual-clips.spec.ts` under the id of the tool (with the prefix `sketch-` when a sketch tool and a body tool have the same id), then recording and `npm run build:clips` (53.4). Also the marker `<!--clip:id-->` in both manuals, the names in `CLIP_TITLES` and the id in `SKETCH_CLIPS` or `BODY_CLIPS`. Every clip file belongs to exactly one tool with a card (`tests/unit/help/clip-map.test.ts`); every tool with a card must be in the toolbar of its tab.
5. **Hint (rare).** The ten hints belong to controls of the view, not to single tools. A new hint needs the id in `HintId` and `HINT_ORDER` (`live-helper-model.ts`), the mark `data-hint` at the element, the words under `main.liveHelper.hints.<view>.<id>` in both languages and, when the hint touches the intro, the matching step in `main.liveHelper.intro.steps`.
6. **Documentation of the function.** `docs/funktionen/funktionen.json`, then `npm run features` (chapter 17, point 11).

## 53.8 Tests

- `tests/unit/docs/manual-anchors.test.ts` (ids, the program's table, the HTML build), `manual-clip-figures.test.ts` (markers, the same markers in both languages, every clip file used exactly once, the PDF is the same with and without markers), `manual-clips-build.test.ts` (`copyClips`), `manual-cross-refs.test.ts` (references become links, not in code and headings, a missing section stops the build), `manual-path.test.ts` and `manual-serve.test.ts` (paths, ranges, headers, the request to open in the browser).
- `tests/unit/help/`: `card-timing.test.ts`, `clip-map.test.ts`, `help-context.test.ts`, `help-store.test.ts`, `hint-marks.test.ts`, `hint-place.test.ts`, `live-helper-contrast.test.ts`, `live-helper-model.test.ts`, `live-helper-store.test.ts`, `tool-help.test.ts`, `card-place.test.ts`, `tool-catalogue.test.ts`.
- End to end: `help-panel.spec.ts` (builds the manual into a folder of its own per process and sets `HALFCUBE_MANUAL_DIR`, because the test program has no repository next to it; F1, width, cards), `live-helper.spec.ts` (intro, hints, question mark, a missing control, waiting during a dialog), `manual-clips.spec.ts` (records only when `HALFCUBE_MANUAL_CLIPS` is set), `help-menu-cards.spec.ts` (cards at menu entries and at the button “3D drucken”: beside the menu, one Esc closes menu and card, the link opens the section, a cross reference in the panel jumps).

# 54 npm scripts at a glance

The scripts are in `package.json`. The column "What it does" follows the command and the head of the script.

| Script | Command | What it does |
|---|---|---|
| `typecheck` | `node scripts/i18n/catalogue.ts --check && tsc -p tsconfig.app.json && tsc -p tsconfig.desktop.json && tsc -p tsconfig.node.json` | Checks the texts first (60.1), then the types of the app (`tsconfig.app.json`), of the desktop part (`tsconfig.desktop.json`) and of the tool files (`tsconfig.node.json`: `config`, `tests`, `scripts/notices`, `scripts/features`, `scripts/ci` and the configurations of Vite, Vitest and Playwright). |
| `texts` | `node scripts/i18n/catalogue.ts` | Checks the German and English texts and rewrites `messages.generated.ts` (60.3). |
| `lint` | `oxlint --type-aware --deny-warnings …` over `app`, `desktop`, `config`, `scripts`, `tests` and the configuration files | Every warning is an error. |
| `test` | `vitest run` | All unit tests (`tests/unit/`). |
| `test:e2e` | `node tests/e2e/run.mjs` | The end-to-end runs against the real program (Electron with the native engine) on this computer; builds the bundles once. Further arguments go to `playwright test`. Environment: `HALFCUBE_E2E_SKIP_BUILD=1` (bundles of the previous run), `HALFCUBE_E2E_ENGINE_EXE=<path>` (another engine, chapter 17 point 12), `HALFCUBE_E2E_FORCE_DPR=<factor>` (scaling of the windows, default 1). The windows open inactive and do not take the focus. |
| `build:demo`, `serve:demo`, `test:demo` | `vite build --config vite.demo.config.ts`, `node config/demo/serve.ts`, `playwright test --config playwright.demo.config.ts` | Builds the browser demo, shows it on this computer, tests it in a browser without a window (chapter 65). |
| `check:protocol` | `node protocol/generate.mjs --check` | Fails when the generated files (TypeScript, C++, schemas) do not match `protocol/engine-protocol.json` and `protocol/parts/` (6.1). Without `--check` the script writes them. |
| `ci:checks` | `typecheck`, `lint`, `test`, `check:protocol` one after the other | The set a contribution passes (chapter 17 point 12). |
| `notices`, `check:notices` | `node scripts/notices/generate.ts [--check]` | Writes or checks the list of third-party components of the About view (`app/src/about/third-party.generated.ts`, `app/public/licenses/*.txt`). Exit codes: 0 fine, 1 generated files differ, 2 an input is missing or inconsistent. |
| `check:notices-bundle` | `node scripts/notices/verify-bundle.ts` | Builds the page once into a temporary folder and checks that every package that ends up in it belongs to an entry in `third_party/notices.sources.json`. |
| `features`, `check:features` | `node scripts/features/generate.ts [--check]` | Writes or checks the feature overview `docs/funktionen/FUNKTIONEN.md` and `FEATURES.md` from `app/src/features/data.ts`. |
| `check:manual` | `node scripts/docs-pdf/check-manual.mjs` | Checks the user manual of both languages (53.2). |
| `check:manual-anchors` | `node scripts/docs-html/check-anchors.mjs` | Checks the ids the program refers to (53.3). |
| `build:manual` | `node scripts/docs-html/build.mjs` | Builds the HTML manual into `_build/handbuch-html/` (53.2). |
| `build:clips` | `node scripts/docs-html/clips.mjs` | Encodes the raw recordings into the clips (53.4). |
| `dev:web`, `build:web` | `vite --config vite.config.ts`, `vite build --config vite.config.ts` | Dev server and build of the page (`app/`). The dev server hands out the manual under `/handbuch/` (53.5). |
| `build:desktop` | `vite build --config vite.desktop.config.ts` | Builds the main process and the preload script into `_build/desktop/` (`main.cjs`, `preload.cjs`, `icon.png`). |
| `start:desktop` | `electron .` | Starts the program from `_build/desktop/main.cjs`. |
| `make:icons` | `node scripts/make-icons.mjs` | Makes the icons and `icon.ico` from the square logo (`branding/source/logo-square.png`); the logo is only scaled down, never redrawn. |
| `make:theme-css` | `node tests/unit/theme/generate-css.ts` | Writes `app/src/theme/themes.generated.css` from the theme data. |

The PDFs of the four manuals (user manual and this manual, each in German and English) are no npm script: `node scripts/docs-pdf/build-docs.mjs [--out-dir <folder>] [--channel <name>]` writes them next to their Markdown files; the list is in `scripts/docs-pdf/documents.json`. Single pages as an image to look at come from `node scripts/docs-pdf/preview.mjs <file.pdf> <folder> [pages] [scale]`. Details are in `scripts/docs-pdf/README.md`.


# 55 Overview: main process, page and engine

HalfCube runs as a Windows program made of three parts that live in separate processes. This chapter shows who does what and how the parts talk to each other. The details are in the chapters it points to.

## 55.1 The three parts

```mermaid
flowchart LR
  P["Page (renderer process)<br/>app/src: React, three.js"] <-->|"MessagePort<br/>engine frames"| M["Main process<br/>desktop/src/main.ts"]
  P -->|"IPC through preload.cjs<br/>window.desktopBridge"| M
  M <-->|"stdin and stdout<br/>anonymous pipes"| S["Sandbox launcher<br/>halfcube-engine-sandbox.exe"]
  S <--> E["Engine<br/>halfcube-engine.exe<br/>OCCT, planegcs"]
```

*Figure 55.1: The three parts and their connections.*

| Part | Where | Job |
|---|---|---|
| Page | `app/src/`, entry `app/src/main.tsx`, `app/src/App.tsx` | The whole interface (React) and the 3D view (three.js, chapter 63). It holds the document and decides what is computed. It computes no geometry. |
| Main process | `desktop/src/main.ts` and the files next to it | Owns the window, the files, the settings, the updates and the engine process. Everything that leaves the window passes through here and is checked here again (chapter 64). |
| Preload script | `desktop/src/preload.ts`, built to `_build/desktop/preload.cjs` | Puts exactly one object, `window.desktopBridge`, into the page (type `DesktopBridge` in `app/src/platform.ts`). It holds static facts and narrow calls, no general IPC access. |
| Engine | `engine/src/`, program `halfcube-engine.exe` | A program of its own in C++: geometry with OCCT, the sketch solver planegcs, the file container, export and import (chapters 3 to 9 and 22 to 51). |
| Sandbox launcher | `engine/src/sandbox/`, `engine/src/platform/sandbox_main.cpp` | Windows only. Starts the engine in a sealed-off environment (chapter 43). |

The page knows neither file paths nor processes. It asks the main process for something and gets a result or an error message back. That way no part of the page can pick a file, a program or an address that the main process does not release itself.

## 55.2 How the parts talk

There are two paths, and they are separate:

1. **Calls from the page to the main process** run as IPC (Electron's message path between page and main process) through the preload script. The channel names are in the contract files of the app, for example `app/src/engine/bridge.ts`, `app/src/files/types.ts`, `app/src/updates/types.ts` and `app/src/prefs/settings-bridge.ts`; they begin with the product's short name (`slug`) from `branding/branding.json`. The main process answers only when the request comes from the top frame of its own page (`isTrustedFrame` in `main.ts`).
2. **Engine messages** do not pass through the preload script. The main process creates one `MessageChannelMain` per window and hands the page one end as a `MessagePort` (`desktop/src/engine-ipc.ts`). The preload script only passes the port on (`IPC_ENGINE_PORT`, then `window.postMessage`); it reads no message.

How the page ends up talking to the engine:

1. The page calls `startEngine()` (`IPC_START_ENGINE`).
2. `installEngineIpc` checks the sender, creates an `EngineHost` for the window (`desktop/src/engine-host.ts`) and calls `host.start()`.
3. The host looks for the program (`resolveEngineExecutable` in `desktop/src/engine-path.ts`), starts it as a child process (`desktop/src/native-transport.ts`) and hands the page the port with a counter, the generation.
4. In `app/src/engine/transports/desktop-transport.ts` the page waits for the port of that generation. It accepts only ports that come from its own window (`event.source === window`).
5. From then on frames travel: the host writes what the page sends to the engine's stdin and passes what the engine writes to stdout on to the port.

**The frame** (`app/src/engine/frame.ts`, defined in `protocol/engine-protocol.json`): a 16-byte prefix (four 32-bit numbers, little-endian: magic, header length, payload length, reserved), a JSON header and a binary payload. The limits are `MAX_HEADER_BYTES` (256 MiB) and `MAX_PAYLOAD_BYTES` (1 GiB); a larger message is not even written (`FrameTooLargeError`). The messages themselves, their parts and the generation of the types are described in chapter 6.

**Requests and answers:** `app/src/engine/client.ts` is the only place in the page that talks to the engine. It matches answers to requests, cancels, drops superseded answers and sets time limits per command. The page's ids count up from 1, the main process's pings count down from `MAX_REQUEST_ID` (`app/src/engine/ids.ts`), so they never meet.

## 55.3 Starting the program

Order in `desktop/src/main.ts`:

1. Read and check the environment variables (`HALFCUBE_WINDOW`, `HALFCUBE_WINDOW_DISPLAY`, `HALFCUBE_DEV_URL`, `HALFCUBE_RENDERER`, `HALFCUBE_USER_DATA`, more in the head of the file). A wrong value ends the program; for `HALFCUBE_RENDERER` it is only ignored.
2. Set the data folder and the session folder, register the `app://` scheme as privileged, `app.enableSandbox()`.
3. Exactly one instance per data folder (`requestSingleInstanceLock`). A second start brings the running window forward, unless it runs in the background.
4. When Electron is ready: register the `app://` handler, restrict permissions and network access, then in turn the settings (before the window, because the page reads them synchronously while it loads, chapter 36), the saved steps, the engine connection, the external calls, the updates (chapter 2), files, export, 3D printing, tables and the recovery (chapter 3).
5. Create the window (`createWindow`), then attach the interface size, the file services and the windows of the panels (chapter 37).

On the page, `useEngineSession` (`app/src/App.tsx`, `app/src/engine/session.ts`) starts the engine and reports progress to the loading screen: start the engine, self-test of the geometry kernel, self-test of the sketch solver, ready. Only when the hand-over from the loading screen to the main window is done (`startupDone`) does the welcome screen appear (chapter 62).

**When the start takes long.** Before the engine runs its first instruction, Windows checks every file of it that it does not know yet: after a restart of the PC, after an update and after the installation. With files never seen before that took 43 seconds on a fast PC, afterwards less than 0.1 seconds. Therefore:

- From the start of the process to the answered handshake the engine has `ENGINE_START_LIMIT_MS` (120 seconds, `app/src/engine/bridge.ts`). After that the host ends it and reports how far it came. A shorter limit takes a slow start for a hang. Each self-test has 60 seconds.
- A step that runs for more than 5 seconds counts as slow (`slow` in `StartupStep`). The loading screen says so below the step and names the usual reason.
- The log on stderr gives the time of every step and, after 5, 15, 30, 60 and 120 seconds, the step the start still waits for (`desktop/src/start-log.ts`, lines with `start:`). The page reports its steps through `startStep` (`app/src/ui/loading/start-log.ts`).
- `HALFCUBE_ENGINE_SLOW_START_MS` (unpackaged only) makes the engine seem to answer that late; `slow-start.spec.ts` tests the slow start with it. The end-to-end tests start the engine once on its own before the first test, so the check by Windows does not fall into a test.

## 55.4 When the engine ends or hangs

- **Supervision:** the host sends the engine a ping every second (`PING_INTERVAL_MS`) and expects the pong within five seconds (`PING_TIMEOUT_MS`). The engine answers pings in a reader thread of its own, even while it computes; a long computation does not raise the alarm, a frozen engine does.
- **Cancel by the user:** the page first reports `watchCancel` and then sends the cancel. If the engine does not answer within `CANCEL_GRACE_MS` (3 seconds) after "still running", the host stops it and reports a hang with the cause.
- **Restart:** the host never restarts on its own, because the page has to repeat its handshake and decide what to send again. After a crash or hang the page gets an exit message, the port closes, and `EngineSession` asks for a new engine through `startEngine()`. At most 3 restarts per 60 seconds are allowed (`restartLimit` in `session.ts`); after that a message appears instead of a loop. Work that has stopped the engine twice is not sent again (`app/src/engine/hang-guard.ts`).
- **Exit codes** and the sandbox level are read by `native-transport.ts` from the exit code and stderr.

The full description of the supervision is in the head of `desktop/src/engine-host.ts`.

## 55.5 Platforms

- **Windows (x64):** the only target that is shipped. Engine, sandbox launcher, program and installer.
- **Linux:** the engine is only compiled (a check that the code builds there too), without tests and without a package. The program starts the engine there without a sandbox.
- **WebAssembly:** the engine of the browser demo, a build of its own (chapter 65). The program itself contains no WebAssembly module, and its content policy allows none (chapter 64).

# 56 Directory layout

Top level of the repository:

| Folder or file | Content |
|---|---|
| `app/` | The interface. `index.html`, `public/` (licence texts of the info view, written by a script) and `src/`. |
| `desktop/src/` | The main process and the preload script (Electron). |
| `engine/` | The C++ engine: `src/`, `tests/`, `scripts/`, `cmake/`, `docker/`, `third_party_shims/`. |
| `protocol/` | The engine's messages as one source: `engine-protocol.json`, the parts in `parts/`, the document schema, `generate.mjs` (chapter 6). |
| `installer/` | The installer: `setup/` (setup window in .NET) and `app/` (entry of the packaged program). See `installer/README.md`. |
| `branding/` | Name, slogan, logo and icons (`branding.json`, `icons/`, `source/`, `wordmark/`). The product name stands only here. |
| `config/` | `build-info.ts` (version and channel), `dev-ports.json`, `security.ts` (chapter 64). |
| `scripts/` | Helper scripts: `dev.ps1`, `build-installer.ps1`, `docs-pdf/`, `docs-html/`, `features/`, `notices/`, `ci/`, `git-hooks/`. |
| `tests/` | `unit/` (Vitest), `e2e/` (Playwright), `fixtures/` (inputs for tests). |
| `docs/` | `handbuch/` (user manual), `entwickler/` (this manual), `funktionen/` (feature overview). |
| `third_party/` | `manifest.json` (components of the engine and the picture program with version, licence and source), `notices.sources.json`, licence texts and fonts. |
| `spikes/` | Throwaway experiments and measurements from the design phase. None of it is part of the product. |
| `version.txt` | Line 1 the short version, line 2 the full five-part id. |

Generated and not checked in (`.gitignore`): `_build/` (bundles, run and test output), `engine/_build/` (engine build and OCCT), `engine/_deps/` (fetched sources of the third-party components), `node_modules/`.

## 56.1 The page (`app/src/`)

| Folder | Content |
|---|---|
| `engine/` | Client, session, transport, frames, supervision; `generated/protocol.ts` is generated. |
| `document/`, `model/`, `steps/`, `commands/` | The document, its model and the step kinds with one folder each (chapters 10, 17); the command register. |
| `screens/` | Windows and screens: `main/` (main window with panels, dialogs, status bar), `sketch/`, `welcome/`, `crash/`. |
| `viewport/` | The 3D view on three.js (chapters 63, 42). |
| `theme/`, `ui/` | Colours and themes (chapter 59); shared building blocks of the interface (buttons, dialogs, fields, icons). |
| `i18n/` | Texts and translation (chapter 60). |
| `prefs/` | Settings and their storage (chapters 36, 63). |
| `files/`, `export/`, `print/`, `clipboard/` | Files, recovery, export, 3D printing, clipboard. |
| `about/`, `features/` | Info window and feature overview (chapter 61). |
| `help/` | Help in the program (chapter 53). |
| `updates/` | Interface of the update function (chapter 2). |
| `keys/` | Keyboard layout (chapter 41). |
| `dev/` | For developers only: demo scenes and dev parameters. They work only in the `dev` channel (`app/src/dev/params.ts`). |
| `version.ts`, `branding.ts`, `platform.ts`, `setup-choices.ts` | Version and channel, product name from `branding.json`, the bridge to the desktop part, the installer's choice. |

## 56.2 The main process (`desktop/src/`)

| File or folder | Job |
|---|---|
| `main.ts` | Entry, window, `app://` scheme, permissions (chapters 55, 64). |
| `preload.ts` | The bridge (55.1). |
| `engine-ipc.ts`, `engine-host.ts`, `native-transport.ts`, `engine-path.ts` | Start, supervise and find the engine (55.2, 55.4, 43). |
| `settings/`, `files/`, `recovery/`, `steps/`, `print/`, `updates/` | Services of the main process, each with its own IPC file. |
| `external-ipc.ts` | Open addresses and files outside the window (64.3). |
| `manual-path.ts`, `manual-serve.ts` | Serve the HTML manual (chapter 53). |
| `display-choice.ts`, `renderer-choice.ts`, `interface-scale.ts`, `panel-windows.ts`, `panel-window-place.ts`, `native-window.ts` | Display, renderer, interface size, panel windows (chapters 63, 37). |
| `setup-choices-file.ts` | Read the installer's first-start file (chapter 62). |

## 56.3 The engine (`engine/src/`)

| Folder | Job |
|---|---|
| `core/` | Main loop, frames, errors, threads (`engine.cpp`, `frame.cpp`, `workers.cpp`). |
| `platform/` | The entry points: `main_native.cpp`, `main_wasm.cpp`, `sandbox_main.cpp`. |
| `model/`, `features/`, `naming/` | The model, the step kinds and the naming (chapters 7, 8, 30). |
| `sketch/`, `sketch_ops/` | Sketch, solver and the modifying tools (chapters 19, 22, 27). |
| `kernel/`, `mesh/`, `cache/` | OCCT connection, meshes, caches. |
| `file/`, `exchange/`, `export/` | The `.hcube` container, import of foreign formats, export (chapters 3, 48, 50). |
| `inspect/` | Measuring and analyses (chapter 34). |
| `assembly/` | Placing parts with joints (52.8). |
| `sandbox/` | Rules and Windows mechanics of the sandbox (chapter 43). |
| `diagnostics/` | The test commands `diagnostics.crash` and `diagnostics.hang`, in test builds only (57.2). |
| `generated/` | `protocol.hpp` and `branding.hpp`, generated. |

# 57 Building and the development environment

## 57.1 Requirements

- Node.js version 24 or later (`engines` in `package.json`) and the packages of `package-lock.json` with `npm ci`.
- For the engine on Windows: Visual Studio 2022 or the Build Tools with the C++ workload (`vswhere` finds them), CMake 3.24 or later, Ninja and git. The MSVC toolset 14.44 (v143) always does the build, also when a newer one is installed next to it. `engine/scripts/vsenv.ps1` sets this in one place, together with the runtime that ships. Visual Studio 2026 needs the component "MSVC v143" for it.
- For the Windows program as a package: the .NET tool `vpk`, which is a local tool in `.config/dotnet-tools.json` (`dotnet tool restore`, nothing is installed globally).

## 57.2 Building the engine

There are no CMake presets. The scripts choose the variants through switches and the names of the build folders.

```mermaid
flowchart LR
  F["fetch-deps.ps1<br/>pins sources into engine/_deps"] --> B["build-windows.ps1"]
  B --> O["OCCT from engine/_deps/occt-src<br/>once into engine/_build/occt-windows-install"]
  O --> C["CMake + Ninja, Release<br/>engine/_build/windows-release"]
  C --> T["halfcube-engine-tests.exe<br/>runs at the end"]
  C --> X["bin/: halfcube-engine.exe, halfcube-engine-sandbox.exe, TK*.dll"]
```

*Figure 57.1: From the fetched sources to the engine.*

| Step | Command |
|---|---|
| Fetch the sources of the third-party components | `powershell -File engine/scripts/fetch-deps.ps1 [-Group render] [-Skip occt] [-Only eigen,boost]`, on Linux `sh engine/scripts/fetch-deps.sh [--group render]` |
| Build on Windows and run the C++ tests | `powershell -File engine/scripts/build-windows.ps1 [options]` |
| Build the picture program and put it next to the engine | `powershell -File render/scripts/build-windows.ps1 -Install` |
| Compile on Linux (check) | `bash engine/scripts/build-linux.sh [--test] [--test-commands] [--occt-dir <folder>] [--fetch]` |
| Compile for WebAssembly (in Docker; a probe, with `-Demo` the engine of the browser demo, chapter 65) | `powershell -File engine/scripts/build-wasm.ps1 [-Demo] [-TestCommands]` |
| Solver tests (chapter 45) | `powershell -File engine/scripts/run-solver-regression.ps1` |

**The sources** of the components stand with a fixed commit or SHA-256 in `third_party/manifest.json` (chapter 61.2): OCCT 8.0.2, planegcs from FreeCAD 1.1.4, Eigen, Boost, nlohmann-json, doctest. `fetch-deps` loads them into `engine/_deps/` and stops if a folder is not at the pinned state. A folder with a matching `.halfcube-pin` stamp stays as it is.

**OCCT** is built from source once (about 10 minutes) and reused afterwards: a stamp (`.halfcube-occt` in the install folder) records source state and options; if it matches, nothing is rebuilt. The script builds only the modules the engine needs, without FreeType, OpenGL and other connections (list `$occtOptions` in the script). With `-OcctDir <folder>` or `HALFCUBE_OCCT_DIR` it uses an existing installation.

**The picture program** (`halfcube-render.exe`, chapter 67) consists of Blender Cycles and its libraries, which have the group `render` in the manifest. `fetch-deps.ps1 -Group render` loads the sources into `engine/_deps/render/`. `render/scripts/build-windows.ps1` builds every library once into `render/_build/prefix`, then Cycles, and calls `render/scripts/check-licences.mjs`: it reads from the linker map, the import tables and the compiled files what is really contained, and stops when any of it is not marked as shipped in the manifest, has no notice or is under the GPL. `-Install` copies the program with `embree4.dll`, `tbb12.dll` and the three `OpenImageDenoise*.dll` next to the engine.

**Switches of `build-windows.ps1`:**

| Switch | Effect |
|---|---|
| `-TestCommands` | Builds with the test commands `diagnostics.crash` and `diagnostics.hang` into the folder `windows-release-testing`. A release build refuses them with `test_commands_disabled`. |
| `-BuildName <name>` | Another build folder under `engine/_build/`, so several pieces of work do not share one folder. |
| `-Clean` | Deletes the engine build folder first. |
| `-NoTests` | Skips the C++ tests. |
| `-Jobs <n>` | Number of parallel compile jobs. |

The script detects a moved project folder (CMake caches carry absolute paths) and rebuilds in that case. The result is in `engine/_build/windows-release[-testing]/bin/`: `halfcube-engine.exe`, `halfcube-engine-sandbox.exe`, the OCCT DLLs (`TK*.dll`) and the test programs. The CMake options are `HALFCUBE_TEST_COMMANDS`, `HALFCUBE_BUILD_TESTS` and `HALFCUBE_WARNINGS_AS_ERRORS` (default: on); own warnings are errors, warnings of the third-party components are not shown.

Version and build environment go into the engine as `build_info.hpp` (from `version.txt`); `engine/src/generated/branding.hpp` comes from `branding.json`.

## 57.3 Building the app

The page and the main process are two separate Vite builds:

| Command | Configuration | Result |
|---|---|---|
| `npm run build:web` | `vite.config.ts` | `_build/web/`: the page, the licence texts from `app/public/` and the changelog of the channel. Target `es2023`. |
| `npm run build:desktop` | `vite.desktop.config.ts` | `_build/desktop/`: `main.cjs`, `preload.cjs` and `icon.png`. CommonJS, target `node24`. |

The preload script is a build of its own, because a sandboxed preload script may load only `electron` and a few built-in modules and no module next to it. `velopack` stays outside: it is a native package and is loaded at run time from the packaged program. The channel (`dev`, `nightly`, `beta`, `release`) comes from the environment variable `HALFCUBE_CHANNEL`, the version id from `version.txt` line 2 (`config/build-info.ts`); both are built in as `__BUILD_INFO__`.

The package with the installer is built by `scripts/build-installer.ps1` (head of the file, `installer/README.md`): bundles, the engine and the picture program with the Visual C++ runtime, packing with `@electron/packager`, setting the Electron fuses (64.5), `vpk pack`, the setup window. What goes from the engine's build folder into the package is a fixed list in the script: when a file is missing, an unknown program lies there or a file imports a library that is not included, the build stops. It also stops when a program was built with a newer toolset than the runtime that comes with it (`scripts/ci/vc-runtime-check.ts`). Test programs, leftovers of replaced programs and the OCCT libraries only the tests need stay out; the folder and the finished package are checked against the list at the end. Official nightly, beta and release packages are built by CI with `-Ci`.

## 57.4 Starting the development environment

```
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1 [start|stop|restart|status|logs] [-Neubau] [-NurDesktop] [-Ausweichport] [-ImHintergrund] [-Zweitmonitor]
```

`dev.ps1` starts the Vite dev server (the page with hot reload) and the Electron window that loads it, and builds what is missing or out of date first:

- The server listens on `127.0.0.1` only, on the fixed port from `config/dev-ports.json` (`web-dev`; `e2e-cdp` is for the tests), and runs with `--force` so that Vite looks for its dependencies anew.
- The window starts with `HALFCUBE_DEV_URL` (only unpackaged and only `http://127.0.0.1:<port>/` is allowed) and with a data folder of its own, `_build/dev-data` (`HALFCUBE_USER_DATA`).
- The main process is not reloaded live: after a change in `desktop/src`, `dev.ps1 restart` builds it again and restarts it.
- The engine is **not** part of `dev.ps1`. It has to be built as in 57.2; the main process finds it in this order: `HALFCUBE_ENGINE_EXE`, `engine/_build/windows-release/bin/`, then `windows-release-testing`. If it is missing, the loading screen shows the reason.
- `-NurDesktop` loads the built bundle instead of the server, `-ImHintergrund` starts the window minimized and without focus, `-Zweitmonitor` on the second monitor, `-Ausweichport` takes the next free port if a foreign program holds its own.
- The script also wires up the Git hooks (`core.hooksPath = scripts/git-hooks`). They are in `scripts/git-hooks/`.
- `dev.ps1 status` shows what runs; `logs` the ends of the logs in `_build/run/`.

A plain browser tab is not enough: without the preload script there is no engine, and the loading screen reports that the bridge is missing (`MissingBridgeTransport` in `app/src/engine/create.ts`). In the `dev` channel, address parameters let you look at states: `?theme=graphit&mode=dark&lang=en&demo=<name>` (`app/src/dev/params.ts`, scenes in `app/src/dev/demos.tsx`).

# 58 Test levels as a whole

| Level | Tool and place | What it checks | Call |
|---|---|---|---|
| 1 Types and style | `tsc`, `oxlint` | Types of the app, of the desktop part and of the tools; every lint warning is an error | `npm run typecheck`, `npm run lint` |
| 2 C++ unit tests | doctest, `engine/tests/unit/` (`main.cpp` with `DOCTEST_CONFIG_IMPLEMENT_WITH_MAIN`) | The engine without the page: model, naming, solver, files, export, meshes | runs at the end of `build-windows.ps1`; single tests see 58.1 |
| 3 Vitest | `tests/unit/` | The page, the main process (without Electron), the scripts, the documentation; plus contracts against the real engine | `npm test` |
| 4 Engine through its interface | `engine/tests/drive-engine.mjs` | The finished program answers every message according to the schema | `node engine/tests/drive-engine.mjs --native <engine> --out a.json` |
| 5 Playwright on Electron | `tests/e2e/specs/` | The real program: window, engine process, operation, colours and contrast, layout | `npm run test:e2e` |
| 6 Checks of generated files | scripts in `package.json` | Generated files and documents are up to date | `npm run check:…`, 58.5 |

## 58.1 C++: doctest and the additions

CMake builds into `engine/_build/<name>/bin/`:

| Program | Source | Purpose |
|---|---|---|
| `halfcube-engine-tests` | `engine/tests/unit/` | The unit tests; CTest entry `engine-unit-tests`. |
| `halfcube-engine-fuzz-tests` | `engine/tests/fuzz/fuzz_main.cpp` | Random and damaged inputs for the readers; CTest entry `engine-reader-fuzz` (repeat count 150). |
| `halfcube-solver-regression-tests` | `engine/tests/regression/` | Solver catalogue and timing tests (chapter 45); CTest entries `solver-catalogue` and `solver-performance`. |
| `halfcube-sandbox-probe-tests`, `halfcube-sandbox-fake-engine-tests` | `engine/tests/sandbox_probe_main.cpp`, `engine/tests/sandbox_fake_engine_main.cpp` | The sandbox on Windows (chapter 43). |

A single test: `halfcube-engine-tests.exe -tc="name*"` selects test cases by name (doctest option `-tc`). In the build folder, `ctest -R <pattern>` selects the CTest entries. The mesh comparison files in `tests/fixtures/meshes/` are written again by `HC_WRITE_MESH_FIXTURES=<folder> halfcube-engine-tests -tc="mesh fixtures*"` (`engine/README.md`).

## 58.2 Vitest

Configuration in `vitest.config.ts`: files `tests/unit/**/*.test.ts`, environment `node`, a fixed build value (`__BUILD_INFO__`, channel `dev`), set-up `tests/unit/setup/language.ts` (sets the start language to German, whatever the machine). The folders follow the code: `tests/unit/theme`, `i18n`, `engine`, `steps`, `files`, `docs` and more.

- **Two groups, one after the other:** `code` runs on all processors. Then `programs` follows with at most eight files at a time (on small machines half as many as processors): tests that start a real program (recognised by their imports) and tests that measure time (`TIMED`) or write very many files (`MANY_FILES`). Next to fully busy processors they would otherwise run into their time limit without a fault in the code.
- **Single file:** `npx vitest run tests/unit/theme/themes.test.ts`, a single case with `-t "part of the name"`.
- **Tests against the real engine** (`tests/unit/engine/`, for example `native.test.ts`) need the builds `windows-release` and `windows-release-testing` (57.2). If a build is missing, the test is **skipped** with the reason in its name (`tests/unit/engine/helpers/builds.ts`: `describeUnless`), so a fresh checkout is green. Other paths: `HC_ENGINE_TESTING_EXE`, `HC_ENGINE_RELEASE_EXE`; `HC_ENGINE_NO_SANDBOX` starts without the sandbox launcher.
- **Contracts:** `tests/unit/engine/helpers/contract.ts` states what every engine build must keep (handshake, crashes, cancel) and checks it on the real engine process; `model-contract.ts` does the same for the model. Recorded answers are in `tests/fixtures/engine/`.
- Documents and generated files have tests too: `tests/unit/docs/` (manual delivery and anchors), `tests/unit/notices/`, `tests/unit/features/`, `tests/unit/ci/`.

## 58.3 Playwright on Electron

`npm run test:e2e` calls `tests/e2e/run.mjs`, which starts `playwright test` with all further arguments (for example `npm run test:e2e -- welcome`). One specification = one file in `tests/e2e/specs/`.

- There is one project, `electron`. Every specification runs against the **real program** with the real engine process, not against a page in a browser (`playwright.config.ts`). Two workers, 60 seconds per test, output under `_build/e2e/`.
- The preparation (`tests/e2e/support/global-setup.ts`, `prepare.ts`) builds the page, the main process and a test page for the engine into `_build/e2e/` once, in the `dev` channel (only there the demo scenes exist). `HALFCUBE_E2E_SKIP_BUILD=1` takes the bundles of the previous run.
- `tests/e2e/support/electron-app.ts` starts Electron with `HALFCUBE_WINDOW=inactive` and `HALFCUBE_WINDOW_DISPLAY=secondary` (windows never take the focus), with its own empty data folder, a first-start file and the setting `help.seen`, so the introduction does not get in the way. After the run it checks that no engine process is left behind. Input goes through the DevTools protocol, never through the system's focus.
- **Attached first, then started:** `attach-first-main.cjs` (`electron -r`) holds Electron's "ready" until Playwright is attached (`__playwright_run`), so no window exists while it attaches. A window that does its first navigation while Playwright attaches can lose the event `Page.frameNavigated` that Playwright waits for: `_electron.launch` then hangs until its time limit although the program is completely up. Playwright has a loader of its own for the same, but does not load it for a launch with `executablePath`, and it adds switches that change the picture. `electron-launch.spec.ts` checks the hold; if Playwright ever stops calling `__playwright_run()`, no program gets ready and every test fails at its first window.
- If the program ends with an error code although neither `close()` nor `kill()` ended it, the run writes a line `[e2e] the program (pid …) ended with exit code …` with the end of the program's log. Every `exit(1)` of the program writes its reason first; a 1 without one means it was ended from outside (`taskkill /F` gives 1).
- **Moving test windows:** the windows of a run can be moved by the title bar and resized at the edges, without ever taking the focus. "Minimize" and "Close" turn it into a small picture in the lower right corner of the same monitor, and a click on that brings the window back; "Maximize" or a double click on the title bar shows it as large as fits on the monitor, and once more as before. The test does not notice: the page keeps its size and is only drawn scaled to the window; mouse positions and screenshots stay those of the unscaled page. Place, size and state are stored in `_build/e2e-window/place.json` when the mouse button is let go, and the next test window opens exactly there (windows open at the same time lie slightly beside each other; without the file they open on the secondary monitor again). `owner-window-main.cjs` does this in the main process (`electron -r`), `owner-window.ts` in the test process; the program itself knows nothing of it. `owner-window.ts` uses inner objects of Playwright, so check it with `owner-window.spec.ts` whenever Playwright changes.
- The run takes the engine from `HALFCUBE_E2E_ENGINE_EXE`, else `windows-release`, else `windows-release-testing`.
- `HALFCUBE_E2E_FORCE_DPR` fixes the scale of the windows (default 1, so pixel checks come out the same on every monitor). `HALFCUBE_SOAK=1` switches on the long endurance test.
- Helpers in `tests/e2e/support/` read and write the settings of the running instance (`settings.ts`), measure colours and lines in the real window (`contrast.ts`, `line-ink.ts`, `png.ts`) and build documents (`hand-build.ts`, `project-file.ts`).

## 58.4 What belongs together

The same property is often checked on two levels: the numbers in Vitest (for example the contrast pairs, 59.3), the real picture in the window in Playwright (`contrast.spec.ts`, `cvd-shots.spec.ts`). A Vitest test is faster; use a Playwright test only where the real window, the real engine or real pixels are needed.

## 58.5 Checks of generated files

| Script | Checks |
|---|---|
| `check:protocol` | Generated protocol files match `protocol/` (6.1) |
| `check:notices` | List of third-party components and licence texts up to date (61.2); needs the fetched engine sources |
| `check:notices-bundle` | Every package in the bundle belongs to an entry of the list (61.2) |
| `check:features` | Feature overview up to date (61.3) |
| `check:manual` | User manual in both languages: images, same structure, figure references, nothing internal (53.2) |
| `check:manual-anchors` | The anchors the program points to (53.3) |
| `ci:checks` | `typecheck`, `lint`, `test`, `check:protocol` one after the other |

CI (`.github/workflows/ci.yml`) runs on every push to `main`, every pull request and every `v*` tag the job `windows` (types, lint, Vitest, protocol, build the engine, C++ tests, driving the engine) and the job `web` (build the page, `check:notices-bundle`). The jobs `linux` and `engine-wasm` run only on a manual start. The end-to-end runs are not part of CI; they run on the development machine.

# 59 Colours and themes

All colours of the interface and of the 3D view come from one table. A building block never carries a colour of its own; it uses a name from this table.

## 59.1 The data

`app/src/theme/themes.ts` holds the table:

- **Seven themes** (`themeKeys`): `praezision` (default, "Präzision"), `skizze` ("Skizze → Körper"), `graphit`, `blaupause`, `kontrast` ("Hoher Kontrast"), `farbsicher`, `daemmerung` ("Dämmerung"); each in **light and dark** (`Mode`). That makes 14 colour worlds.
- **Colour names** (`colourTokenNames`): 56 named values as `#rrggbb`, for example `bg`, `surface`, `text`, `primary`, `viewport`, `sketchFull`, `selection`, `error`. Every theme carries every name in both modes.
- **Line kinds** (`lineTypeNames`) with weight and dash pattern per theme, **opacity values** (`opacityNames`) and the dimensions of the 3D view (`viewportDesign`: points, halos, axes, handles) and its lighting per mode.
- Two flags of a theme: `highContrast` (stricter targets, 59.3) and `colourSafe` (blue and orange instead of red and green for paired states).
- Fixed colours outside the themes: the wordmark (`wordmarkColours`, per mode) and the colours of the palette symbols (`symbolColours`).

The line styles the user sets sit on top (chapter 40); further colour sources are `component-colours.ts`, `group-colours.ts`, `analysis-colours.ts` and `analysis-scales.ts` in the same folder.

## 59.2 From value to pixel

```mermaid
flowchart LR
  T["themes.ts<br/>table"] --> G["css.ts<br/>buildThemeCss"]
  G --> C["themes.generated.css<br/>--c-…, --w-…, --d-…, --o-…"]
  C --> TW["index.css<br/>Tailwind names: bg-surface, text-fg …"]
  S["store.ts<br/>theme and mode"] -->|"data-theme, data-mode<br/>on html"| C
```

*Figure 59.1: The themes from value to interface.*

1. `app/src/theme/css.ts` turns the table into stylesheet blocks: `:root[data-theme="…"][data-mode="…"] { --c-surface-2: …; }`. The name is converted to hyphenated form (`surface2` becomes `--c-surface-2`, `kebab` in `css.ts`); lines get `--w-` (weight) and `--d-` (dash), opacities `--o-`.
2. The result is **checked in** as `app/src/theme/themes.generated.css`, because the content policy allows no inline styles (chapter 64). `npm run make:theme-css` writes it again; a test (`tests/unit/theme/themes.test.ts`, "is up to date") fails if it does not match the table.
3. `app/src/index.css` ties the variables to Tailwind (`@theme inline`): `--color-surface: var(--c-surface)` and so on. Tailwind's default colours and default radii are removed; a building block can only use names from the table (`bg-surface`, `text-fg`, `text-muted`, `border-line`, `bg-primary`, …).
4. `app/src/theme/store.ts` holds theme and mode and writes them as `data-theme` and `data-mode` on the root element; `runtime.ts` is the store of the running program (`useTheme`). The choice lives in the settings under `theme.key` and `theme.mode`.
5. Light or dark follows the installer's choice **once, at the very first start**, otherwise the system (`prefers-color-scheme`), and is then stored. There is no "System" option afterwards. Before the first script runs, the fallback in the stylesheet applies: default theme, light or dark as the system says.
6. The 3D view reads its colours, weights and dimensions from the same theme (`styleFromTheme` in `app/src/viewport/style.ts`); it has none of its own.

**Adding a new colour:**

1. Add the name to `colourTokenNames` and enter a value in `themes.ts` for all seven themes in both modes (the type `ColourTokens` and the test "has every token" enforce it).
2. Add the Tailwind line in `index.css` (the test "maps every colour token to a Tailwind colour" checks it).
3. `npm run make:theme-css`.
4. Where the colour stands in front of a background, add the pair to `contrastPairs` (59.3).

## 59.3 The contrast check

`app/src/theme/contrast.ts` computes according to WCAG 2.x (`luminance`, `contrastRatio`) and holds the list `contrastPairs`: each pair is a foreground colour on one or more background colours, with a kind and a number (`t…` text, `u…` controls, `l…` lines of the 3D view).

| Kind | Minimum ratio, normal | High contrast |
|---|---|---|
| Text (`text`) and brand colour (`brand`) | 4.5 : 1 | 7 : 1 |
| Control (`ui`) and line (`line`) | 3 : 1 | 4.5 : 1 |

The values are in `contrastTargets`. The background of a pair may also be a **derived colour** that the stylesheet mixes and that stands in no theme (`fieldTint`, `fieldTintError`, `progressTrack`, `dockTint`, `usageMark`; their shares as constants such as `FIELD_TINT_SHARE` must match `index.css`). `evaluatePairs(theme, mode)` returns the worst ratio over a pair's backgrounds. One test per theme and mode (`themes.test.ts`, "contrast of every theme in both modes") demands that no pair is below its target; the theme `kontrast` has the stricter target (`highContrast`).

Further checks, each in `tests/unit/theme/`: the theme "Farbsicher" for colour vision deficiency (`cvd-pairs.test.ts`, simulation and colour difference CIEDE2000 in `tests/e2e/support/cvd.ts`), the three sketch states (`sketch-states.test.ts`), the colours of the components (`component-colours.test.ts`) and those of the symbols. In Playwright, `contrast.spec.ts` and further specifications with `contrast` in their name measure the same ratios in the real window.

If a pair holds only with a justified exception, it stands in the test with its reason, and a further test makes sure the exception disappears as soon as it is no longer needed (`themes.test.ts`, corner tab).

# 60 Texts and translations

German is the source of every text, English stands in for whatever a language lacks. Every language, these two included, is a folder of JSON files under `translations/` (60.4) that somebody without programming knowledge can maintain. Italian, Spanish, French and Russian are set up; a language can be chosen only once it is complete and passes the check (60.6).

## 60.1 Structure

- **Files:** `translations/de/` and `translations/en/` have the same file names and keys as the other languages. Each file holds its texts under their full key. Which file a key belongs in is decided by the key alone (`fileOfKey` in `scripts/i18n/places.ts`):

| Key | File (each under `de/` and `en/`) | Content |
|---|---|---|
| `steps.<kind>.*` | `steps/<kind>.json` | Texts of a step kind |
| `main.<group>.*` | `main/<group>.json` | Main window |
| `main.<text>` | `main/general.json` | Texts of the main window without a group |
| `<area>.*` | `<area>.json` | everything else, for example `common.json`, `sketch.json`, `commands.json` (titles of the commands, chapter 39), `model.json` (words for the engine's problem codes) |

- **Loading:** `app/src/i18n/files/de.ts` and `en.ts` gather all files of their folder, `putFiles` (`merge.ts`) lays them over each other. The texts of the setup program (`setup.json`) are no part of the window.
- **Types:** `app/src/i18n/messages.generated.ts` describes the shape of the catalogue. `npm run texts` (`scripts/i18n/catalogue.ts`) writes it from the German files; it holds keys only, is committed and never edited by hand. It changes only when keys are added, removed or renamed. `MessageKey` is the union of all paths and is checked by the compiler: a wrong key in `t("…")` is a compile error.
- **Check before the build:** `npm run typecheck` runs `catalogue.ts --check` first. It stops with a message that names file and key when a key stands in only German or only English, stands twice or in the wrong file, is both a text and a group or has a dot in a name, when a text is empty (except one named exception) or is no text, when the placeholders differ (`{product}` does not count), when the product name is written out (web addresses excepted), when a soft hyphen stands in a file as the invisible character, when a note points to an unknown key or when the type file is out of date.
- **Notes:** `translations/notes.json` tells translators what the words do not show: one flat list in English, key to note. The key is a text or a group; the note of a group holds for everything below it.
- **Soft hyphen:** in the files it is written `\u00ad`, never as the invisible character.
- **Product name:** texts contain `{product}`; `bindProduct` replaces it once at load with the name from `branding/branding.json`. The test `tests/unit/branding-literals.test.ts` forbids the name as a literal in code.
- **Outside the catalogue:** a few small texts that only one part of the program needs are in JSON files beside that part's code.

## 60.2 Run time

`app/src/i18n/runtime.ts` is the store of the program: `i18n` (`createI18nStore`) and the hooks `useI18n()` (language, `decimalComma` and `t`) and `useT()`.

- `t(key, params)` looks the key up and fills `{name}` placeholders (`formatMessage`). A placeholder without a value stays visible, an unknown key throws (`lookup`).
- **Start language:** the stored choice (setting `language`); if there is none, the installer's choice (chapter 62), otherwise the first system language if the program offers it, else English (`resolveInitialLanguage`). The choice is stored once; later only the user's choice counts. A stored language this version does not offer shows English and stays stored. `document.documentElement.lang` follows.
- **Loading:** German and English are always there because they are part of the main chunk of the bundle. Every other language is a chunk of the bundle of its own (`app/src/i18n/files/<id>.ts`) and is read from the program's files when first used, never from the network. `main.tsx` draws only after `i18n.ready`, so no other language flashes up at the start. When switching, the window stays in the old language until the new one is there; the last choice counts. If a language cannot be read, the window stays as it is (at the start: English) and the error goes to the log.
- **Windows:** undocked panel windows belong to the same tree and switch along. The main process has no texts; the page sends the labels of its dialogs.
- In the `dev` channel, `?lang=<id>` forces a language for one page load without storing it, an unfinished one too. `?lang=pseudo` lengthens every German text (60.7).
- **Numbers and dates:** `localeOf(language)` gives the tag for `Intl`, `usesDecimalComma(language)` or `decimalComma` from `useI18n()` the decimal sign, `formatTimestamp` the time stamp. Never ask `language === "de"` to learn something about numbers. Input fields read comma and point in every language; formulas and documents do not change with the language.
- **Only in German and English** there are the manual, the clips, the changelog, the feature overview, the notes on third-party components and the head line of the parameter table (CSV). `contentLanguage(language)` says which of the two a language gets there: German only for German, otherwise English. Sections and anchors of the manual therefore stay the same.

## 60.3 Adding a text

1. Choose the file by the key: `steps.hole.*` is in `steps/hole.json`, `main.keys.*` in `main/keys.json`, a text directly under `main` in `main/general.json`, everything else in `<area>.json`.
2. Enter the German text in `translations/de/…` and the English one with the same key in `translations/en/…`. Placeholders as `{name}`, the product name as `{product}`, never as a word.
3. If the meaning is not clear from the text, add a note to `translations/notes.json`.
4. Run `npm run texts`. From then on the compiler knows the key.
5. Use `t("…")` with the full path in code.
6. Bring the other languages up to date with `translations:work` and `translations:apply` as before (60.5).
7. Let `npm run typecheck` and `npx vitest run tests/unit/i18n` check it.

The tests in `tests/unit/i18n/i18n.test.ts` make sure at run time: same keys and same placeholders in both languages, no empty text (except one named exception), the German addresses the reader with "du", no German text stands untranslated in English. Further files pin wordings and namespaces (`ui-texts.test.ts`, `text-namespaces.test.ts`, `step-texts.test.ts`, `sketch-texts.test.ts`, `problem-texts.test.ts`).

The texts of engine problems do not come as text from the engine: it sends a code with values, and the page makes the sentence (`model.problem.*`). The user manual and the help are not part of this system (chapter 53).

A new text makes a finished translation incomplete: `npm run check:translations` names the missing key, and the test `translation-check.test.ts` fails. When only the German wording changes, the check does not notice; update the translations by hand then.

## 60.4 More languages: the files

| File | Content |
|---|---|
| `translations/languages.json` | All known languages: id, own name, tag for numbers and dates. The program and the setup program read the same list. |
| `translations/offered.generated.json` | The languages to choose from; written only by `npm run check:translations -- --write`. |
| `translations/<id>/language.json` | `{ "complete": false }` until the translation is finished. German and English have none: they are always complete. |
| `translations/notes.json` | Notes for translators (60.1). |
| `translations/<id>/<area>.json` | The texts of an area: `common.json`, `sketch.json`, `steps/<kind>.json`, `main/<group>.json` … (`fileOfKey` in `scripts/i18n/places.ts`). |
| `translations/<id>/setup.json` | The texts of the setup program (keys `setup.*`). |
| `translations/<id>/library.json` | Names of the supplied materials and appearances (`library.*`). German and English have these names in `app/src/materials/library.json`. |
| `docs/uebersetzung/` | Instructions for translators and one glossary per language. |

There is one file per area instead of one per language on purpose: several people or agents can work at the same time without touching the same file. Each file holds its texts under their full key, so it can be understood on its own, and `putFiles` simply lays them over each other. `overlay` (`merge.ts`) lays the result over English: a missing, empty or wrongly shaped entry stays English, an unknown one is passed over.

**Plural** (`plural.ts`): German and English have a key of its own for "one" (`…One`). A language with more forms writes `{ "$plural": "count", "one": …, "few": …, "many": …, "other": … }` instead of the text; `Intl.PluralRules` chooses the form. Nothing changes in code as long as the number is passed as a parameter. The setup program has no forms.

**Adding a language:** a line in `languages.json`, a folder with `language.json`, `app/src/i18n/files/<id>.ts` like the others, an entry in `loaders` (`core.ts`; the compiler demands it), then `npm run translations:glossary`.

## 60.5 Translating

| Command | Does |
|---|---|
| `npm run translations:glossary` | Writes `docs/uebersetzung/glossar.<id>.md` again: German and English from the interface, filled-in columns stay. The terms are in `scripts/i18n/glossary-terms.ts`. |
| `npm run translations:work -- --lang it --area steps/hole` | Writes the open texts of an area as a flat list to `_build/i18n/work/`, with the notes of `notes.json` as `note`. |
| `npm run translations:apply -- --lang it <file>` | Sorts a flat list `{ "<key>": "<text>" }` into the files, in the order of the source. |
| `npm run check:translations` | Table of all languages; with `--lang`, `--area` and `--hints` the details. |

## 60.6 The check

`scripts/i18n/rules.ts` knows errors and hints. **Errors** keep a language out of the program: a missing or superfluous text, wrong placeholders, a written-out product name, missing or unknown plural forms, an untouched English or German text (unless named under `"$same"`), changed error codes and formula words, characters the font lacks, wrong spaces, keys that stand twice, a text in the wrong file. **Hints** are outliers in length against German, another end of the sentence, a number without plural forms and a departure from the glossary.

A language can be chosen when `language.json` calls it finished **and** no error is left. The test `tests/unit/i18n/translation-check.test.ts` compares the list of offered languages with this result and demands an up-to-date glossary.

The font Geist contains all letters of the languages set up, the Cyrillic alphabet too. What it lacks is the narrow no-break space U+202F, which `Intl` puts between thousands in French; it comes from the system font and is invisible.

## 60.7 Room for longer texts

`npm run check:text-room` opens the loading screen, the welcome screen, the main window, the settings and all function dialogs of the gallery in an Edge without a window at widths of 960 and 1280 pixels, once in German and once with lengthened texts, and names every text that is cut off only when lengthened. With `--lang it` it checks a translation, with `--shots` it puts pictures into `_build/i18n/text-room/`. It runs without the engine: what only appears with a model it does not see. `npm run check:setup-layout` builds the setup program and checks each of its pages in every language that has texts for it.

**Choice bars with long words.** `Segmented` (`app/src/ui/Segmented.tsx`) is the connected bar for a choice. With `orientation="auto"` (the default) it stays a row while the words fit in the room, and otherwise becomes the same bar as a vertical list, with nothing cut off, hidden or scrolled sideways. It is measured before the first paint: the width of the row is kept while it is a row, and measured again when the words change, the font is loaded or the room changes (`ResizeObserver`). Only the words and the room decide, never the chosen value, so the shape does not change while the user works. The room is the parent less the siblings on the same line; `BarRoom` names another element when the bar may use its width. `onOrientation` reports the change. `"horizontal"` and `"vertical"` force a shape. `LanguageChoice.tsx` forces the list for more than three languages.

# 61 Info window, third-party components and feature overview

## 61.1 The info window

"About HalfCube" (`app/src/about/`) is a dialog with a dark brand strip on the left (logo, wordmark, version with channel symbol, the labels "Frühphase" and the channel, credit line) and two tabs on the right, "Info" and "Lizenzen" (licences).

| File | Job |
|---|---|
| `AboutDialog.tsx`, `AboutInfo.tsx`, `AboutLicences.tsx`, `about.css` | Dialog, the two tabs. |
| `state.ts` | The state lives in the address: `?about=info` or `?about=licenses&item=<id>`, `aboutStore.open(...)`. A reload (F5) keeps the view. One source for the whole window: title bar, status bar and welcome screen only call `open`, the one dialog in `App.tsx` reads it. |
| `catalogue.ts` | The list of licences: own texts (`selfItems`: the program's licence, PolyForm Shield 1.0.0, and the file `NOTICE`) and the generated third-party components, grouped and searched. `EARLY_ACCESS` switches the label "Frühphase". |
| `licences-data.ts` | The only place that imports `third-party.generated.ts` and checks it against the type `ThirdPartyEntry`. |
| `licence-text.ts` | Loads a licence as a text file of the page (`licenses/<id>.txt`), only paths of the form `licenses/<name>.txt`. |
| `external-url.ts` | Which addresses the program hands to the browser (only plain https addresses, 64.3). |
| `sandbox-view.ts`, `version-report.ts` | The engine's sandbox level in the technical details; the text of "Copy version" (product, version, Electron, OCCT, level). |

## 61.2 The list of third-party components

The list in the tab "Lizenzen" is generated, never written by hand: `npm run notices` (`scripts/notices/generate.ts`, building blocks in `notices.ts`). Inputs, all read and nothing invented:

| Input | Gives |
|---|---|
| `third_party/manifest.json` | Components of the engine and the picture program: version, SPDX licence, source, licence files, where it is fetched pinned |
| `package.json`, `package-lock.json`, `node_modules/` | Tree of the page's packages, their versions, licences and texts |
| `engine/_deps/` | Licence files and headers of the sources of the engine and the picture program (after `fetch-deps`, also with `-Group render`) |
| `third_party/licenses/` | Inserted texts where a component brings none (pinned by SHA-256) |
| `third_party/notices.sources.json` | By hand: groups (`engine`, `ui`, `shell`), purposes and display names, the few facts no file holds (with cross-checks); Electron, Velopack and the Visual C++ runtime must be confirmed when their version changes |
| `LICENSE`, `NOTICE`, fonts | Own texts |

Output: `app/src/about/third-party.generated.ts` (the entries) and `app/public/licenses/<id>.txt` (the texts, in the bundle under `licenses/`). A missing or inconsistent input never produces a partial result: all problems are collected and reported together (exit 2). `--check` reports a difference with exit 1. Writing deletes outdated texts of components that no longer exist.

`npm run check:notices-bundle` (`verify-bundle.ts`) builds the page into a temporary folder and checks that every package in the bundle belongs to an entry, none of those listed as "not bundled" is in it and every named text file is in the build; the main process and the preload script also import nothing but `electron`.

The copyright holders of a component come from its licence texts (`copyright.licenseFiles`), from the headers of its sources (`scan`), from single lines (`lines`, word for word in the named file) and from whole notices of third-party code inside the sources (`blocks`, verbatim at the end of the licence text). Components of the picture program carry `desktopOnly`; the browser demo leaves them out.

Whoever adds a package to `package.json` or a library to the engine must enter it in `notices.sources.json` or `manifest.json` and run `npm run notices`, or the checks fail.

## 61.3 The feature overview

"Was kann HalfCube?" (what can HalfCube do) shows what the current version can really do (nothing planned). The **one source** is `docs/funktionen/funktionen.json`.

- Shape: areas (`featureAreaIds`: `sketch`, `body`, `view`, `ui`, `install`, `general`, in this order as in the changelog), each with a title and a short line for the card on the welcome screen, and entries with title, note and key, sub-entries one level deep. All texts stand in both languages. Keys stand language-neutral (`Ctrl+Z`); the program writes them in the language of the interface.
- `app/src/features/data.ts` reads the file and checks the shape on load; a test (`tests/unit/features/data.test.ts`) checks the real file. A malformed entry shows up in CI, not at the user.
- The dialog (`FeaturesDialog.tsx`, `FeatureEntries.tsx`, `search.ts`, `state.ts`) lives in the address like the info window (`?features=<area>`), has the areas with hit counts on the left, the entries on the right, and a search.
- `npm run features` (`scripts/features/generate.ts`, `render.ts`) writes the public files `docs/funktionen/FUNKTIONEN.md` and `FEATURES.md` from it; `check:features` checks them.

A visible function therefore needs two changes: an entry in `funktionen.json` and then `npm run features`.

# 62 Welcome screen and setup

Two things hang on the first start: the choice the installer makes, and the welcome screen of the program.

## 62.1 The installer's choice

The setup window (`installer/setup/`, pages Welcome, Licence, Location, Installing, Done) writes `setup-choices.json` to the user's data folder (`%APPDATA%\HalfCube`) at the end: exactly the fields `version` (1), `language` (the id of an offered language, 60.4) and `colorMode` (`light` or `dark`).

1. The main process reads the file at start (`readSetupChoices` in `desktop/src/setup-choices-file.ts`). It may be at most 4096 bytes, is read as JSON (a byte order mark at the start, as PowerShell writes it, is cut off) and checked strictly (`parseSetupChoices` in `app/src/setup-choices.ts`: exactly these three keys, version 1, only the allowed words). Anything else counts as "no file" and is noted with one line in the log. A missing file is the normal case.
2. The preload script asks the main process **synchronously** (`ipcRenderer.sendSync(IPC_SETUP_CHOICES)`), because the page needs the choice before its first frame. The main process answers only its own top frame. The page reads `window.desktopBridge.setupChoices`.
3. The choice acts **only at the first start**: `language` decides the start language (60.2), `colorMode` light or dark (59.2). After that the stored settings apply.
4. Development and tests (unpackaged) can name another file: `HALFCUBE_SETUP_CHOICES_FILE`. In the packaged program the variable has no effect.

The program itself has no language page; the installer chooses the language (comment in `Welcome.tsx`). The setup window and the removal are described in `installer/README.md`.

## 62.2 The welcome screen

`app/src/screens/welcome/Welcome.tsx` is a dialog with three pages and a step bar on the left:

| Page | Content |
|---|---|
| 1 | The slogan (`branding.slogan`, English in the German version too, with `lang="en"` for screen readers), below it the picture (one model, half in the 3D view, half rendered) and at the bottom the early-access note. |
| 2 | "Das ist schon drin" (already in here): one card per area of the feature overview (`FeaturesPage.tsx`); a card opens "Was kann HalfCube?" at that area (61.3). |
| 3 | "Womit möchtest du anfangen?" (what do you want to start with): New project, Open project, Short tour. |

**The picture** (`pictures/light.webp`, `pictures/dark.webp`) is a CSS background, so only the one of the chosen mode is loaded, and decoration (`aria-hidden`). It is transparent around the model. `scripts/render/welcome-picture.ts` makes it from a project file: `welcome-model.ts` has the engine calculate the model, `welcome-view.ts` opens the file in the built program and photographs its 3D view, the picture program calculates the other half with the same camera, and `welcome-compose.ts` joins both along a cut at 45 degrees. The view is photographed once on black and once on white; the difference tells where it is transparent. In the dark picture too, the model comes from the light view, because its dark edges show well on the white case; the grid has the colours of the mode. The calculated half is made as in the Render workspace, only with one more lamp under the lid. In the dark picture the light is turned by 40 degrees, otherwise a lamp shows as a hard strip in the panes, and set cooler so that the side of the case stays neutral.

The page order is in `steps.ts` as pure functions (`nextPage`, `previousPage`, `stepState`) and can therefore be tested on its own.

**When it appears:** `App.tsx` opens it when the setting `welcome.hidden` is not `1` **and** the address does not carry `screen=main`, and shows it only when the loading screen has handed over to the main window (`welcomeOpen && startupDone`). So it comes at every start until the user ticks "Beim nächsten Start nicht mehr anzeigen" (do not show at the next start) (`preference.ts`, `welcomeHiddenKey`).

**What it triggers:**

- **New project:** `files.flow.newDocument()`; if there are unsaved changes, the file flow asks first. If the user cancels, the welcome screen stays open. Without a file service (demo scenes) an empty document is created.
- **Open project:** `files.flow.open()` with the system's dialog.
- **Short tour:** closes the welcome screen and requests the introduction of the live helper (`helperStore.requestIntro()`, chapter 53.6).
- Every closing (Esc, button, "Later") sets the address to `screen=main`, so a reload lands straight in the main window.

While the welcome screen is open, three things wait: the recovery after a crash (`checkRecovery`), the notice about damaged settings (`useSettingsProblems`) and the hints of the helper (`helperReady`). The info window and the feature overview lie above the welcome screen; their state is in the address.

# 63 Display, renderer and scale

## 63.1 The renderer of the 3D view

`app/src/viewport/three-viewport.ts` uses `THREE.WebGPURenderer` from `three/webgpu`. This renderer takes **WebGPU** if it is there, otherwise a **WebGL 2 branch** of the same library. Both draw with fourfold anti-aliasing (MSAA 4x) and with a reversed float depth buffer (`reversedDepthBuffer`, chapter 42); without the extension `EXT_clip_control` the WebGL branch falls back to the normal depth buffer, and `BackendInfo.reversedDepth` reports it.

- `createRenderer` creates the renderer, calls `renderer.init()` and reads back what it really runs on (`BackendInfo`: `backend` `"WebGPU"` or `"WebGL2"`, `forcedWebGL2`, adapter or `webglRenderer`, `msaaSamples`, `reversedDepth`, `initMs`). That goes into the messages and into "About HalfCube".
- `createViewport` (`app/src/viewport/index.ts`) loads three.js only on demand and reports an error if neither WebGPU nor WebGL 2 starts.
- **Forced WebGL 2:** the environment variable `HALFCUBE_RENDERER=webgl2` (also in the installed program) is for tests and for diagnosis on a given graphics card. It is **not a user setting**. `desktop/src/renderer-choice.ts` adds `renderer=webgl2` to the window's address (`addressWithRenderer`); `MainWindow.tsx` reads it once when it opens, `ViewportView.tsx` passes it on as `renderer`. A value other than `webgl2` or `auto` is noted in the log and ignored.
- **When the view does not start:** `app/src/viewport/unavailable.ts` turns the measurement (`GraphicsProbe`: is WebGPU there, is WebGL 2 there) into a text with a code. `HC-VIEW-001`: no graphics interface. `HC-VIEW-002`: one is there, the start failed. `HC-VIEW-003`: graphics device lost and not recoverable. `HC-VIEW-004`: a program part of the view could not be loaded. The library's raw error message is never the text; it stands only in the details.

**Graphics options:** `app/src/viewport/graphics.ts` knows three levels (`standard`, `high`, `maximum`, default `high`) and single options (tone curve, ambient light, ground shadow, size of the shadow map, resolution, rest image with 0, 16, 32 or 64 frames, ambient occlusion, reflections). `app/src/prefs/graphics-settings.ts` stores the choice: the level or `custom`; the own values are kept when the level changes. A new option needs its entry in `graphicsOptionSpecs`, a description in `app/src/screens/main/graphics-options.ts` and texts; a test fails while an option of the view is missing.

## 63.2 Choice of the monitor

Only when `HALFCUBE_WINDOW_DISPLAY` is set (`primary` or `secondary`) does the program choose the monitor; otherwise the system decides. The main process (`planPlacement`, `placeOnDisplay` in `main.ts`) uses the pure functions in `desktop/src/display-choice.ts`:

- `chooseDisplay`: "primary" is the primary monitor. "secondary": among the others, landscape first, then the largest area in real pixels, then the one nearest to the primary monitor, then the lowest id. With only one monitor it stays the primary.
- `windowRectOn`: the window centred in the work area, at the default size 1440 × 900 or, if that does not fit, the work area minus a 6 % margin per side.
- Because Windows converts size and position wrongly with mixed scale factors, `placeOnDisplay` sets the rectangle again up to three times and writes the result to the log.

`HALFCUBE_WINDOW` (`inactive` or `minimized`) starts the window without taking the focus; the window then cannot be activated (`focusable: false`) and the panel windows stay on the main window's monitor (`panel-windows.ts`, chapter 37). Showing it minimized goes through `native-window.ts` (Windows: `SW_SHOWMINNOACTIVE`), because `minimize()` would activate the next window. Both variables are there for tests and for the background start by `dev.ps1` (57.4).

## 63.3 Interface scale

The setting "Größe der Oberfläche" (interface size; tab "Darstellung"), stored as `settings.interfaceScale`. The levels are in `app/src/prefs/interface-scale.ts`: `90`, `100` (default), `110`, `125`, `150` percent.

- The size is the **zoom factor of the windows** (`webContents.setZoomFactor`, `desktop/src/interface-scale.ts`). The page keeps drawing in CSS pixels, text, icons, buttons, spacing and dialogs grow together, the canvas of the 3D view stays sharp (its device pixels follow the page's pixel ratio) and shows the same part of the model on the same physical area.
- The main process reads the value when the settings load and on every write (`onLoaded` and `onWritten` in `main.ts`) and applies it again after every load of a window, because a freshly loaded page starts at 100 %.
- **When the window is too small:** a level applies only while the content area is at least `MIN_PAGE` (940 × 550) times the level (`effectiveInterfaceScale`); otherwise the next smaller one that fits applies. So nothing becomes unreachable, and a bigger window brings the chosen level back. The levels below 100 % fit wherever 100 % fits.
- Panel windows always follow the main window's factor (`attachPanel`), so a panel looks the same everywhere.
- Nothing else changes the zoom: the program has no menu, so Ctrl + plus, Ctrl + minus and Ctrl + 0 do nothing.

# 64 Security at a glance

This chapter sums up what protects the program against misuse and names the place for each measure. It does not replace the chapters on single areas (sandbox, chapter 43; readers, chapter 50; updates, chapter 2).

## 64.1 The window (Electron)

In `desktop/src/main.ts` (`createWindow` and the registrations around it):

| Measure | Place |
|---|---|
| Context isolation on, no Node integration (not in workers either), sandbox, web security on, no insecure content, no `webview` tag | `webPreferences` in `createWindow`, `app.enableSandbox()` |
| Developer tools only in the unpackaged program | `devTools: !app.isPackaged` |
| Exactly one instance per data folder | `requestSingleInstanceLock` |
| No navigation away from the own page, no redirect either | `will-navigate`, `will-redirect` with `isOwnUrl` |
| No new windows, except the panel windows (`about:blank`, checked features) | `setWindowOpenHandler` with `deny`; `panel-windows.ts` allows exactly these |
| No `webview` | `will-attach-webview` is prevented |
| Only one permission: writing to the clipboard | `setPermissionRequestHandler`, `setPermissionCheckHandler` |
| No network access of the page except its own origin (and the dev server) | `webRequest.onBeforeRequest`: allowed are `app://<name>/`, `blob:`, `data:`, in the unpackaged program `devtools://` and the dev server |
| The dev server only on `127.0.0.1`, only unpackaged | `readDevUrl` |
| Another engine and another file for the first start only unpackaged | `engine-path.ts` |

The scheme `app://<name>/` is served by `serveApp` from the folder `_build/web` (in the installed program inside the package): only `GET` and `HEAD`, the path is normalized and must lie inside the bundle folder, file types from a fixed table. The manual comes from a folder of its own with the same checks plus a check of the real paths (chapter 53.5).

## 64.2 Headers and content policy

`config/security.ts` is the one source for the `app://` handler and the dev server (`vite.config.ts`, `isolationHeaders`):

- **Isolation:** `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`, `Cross-Origin-Resource-Policy: same-origin`. Other origins can neither embed resources nor share the browsing context group; the program does not depend on the isolation.
- **Content policy (CSP):** `default-src 'self'`, `script-src 'self'`, `style-src 'self'` (no inline scripts and styles, hence the checked-in stylesheet of the themes, 59.2), `img-src 'self' data: blob:`, `font-src 'self'`, `worker-src 'self'` (workers only from the bundle, never from `blob:` or `data:`), `connect-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`, `form-action 'none'`. There is **no** `wasm-unsafe-eval`: the page loads no WebAssembly.
- Plus `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and a `Permissions-Policy` that blocks camera, microphone, geolocation, USB, serial, HID and Bluetooth.
- **Manual:** `manualResponseHeaders` are the same but with `frame-ancestors 'self'`, so the window may show the manual in a frame. The manual's own pages carry a policy of their own that is stricter still (`scripts/docs-html/page.mjs`).

The E2E specification `csp-workers.spec.ts` checks that the silhouette worker runs under the policy; `main-window-navigation.spec.ts` checks the navigation block.

## 64.3 The way out and the bridge

- **No general IPC access.** The preload script puts only named, narrow calls into the page (`bridge` in `preload.ts`). Engine messages bypass the preload script through the port (55.2).
- **Every handler checks the sender** with `isTrustedFrame` (top frame, own address) and the arguments once more. The page is never treated as trustworthy.
- **Outward** go only: a plain https address (`parseExternalUrl`: no user name, no password, at most 2048 characters), the Chromium licence file that lies next to the executable, and the manual at a checked section (`desktop/src/external-ipc.ts`). The page never names a file path.
- **Into the network** go only three things, all from the main process: the check for updates (chapter 2), a bug report after the user has clicked "Send" (chapter 66), and the surfaces from the net when the user searches for them (67.12).
- **Files and programs** are chosen by the user in the system's dialog; a path supplied by the page is not used. "3D drucken" never starts a program the page names (`desktop/src/print/`, chapter 51). The same holds for tables and export.
- **Panel windows** get the main window's settings without the preload script: no bridge, with sandbox, and nothing is ever loaded into them (`panel-windows.ts`).

## 64.4 The engine

- **A process of its own**, connected only through anonymous pipes (`native-transport.ts`): no port, no name another process could open.
- **Sandbox on Windows:** AppContainer profile with a job object, with levels from LPAC to "job only"; in the installed program the launcher cannot be switched off, a missing launcher is a damaged installation (chapter 43). The level goes to the page and, for a weaker level, appears in the status bar and in "About HalfCube".
- **The engine's inputs are inputs from outside:** the readers of foreign formats are hardened and tested with random and damaged files (chapter 50, `halfcube-engine-fuzz-tests` in 58.1); frames have fixed limits (55.2).
- **Crash and hang** do not endanger the page: the host supervises and reports, the page decides on the restart and sets a limit (55.4).

## 64.5 The packaged program

When packing, `scripts/ci/electron-fuses-lib.ts` sets five fuses of the Electron file and reads them back (`scripts/ci/electron-fuses.ts`, called by `build-installer.ps1`):

| Fuse | State | Effect |
|---|---|---|
| `RunAsNode` | off | `ELECTRON_RUN_AS_NODE=1` does not turn the program into a Node interpreter |
| `EnableNodeOptionsEnvironmentVariable` | off | `NODE_OPTIONS` is not read |
| `EnableNodeCliInspectArguments` | off | `--inspect` opens no debugger port |
| `OnlyLoadAppFromAsar` | on | only `resources\app.asar` is loaded, never a loose folder next to it |
| `EnableEmbeddedAsarIntegrityValidation` | on | `app.asar` must match the embedded hash |

The fuses apply only to the packaged copy; the Electron from `node_modules` that `dev.ps1` and the E2E runs start keeps its defaults. The protection against changed files works only once the installation folder cannot be written by other programs or the file is signed; **whether the program is signed is not fixed in the sources** and was not checked here. The test of the fuses is in `tests/unit/ci/electron-fuses.test.ts`.

## 64.6 Rules for your own changes

- A new IPC call: channel name in the app's contract, handler with `isTrustedFrame` and checking of the arguments, narrow call in the preload script, including a test.
- A new page or a new source of content: it must run under the content policy of 64.2; whoever wants to loosen it changes `config/security.ts` in that one place and gives the reason there.
- A new file the program opens or writes: through a system dialog, never through a path from the page.
- The main process starts Windows programs (`attrib.exe`, `reg.exe`, `powershell.exe` …) only through `desktop/src/system-program.ts` with their full path, and the installer and uninstaller use a full path as well: Windows looks for a bare name in the current folder first. `tests/unit/system-programs.test.ts` checks this in the sources.

# 65 The browser demo

The demo is a folder of static files: the program's interface and the engine as a WebAssembly module. Everything is computed in the visitor's browser; the server only hands out files. It is a build of its own. The Windows program contains only the small switch in `app/src/platform-limits.ts`.

## 65.1 Building and looking at it

| Step | Command | Result |
|---|---|---|
| Engine | `powershell -File engine/scripts/build-wasm.ps1 -Demo` | `engine/_build/wasm-demo/`: `halfcube-engine.mjs`, `halfcube-engine.wasm` and `licenses/` with the texts of the runtime (Emscripten, musl, LLVM). Needs Docker. |
| Engine for the tests | the same with `-TestCommands` | `engine/_build/wasm-demo-testing/` with the commands that crash or hang the engine. |
| Page | `npm run build:demo` | `_build/demo/` |
| Look at it | `npm run serve:demo` | A small server on `127.0.0.1` with the right headers; it prints the address. `HALFCUBE_DEMO_PORT` sets the port. |

`-Demo` sets `HALFCUBE_FILE_EXCHANGE=OFF`: the readers and writers of other formats (STEP, IGES, STL, OBJ, 3MF, DXF) are not compiled, and the OCCT parts only they need are not linked. `engine/src/platform/without_exchange.cpp` answers their commands with `unknown_command`. This makes the module a quarter smaller (23.4 instead of 31.5 MB). It also takes at most 2 GB of memory (`HALFCUBE_WASM_MAX_MEMORY`) and is linked with `-sDYNAMIC_EXECUTION=0`: no code from strings.

`vite.demo.config.ts` builds `app/demo.html`, puts the two files of the engine into `engine/` with a checksum in their names, writes the licence pages and puts a packed copy beside every large file (`.br`, `.gz`). Environment variables: `HALFCUBE_DEMO_ENGINE` (another engine folder), `HALFCUBE_DEMO_OUT` (another output folder), `HALFCUBE_DEMO_QUICK=1` (pack fast instead of small).

## 65.2 What is open and what is locked

**The list is in one file:** `app/src/demo/open-tools.ts`. It names the open tools of the body tab and the sketch tab and the open entries of the "File" menu. Everything else stays visible, greyed out, with the reason "Only in the program". To open or lock a tool, add or remove its id there. `tests/unit/demo/page.test.ts` checks that every id exists and that the examples need open tools only.

**The switch.** `app/src/platform-limits.ts` knows only `lockedReason(area, id)`. The toolbar, the command search, the ring menu, the "File" menu, the shortcuts and the settings ask there. The program sets nothing, so nothing is locked in it; the demo sets its rules (`app/src/demo/limits.ts`) before the window is drawn. A new place that starts a tool without asking the toolbar has to ask `lockedReason` itself.

## 65.3 Structure of the page

| File in `app/src/demo/` | Task |
|---|---|
| `main.tsx`, `setup.ts` | Entry. `setup.ts` is the first import: it sets `window.desktopBridge` with `kind: "browser"`, because the settings, the language and the theme read the bridge while they load. What the bridge lacks (updates, export, printing, tables) the program treats as not available. |
| `engine-download.ts` | Downloads and compiles the module and shows the real share as the first step of the loading screen. A restart of the engine downloads nothing again. When nothing new arrives for 45 s (`STILL_MS`), or the browser works for 180 s (`COMPILE_MS`) on what is there, the try ends with `EngineStalledError`: the error card of the loading screen with `engine_download_stalled` or `engine_compile_stalled`. There is no limit for the whole time. |
| `engine-host.ts` | Counterpart of `desktop/src/engine-host.ts`: starts the worker, gives the page a `MessagePort` and watches. |
| `engine-worker.ts`, `engine-worker-core.ts` | The worker: allocate memory, call `_hc_handle`, pass the answers on, report a crash. |
| `files.ts`, `ExamplePicker.tsx`, `examples.ts`, `examples/` | "Open" offers the examples, "Save as" downloads the project file. The examples are readable documents with German names; `examples.ts` translates the names, in formulas too. |
| `settings.ts` | Settings in the tab's `sessionStorage`. The demo sets no cookies. |
| `DemoBar.tsx`, `ScreenGate.tsx`, `texts.ts` | The line above the program; the note for phones and windows narrower than 960 pixels (nothing of the engine is downloaded before); the texts of the demo. |

**One thread.** The engine reads nothing while it computes. So the queue of commands waits in the host: it gives the engine one command after the other, answers `ping` itself and takes a cancelled command out of the queue. The running one cannot be interrupted. When the user cancels it, it has `CANCEL_GRACE_MS`; an engine with work that neither answers nor reports progress for 180 seconds (`SILENCE_MS`) counts as hung. In both cases the worker is ended and the page starts a new one, as after a crash (55.4). `SharedArrayBuffer` is not needed.

## 65.4 Serving it

- **Folder:** all of `_build/demo/` under a path of its own. All addresses are relative, so any path works.
- **Link it as a page of its own,** not in a frame: the policy forbids frames (`frame-ancestors 'none'`).
- **On a website:** the pages under `website/` take the finished folder in at build time under `/demo/` (switch `demo` in `website/config/site.json`, description in `website/demo/README.md`). The build writes the headers for the path from `config/demo/headers.ts` into the website's `_headers`, and `node website/tools/hosting.mjs` writes them into the Caddy example; the pages of the website keep their strict policy. The links hand over the language and the view (`?lang=en&mode=dark`). The Dev build is never published: `HALFCUBE_CHANNEL=release npm run build:demo`; `npm run check:website` reports a Dev build as an error.
- **Headers** for every file of the path, the worker's script included: `demoHeaders` in `config/demo/headers.ts`. They are the program's (64.2) with one addition, `script-src 'self' 'wasm-unsafe-eval'`. If the server sends a second `Content-Security-Policy` for the same path, both apply together and the stricter one blocks WebAssembly: the policy of the rest of the website has to be replaced for this path.
- **Types:** `.wasm` as `application/wasm`, `.mjs` as `text/javascript`, the pictures of the surfaces as `image/jpeg` and `image/webp` (`CONTENT_TYPES`). The page fetches the pictures only when a surface is used, not at the start.
- **Packing:** serve the `.br` or `.gz` files with `Content-Encoding`, or let the server pack. Files in `assets/` and `engine/` never change their content and may be cached for a year, the HTML pages may not.

## 65.5 Licences and exchanging the libraries

OCCT and planegcs are under the LGPL and are linked statically into the module here, unlike in the Windows program, where OCCT comes from DLLs of its own. So the demo brings along:

- the pages `notices-de.html` and `notices-en.html` (`config/demo/notices.ts`), reachable from every view through "Licences and source code": all parts with version, licence text and source, and the notice about OCCT;
- the link to the source code of the interface and the engine;
- the instructions for building the engine with changed libraries: fetch the sources with `fetch-deps.ps1`, change them in `engine/_deps/`, `build-wasm.ps1 -Demo -FreshOcct`, `npm run build:demo`. `-FreshOcct` is needed because otherwise the OCCT that is already built is used.

The two files in `engine/` can also be exchanged alone, as long as their names and the protocol stay the same. When a build is published, the source code of exactly that version has to be public.

## 65.6 Tests

- `tests/unit/demo/`: host, worker logic, download, files, settings, list, licences and headers; `wasm-engine.test.ts` loads the real module in a Node worker, computes every example in both languages and compares it with the native engine. When a build is missing, the group is skipped with the reason in its name.
- `npm run test:demo`: Playwright with the installed Microsoft Edge, without a window (`playwright.demo.config.ts`, `tests/demo/`, output in `_build/demo-e2e/`). Every test fails when the page asks a foreign address, sets a cookie or writes an error to the console. `HALFCUBE_DEMO_SKIP_BUILD=1` uses the previous build.

# 66 Reporting a bug

A bug report is a text that the program puts together, that the user sees in full beforehand, and that a small relay puts into a Discord forum. The window exists twice: in the interface and, without the interface's parts, on the crash page.

## 66.1 The parts

| File | Task |
|---|---|
| `app/src/report/wire.ts` | The contract between program and relay: kinds, lengths, checks, answers, report number. Both sides use the same file. |
| `app/src/report/report-text.ts`, `texts.ts` | The text of the report and its checks |
| `app/src/report/scrub.ts`, `known-names.ts` | Take paths, file names, addresses and names out of technical texts |
| `app/src/report/recent-codes.ts` | Remembers the most recent error codes since the start; `ErrorNotice` enters them |
| `app/src/report/session.ts`, `ReportDialog.tsx`, `ReportButton.tsx` | State, window and button |
| `app/src/screens/crash/CrashReport.tsx` | The same window for the crash page: its own markup, its own CSS, English texts straight from `translations/en/main/report.json` |
| `desktop/src/report/` | System details, names of the account and the computer, sending, saving |
| `services/report-relay/` | The relay (Cloudflare Worker) with setup instructions |

## 66.2 What is in the report

- **What the user writes stays unchanged.** Only invisible characters are dropped (`cleanText`).
- **All technical texts are cleaned** before the user sees them: first on the page (paths, file names, addresses, names from the open document), then in the main process (account, computer, domain). If the main process does not answer, only the error code is in the report.
- **Every system detail** has a checkbox of its own. The preview is character by character the text in `ReportPayload.text`; no field is sent on the side.
- The cleaning matches patterns. It does not recognise a name that appears neither in the document nor in the system and looks like an ordinary word. Hence the preview.

## 66.3 Sending

`RelayClient` (`desktop/src/report/relay-client.ts`) sends a `POST` with JSON to **one** address. The page can neither name nor learn it. Only https, no redirect, a time limit, at most 64 KiB, only one report at a time. The request runs in a session of its own that exists only in memory, without cookies, with a neutral user agent and a block on every other address. The answer is checked with `parseAnswer`; anything unexpected is an error.

| Code | Meaning |
|---|---|
| `HC-REPORT-001` | no connection |
| `HC-REPORT-002` | no answer in time; the report may have arrived |
| `HC-REPORT-003` | too many reports |
| `HC-REPORT-004` | refused or an unexpected answer |
| `HC-REPORT-005` | too large |
| `HC-REPORT-006` | the service takes no reports |
| `HC-REPORT-007` | not saved as a file |
| `HC-REPORT-008` | an error in the program itself |

## 66.4 Entering the address

`config/report-relay.json` holds the address (`endpoint`); the build bakes it in. Empty means: nothing is sent, the window offers copying and saving instead of "Send", and the website says nothing about sending. With an address "Send" appears, and the website's privacy page describes it by itself at the next build. An invalid address counts as empty in the program (one line in the log); the build of the website stops on it.

The address is no secret. Only the webhook's address is secret, and it is only stored at the relay.

In the unpackaged program, `HALFCUBE_REPORT_URL=http://127.0.0.1:<port>/<path>` sends the reports to a test service on the same computer. Other addresses are refused, and the installed program does not read the variable.

## 66.5 The relay

It checks every request again in full and does not trust the program: method, type, size while reading, exact fields. It refuses requests with `Origin` (web pages). The limits are 3 reports a minute per sender and 100 a day in total; if a limit cannot be checked, nothing is passed on. The text stands in a code block, mentions and previews are off, a long report is attached as a text file. The log contains only fixed words and status numbers.

Setting it up, switching it off, the possible abuse and what is not verified: `services/report-relay/README.md`.

## 66.6 Connecting a new place

- An error notice with `ErrorNotice` has the button by itself. In narrow areas use `reportable="small"`, without a button `reportable={false}`.
- Otherwise call `openReport()` from `app/src/report/open.ts`, with the error if there is one. What goes in there is cleaned.
- In the browser demo all ways are locked (`lockedReason("report", …)`), because it cannot send.

## 66.7 Tests

- `tests/unit/report/`: cleaning, text, state, entries, crash page, sending, IPC and the relay against a fake Discord (`relay.test.ts`).
- `tests/e2e/specs/report.spec.ts`: the real program against a test service on `127.0.0.1`.
- No test covers uploading to Cloudflare or a real Discord forum.

# 67 Rendering pictures

A finished picture is made from the open document. A program of its own calculates it, `halfcube-render.exe`, next to the engine. This chapter describes the interface: messages, scene, light, camera, where the pictures are kept, the process and the commands.

The workspace in the user interface is described in 67.9. In the tests a simple stand-in calculates (67.7).

```mermaid
flowchart LR
  P["Page<br/>RenderSession"] <-->|"MessagePort"| H["Main process<br/>RenderHost"]
  P -->|"render.mesh"| E["Engine"]
  H -->|"starts"| L["Sandbox launcher<br/>--program=render"]
  L --> R["halfcube-render.exe<br/>LPAC"]
  H <-->|"stdin/stdout frames"| R
  P --> B["ProjectPictures<br/>(in the .hcube)"]
```

## 67.1 Messages

The protocol of the picture program has a version number of its own, today 5 (`RENDER_PROTOCOL_VERSION`). `hello` and `ready` compare it; a program with another number is ended. Since version 5 `scene` and `render` know the list `lamps` (`RenderOwnLamp`, 67.14) and `scene.light` the surround photo (`surroundings`, 67.4).

The source is `protocol/render-protocol.json`; `node protocol/generate-render.mjs` makes `app/src/render/generated/protocol.ts` and `engine/src/generated/render_protocol.hpp` from it (types, limits, strict readers). `npm run check:protocol` checks both protocols. The frame is that of the engine: prefix, JSON header, payload.

| To the program | From the program |
|---|---|
| `hello`, `scene`, `render`, `cancel`, `ping` | `ready`, `sceneReady`, `progress`, `preview`, `result`, `cancelled`, `error`, `pong` |

- The readers refuse unknown fields, missing fields, numbers out of range, buffers outside the payload and a payload without a buffer. What needs several fields (buffer size against count, references, sums) is checked by `check.ts` and `scene.cpp`.
- A preview is always the whole picture in full size.
- Only the main process sends `hello` and `ping`.

## 67.2 The scene

`app/src/render/scene.ts`. `takeSnapshot` keeps the document, the display bodies, the places and the camera; after that the user can go on building and nothing of it reaches the picture.

- **Meshes:** the engine command `render.mesh` meshes a copy of the body finely. The mesh of the 3D view stays as it is, and the next rebuild finds it again. When the answer belongs to a newer body (`meshKey`), or for a mesh body, the display mesh of the snapshot stands in.
- **Units:** metres about the middle of the scene, worked out in 64 bits and then rounded to Float32.
- **Occurrences:** one mesh per body, one instance per place. Hidden bodies are missing.
- **Looks:** per face, each different one once.
- **Pictures on surfaces:** as raw pixels in the payload (`RenderTexture`), each once per use: colour with four bytes per pixel, roughness and height with one. A mesh with a picture names with `origin` where its zero lies in the body (67.11).

## 67.3 Camera

`app/src/render/camera.ts`. The height of the picture shows what the height of the view shows, in perspective and orthographic. Another shape shows more or less at the sides. Another focal length moves the eye so that the target keeps its size. Blur only works in perspective. `pictureFrame` gives the four corners of the picture for a frame in the 3D view.

## 67.4 Light and setup

`HalfCubeDocument.render` (`app/src/document/render-setup.ts`) holds mood (`studio`, `window`, `evening`, `dark`), direction, brightness, shadow, light colour, mirroring ground, no background, shape, focal length and blur. Every change is one undo step; defaults are not stored. `lightOf` turns them into lamps, sky and ground as numbers. View and picture program read the same values.

**A surrounding picture of the user** (`app/src/surroundings/`) takes the place of the mood when `RenderSetup.surroundings` is set. Of the values of the light only direction and brightness count then. The brightness reaches further than with a mood, from 1/32 to 32 times with 1 in the middle (`photoStrengthOf` in `app/src/render/light.ts`), because photographs are as bright as they were taken; around the middle it is as fine as there. The picture is the background too, except with "no background". Its pixels are never edited.

- **Loading:** `render.loadLight` opens the dialog (`desktop/src/files/light-ipc.ts`), `jobs.ts` starts a worker of its own for each file and ends it afterwards. `render.removeLight` and every mood that is chosen take the picture out. An interface follows `model.ownLight` (`own-light.ts`).
- **Read are** `.hdr` (Radiance, RGBE) and `.exr` (one picture, rows or tiles, R, G, B or Y; without compression, RLE, ZIP, ZIPS, PIZ, PXR24, B44). Every size is checked before memory is made for it: file up to 256 MiB, width 32 to 16,384 pixels, sides 2 to 1. PIZ, PXR24 and B44 are unpacked by the reader of three.js, block by block in a small file made here. Because it can go round in circles for ever in a damaged block, the worker reports before the blocks; when it stays silent for too long, the file counts as damaged.
- **Values:** 1 is white. Infinite becomes 65,504, negative numbers and NaN become 0. `EXPOSURE` and the colour spaces named in the files do not count.
- **Kept** is always the same form (`rgbe.ts`), 4096 pixels wide at most, made smaller by area, without the metadata of the file. The same picture gives the same bytes.
- **Picture program:** gets the pixels ready-made in the payload (`RenderSurroundings`). The middle of the picture lies at +Y, its right half at +X; positive angles turn counter-clockwise seen from above, as with the lamps of the moods. Cycles aims at the bright places with a table; its cells lie exactly on the pixels (`aim_for` in `render/src/surroundings.cpp`), otherwise the rim of a small sun leaves single bright and dark dots. That is why the turn snaps to whole cells, 0.09° off at most.
- **3D view** (`viewport/three-surroundings.ts`): shows it at a width of 2048 pixels at most, without the shadow of a sun in the picture.

| Code | Meaning |
|---|---|
| `HC-LIGHT-001` | neither `.hdr` nor `.exr`, by its content |
| `HC-LIGHT-002` | a kind of these files that is not read |
| `HC-LIGHT-003` | too large or too small, or the project would be too large with it |
| `HC-LIGHT-004` | sides not 2 to 1 |
| `HC-LIGHT-005` | damaged |
| `HC-LIGHT-006` | reading broke off or was not done after 120 s |

Quality, size and device belong to the user: settings `renderQuality`, `renderSize`, `renderDevice`. The row for the device appears only when the picture program has named more than one device (`device-choice.ts`), and so does its entry in the command search.

## 67.5 The pictures in the project

`ProjectPictures` (`app/src/render/pictures.ts`) keeps the finished PNG files until they are deleted. They are in the `.hcube` (3.3, limits in 3.8) but not in the history: undo does not change them, and the automatic backup does not hold them. After the page was loaded again or a backup restored, `FileFlow.bringBackPictures` fetches them from the project file; a save waits for it. Pictures made after the last save are lost in a crash.

## 67.6 Process and errors

`desktop/src/render-host.ts` starts at most one picture program per window, through the sandbox launcher (chapter 43) with `--program=render`. The launcher knows exactly two programs and takes no path. The memory limit is 60 % of the RAM, at least 2 GiB. A cancel has 4 s, a ping 20 s; then the program is ended. It is also ended when it sends more than 1000 messages in a second, a header above 256 KiB or a picture of another size than the one asked for; previews that come faster than every 500 ms do not reach the page. Engine, document and window go on, the next picture starts a new program. While a picture is being calculated, `desktop/src/stay-awake.ts` keeps the computer awake (Electron's `powerSaveBlocker`, at most one for all windows); the screen may turn off.

| Code | Meaning |
|---|---|
| `HC-RENDER-001` | program missing or not starting |
| `HC-RENDER-002` | crashed |
| `HC-RENDER-003` | too little memory |
| `HC-RENDER-004` | does not answer |
| `HC-RENDER-005` | scene too large |
| `HC-RENDER-006` | picture too large |
| `HC-RENDER-007` | no visible body |
| `HC-RENDER-008` | the engine gave no meshes |
| `HC-RENDER-009` | the device reports an error |
| `HC-RENDER-010` | error in the program itself |
| `HC-RENDER-011` | no room for more pictures in the project; imported parts, meshes and surfaces count too |
| `HC-RENDER-012` | only in the program, not in the demo |
| `HC-RENDER-013` | the surrounding picture that should give the light cannot be read |

## 67.7 Writing a picture program

`engine/src/render/` holds everything but the calculating. A program derives from `Renderer` (`describe`, `setScene`, `render`) and only calls `runProgram(argc, renderer)` in `main`. It reports through `Progress` (`report`, `preview`, `previewDue`, `cancelled`) and throws `RenderFailure` or `std::bad_alloc`. Pictures are RGBA with 8 bits, sRGB, not multiplied with alpha, top row first.

The stand-in `engine/tests/render_standin/` lies only in the build folder `render-standin-tests` and never in the package; the installed program refuses it.

| Environment variable (development only) | Effect |
|---|---|
| `HALFCUBE_RENDER_EXE` | path of the picture program |
| `HALFCUBE_RENDER_MEMORY_MB` | memory limit in MiB |
| `HALFCUBE_TEST_FILM_SAMPLES` | samples of each picture of a film, instead of those of the quality |
| `HALFCUBE_TEST_RENDER` | the stand-in misbehaves: `crash`, `hang`, `memory`, `memory-exit`, `stubborn`, `slow` |

## 67.8 Commands

`render.start`, `render.cancel`, `render.setLight`, `render.setGround`, `render.setCamera`, `render.loadLight`, `render.removeLight`, `render.image.list`, `render.image.delete` (`app/src/commands/builtin-render.ts`). `render.start` answers as soon as the snapshot is taken; `model.render.getState()` shows how it goes on. When the window does not simply show every visible body at its place (isolation, exploded view), it sets `CommandWorkspace.renderPlaces`.

## 67.9 The workspace

Everything is in `app/src/screens/main/render/`; `MainWindow.tsx` puts the parts in place while the workspace “Render” is open.

| Part | Task |
|---|---|
| `use-render-workspace.ts` | connects the session, the commands and the user interface; calls `render.open()` on entering and `render.close()` on leaving |
| `render-desk.ts` | what is on show: the model, the picture being made, a finished picture or a failure; open menus; pictures that are not saved yet |
| `RenderStage.tsx` | the frame of the picture area and, at the same place, the picture, with the progress or save, copy and delete below it |
| `RenderButton.tsx` | the button with quality and size, built from the lists in `app/src/render/output.ts` |
| `RenderMenus.tsx`, `LightPanel.tsx`, `OwnLight.tsx`, `lights/` | view, format and lens; moods, your own 360° photo, sliders, lamps (67.14) and ground |
| `RenderStrip.tsx` | the model and all pictures of the project, as small previews |
| `RenderChip.tsx` | the progress in the status bar while another workspace is open |
| `render-model.ts` | rules that need no window: where the frame lies, the remaining time, the texts of the sliders |

- **A picture being made:** `close()` does not cancel it. It goes on while one builds in the other workspace.
- **Locks:** `workspace-lock.ts` says which commands the workspace allows; the shape cannot be changed there.
- **Light in the 3D view:** `app/src/render/view-light.ts` makes a preview from the same values. Reflection, blur and soft shadows show only in the picture.
- **Projection:** a lens of its own or blur switches the view to perspective while the workspace is open.
- **Tiles of the moods:** `moods/*.png`, made with `node scripts/render/mood-tiles.ts --program <halfcube-render.exe>`.

**Films** are in `app/src/screens/main/film/` and use the same workspace: `FilmMenu.tsx` (the choice between picture, turntable and video in the menu of the button), `FilmPanel.tsx` (the tab beside the model) with `FilmEstimate.tsx`, `FilmPreview.tsx` (the 3D view itself, nothing is calculated or stored), `FilmStage.tsx` (playing, the bar and the messages), `FilmTiles.tsx` (tiles in the strip) and `FilmChip.tsx` (status bar). The commands `film.start`, `film.pause` and `film.resume` are the way for the command search and for automation. Duration and direction are stored settings (`filmSeconds`, `filmDirection`), the chosen animation is kept by `FilmStore` only until the program ends; quality and size are the settings of the pictures.

## 67.10 Tests

- `tests/unit/render/`: scene, camera against the projection of the 3D view, light, protocol with broken messages, session, PNG. `render-native.test.ts` goes the whole way with the real launcher and the stand-in.
- `tests/unit/engine/pictures-engine.test.ts`, `tests/unit/files/flow-pictures.test.ts`: pictures in the project file.
- `tests/unit/screens/render/`: rules of the workspace. `tests/e2e/specs/render-workspace.spec.ts`: the whole flow with the stand-in, contrast, the narrow window.
- doctest: `engine/tests/unit/render/shell_test.cpp`, `engine/tests/unit/inspect/render_mesh_test.cpp`.

## 67.11 Pictures on surfaces

An appearance can carry up to three pictures: colour, roughness and height (`SurfaceTexture`), with the tile size in mm, a rotation, the height of the relief at full strength (`relief`, mm between black and white), the strength (`strength`) and "without edges" (`seamless`). `clearcoat` lays a smooth lacquer over it, `glow` makes the surface give off light. It is used in the window "Appearance" and beside the model in the render workspace (`app/src/screens/main/surfaces`), through the functions below.

- **Document:** It holds only facts about a picture (checksum, type, width, height, length). So every limit (3.8) can be checked with the document alone, in `app/src/document/surface.ts` and in `engine/src/file/surface_pictures.cpp`; the engine compares them with the bytes when it packs and reads. The files lie beside the document (`ModelMeshes`, like mesh files): undo steps do not carry them, each lies once in the `.hcube`, and unused ones are dropped on saving. The automatic backup contains them, otherwise they would be missing after a crash.
- **To compute the model** the engine gets none of these fields: `withoutComponents` leaves an appearance only its colour, metalness and roughness and puts in the small format version (52.3). So a surface causes no rebuild. The two belong together: with the fields left in at the small version, the engine would refuse every document with a surface.
- **Taking over:** `SurfacePictures.take` (`app/src/materials/surface-pictures.ts`) takes PNG and JPEG, checks the header and the limits for this one picture before it decodes, and leaves only the picture itself: the parts a decoder needs and the colour profile are kept. Everything else goes, that is what a camera writes beside the picture (place, time, preview, turn) and what hangs behind it (the video of a moving photograph, a second picture with its own notes). A JPEG with more than `MAX_JPEG_SCANS` (100) scans counts as damaged, out of a project file too: it would keep the decoder busy for many minutes. When a JPEG says that it has to be shown turned or mirrored (`jpegOrientation`, 2 to 8), its pixels are laid that way first (`turnedPixels`) and stored as a new JPEG, quality 0.95, or 0.85 when the file would be too large. Every other picture stays byte for byte as it was. Whether the pictures of a document fit into the limits together is decided only by `withSurface`: a surface that is replaced makes room there.
- **Balls of the list:** `PictureBalls` (`app/src/screens/main/surfaces/picture-balls.ts`) computes the ball of an own picture once and keeps only the small ball. The full picture is asked for once, and only one at a time; a message of `onReady` never asks again for a picture that has its ball.
- **Decoding happens in the page,** with the decoder of the browser in its sandbox. The engine and the picture program contain no decoder; the picture program only gets raw pixels from the protocol, never a file or a path. The view and the picture work with the same numbers. Colour profiles are not applied, what is transparent becomes white, 16 bits per channel become 8.
- **Where the pattern lies:** `app/src/materials/box-projection.ts`, one formula over an exchangeable arithmetic: with numbers for the tests, with shader nodes for the view (`viewport/three-surface.ts`). The picture program builds it from its own nodes (`render/src/box_projection.cpp`); both read `boxBlendPercent` from the protocol. The picture is laid on from the six sides of a box in the coordinates of the body, so it moves with the part and lies the same on every occurrence. Seen from outside it stands upright on every side and is never mirrored: up is +Z, on the top and the bottom +Y. Its lower left corner lies at the origin, and it is turned counter-clockwise. Between two sides it is blended in a narrow band that lies beside 45 degrees: a chamfer thus shows one picture and not two over each other. A "Move" step changes the coordinates in the body, and the pattern stays where it was.
- **Strength:** The colour and the roughness picture lie over `baseColor` and `roughness` with the share `strength`, colours mixed in linear light; the height is multiplied by the same value. At 0 the plain values are left. So every function that makes a surface puts the averages of the pictures there (`averageOf`), and the tree and the exports show the same colour.
- **Without edges:** `seamlessPixels` (`app/src/materials/surface-pixels.ts`) fades a picture, in a band of 15 % along its edges, into the same picture moved by half. What meets at an edge then comes from the middle of the picture and fits. It is worked out once, before the view and the picture program; the file stays as it is. Mirrored tiles were ruled out: they turn the direction of a grain round and show clear figures along the seams.
- **Look:** The height only tilts the normal, the shape stays. The clear coat keeps the smooth normal and has a fixed roughness (`COAT_ROUGHNESS`). An appearance with one of these fields is never glass. A glow also lights what is around it in the picture, in the view only the surface itself. When a picture is missing or cannot be decoded, the plain values count, in the view and in the picture alike.
- **Picture program:** `maxRenderTextures`, `maxRenderTextureSide` and `maxRenderTexturePixels` hold in `check.ts` and `scene.cpp`; the estimate of the memory before the start (`render/src/memory_need.cpp`) counts the pictures.

### For a panel

A target is an `AppearanceTarget`: `{ kind: "bodies", targets: { bodies?, components? } }` or `{ kind: "faces", body, faces }`.

| Function | Purpose |
|---|---|
| Command `body.setSurface` | Puts a surface on bodies, components or single faces, always as exactly one undo step. Target: `bodies`, `components`, or `bodies` with `faces`. With it one of: `surface` (key of a shipped one), `appearance` (id in the document), `color`/`roughness`/`height` (checksums of pictures that were taken over, with `name`, `relief` and `metalness`) or `none: true`. In addition or alone: `size`, `rotation`, `strength`, `seamless`. |
| `model.surfaceEditor.preview(target, settings)` | Shows the values in the view at once without touching the document. For every move of a slider. Answers with the reason when it cannot, else with null. |
| `model.surfaceEditor.release()` | On release. Fixes the part and the values and returns the function that stores exactly these through `body.setSurface` as one step, also later; null without a preview. Until then `shown` goes on showing the values, together with all others that wait. In another project they lapse. `commit()` is both in one. |
| `model.surfaceEditor.cancel()` | Drops what is being dragged. What was let go of and waits stays. |
| `model.surfaceEditor.useOwnPicture(target, bytes, name, settings?)` | Takes over a file and puts it on. `taken` is the refusal with its code (words: `surfacePictureText`) or null, and then `result` has the answer of the command. The whole answer is null when another project has been opened meanwhile. |
| `model.surfaceEditor.shown(doc)`, `subscribe`, `getState` | The document with the preview and everything that waits in it, only for drawing and for showing the values. `getState` is the same object until something of it changes. |
| `settingsOfTarget(doc, target)` | The present values `{ size, rotation, strength, seamless }`; `undefined` where they differ within the target, null without pictures. |
| `sizeRange(texture)` | The smallest and the largest size for this shape of picture. |
| `textureAt(doc, body, face)` and `tileAt(texture, point, normal)` | The box on the part: `tileAt` gives the tile the point lies in, with `origin` (lower left corner), `across`, `up`, `normal` (unit vectors), `width`, `height` in mm and the side (`axis`, `side`). Point, normal and result are in the coordinates of the body; for a placed part the caller takes its place out and puts it back in. |
| `shippedSurfaces()`, `shippedSurfaceUrl(file)`, `shippedText(texts, language)` | The list of the shipped surfaces, the address of a ball or a picture, and a name in the language. |

| Value | Range |
|---|---|
| `size` | Width of one repeat in mm, 0.1 to 10,000; the height follows from the shape of the picture. For own pictures `DEFAULT_TILE_MM` (100) at first |
| `rotation` | -360 to 360 degrees, counter-clockwise seen from outside |
| `strength` | 0 to 1 (0 to 100 %) |
| `relief` | 0 to 10 mm, for own pictures 0.5 at first |

`withSurface` (`app/src/materials/surface-edit.ts`) works out the preview and the step, so both are the same. A change only meets the target: when something else uses the appearance too, the target gets one of its own. When nobody uses the previous one after the change, it goes in the same step if nothing is lost, that is a shipped one or one whose pictures another appearance shows as well. Pictures of the user's own otherwise stay in the project (`withoutLeftSurfaces`; `body.setAppearance` cleans up the same way). A part that comes from a file refuses the change.

When pictures are added, `applySurface` also counts the whole project (`projectSizeLimit`: imported parts, meshes, pictures of surfaces, rendered pictures). If it would be too large to save, the change is refused (`HC-SURFACE-002`, limit `fileBytes`), not only the saving.

Long work on pictures runs in portions of about 8 ms (`app/src/materials/portions.ts`), so that the window goes on: in the 3D view `SurfaceTextures`, one picture after the other, for a rendered picture `sceneWork`. `whenIdle`, `whenComplete` and `capture` wait until all textures are there.

Selected and hovered bodies and faces otherwise get a tint, under which a pattern disappears. `viewport.setMarkFill(false)` leaves only the lines: the edges, and the outline of curved faces. What has no line keeps the tint, and previews of a step always do. `MainWindow` turns it off while the render workspace or the window "Appearance" is open.

**Shipped surfaces** lie in `app/src/materials/surfaces/`: `surfaces.json` with groups, surfaces and the origin of every picture, and the pictures and balls. `app/src/materials/shipped-surfaces.ts` reads the list strictly. Using one copies its values and pictures into the project (`libraryId` is `surface/` and the key), so the project looks the same everywhere.

Two scripts build the folder, in this order. They download nothing; `<raw folder>` holds the raw pictures, and the second one needs the built picture program:

```
python scripts/materials/build_surfaces.py <raw folder>
node scripts/materials/surface-balls.ts --program <halfcube-render.exe>
```

The first writes the pictures and `surfaces.json` (the surfaces themselves are in `scripts/materials/surfaces_data.py`), the second works out the balls. It is needed again when the light, the picture program or a surface changes; `--only key,key` limits it to single ones.

| Code | Meaning |
|---|---|
| `HC-SURFACE-001` | no PNG or JPEG picture |
| `HC-SURFACE-002` | a limit is exceeded |
| `HC-SURFACE-003` | the picture is damaged and cannot be decoded |
| `HC-SURFACE-004` | a surface was not put on the part for another reason; the notice carries it |

Tests: `tests/unit/materials/box-projection.test.ts` (the formula), `tests/unit/render/render-textures.test.ts` (the picture program against the formula, pixel by pixel), `tests/e2e/specs/viewport-textures.spec.ts` (view against picture, WebGPU and WebGL2), `tests/unit/materials/surface-pictures.test.ts`, `surface-edit.test.ts` and `shipped-surfaces.test.ts`, `tests/unit/commands/surface.test.ts`, `tests/unit/document/surface.test.ts`, `tests/unit/engine/surface-pictures-engine.test.ts`, `engine/tests/unit/surface_pictures_test.cpp`. `tests/fixtures/surfaces/patterns.ts` computes the patterns.

## 67.12 Surfaces from the net

The search "From the net" gets surfaces from Poly Haven (polyhaven.com, everything there is CC0 1.0). It is an extra: without internet everything else goes on, and the browser demo does not have it (`netSurfaces.available`). The service is only asked when the user searches, never at the start and never in the background. No surface is ever proposed or assigned by the program itself.

**Main process** (`desktop/src/net-surfaces/`): only it asks the service. The page names search words or the id of a find, never an address (`app/src/net-surfaces/types.ts`); its content security policy stays closed.

| File | Task |
|---|---|
| `net-surfaces-main.ts` | a session of its own, only in memory, without cookies; lets nothing through but `https` to `api.polyhaven.com`, `dl.polyhaven.org` and `cdn.polyhaven.com`, redirects included. User agent `HalfCube/<version>`, nothing else about the user or the computer. Reports about connections (`Report-To`, `NEL`), which Chromium would send to any address a server names, past the filter, are switched off for the whole program in `main.ts` |
| `net-surfaces-ipc.ts` | takes calls of the program's own page only and checks every argument |
| `net-surfaces.ts` | search and download; a new search ends the running one, and so does a new download |
| `download.ts` | one request with a limit for size and time |
| `service-answers.ts` | reads the answers strictly: texts without control and direction characters and cut to a length, addresses only on the three servers, sizes and numbers within their limits |
| `search.ts`, `words.ts` | searches in the list on this computer, with search words in all six languages |

The search words do not leave the computer: the main process gets the whole list and searches in it. The list stays in memory until the program ends and is fetched again with the next search after 12 hours; nothing goes to the disk.

| Limit | Value |
|---|---|
| Finds per answer | 24 |
| Requests at the same time | 6 |
| List, list of files, ball, picture | 16 MiB, 1 MiB, 200 KiB, 16 MiB |
| Time | 20 s without new data, 5 min per request, 3 min per search, 10 min per download |
| Requests per minute | from 600 on nothing new begins (`HC-SURFACE-011`), what runs is finished |
| Search text of an entry | at most twice as long after its characters are taken apart |
| Ball | WebP without animation, at most 256 x 256 |

Colour, roughness and height are downloaded in 1K as JPEG. Their length and MD5 checksum have to match the list; MD5 shows transfer errors, the connection protects against foreign servers. When a foreign certificate names an address for the certificate of its issuer, Chromium may fetch it before it refuses the connection; Electron offers no switch against it. After that they go the same way as own pictures (`SurfacePictures.take`, 67.11). What does not have all three pictures or is wider than `maxTextureTileMm` (10 m) is left out; the latter are aerial pictures of terrain. Everything else lies on the part in its real size.

**Metal** is a single value per appearance (`metalness`), not a picture. When the service lists a metal picture of its own (`Metal`), it is downloaded too; `SurfacePictures.averageIn` takes its average, then it is dropped and never goes into the project. Without one, the blue part of the packed picture (`arm`: shade, roughness, metal) counts for entries the service lists under "Metal". Wood and stone have the packed picture too, so it is not downloaded otherwise; there the value stays 0. The size shown includes the picture. For mixed surfaces, such as rust on steel, the average holds for all of it: the bare places look a little less metallic and the rust a little more than in reality.

**In the page,** `model.netSurfaces` (`app/src/net-surfaces/net-surfaces.ts`) holds search, finds and progress; `put(target, find)` downloads and puts it on, as one step through `body.setSurface` with `origin`. The appearance then has the `libraryId` `polyhaven/<id>?width=<mm>`, from which `netOriginOf` makes source, address, licence and the real width that "Reset" goes back to (without it the size stays). `cancelLoad` and a new click still count while the pictures are being unpacked: the old find no longer lands on the part. Storing happens one after the other, the last click counts. A find that was downloaded in this session and is in the project comes from there without the net (`inProject`). The note alone is not enough: in a file from someone else it can stand on any picture. So the checksums of the three pictures are compared with those of the download; otherwise the click downloads the find again. With the same values and pictures it stays one surface. A downloaded surface stays in the project even when no part shows it. The command `appearance.delete` with `{ appearance }` takes it out, as one step; its pictures are missing from the file the next time it is saved.

| Code | Meaning |
|---|---|
| `HC-SURFACE-005` | no connection |
| `HC-SURFACE-006` | the service does not answer, is too slow or answers with an error |
| `HC-SURFACE-007` | the answer has another form than expected |
| `HC-SURFACE-008` | a picture does not match the length or checksum of the list |
| `HC-SURFACE-009` | an answer is larger than allowed |
| `HC-SURFACE-010` | an error in the program itself |
| `HC-SURFACE-011` | too many requests within a minute, the program takes a break |

In the unpackaged program, `HALFCUBE_NET_SURFACES_URL=http://127.0.0.1:<port>/` sends all requests to a stand-in on the same computer, at `/<server>/<path>`. The installed program does not read the variable. No test asks the real service: `tests/unit/net-surfaces/`, `tests/e2e/specs/net-surfaces.spec.ts`, stand-in in `tests/fixtures/net-surfaces/service.ts`.

## 67.13 Films

A film is a row of such pictures: a turntable or an animation, 30 pictures per second. Every picture is really calculated, also one that looks like the one before. The interface works only against `FilmStore` (`app/src/film/types.ts`), found at `model.films`; for tests of the interface there is `tests/fixtures/film/fake-film-store.ts`.

**At the start** `takeFilm` (`app/src/film/prepare.ts`) keeps what is there. After that two files are made in portions (`files.ts`): the scene, which is the message `scene` with its payload, and the motion, with camera, places, visibility and text of each picture. The page hands them to the main process in pieces of up to 8 MiB. Whatever happens to the project afterwards does not reach the film: the pictures on its surfaces are held until the scene is made. When the engine has other bodies by then, the film does not start, instead of showing coarse ones.

- **Turntable** (`motion.ts`): all parts turn together about the vertical through the middle. Picture i stands at i/n of the turn and is always worked out from the beginning, so the picture after the last would be exactly the first. Camera, light and ground are those of a single picture.
- **Animation:** the motion comes from the `AnimationPlayer`. Light and ground follow everything the film reaches. Texts are laid over the picture only when it is played and in the video.
- **Protocol:** `render` takes its own `instances`, a `camera` and a `seed` for each picture; the scene stays in the picture program. `ready.revision` is a checksum over everything that influences the picture.

**In the main process** (`desktop/src/films/`) `FilmService` calculates the pictures one after the other, with a picture program of its own.

| File | Task |
|---|---|
| `film-service.ts` | the run, going on, pausing, the list |
| `film-disk.ts` | one folder per film below `films` in the data folder (installed `%LOCALAPPDATA%\HalfCube Data`, otherwise `sessionData`) |
| `film-lock.ts` | a film belongs to one program: a named pipe per folder, which the system frees at the end |
| `film-program.ts` | the picture program through `RenderHost` |
| `films-ipc.ts` | takes calls of the program's own page only and checks every argument; the page names ids, never a path |

- **Update, repair, uninstall:** where the folder `films` lies and when the setup removes it is described in 36.8. A new file name written here has to be added to `FilmCleanup.cs` as well.
- **On the disk:** `film.json`, `program.json`, `scene.bin`, `motion.bin` and one PNG per picture, whose name holds its number, its time and the beginning of its SHA-256. Every file is written beside its place, flushed to the disk and then renamed: a picture is there completely or not at all. Everything read back counts as foreign and is checked. Damaged means missing or wrong in content; when the system only refuses to read for a moment, the film stays as it is and does not go on yet (`HC-FILM-002`).
- **Interruption:** an end of any kind costs at most the running picture. When the picture program dies, it starts anew after a second and goes on at the same picture; after the third time in a row the film pauses. No film goes on by itself after the program has started.
- **Full disk:** the film pauses before a picture is calculated for nothing; 512 MiB always stay free.
- **Another version:** when `program.json` does not match the picture program, the film does not go on. The finished part can still be played and saved.
- **One calculation at a time:** through `occupied`, `RenderHost` refuses a picture while a film is calculated, and the other way round. The computer stays awake while a film is calculated.
- **Noise:** all pictures of a film have the same start value (`seed`). In resting places a picture then differs from the one before by 0.03 of 255 levels on average; with a changing start value by 0.1.
- **Video:** `save-video.ts` works out the pixels of the video itself (`pixelFrameOf`, section 52.16).

**Limits when reading** (`film-disk.ts`): a stored film is 3840 × 2160 at most, because whoever shows a picture needs memory for all of its pixels, however small the file is. A picture file may not be larger than a picture of this size that cannot be compressed at all, and has to fit its length, sum and size; a description is 4 MiB at most. A link or a directory junction in the place of a folder does not count as a folder: nothing outside of the program's folder is read, written or deleted.

| Code | Meaning |
|---|---|
| `HC-FILM-001` | too little space |
| `HC-FILM-002` | the system refuses to read or write |
| `HC-FILM-003` | too many pictures, parts or faces |
| `HC-FILM-004` | the pictures come from another version of the picture program |
| `HC-FILM-005` | scene or motion is damaged |
| `HC-FILM-006` | another window has the film |
| `HC-FILM-007` | the film does not exist any more |
| `HC-FILM-008` | a picture failed several times; the cause is named |
| `HC-FILM-009` | a stored picture is missing or damaged |
| `HC-FILM-010` | the engine gave no answer for connected parts |
| `HC-FILM-011` | nothing moves in the animation |
| `HC-FILM-012` | an error in the program itself |
| `HC-FILM-013` | only in the program, not in the demo |
| `HC-FILM-014` | the picture of a surface went away while the film was prepared |

Tests: `tests/unit/film/` (`film-native.test.ts` with real processes), `tests/e2e/specs/film.spec.ts`.

## 67.14 Lamps and light groups

**Document** (`protocol/parts/document/lights.json`, rules in `app/src/document/lights.ts`): `HalfCubeDocument.lamps` and `lightGroups`. The engine reads neither.

- **Kinds:** `spot` (cone 5° to 170°), `bulb` (diameter in mm), `panel` (width, height, turn), `strip` (along an edge). Common: name, colour, strength (0 to 100, the scale of `SurfaceGlow.strength`), `off`; `lift` for all but `strip`.
- **Seat:** a face (`LampSeat`, persistent name, point, normal and three corners as marks) or an edge (`LampEdge`), plus `path`, the way through the occurrences. `in` is the component the lamp belongs to; it stands at every place of it. `homeOfLamp` takes the innermost component that holds seat and target; “Only at this place” (`onlyHere`) takes the top one.
- **Target** (`spot`, `panel`): a point on a body (the lamp follows it) or a fixed point. Without `target` it shines away from the face.
- **Lost place:** when body, face or edge are gone, the lamp stays in the document, gives no light and is shown as missing (`lampFault`). Undo brings all of it back.
- **Copies** (`settleLights`, on every commit of the store): a copied body joins the group of its original. Only a copy of `move` or `align` gets lamps of its own. On the new bodies of `pattern` and `mirror` those of the original shine too, with nothing stored: `document/body-copies.ts` names the copies and what stands behind the names of their parts (`@step.place`, mirrored `@step.m`), `lights/lamp-copies.ts` reads from corners and edges of the same name how the copy lies. When the face or the position is not found, the copy stays dark.
- **Groups:** a thing (body, component, face or lamp) is in one group at most; where they overlap, the closest one counts. `brightness` (0.01 to 4) is a factor on the strength, `off` switches all off. `lightGroup.setColor` writes the colour into every light; lights of linked parts are counted and skipped (`skipped`).
- **Linked parts:** only their file changes their lamps; a group of your own may switch them and brighten them.
- **Colour gradient:** `LightGroup.gradient` (`colors`, 2 to 6 as `#rrggbb` in the picked order, `reversed` only as `true`) is still and derived: nothing is stored per light, the own colours stay. `lights/gradient.ts` computes without a document: `rowOf` puts the points in order (canonical by x, y, z and key, then always to the nearest point, starting at the end with the shortest walk; from 6 points on a ring when the closing gap is at most 1.5 times the median step; above 3000 points along the longest axis), `gradientColors` mixes in linear light. `gradientColours` (`lights/world-lights.ts`) collects the places of all members, switched off and hidden ones too, at their stored positions (not exploded, animated or turned), and returns the colour per lamp place and per glowing body or face; at most `maxRenderOwnLamps` places for all groups together (a light beyond that keeps its colour), and walks from light to light only while the squares of the group sizes add up to at most `MAX_WALKED`² = 3000² (further groups run along their longest axis); memoised per document. Bodies get it through `viewLookOf` (`materials/appearance.ts`) in the 3D view and the picture. A body has one look for all its occurrences, so it counts once, at its first place.

**From lamp to light:** `lights/world-lights.ts` computes a list of lights in world coordinates from document, bodies and places. 3D view, picture and film read the same list; hidden bodies give no light, exploded view, turntable and animation take the lamps along. The brightness equals that of a small glowing part of the same strength, whatever the size of the model.

- **3D view** (`lights/lamps-in-view.ts`, `viewport/view-lights.ts`): at most 32 lights (`MAX_VIEW_LIGHTS`), the strongest first; a strip counts as three or as many pieces as its edge has. No shadows.
- **Picture:** `render/scene.ts` (`ownLamps`) turns them into `RenderOwnLamp` (`ball`, `spot`, `area`), at most 50,000 per scene (`maxRenderOwnLamps`). The camera never sees a lamp.
- **Limits:** 200 lamps, 100 groups, 10,000 things per group (`maxLamps`, `maxLightGroups`, `maxLightGroupMembers`).

**Commands** (`commands/builtin-light.ts`), one undo step each: `lamp.create`, `lamp.set`, `lamp.rename`, `lamp.delete`, `lamp.setTarget`, `lamp.setSeat`, `light.set` (lamps and glowing parts at once), `lightGroup.create`, `.rename`, `.delete`, `.add`, `.remove`, `.set`, `.setColor`, `.setGradient` (without `gradient`: off). `light-edit.ts` makes the change; the same function draws the preview while dragging (`light-editor.ts`), so what you see is what is stored.

**Interface:** `screens/main/render/lights/` (list, values, menu, ring and symbols on the model in `LampSigns.tsx`), in the browser the folder “Lights” (`LampsNode.tsx`). When a command of the list fails, `HC-LAMP-001` appears with the reason.

Tests: `tests/unit/lights/` (gradient: `gradient.test.ts`), `tests/unit/commands/light.test.ts`, `tests/unit/render/lamps-cycles.test.ts`, `tests/e2e/specs/lights.spec.ts`, `lights-panel.spec.ts`.

# 68 Drawings (the Drawing workspace)

A drawing is a sheet with views and dimensions of a part or of a single body. The app calculates the sheet; the engine supplies the exact lines and the sizes of the shape. This chapter describes what is stored, what the engine answers, how the sheet is made and how it becomes a PDF.

## 68.1 What is in the document

Drawings belong to `documentFormat` **11**: the list `HalfCubeDocument.drawings` and the setting `DocumentSettings.projection` (`"first"` or `"third"`; absent means `"first"`). `sufficientFormat` (`app/src/document/create.ts`) picks version 11 as soon as either is there; an empty list is not written.

A drawing stores only **references into the model and what the user chose**: target, sheet (paper, scale, way of dimensioning), views, dimensions with their anchors, notes, title block fields, logo. No line and no number, except what held when it was last accepted: `was`, the value of the dimension, for a chamfer `wasAngle`, and for a diameter `wasHole`, the numbers of its hole text (depth, counterbore or countersink, thread; `hole-numbers.ts`). Compared are always numbers, never texts. Without `wasHole` the hole was never accepted and is not compared. Whether a dimension changed or lost its edge is worked out on display from `was` and the engine's answer (`app/src/drawing/state.ts`; threshold `CHANGED_FROM_MM` = 0.005 mm, exactly the threshold still counts as equal; below it a dimension has changed as soon as its decimals give another number, and the noise of the calculation never counts: `sameNumber` in `tolerance.ts`). So the state is right after undo too. A lost anchor is never replaced by something alike.

The rules are in `app/src/document/drawings.ts` and, the same, in `engine/src/model/drawings.cpp`; the engine checks them and computes nothing from them. A reference inside a drawing (dimension to view, view to neighbour) that does not fit makes the document damaged; a reference into the model may point at nothing. The app leaves `drawings` out of `model.sync`. A logo lies like other pictures of the document under `textures/<checksum>.png|jpg`.

Limits (constants in `protocol/engine-protocol.json`): 100 drawings, 200 sheets per drawing; per sheet 12 views, 1000 dimensions, 4000 references to the model, 500 part numbers, 200 callouts, 20 notes; per drawing 50,000 references and 2000 rows of the parts list; 200 characters per text, logo at most 4 MiB and 4000 pixels per side.

**Sections, details, parts list, several sheets.** Every field for them can be left out, and a drawing without them is stored as it would be without these functions.

| Field | Content |
|---|---|
| `DrawingView.kind` `section` | A section, taken from one of the six straight views (`from`): `cut` is the cutting line of one or more pieces, `letter` its letter |
| `DrawingView.kind` `detail` | A detail of another view: `circle`, a `scale` of its own, `letter` |
| `DrawingView.shorten` | A shortened view: how much stays at each end |
| `hold` at a cutting line and a circle | The point of the model they hang on; the stored place is the last one known |
| `Drawing.whole` | Bodies no section cuts |
| `Drawing.leftOut` | what the parts list leaves out, recorded when it was made; a view that leaves bodies out later takes nothing off the list (`parts.edit` with `off` does that) |
| `Drawing.parts`, `DrawingSheet.balloons`, `.callouts` | Accepted rows of the parts list, part numbers with a line, notes with a line |
| `DrawingSheet.target`, `.list`, `.name` | A target of its own for a sheet, the sheet of the parts list, the name of the tab |
| Dimension kind `angle` with the place `arc` | The angle between two edges or faces, in degrees |

`isPlainView` and `plainSheet` (`document/drawings.ts`) tell the ordinary views from sections and details. A section is taken from one of the six straight views only, a detail never from a detail. The cases the app and the engine have to judge alike are in `tests/fixtures/engine/drawing-cases.json`.

## 68.2 The commands

All changes go through the command registry (`app/src/commands/builtin-drawing*.ts`), each is one undo step (none if nothing changes). They need no open sketch. In the Drawing workspace only these and reading commands are allowed (`screens/main/workspace-lock.ts`).

| Group | Commands (`drawing.…`) |
|---|---|
| Drawing and sheet | `create` (with `parts: true` the whole set for an assembly), `rename`, `delete`, `setWay`, `setPaper`, `setScale`, `setTitle`, `setLogo`, `setProjection`, `setSight`, `setGrain` |
| Views | `view.add`, `view.remove`, `view.move`, `view.set`, `view.section`, `view.editSection`, `view.detail`, `view.editDetail`, `view.shorten`, `whole` (do not cut a body) |
| Dimensions | `dimension.add`, `dimension.angle`, `dimension.thickness`, `dimension.move`, `set`, `delete`, `reattach`, `confirm`, `renew` |
| Sheets and list | `sheet.add`, `sheet.remove`, `sheet.rename`, `sheet.move`, `parts.make`, `parts.accept`, `parts.edit`, `balloon.add`, `balloon.move`, `balloon.delete` |
| Notes with a line | `callout.add`, `callout.edit`, `callout.delete` |

Commands that change a sheet optionally take `sheet`; without it the first sheet is meant. The parts list keeps its rows with their numbers in the document (`Drawing.parts`): a new row gets a number only when it is accepted, and no number the user did not name is moved.

## 68.3 The engine messages

Defined in `protocol/parts/inspect/drawing.json`, code in `engine/src/drawing/`. They all work on the bodies of the last `model.sync`.

| Command | Reply | What it gives |
|---|---|---|
| `drawing.views` | `drawingViewsResult` | The lines of the bodies in parallel projection, each edge cut where another face hides it. Calculated from the exact faces and edges, never from the display mesh. Each view says whether it can be relied on (`trust`) and names the bodies left out (`leftOut`). |
| `drawing.anchors` | `drawingAnchorsResult` | Where the anchors of dimensions lie exactly. Looked up by name only, among parts of the same kind; not found is `lost`, found in pieces is `split`. |
| `drawing.facts` | `drawingFactsResult` | What of **one** body can be measured, read from its faces (so STEP bodies work too): size, flat faces per axis, openings, round holes and pins, rounded corners, unexplained faces. Mesh bodies give `unsuitable_body`. |
| `drawing.section` | `drawingSectionResult` | The lines behind a straight or stepped cut (line class "cut" where it goes through a face, no line where it steps), the curves around each cut face for the hatching (`areas`), and what bodies left whole (`whole`) hide of them (`covers`). A copy is cut (`section_cut.cpp`), on several threads; the body itself stays unchanged. What cannot be cut is left out (`cutFailed`). |
| `drawing.parts` | `drawingPartsResult` | Which bodies are equal and the true size of each, however it lies. `same` is the place of the first equal body **in the request**. Mirrored parts are different ones. `size` is a board (length, width, thickness) or a round part (length, diameter) and is missing for everything else. |
| `drawing.spots` | `drawingSpotsResult` | A place per body where it is seen in the view (`seen` with `u`, `v`), otherwise `hidden` or `notBuilt`. Only what is in `bodies` can hide something. |
| `drawing.thickness` | `drawingThicknessResult` | How thick a body is at one place of a face the view shows flat: name of the opposite face, distance, whether it is flat (`flat`) and parallel (`parallel`), or a reason why there is no sure answer (`unclear`). |

Bounds: at most 8 views per request, 50,000 faces and 100,000 curves per view, 60 s per view (`maxDrawingMs`, looked at between two faces).

For a section the 60 s include the cutting. Where it cuts a freeform body a few hundredths beside its outline, the kernel can take many seconds or be unable to read the body at all (`failed`); exactly through the middle works. `readSection` (`app/src/drawing/curves.ts`) reads the answer of a section. Stored answers for tests: `tests/fixtures/drawing/section-answers.ts`, written again with `record-sections.ts`.

**Equal parts** (`parts_equal.cpp`): numbers such as the volume and the count of faces only sort out. Then one body is laid onto the other and every edge and every face is compared on its own, freeform faces over their whole area (tolerance 0.0001 mm). What cannot be proved counts as different; so two equal forms also stay apart when their faces are divided differently. The app compares the material. Sizes (`parts_size.cpp`): the smallest enclosing size at one of the largest flat sides; angles, trays and bodies of several pieces have none. At most 10,000 bodies.

**Visible places** (`spots.cpp`, `spots_rays.cpp`): evenly spread places on the faces are checked with exact lines of sight, and the one with the most room around it wins. A place that is given is proved, `hidden` is not: very narrow remains can be missed. Large freeform faces are asked piece by piece, otherwise one line takes several milliseconds. At most 500 bodies per request.

**Thickness** (`thickness.cpp`): a straight line goes from the clicked place into the material; the face it leaves the material through is the opposite one. Where an edge or the tip of a cone is nearer than 0.0001 mm to the line, the answer is `border`, never a neighbouring face.

Stored answers of all three for a side table: `tests/fixtures/drawing/side-table.ts`, written again with `record-side-table.ts`.

`app/src/drawing/service.ts` asks for the open drawing and keeps the answers: nothing while the model is not up to date; a rebuild cancels running requests; lines depend on the shown bodies and the direction only (scale, paper and dimensions cause no new calculation); above 100,000 edges views are asked one at a time, else three; lines are kept up to about 200 MiB. Failed requests are not repeated by themselves.

## 68.4 Calculating the sheet

The sheet is a pure function: document and answers give a **scene**, a list of marks (`stroke`, `fill`, `text`, `image`) in mm of paper, x to the right, y down, with exact curves. Screen (`screens/main/drawing/SheetSvg.tsx`) and PDF read the same scene; neither measures, places or words anything itself.

| File (`app/src/drawing/`) | Job |
|---|---|
| `shown.ts` | Which bodies are shown at which places. What was hidden when the drawing was made is in `omitted`; later eye changes do nothing. |
| `requests.ts`, `curves.ts`, `viewspace.ts` | Form requests, read lines, anchors and measurable sizes in the picture of a view. |
| `failed-steps.ts`, `names.ts` | Names of the failed or skipped steps that make, change or end a shown body; names of openings for notes. |
| `features.ts`, `auto.ts` | The automatic dimensions from `drawing.facts`: the whole list first, then each into the first free row, inner before outer. Existing dimensions are never moved. |
| `layout.ts`, `paper.ts` | Places of the views by projection method, paper, scale. |
| `dimension.ts`, `state.ts`, `clear.ts` | Dimension lines, snapping, overlaps, states. |
| `lines.ts`, `centre.ts`, `marks.ts` | Edges, centre lines, visible-edge marks, grain arrow. |
| `title.ts`, `words.ts`, `text.ts` | Title block, table, notes, legend, words in the UI language, numbers. |
| `scene.ts` | Puts it all together and collects the warnings. |
| `section.ts`, `hatch.ts`, `detail.ts`, `shorten.ts`, `clip.ts` | Cutting line and the places it holds on to, hatching, clipping a detail at its circle, shortening with break lines. All in 2D; the model stays whole. |
| `parts.ts`, `cut-list.ts`, `balloons.ts`, `callouts.ts` | Rows of the parts list and their state, pages of the list, numbers at the picture, notes with a line. |
| `angle.ts`, `viewspace.ts` | Angle dimension and its four fields. |
| `frames.ts`, `view-basis.ts`, `needs.ts` | Where each view lies on the paper (also section, detail, shortened), its viewing direction, what a sheet needs from the engine. |

**Openings and depths.** `openingsOf` (`features.ts`) returns each opening exactly once: a through one seen from both sides is one; blind holes from opposite sides stay two. Its view is the one that looks at its face. The depth follows from the floor at the end of the walls (counterbores included, the drill tip not); if it is not clear, it reads "depth open". `depthSuffix` writes it behind the diameter, `auto.ts` only groups equal radii **and** equal depths, `depthMarks` (`scene.ts`) writes it for pockets and slots inside the opening or on a leader, `title.ts` into the Size and Depth columns of the table. If all openings go through, a sentence on the sheet says so instead. What could not be said anywhere becomes a warning. `extraViews` adds to the usual views every one in which alone an opening or a round pin can be seen (`sheetViewKinds`).

**Dimensions on cut lines** (`screens/main/drawing/edit/cut-edges.ts`). A cut line bears the name of the face that was cut, not of an edge. It is offered only where the face is seen exactly there: flat and edge-on, or round as a circle or cut along its axis. A straight cut line measures the distance between the two faces it ends at. The thickness with one click on a face is found by `small/face-pick.ts`.

**Limits of the hatching.** `hatch.ts` limits the lines per face and, through `hatchRoom`, for all views of a sheet together. What stays without hatching is reported by the warning `notHatched`.

**Following and failing.** Title and material are not stored as long as the user writes nothing: `partTexts` (`model/drawing-edit.ts`) delivers them anew on every build. `newTitle` sets date, name, tolerance and logo once when the drawing is made. `settleDrawingPlaces` (`document/drawing-places.ts`) carries the stored paths to occurrences along in the same commit: the same place with another path is followed, a deleted one keeps its references, which are then lost. Pictorial views offer no edges for dimensions; a stored dimension there counts as unknown, not as lost. Each side of a round face is an edge of its own (`screens/main/drawing/edit/sheet-geometry.ts`). `SheetErrorBoundary.tsx` keeps rendering errors inside the workspace (code `HC-DRAWING-INTERNAL`; the log gets only kind and stack, never the message) and tries again when the drawing or scene changes.

## 68.5 The PDF

The writer in `app/src/drawing/pdf/` is our own (font via `fontkit`, packing via `fflate`). `write.ts` writes every page in true size (`ViewerPreferences` with `PrintScaling None`); lines and letters stay vectors, the same input gives the same bytes. The file holds only the sheet, title, name from the title block and program name: no date, no path. `syntax.ts` is the only place where values go into the file. `picture.ts` rebuilds logos so that no photo metadata goes along. `font.ts` embeds only the used letters and also gives the text widths for screen and layout. `signs.ts` draws the diameter and square signs as lines. `job.ts` starts `pdf.worker.ts` and ends it when done or after 120 s. The main process handles the save dialog and writing (`desktop/src/files/pdf-ipc.ts`, `pdf-main.ts`), and the logo of the settings (`drawing-logo.ts`).

**The window and changes to the model.** If the document or the model changes while the PDF window for several sheets is open, `PdfButton.tsx` calculates all sheets again; with a single sheet the window closes. Old pages are therefore never saved.

**Several sheets.** The service calculates only the sheet that is shown. For the PDF of all sheets `service.allSheets` fetches one after the other; the first page goes to the writer as `scene`, the rest as `furtherSheets`. A sheet that cannot be calculated has no pages and is named before saving.

**DXF** (`app/src/drawing/dxf/`): one view at full size as AC1009 (R12), numbers in mm, without frame, dimensions, hatching and centre lines. Layers `VISIBLE`, `TANGENT` and `HIDDEN` (the last two only on request). Lines, circles and arcs stay true, ellipses and splines become polylines deviating by at most 0.01 mm. A shortened view is written whole, a detail is clipped at its circle; no text of the user goes into the file. It is saved the existing way for the format `dxf`.

## 68.6 Test data and tests

`tests/fixtures/drawing/` holds small models (`worktop.json`, `bracket.json`, `small-table.json`, `cabinet-corner.json`, `side-table.json`) with stored engine answers, so sheets can be made and tested without the engine. `drawing-answers.ts` reads them.

**How to write the files again** (needed when the kernel, the naming or the messages change):

1. Send `model.sync` with the file's `document` as revision 1 and the purpose `"commit"`.
2. Send each of the `requests` as it stands.
3. Write the reply without `replyTo` into `answers`, the binary part of the views as base64, every `timeMs` as 1.
4. Look at the differences of the files.

| Place | What is tested there |
|---|---|
| `tests/unit/drawing/` | Calculation, states, projection, holes, openings, PDF, service (with `fake-drawing-engine.ts`) |
| `tests/unit/engine/drawing*.test.ts`, `tests/fixtures/engine/drawing-cases.*` | Messages against the engine, linked parts (`drawing-linked-engine.test.ts`) |
| `engine/tests/unit/drawing/` | Lines, anchors, facts in C++ |
| `tests/unit/document/drawings.test.ts`, `tests/unit/commands/drawing-commands.test.ts` | Rules and commands |
| `tests/e2e/specs/drawing-*.spec.ts` | Workspace, editing, PDF, section, sheets |
| `tests/e2e/specs/manual-screenshots-drawing.spec.ts` | Pictures for the manual (only with `HALFCUBE_MANUAL_SHOTS=1`) |

In this workspace the in-program help opens the manual at the chapter Drawings (`help/help-context.ts`, topic `technicalDrawing` in `help/manual-anchors.ts`).

## 68.7 Sketches on the sheet

`DrawingSheet.sketches` holds sketches of points, lines, circles, arcs, constraints and dimensions, without formulas. `view` puts a sketch on a view (coordinates in mm of the part in that picture); without it they are mm of paper. `refs` are the edges and corners used, with their last place (`was`). App (`document/drawing-sketch.ts`) and engine (`engine/src/model/drawing_sketches.cpp`) check alike; the commands are `drawing.sketch.create`, `edit`, `set`, `delete` (`commands/builtin-drawing-sketch.ts`).

**Helper document** (`model/sheet-sketch.ts`). The open sketch is edited with the ordinary sketch editor. It gets a document that lives in memory only and holds nothing but this sketch on the plane xy. Every finished change is written into the drawing at once, all of them in **one** undo group (`DocumentStore.beginGroup`). Undo inside the sketch acts on the helper document and reaches back to its opening at most. When everything is as it was at opening, the group is dropped. An undo or a load of the main document from outside ends the group; the sketch is then `lost` and writes nothing any more. While it is open, `besideSheetSketch` (`screens/main/workspace-lock.ts`) rules which commands work. It is drawn as SVG over the sheet (`viewport/sketch/svg-sketch-layer.ts`); picking, anchors and dimension figures are those of 3D.

**Solving on a view.** `canCarrySketch` (`drawing/by-hand/sheet-sketch.ts`) refuses pictorial and exploded views, shortened views and sections with a bend. The service (`drawing/service.ts`, `by-hand/sketch-refs.ts`) measures the anchors of the `refs` together with those of the dimensions and solves every sketch on a view of the shown or written sheet before it counts as `ok`: once per session, and again when the sketch changed or a place differs from the last one by more than `CHANGED_FROM_MM` (0.005 mm; key `solveKey`). Unchanged edges alone do not prove that a sketch holds, as it may have been edited while one was gone. When solving moves nothing by more than that, the stored sketch is shown. The answer is in `SheetAnswers.sketches`; the document changes only with the next edit. A sketch that was opened without holding keeps its old `was` until an edit was solved. When a reference is lost, split or of another form, the body is not built or solving fails, there is a warning (`sketchLost`, `sketchUnknown`, `sketchUnsolved`) and the marks are `screenOnly`. When the view can no longer carry the sketch, `sketchNoView` says so.

**Output.** `sheetSketchMarks` gives marks owned by `sheetSketch`; screen, PDF, SVG, PNG and print need nothing of their own. In the DXF of the whole sheet wide lines go to `VISIBLE`, thin ones to `NARROW`, dimensions to `DIMENSIONS`; the outline DXF has no sketches. Construction lines, single points and symbols are never written, dimensions only with `showDimensions`.

**Limits** (`protocol/engine-protocol.json`): `maxDrawingSketches` 20 per sheet, `maxDrawingSketchGeometry` 400, `maxDrawingSketchConstraints` 1000, `maxDrawingSketchRefs` 200. Opening offers at most `MOST_OFFERED_REFS` (2000) edges and corners; above that only those used already.
