# HalfCube installer

The Windows installer of HalfCube: one file, `HalfCube-Setup-<version>-<channel>.exe`.

- `setup/` is the designed setup window (.NET 11 WinForms, owner-drawn, light and dark, in every language the program offers). It carries
  Velopack's own `Setup.exe` (the output of `vpk pack`) as an appended ZIP and runs it silently underneath, per user and
  without administrator rights. Progress is measured as the fill level of the target folder against the known installed size.
  On finish it writes `%APPDATA%\HalfCube\setup-choices.json` (`{ "version": 1, "language", "colorMode" }`) for the program's
  first start. The same file is the uninstaller (`--uninstall`, offered on the first page when HalfCube is already
  installed); it runs Velopack's `Update.exe --uninstall --silent`. That removes `%LOCALAPPDATA%\HalfCube` with the
  program and Chromium's caches under `%LOCALAPPDATA%\HalfCube\session`. What stays is the data folder
  `%APPDATA%\HalfCube`: the program's settings (`settings.sqlite`), the autosave folder `recovery` and the setup's
  `setup-choices.json`, so a new installation finds the settings again. The uninstall page has a box "Also remove
  settings" (unticked by default). Ticked, and only after Velopack's removal succeeded, `setup/SettingsCleanup.cs` deletes
  the known settings files there (`settings.sqlite` with `-wal`/`-shm`, `settings.damaged-*`, `setup-choices.json`,
  `print-slicer.json`) and the plain files of the print cache folder `print-cache` (then the folder when it is empty), and
  nothing else: no folder tree, no link is followed, and `recovery` stays while it holds an autosave entry (unsaved
  work). A file that cannot be deleted is named on the done page; the uninstall still counts as done. Uninstalling from
  Windows' "Apps" list runs Velopack's `Update.exe --uninstall` directly (registry `UninstallString`), not this window,
  so the settings always stay there.
- Calculated films are user data and lie beside the program folder, in `%LOCALAPPDATA%\HalfCube Data\films`: Velopack
  replaces `%LOCALAPPDATA%\HalfCube` as a whole when it installs over an installation and empties it on uninstall, so no
  install, update or repair touches the films, and no program folder may be chosen in the data folder. Only the setup's
  uninstall page removes them, after naming their number and size (`setup/FilmCleanup.cs`: only the files the program
  writes there, through no link, not a film a running program has), and only for the product's own app id, so a test
  installation never touches them. An uninstall without that page (Windows' "Apps" list, `--headless`) leaves them.
- `app/` holds `entry.cjs`, the entry point of the packaged program: Velopack's hooks first, then the built main process. `remove-saved-steps.cjs` is the part of the uninstall hook that removes the saved steps and the memory of where linked files are (`linked-files.json`).
  `package.json` and the lock file pin the `velopack` npm package to the version of `vpk` (1.2.161).
- Fonts: Geist and Geist Mono (SIL Open Font License 1.1, `setup/Resources/fonts/OFL.txt`), registered for the setup's
  own process only.

Build it with `scripts/build-installer.ps1` (local build into `_build/installer/`). `vpk` is a local .NET tool from
`.config/dotnet-tools.json`: run `dotnet tool restore` once, nothing is installed globally.

The texts of the setup are data files: `setup/Localization/de.json` (the source) and `en.json`, every other language in
`translations/<id>/setup.json`. All are embedded at build time; a missing text is English. `translations/offered.generated.json` says which
languages can be chosen. `npm run check:setup-layout` builds the setup and checks every page in every language that has texts, without a window.

Setup options for tests: `--headless` (no window), `--install-dir`, `--appdata`, `--localappdata` (where the session folder and the data folder with the films are looked for), `--lang <id>`, `--light`/`--dark`,
`--uninstall` (with `--headless` or `--selftest-gui`: `--remove-settings` ticks the box), `--test-layout <folder>` (renders every page offscreen to PNG, checks the layout and tests the settings removal and the film removal on real temp files) and
`--selftest-gui <folder>` (drives the real window code through a real install or removal without showing a window).
