"use strict";
// Entry point of the installed (Velopack) HalfCube. scripts/build-installer.ps1 puts it next to the built main process
// (_build/desktop/main.cjs) and makes it the "main" of the packaged app; the program's own sources stay untouched.
//
// Velopack has to be the first thing that runs: during install, update and uninstall it starts this executable with a
// hook argument (--veloapp-*) and expects it to exit quickly without opening a window. run() handles those arguments
// and ends the process; for a normal start it returns and the program loads.
const { VelopackApp } = require("velopack");
const { removeSavedSteps, removeLinkedFiles } = require("./remove-saved-steps.cjs");

// A downloaded update must stay "ready" until the user restarts through the update window or schedules it for exit, and the
// schedule must be cancellable. Velopack's default would apply a downloaded package at the next start by itself
// (setAutoApplyOnStartup is ON by default; app.rs applies the newest local package when the program was not just restarted by it).
//
// Before uninstalling, the engine's sandbox profile is removed: the sandbox launcher creates a Windows AppContainer profile
// ("HalfCube.Engine": a registry entry and a folder under %LOCALAPPDATA%\Packages) the first time it starts the engine, and
// Windows keeps it until it is deleted (DeleteAppContainerProfile). --installed names the installed program's profile only;
// development and test runs use their own ("HalfCube.Engine.Dev", desktop/src/engine-path.ts), which stays. Velopack ends
// the uninstall hook after 60 seconds; the launcher needs well under one. A failure must not block the uninstall, so it is ignored.
function deleteEngineSandboxProfile() {
  const { spawnSync } = require("node:child_process");
  const path = require("node:path");
  const launcher = path.join(process.resourcesPath, "engine", "halfcube-engine-sandbox.exe");
  spawnSync(launcher, ["--delete-profile", "--installed"], { stdio: "ignore", windowsHide: true, timeout: 20_000 });
}

function beforeUninstall() {
  // First the quick ones, so they are done even if the launcher below takes long
  const data = { env: process.env, productName: require("./package.json").productName };
  removeSavedSteps(data);
  removeLinkedFiles(data);
  deleteEngineSandboxProfile();
}

VelopackApp.build().setAutoApplyOnStartup(false).onBeforeUninstallFastCallback(beforeUninstall).run();

require("./_build/desktop/main.cjs");
