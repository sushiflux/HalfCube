// The two presets of the key map (Konzept E141): fixed tables from our own command ids to a chord. A preset is never worked out from the menus or from
// rules (a fixed rule of the key map, Konzept E141); a new key in a preset is one line here.
//
// "standard" holds exactly the keys the program had before the key map existed, so nothing changes for anyone who never opens the page.
//
// "fusion" ("Fusion-ähnlich") adds single keys for commands that Autodesk Fusion users know by these letters, only for commands the program really has,
// under our own command names. Which keys Fusion uses by default is NOT verified from a source: the list follows the roadmap item (E, H, Q, F, M,
// L, R, C, T, O, D, I) and must be confirmed by the owner through normal use of Fusion, never by copying Autodesk's help pages or tables
// (E141). The settings page shows the trademark notice under the choice.
import type { KeyPresetId } from "./keymap-schema.ts";

export type KeyPreset = Readonly<Record<string, string>>;

const STANDARD: KeyPreset = {
  "body:extrude": "E",
  "search:open": "S",
  "sketch:line": "L",
  "sketch:rectangle": "R",
  "sketch:circle": "C",
  "sketch:dimension": "D",
  "select:nextTool": "W",
  "select:filters": "Shift+F",
  "select:through": "Shift+X",
  "select:brushSmaller": "[",
  "select:brushBigger": "]",
};

const FUSION: KeyPreset = {
  ...STANDARD,
  // Not verified from a source (see the top of this file): to be confirmed by the owner through normal use of Fusion.
  "body:hole": "H",
  "body:pressPull": "Q",
  "body:fillet": "F",
  "body:move": "M",
  "body:measure": "I",
  "sketch:trim": "T",
  "sketch:offset": "O",
};

export const PRESETS: Readonly<Record<KeyPresetId, KeyPreset>> = { standard: STANDARD, fusion: FUSION };
