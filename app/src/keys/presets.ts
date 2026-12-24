// The two presets of the key map: fixed tables from our own command ids to a chord. A preset is never worked out from the menus or from
// rules (a fixed rule of the key map); a new key in a preset is one line here.
//
// "standard" holds the keys the program had before the key map existed (E, S, L, R, C, D and the selection keys) and the sketch-tool letters
// (A, P, B, T, O, M, F, J, only in an open sketch).
//
// "fusion" ("Fusion-ähnlich") adds single keys for commands that Autodesk Fusion users know by these letters, only for commands the program really has,
// under our own command names. Which keys Fusion uses by default is NOT verified from a source: the list (E, H, Q, F, M,
// L, R, C, T, O, D, I) and must be confirmed by the owner through normal use of Fusion, never by copying Autodesk's help pages or tables.
// The settings page shows the trademark notice under the choice.
import type { KeyPresetId } from "./keymap-schema.ts";

export type KeyPreset = Readonly<Record<string, string>>;

const STANDARD: KeyPreset = {
  "body:extrude": "E",
  "search:open": "S",
  "sketch:line": "L",
  "sketch:rectangle": "R",
  "sketch:circle": "C",
  "sketch:dimension": "D",
  // Sketch tools: one plain letter each, only while a sketch is open (scope "sketch", so they never meet a 3D key).
  "sketch:arc3p": "A",
  "sketch:polygonInner": "P",
  "sketch:splineFit": "B",
  "sketch:trim": "T",
  "sketch:offset": "O",
  "sketch:mirror": "M",
  "sketch:fillet": "F",
  "sketch:project": "J",
  "select:nextTool": "W",
  "select:filters": "Shift+F",
  "select:through": "Shift+X",
  "select:brushSmaller": "[",
  "select:brushBigger": "]",
  // The animation workspace (scope "animation"): Space stays the repeat key of the design workspace, so playing has a letter of its own.
  "animation:play": "P",
};

const FUSION: KeyPreset = {
  ...STANDARD,
  // Not verified from a source (see the top of this file): to be confirmed by the owner through normal use of Fusion.
  "body:hole": "H",
  "body:pressPull": "Q",
  "body:fillet": "F",
  "body:move": "M",
  "body:measure": "I",
};

export const PRESETS: Readonly<Record<KeyPresetId, KeyPreset>> = { standard: STANDARD, fusion: FUSION };
