// The toolbar catalogue and the help cards: every tool the toolbar can show (the buttons and the entries of the group menus, in both tabs) and the button "3D drucken" has a card text
// in German and English and a section of the manual that exists in both manuals, so a new tool cannot be forgotten.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { manualAnchor } from "../../../app/src/help/manual-anchors.ts";
import { clipFileOf, hasToolHelp, TOOL_HELP_IDS, toolHelpKey, toolHelpTopic, type HelpTab } from "../../../app/src/help/tool-help.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { layoutGroups, toolViews } from "../../../app/src/screens/main/toolbar-registry.ts";
import type { ToolbarContext, ToolView } from "../../../app/src/screens/main/toolbar-types.ts";
import { drawTools } from "../../../app/src/screens/sketch/draw-registry.ts";
import { allSteps } from "../../../app/src/steps/registry.ts";
import type { StepCommandUi } from "../../../app/src/steps/ui-types.ts";
// @ts-expect-error plain ESM script without type declarations
import * as anchorModule from "../../../scripts/docs-html/anchors.mjs";

const anchors = anchorModule as unknown as { collectAnchors: (markdown: string) => { id: string }[] };
const translate = (lang: "de" | "en"): Translate => (key, params) => formatMessage(lookup(catalogues[lang], key), params);
const command = (type: string): StepCommandUi => ({
  type,
  active: false,
  isActive: () => false,
  unavailable: null,
  creating: false,
  start: vi.fn<() => void>(),
  edit: vi.fn<(featureId: string) => void>(),
  cancel: vi.fn<() => void>(),
  draft: null,
  editingId: null,
  editingName: null,
  overlay: null,
});
const context: ToolbarContext = {
  t: translate("en"),
  engineReady: true,
  commands: { list: allSteps().filter((s) => s.toolbar).map((s) => command(s.type)), active: null },
  pickingPlane: false,
  onNewSketch: vi.fn<() => void>(),
  analysisMenuOpen: false,
  onAnalysisMenu: vi.fn<(anchor: DOMRect) => void>(),
};

/** Every tool of the toolbar by tab, as the groups lay them out: the buttons and the entries of the group menus. */
function catalogue(): Record<HelpTab, string[]> {
  const sketchViews = [
    ...drawTools.map(
      (module): ToolView => ({
        id: module.id,
        testId: `tool-${module.id}`,
        glyph: module.glyph,
        label: module.id,
        variant: "tool",
        compact: module.toolbar.group === "constraints",
        group: module.toolbar.group,
        rank: module.order,
        button: module.toolbar.button === true,
        repeatable: module.repeatable,
        state: {},
      }),
    ),
    ...toolViews("sketch", context),
  ];
  const ids = (groups: ReturnType<typeof layoutGroups>) => groups.flatMap((g) => [...g.buttons, ...g.menu].map((v) => v.id));
  return { body: [...ids(layoutGroups("body", toolViews("body", context))), ...ids(layoutGroups("animation", toolViews("animation", context))), ...ids(layoutGroups("render", toolViews("render", context)))], sketch: ids(layoutGroups("sketch", sketchViews)) };
}

const manuals = {
  de: anchors.collectAnchors(readFileSync(join(__dirname, "..", "..", "..", "docs", "handbuch", "de", "HANDBUCH.md"), "utf8")).map((a) => a.id),
  en: anchors.collectAnchors(readFileSync(join(__dirname, "..", "..", "..", "docs", "handbuch", "en", "HANDBOOK.md"), "utf8")).map((a) => a.id),
};

/** The cards that belong to no tool of the toolbar catalogue: the button next to the tabs the workspace button and the video button. */
const OUTSIDE_THE_CATALOGUE: Record<HelpTab, string[]> = { body: ["print", "workspace", "video"], sketch: [] };

describe("every tool of the toolbar has a card", () => {
  const tools = catalogue();

  it("the catalogue is not empty (the test would pass for nothing otherwise)", () => {
    expect(tools.body.length).toBeGreaterThan(60);
    expect(tools.sketch.length).toBeGreaterThan(55);
  });

  for (const tab of ["body", "sketch"] as const) {
    it(`${tab}: every tool is in the list of cards, and the list holds nothing else`, () => {
      expect(tools[tab].filter((id) => !hasToolHelp(tab, id))).toEqual([]);
      expect([...TOOL_HELP_IDS[tab]].filter((id) => !tools[tab].includes(id) && !OUTSIDE_THE_CATALOGUE[tab].includes(id))).toEqual([]);
    });

    for (const lang of ["de", "en"] as const) {
      it(`${tab}: every tool has a text in ${lang}`, () => {
        const t = translate(lang);
        const bad = [...TOOL_HELP_IDS[tab]].filter((id) => {
          const text = t(toolHelpKey(tab, id));
          return text.length < 20 || text.length > 220 || text === toolHelpKey(tab, id);
        });
        expect(bad).toEqual([]);
      });
    }

    it(`${tab}: every tool has a section of the manual, and the section exists in both manuals`, () => {
      const problems: string[] = [];
      for (const id of TOOL_HELP_IDS[tab]) {
        const topic = toolHelpTopic(tab, id);
        if (topic === null) {
          problems.push(`${tab}:${id} has no section`);
          continue;
        }
        const anchor = manualAnchor(topic);
        for (const lang of ["de", "en"] as const) if (!manuals[lang].includes(anchor)) problems.push(`${tab}:${id} -> ${anchor} is missing in ${lang}`);
      }
      expect(problems).toEqual([]);
    });
  }

  it("a text is never the same for two tools of one tab, except where the tools are the same function", () => {
    const t = translate("en");
    const seen = new Map<string, string>();
    const same: string[] = [];
    for (const tab of ["body", "sketch"] as const) {
      for (const id of TOOL_HELP_IDS[tab]) {
        const text = t(toolHelpKey(tab, id));
        const other = seen.get(`${tab}|${text}`);
        if (other !== undefined) same.push(`${tab}:${id} = ${other}`);
        seen.set(`${tab}|${text}`, id);
      }
    }
    // The two entries "Change parameters" exist in the sketch tab and the body tab, each in its own tab; inside a tab no text repeats.
    expect(same).toEqual([]);
  });

  it("the clip file names of all tools are valid and none is used twice", () => {
    const names = (["body", "sketch"] as const).flatMap((tab) => TOOL_HELP_IDS[tab].map((id) => clipFileOf(tab, id)));
    for (const name of names) expect(name).toMatch(/^[A-Za-z0-9][A-Za-z0-9-]*$/);
    expect(names.length).toBe(new Set(names).size);
  });
});
