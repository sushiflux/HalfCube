// What the settings page "Tastatur" lists (screens/main/keys-settings-model.ts): search by word start and by key, the filters, the groups and the
// fixed keys; and the key handler of the body tools (screens/main/body-tool-keys.ts) that starts a tool given a key on that page.
import { describe, expect, it } from "vitest";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import { FIXED_KEYS, keyCommands } from "../../../app/src/keys/key-commands.ts";
import { setKey, type KeymapState } from "../../../app/src/keys/keymap.ts";
import { resolverOf } from "../../../app/src/keys/keymap-runtime.ts";
import { bodyToolOfKey, bodyToolOutcome, type BodyToolKeyEvent } from "../../../app/src/screens/main/body-tool-keys.ts";
import { fixedKeyText, groupLabel, matchesQuery, visibleFixed, visibleGroups } from "../../../app/src/screens/main/keys-settings-model.ts";

const tOf = (lang: "de" | "en"): Translate => (key: MessageKey, params?: Record<string, string | number>) => formatMessage(lookup(catalogues[lang], key), params);
const t = tOf("de");
const commands = keyCommands();
const standard: KeymapState = { preset: "standard", overrides: {} };
const ids = (groups: ReturnType<typeof visibleGroups>) => groups.flatMap((g) => g.commands.map((c) => c.id));

describe("the search of the keyboard page", () => {
  it("finds a name by the start of any of its words", () => {
    expect(matchesQuery("ver", "Verschieben/Kopieren", "")).toBe(true);
    expect(matchesQuery("kop", "Verschieben/Kopieren", "")).toBe(true);
    expect(matchesQuery("schieben", "Verschieben/Kopieren", "")).toBe(false);
    expect(matchesQuery("durch aus", "„Durch auswählen“ umschalten", "")).toBe(true);
  });

  it("finds a key by its name or a part of it", () => {
    expect(matchesQuery("e", "Extrudieren", "E")).toBe(true);
    expect(matchesQuery("strg", "Speichern", "Strg+S")).toBe(true);
    expect(matchesQuery("umschalt+f", "Auswahlfilter öffnen", "Umschalt+F")).toBe(true);
    expect(matchesQuery("q", "Bohrung", "")).toBe(false);
  });

  it("lists the commands in groups, the empty search all of them", () => {
    const groups = visibleGroups(commands, standard, t, "de", "", "all");
    expect(ids(groups).length).toBe(commands.length);
    expect(groups[0]!.label).toBe("Körper · Erstellen");
    expect(groupLabel(tOf("en"), "sketchCreate")).toBe("Sketch · Create");
    expect(ids(visibleGroups(commands, standard, t, "de", "Extrud", "all"))).toEqual(["body:extrude"]);
    // The key S finds the search by its key.
    expect(ids(visibleGroups(commands, standard, t, "de", "s", "all"))).toContain("search:open");
  });

  it("the filters show the changed rows and the rows without a key", () => {
    const own = setKey(setKey(standard, "body:hole", "H"), "sketch:line", "");
    expect(ids(visibleGroups(commands, own, t, "de", "", "changed"))).toEqual(["body:hole", "sketch:line"]);
    const none = ids(visibleGroups(commands, own, t, "de", "", "none"));
    expect(none).toContain("sketch:line");
    expect(none).not.toContain("body:hole");
    expect(none).not.toContain("body:extrude");
  });

  it("lists the fixed keys with the filter Alle only, found by name and by key", () => {
    expect(visibleFixed(t, "de", "", "all").length).toBe(FIXED_KEYS.length);
    expect(visibleFixed(t, "de", "", "changed")).toEqual([]);
    expect(visibleFixed(t, "de", "leertaste", "all").map((f) => f.id)).toEqual(["repeat"]);
    expect(visibleFixed(t, "en", "ctrl+z", "all").map((f) => f.id)).toEqual(["undo"]);
    expect(fixedKeyText(t, "de", FIXED_KEYS.find((f) => f.id === "redo")!)).toBe("Strg+Y, Strg+Umschalt+Z");
  });

  it("every fixed key and every command has a name in both languages", () => {
    for (const lang of ["de", "en"] as const) {
      for (const fixed of FIXED_KEYS) expect([fixed.id, lookup(catalogues[lang], fixed.label).length > 1]).toEqual([fixed.id, true]);
      for (const command of commands) expect([command.id, command.label(tOf(lang)).length > 1]).toEqual([command.id, true]);
    }
  });
});

describe("the keys of the body tools", () => {
  const press = (key: string, code: string, over: Partial<BodyToolKeyEvent> = {}): BodyToolKeyEvent => ({ key, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false, defaultPrevented: false, ...over });
  const free = { inSketch: false, keysBelongToTarget: false, inert: false, menuOpen: false };
  const fusion = resolverOf(() => ({ preset: "fusion", overrides: {} }));

  it("a key the key map gives a body tool starts that tool in the 3D view", () => {
    expect(bodyToolOfKey(press("h", "KeyH"), free, fusion)).toBe("hole");
    expect(bodyToolOfKey(press("q", "KeyQ"), free, fusion)).toBe("pressPull");
    // The standard preset gives H nothing.
    expect(bodyToolOfKey(press("h", "KeyH"), free, resolverOf(() => standard))).toBeNull();
  });

  it("leaves Extrude to its own handler and every key alone in a sketch, a field, a dialog or a menu", () => {
    expect(bodyToolOfKey(press("e", "KeyE"), free, fusion)).toBeNull();
    for (const facts of [{ inSketch: true }, { keysBelongToTarget: true }, { inert: true }, { menuOpen: true }]) expect(bodyToolOfKey(press("h", "KeyH"), { ...free, ...facts }, fusion)).toBeNull();
    expect(bodyToolOfKey(press("h", "KeyH", { repeat: true }), free, fusion)).toBeNull();
    expect(bodyToolOfKey(press("h", "KeyH", { shiftKey: true }), free, fusion)).toBeNull();
  });

  it("runs a usable tool and says why another cannot be used", () => {
    expect(bodyToolOutcome({ state: { run: () => undefined } }, "noch nicht")).toEqual({ kind: "run" });
    expect(bodyToolOutcome({ state: { unavailable: "Erst einen Körper wählen" } }, "noch nicht")).toEqual({ kind: "refused", reason: "Erst einen Körper wählen" });
    expect(bodyToolOutcome({ state: {} }, "noch nicht")).toEqual({ kind: "refused", reason: "noch nicht" });
    expect(bodyToolOutcome(undefined, "noch nicht")).toEqual({ kind: "none" });
  });
});
