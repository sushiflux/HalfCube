// The registry of the sketch tools: every module in screens/sketch/draw, modify and constraints is found, the keys are unique and unchanged, the order of
// the toolbar is kept, and an unknown id is refused cleanly.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { buildDrawRegistry, drawToolOf, drawTools } from "../../../app/src/screens/sketch/draw-registry.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import type { DrawToolModule, ToolContext, ToolId } from "../../../app/src/screens/sketch/tool.ts";
import { createTool, drawToolGlyph, snapsToFractions, toolKeys } from "../../../app/src/screens/sketch/tools.ts";
import { FakeEditor, FakeLayer } from "./fakes.ts";

// The tools of the folders: "draw" (Erstellen, Bemaßen), "modify" (Ändern), "constraints" (Abhängigkeiten) and "project/tools" (Projizieren,
// Schnittmenge); the registry globs all of them.
const folders = ["draw", "modify", "constraints", "project/tools"].map((name) => join(import.meta.dirname, "../../../app/src/screens/sketch", name));
const filesOnDisk = folders
  .flatMap((folder) => readdirSync(folder))
  .filter((f) => f.endsWith(".ts"))
  .map((f) => f.slice(0, -3))
  .sort();

const stub = (id: string, key: string | undefined, order = 0): DrawToolModule =>
  ({ id, ...(key !== undefined ? { key } : {}), glyph: "toolLine", draws: true, order, repeatable: true, create: () => ({}) }) as unknown as DrawToolModule;

let session: SketchSession;

beforeEach(() => {
  const editor = new FakeEditor();
  session = new SketchSession({
    editor,
    layer: new FakeLayer(editor),
    options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
    reject: () => Promise.resolve("cancel"),
    decimalComma: false,
  });
});

const press = (key: string) => session.key({ key, ctrl: false, alt: false, meta: false, shift: false });

describe("sketch tool registry", () => {
  it("finds every module of the folders draw, modify and constraints, each under the id of its file", () => {
    expect(drawTools.map((m) => m.id).sort()).toEqual(filesOnDisk);
    // One id per file over all folders: a tool of one folder never takes the id of a tool of another.
    expect(new Set(filesOnDisk).size).toBe(filesOnDisk.length);
  });

  it("keeps the toolbar order: line, rectangle, circle, dimension", () => {
    const wanted = ["line", "rectangle", "circle", "dimension"];
    expect(drawTools.map((m) => m.id).filter((id) => wanted.includes(id))).toEqual(wanted);
  });

  it("keeps the keys L, R, C and D, and every key is one unique upper-case letter or digit", () => {
    expect(toolKeys).toMatchObject({ line: "L", rectangle: "R", circle: "C", dimension: "D" });
    const keys = Object.values(toolKeys);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k).toMatch(/^[A-Z0-9]$/);
  });

  it("gives the drawing tools their symbol and snap points, and the dimension tool neither", () => {
    expect(drawToolGlyph).toMatchObject({ line: "toolLine", rectangle: "toolRect", circle: "toolCircle" });
    expect(drawToolGlyph.dimension).toBeUndefined();
    expect(snapsToFractions("dimension")).toBe(false);
    expect(snapsToFractions("select")).toBe(false);
    for (const m of drawTools) expect([m.id, snapsToFractions(m.id)]).toEqual([m.id, m.draws]);
  });

  it("builds every registered tool under its id, from the toolbar and from its key", () => {
    for (const m of drawTools) {
      session.setTool("select");
      session.setTool(m.id);
      expect([m.id, session.getState().tool]).toEqual([m.id, m.id]);
      if (m.key === undefined) continue;
      session.setTool("select");
      expect([m.id, press(m.key.toLowerCase())]).toEqual([m.id, true]);
      expect([m.id, session.getState().tool]).toEqual([m.id, m.id]);
    }
  });

  it("refuses an id that is neither built in nor registered", () => {
    expect(drawToolOf("nope")).toBeUndefined();
    expect(drawToolOf("select")).toBeUndefined();
    expect(() => createTool("nope" as ToolId, {} as ToolContext)).toThrow('Unknown sketch tool "nope".');
  });

  it("refuses a tool id or a key used twice, and a key that is not one upper-case letter or digit", () => {
    expect(() => buildDrawRegistry([stub("a", "A"), stub("a", "B")])).toThrow(/"a" is registered twice/);
    expect(() => buildDrawRegistry([stub("a", "A"), stub("b", "A")])).toThrow(/"a" and "b" both use the key A/);
    expect(() => buildDrawRegistry([stub("a", "l")])).toThrow(/must be one upper-case letter or digit/);
    expect(() => buildDrawRegistry([stub("a", "LL")])).toThrow(/must be one upper-case letter or digit/);
    expect(() => buildDrawRegistry([stub("a", undefined), stub("b", undefined)])).not.toThrow();
  });

  it("sorts by order and then by id, whatever order the files were found in", () => {
    const ids = buildDrawRegistry([stub("c", "C", 5), stub("b", "B", 5), stub("a", "A", 9), stub("z", "Z", 1)]).map((m) => m.id);
    expect(ids).toEqual(["z", "b", "c", "a"]);
  });
});
