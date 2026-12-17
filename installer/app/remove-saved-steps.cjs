"use strict";
// Removes the saved steps of documents (desktop/src/steps/steps-store.ts) when the program is uninstalled. They are only results that can be
// computed again, so no uninstall keeps them. Velopack deletes its own program folder; with another install folder the local data folder
// %LOCALAPPDATA%\<product> would stay. Velopack's uninstall hook runs for both ways to uninstall (the setup window and Windows' "Apps" page).
//
// Only files the program writes there are deleted (all named from a digest), never a folder tree and nothing through a link. Never throws.
const fs = require("node:fs");
const path = require("node:path");

const STEPS_FILE = /^(?:key|[0-9a-f]{40}\.steps(?:\.[0-9a-f]{12}\.(?:tmp|open))?)$/i;

/** @param {{ env: Record<string, string | undefined>, productName: string }} input @returns {number} how many files went */
function removeSavedSteps({ env, productName }) {
  let removed = 0;
  try {
    if (!env.LOCALAPPDATA || !productName) return 0;
    const folder = path.join(env.LOCALAPPDATA, productName, "session", "saved-steps");
    // lstat does not follow: a link or junction in place of the folder is not the program's
    if (!fs.lstatSync(folder).isDirectory()) return 0;
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isFile() || !STEPS_FILE.test(entry.name)) continue;
      try {
        fs.unlinkSync(path.join(folder, entry.name));
        removed++;
      } catch {
        // A file in use stays; the uninstall goes on
      }
    }
    // Fails while something else is in the folder, which then stays
    fs.rmdirSync(folder);
  } catch {
    // No such folder, or it could not be read or removed: the uninstall goes on
  }
  return removed;
}

module.exports = { removeSavedSteps };
