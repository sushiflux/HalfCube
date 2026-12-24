// The clip files of the manual and the tools of the toolbar: every clip file belongs to exactly one existing tool of one tab (a sketch tool that shares its id with a
// body tool has the prefix "sketch-"), a sketch tool never shows the body tool's clip, and a tool without a clip has a card with text only.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { clipFileOf, hasToolHelp, TOOL_HELP_IDS, type HelpTab } from "../../../app/src/help/tool-help.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { toolViews } from "../../../app/src/screens/main/toolbar-registry.ts";
import type { ToolbarContext } from "../../../app/src/screens/main/toolbar-types.ts";
import { drawTools } from "../../../app/src/screens/sketch/draw-registry.ts";
import { allSteps } from "../../../app/src/steps/registry.ts";
import type { StepCommandUi } from "../../../app/src/steps/ui-types.ts";

const english: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);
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
  t: english,
  engineReady: true,
  commands: { list: allSteps().filter((s) => s.toolbar).map((s) => command(s.type)), active: null },
  pickingPlane: false,
  onNewSketch: vi.fn<() => void>(),
  analysisMenuOpen: false,
  onAnalysisMenu: vi.fn<(anchor: DOMRect) => void>(),
};

/** Every tool the toolbar shows, by tab: the body tab's tools, and the sketch tab's (the sketch tools of the registry and the tools the register adds to that tab). */
const tools: Record<HelpTab, string[]> = {
  body: toolViews("body", context).map((v) => v.id),
  sketch: [...drawTools.map((m) => m.id as string), ...toolViews("sketch", context).map((v) => v.id)],
};

const clipsDir = (language: string) => join(__dirname, "..", "..", "..", "docs", "handbuch", language, "clips");

describe("the clips of the manual belong to the tools", () => {
  for (const language of ["de", "en"]) {
    const dir = clipsDir(language);
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".webm")).map((f) => f.slice(0, -5)) : [];

    it(`every clip file (${language}) is the file of exactly one tool that has a card`, () => {
      const owners = (file: string) => (["body", "sketch"] as const).flatMap((tab) => tools[tab].filter((id) => hasToolHelp(tab, id) && clipFileOf(tab, id) === file).map((id) => `${tab}:${id}`));
      const bad = files.map((file) => ({ file, owners: owners(file) })).filter((f) => f.owners.length !== 1);
      expect(bad).toEqual([]);
    });
  }

  it("a sketch tool never has the file of the body tool with the same id", () => {
    // The tools that exist in both tabs and have a card.
    expect(TOOL_HELP_IDS.sketch.filter((i) => hasToolHelp("body", i)).sort()).toEqual(["fillet", "mirror", "move", "scale"]);
    for (const id of TOOL_HELP_IDS.sketch.filter((i) => hasToolHelp("body", i))) expect({ id, same: clipFileOf("sketch", id) === clipFileOf("body", id) }).toEqual({ id, same: false });
    expect(clipFileOf("sketch", "fillet")).toBe("sketch-fillet");
    expect(clipFileOf("sketch", "mirror")).toBe("sketch-mirror");
    expect(clipFileOf("body", "fillet")).toBe("fillet");
    expect(clipFileOf("body", "mirror")).toBe("mirror");
  });

  it("two tools never share a file", () => {
    const names = (["body", "sketch"] as const).flatMap((tab) => TOOL_HELP_IDS[tab].map((id) => clipFileOf(tab, id)));
    expect(names.length).toBe(new Set(names).size);
  });

  it("every tool with a card exists in the toolbar of its tab (the buttons \"3D drucken\", workspace and video and the animation and render tools are not in these lists)", () => {
    for (const tab of ["body", "sketch"] as const) expect(TOOL_HELP_IDS[tab].filter((id) => !tools[tab].includes(id) && !(tab === "body" && (id === "print" || id === "workspace" || id === "video" || id.startsWith("anim") || id.startsWith("render"))))).toEqual([]);
  });

  it("the arcs by centre and tangent have a card and no clip", () => {
    const files = new Set(readdirSync(clipsDir("en")).filter((f) => f.endsWith(".webm")).map((f) => f.slice(0, -5)));
    for (const id of ["arcCenter", "arcTangent"]) expect({ id, card: hasToolHelp("sketch", id), clip: files.has(clipFileOf("sketch", id)) }).toEqual({ id, card: true, clip: false });
  });
});
