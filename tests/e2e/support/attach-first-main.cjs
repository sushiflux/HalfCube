// Holds Electron's "ready" until Playwright is attached, so that no window exists while it attaches. Loaded into the main process before the
// program itself (electron -r, tests/e2e/support/electron-app.ts); the program has no part in it.
//
// Why: a window that does its first navigation while Playwright attaches to it can lose the one event Playwright then waits for
// (Page.frameNavigated): Playwright still finds the empty first document, the navigation commits, no event follows, and _electron.launch hangs
// until its time limit although the program is completely up (Playwright 1.65.1, server/chromium/crPage.ts).
//
// Playwright has a loader of its own for this, which calls __playwright_run() once it is attached, but it loads it only when it picks the
// Electron program itself, not with `executablePath`, and it also appends switches that change what the program under test draws. This is the
// holding part of that loader without the switches. If Playwright ever stops calling __playwright_run(), no program gets ready and every test
// fails at its first window.
"use strict";

const { app } = require("electron");

// Playwright's own loader is already there (a launch without `executablePath`): it holds "ready" itself.
if (globalThis.__playwright_run === undefined) {
  const originalWhenReady = app.whenReady();
  const originalEmit = app.emit.bind(app);
  let readyEventArgs = [];
  app.emit = (event, ...args) => {
    if (event !== "ready") return originalEmit(event, ...args);
    readyEventArgs = args;
    return app.listenerCount("ready") > 0;
  };
  let isReady = false;
  let release;
  const held = new Promise((resolve) => (release = resolve));
  app.isReady = () => isReady;
  app.whenReady = () => held;
  globalThis.__playwright_run = async () => {
    const launchInfo = await originalWhenReady;
    // For the test of this file (electron-launch.spec.ts): a window that existed here was there while Playwright attached.
    globalThis.__halfcubeAttachedFirst = { windows: require("electron").BrowserWindow.getAllWindows().length };
    isReady = true;
    release(launchInfo);
    originalEmit("ready", ...readyEventArgs);
  };
}
