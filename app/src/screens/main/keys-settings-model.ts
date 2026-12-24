// What the settings page "Tastatur" shows: the commands in their groups after the search and the filter, the group
// names, and the fixed keys. Pure functions over the key map (keys/), tested in Node; KeysSettings.tsx draws and acts.
import type { Translate } from "../../i18n/core.ts";
import type { Language, MessageKey } from "../../i18n/types.ts";
import { chordLabel, chordParts } from "../../keys/chord-label.ts";
import { FIXED_KEYS, KEY_GROUPS, type FixedKey, type KeyCommand, type KeyGroupId } from "../../keys/key-commands.ts";
import { isChanged, keyOf, type KeymapState, type KeyScope } from "../../keys/keymap.ts";
import { TAB_GROUPS, type ToolbarGroupId } from "./toolbar-types.ts";

export type KeyFilter = "all" | "changed" | "none";
export const KEY_FILTERS: readonly KeyFilter[] = ["all", "changed", "none"];

/** The test id of a command's row and of a fixed key's row. */
export const keyRowTestId = (id: string): string => `keys-row-${id.replace(":", "-")}`;
export const fixedRowTestId = (id: string): string => `keys-fixed-${id}`;

const BODY_GROUP_OF: Partial<Record<KeyGroupId, ToolbarGroupId>> = { bodyCreate: "create", bodyModify: "modify", bodyConstruct: "construct", bodyInspect: "inspect", bodyInsert: "insert" };
const SKETCH_GROUP_OF: Partial<Record<KeyGroupId, ToolbarGroupId>> = { sketchCreate: "create", sketchModify: "modify", sketchDimension: "dimension", sketchConstraints: "constraints" };

/** The name of a group: the tab and the toolbar group for the tools ("Körper · Erstellen"), its own name for the others. */
export function groupLabel(t: Translate, group: KeyGroupId): string {
  const body = BODY_GROUP_OF[group];
  if (body) return `${t("main.toolbar.tabBody")} · ${t(TAB_GROUPS.body.find((g) => g.id === body)!.labelKey)}`;
  const sketch = SKETCH_GROUP_OF[group];
  if (sketch) return `${t("main.toolbar.tabSketch")} · ${t(TAB_GROUPS.sketch.find((g) => g.id === sketch)!.labelKey)}`;
  if (group === "animation") return t("main.workspace.keyGroup");
  return t(group === "select" ? "main.keys.groupSelect" : "main.keys.groupSearch");
}

export const SCOPE_LABEL: Readonly<Record<KeyScope, MessageKey>> = { body: "main.keys.scopeBody", sketch: "main.keys.scopeSketch", animation: "main.workspace.keyScope", global: "main.keys.scopeGlobal" };
export const SCOPE_TIP: Readonly<Record<KeyScope, MessageKey>> = { body: "main.keys.scopeBodyTip", sketch: "main.keys.scopeSketchTip", animation: "main.workspace.keyScopeTip", global: "main.keys.scopeGlobalTip" };

/** The words of a text, lower case: split at everything that is no letter or digit. */
const words = (text: string): string[] => text.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w !== "");

/**
 * Whether a query finds a name or a key: a word of the name starts with it ("ver" finds "Verschieben/Kopieren"), or the key is it or one of the key's
 * parts starts with it ("Strg" finds every Ctrl chord in German, "E" finds the key E, "Strg+Umschalt" finds those chords).
 */
export function matchesQuery(query: string, name: string, keyText: string): boolean {
  const q = query.trim().toLocaleLowerCase();
  if (q === "") return true;
  if (words(name).some((w) => w.startsWith(q))) return true;
  // The whole query as words of the name, in order ("durch aus" finds "Durch auswählen").
  const qWords = words(q);
  if (qWords.length > 1) {
    const nameWords = words(name);
    for (let i = 0; i + qWords.length <= nameWords.length; i++) {
      if (qWords.every((w, j) => (j === qWords.length - 1 ? nameWords[i + j]!.startsWith(w) : nameWords[i + j] === w))) return true;
    }
  }
  const key = keyText.toLocaleLowerCase();
  if (key === "") return false;
  if (key === q || key.startsWith(q)) return true;
  return key.split("+").some((part) => part !== "" && part.startsWith(q));
}

export interface KeyGroupView {
  id: KeyGroupId;
  label: string;
  commands: readonly KeyCommand[];
}

/** The groups of the list with the commands the search and the filter let through, in list order; a group without one is left out. */
export function visibleGroups(commands: readonly KeyCommand[], state: KeymapState, t: Translate, language: Language, query: string, filter: KeyFilter): KeyGroupView[] {
  const out: KeyGroupView[] = [];
  for (const group of KEY_GROUPS) {
    const shown = commands.filter((c) => {
      if (c.group !== group) return false;
      const chord = keyOf(state, commands, c.id);
      if (filter === "changed" && !isChanged(state, c.id)) return false;
      if (filter === "none" && chord !== "") return false;
      return matchesQuery(query, c.label(t), chordLabel(chord, language));
    });
    if (shown.length > 0) out.push({ id: group, label: groupLabel(t, group), commands: shown });
  }
  return out;
}

/** The text of a fixed key's keys as shown and searched: its chords joined with ", ", or its own text ("0–9"). */
export function fixedKeyText(t: Translate, language: Language, fixed: FixedKey): string {
  return fixed.keysText ? t(fixed.keysText) : (fixed.chords ?? []).map((c) => chordLabel(c, language)).join(", ");
}

/** The key caps of a fixed key: one group of parts per chord, or the one text. */
export function fixedKeyCaps(t: Translate, language: Language, fixed: FixedKey): string[][] {
  return fixed.keysText ? [[t(fixed.keysText)]] : (fixed.chords ?? []).map((c) => chordParts(c, language));
}

/** The fixed keys the search lets through; none with the filters "Geändert" and "Ohne Taste" (a fixed key is never changed and always has a key). */
export function visibleFixed(t: Translate, language: Language, query: string, filter: KeyFilter): FixedKey[] {
  if (filter !== "all") return [];
  return FIXED_KEYS.filter((fixed) => matchesQuery(query, t(fixed.label), fixedKeyText(t, language, fixed)));
}
