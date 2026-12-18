// The tools that have a help card: words in both languages, the clip file names, nothing for tools that do not exist.
import { describe, expect, it } from "vitest";
import { clipAddress, manualFrameAddress } from "../../../app/src/help/manual-address.ts";
import { clipFileOf, hasToolHelp, TOOL_HELP_IDS, toolHelpKey } from "../../../app/src/help/tool-help.ts";
import { catalogues, lookup } from "../../../app/src/i18n/core.ts";
import type { ContentLanguage as Language } from "../../../app/src/i18n/registry.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";

const translator = (language: Language) => (key: MessageKey) => lookup(catalogues[language], key);

describe("every tool with a card has a short text in both languages", () => {
  for (const language of ["de", "en"] as const) {
    it(`in ${language}`, () => {
      const t = translator(language);
      for (const tab of ["body", "sketch"] as const) {
        for (const id of TOOL_HELP_IDS[tab]) {
          const text = t(toolHelpKey(tab, id));
          expect({ tab, id, ok: text.length >= 20 && text.length <= 220 }).toEqual({ tab, id, ok: true });
        }
      }
    });
  }
});

describe("the clip files", () => {
  it("are named by the tool; the fillet of the sketch tab is its own file", () => {
    expect(clipFileOf("sketch", "line")).toBe("line");
    expect(clipFileOf("body", "fillet")).toBe("fillet");
    expect(clipFileOf("sketch", "fillet")).toBe("sketch-fillet");
    for (const tab of ["body", "sketch"] as const) for (const id of TOOL_HELP_IDS[tab]) expect(clipFileOf(tab, id)).toMatch(/^[a-z0-9][a-zA-Z0-9-]*$/);
  });

  it("are asked for inside the manual of the language", () => {
    expect(clipAddress("de", "line")).toBe("/handbuch/de/clips/line.webm");
    expect(clipAddress("en", "sketch-fillet")).toBe("/handbuch/en/clips/sketch-fillet.webm");
  });

  it("a tool that is not in the list has no card", () => {
    expect(hasToolHelp("body", "extrude")).toBe(true);
    expect(hasToolHelp("sketch", "extrude")).toBe(false);
    expect(hasToolHelp("body", "constructor")).toBe(false);
  });
});

describe("the address of the manual page", () => {
  it("has the embedded look, the colour mode and the section", () => {
    expect(manualFrameAddress({ language: "en", anchor: "s-4-6", theme: "dark" })).toBe("/handbuch/en/index.html?embed=1&theme=dark#s-4-6");
  });

  it("leaves out anything that is not a section id", () => {
    for (const bad of ["../x", "s-4-6\"><script>", "javascript:alert(1)", ""]) expect(manualFrameAddress({ language: "de", anchor: bad, theme: "light" })).toBe("/handbuch/de/index.html?embed=1&theme=light");
  });
});
