// Every command has a title in German and in English: the title of a definition is the text key "commands.<id>", and both catalogues hold
// a text there (the S-key search and the menus show it). A text with no command behind it is a left-over and fails too.
import { describe, expect, it } from "vitest";
import { catalogues, lookup } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import { setup } from "./helpers.ts";

/** All dotted keys of a catalogue tree, below a prefix. */
function keysBelow(node: unknown, prefix: string): string[] {
  if (typeof node === "string") return [prefix];
  if (typeof node !== "object" || node === null) return [];
  return Object.entries(node).flatMap(([k, v]) => keysBelow(v, `${prefix}.${k}`));
}

describe("the titles of the commands", () => {
  const { commands } = setup();
  const infos = commands.list();

  it("are the text key commands.<id>, and both catalogues have a text for every command", () => {
    expect(infos.length).toBeGreaterThan(50);
    const missing: string[] = [];
    for (const info of infos) {
      if (info.title !== `commands.${info.id}`) missing.push(`${info.id}: title ${info.title}`);
      for (const language of ["de", "en"] as const) {
        try {
          if (lookup(catalogues[language], info.title as MessageKey).trim() === "") missing.push(`${language} ${info.title}: empty`);
        } catch {
          missing.push(`${language} ${info.title}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("leave no text without a command", () => {
    const ids = new Set(infos.map((c) => `commands.${c.id}`));
    for (const language of ["de", "en"] as const) {
      const unused = keysBelow((catalogues[language] as unknown as { commands: unknown }).commands, "commands").filter((key) => !ids.has(key));
      expect({ language, unused }).toEqual({ language, unused: [] });
    }
  });
});
