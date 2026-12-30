// New steps belong to the active component. The places that make a step take it from newStepBase (model/doc-edit.ts), so a step kind that writes the top
// component by itself would put everything there again without any error. This test reads the sources: the top component is named only where that is
// meant, and every folder of a step kind that starts a new step asks for the active component.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../../../config/build-info.ts";

const app = join(repoRoot, "app", "src");
const sources = readdirSync(app, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile() && /\.tsx?$/.test(e.name))
  .map((e) => relative(app, join(e.parentPath, e.name)).replaceAll("\\", "/"))
  // Generated files describe the format, the pages of dev/ hold fixed sample documents.
  .filter((path) => !path.includes("generated/") && !path.startsWith("dev/"));
const text = (path: string) => readFileSync(join(app, path), "utf8");
/** Lines that are code, not comment. */
const code = (path: string) => text(path).split(/\r?\n/).filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join("\n");

/**
 * Where the top component is meant: the tree itself, a new document, what has lost its component, an import into a new document, a project that is inserted (its top component becomes the new one).
 * The rest only show or ask: what stands at the top of the tree, what the top component cannot do, what an analysis points at without an active one,
 * what a part that is put in several times lies in, what no part of another file can be, the space a joint works in, and the coordinates an analysis works in when no component is active,
 * where the exploded view of an animation begins (always the whole document), the change to the animation workspace, which shows the whole assembly, and what a drawing
 * shows (the whole document when nothing else is named), and the document of its own a sketch on a sheet is edited in, which has no other component.
 */
const ALLOWED = ["analyses/common/geometry.ts", "analyses/common/rows.tsx", "analyses/common/start.ts", "analyses/section/content.ts", "animation/stage.ts", "assembly/placed-bodies.ts", "clipboard/part-place.ts", "commands/builtin-clipboard.ts", "commands/builtin-drawing.ts", "commands/builtin-occurrence.ts", "document/components.ts", "document/create.ts", "document/extrude-input.ts", "document/joints.ts", "document/kinds/reconcile.ts", "document/links.ts", "document/occurrence-rules.ts", "document/occurrences.ts", "document/renumber.ts", "document/store.ts", "drawing/shown.ts", "files/import.ts", "files/insert-project.ts", "model/component-edit.ts", "model/doc-edit.ts", "model/occurrence-edit.ts", "model/sheet-sketch.ts", "screens/main/BrowserTree.tsx", "screens/main/ComponentPropertiesDialog.tsx", "screens/main/ImportDialog.tsx", "screens/main/ImportProject.tsx", "screens/main/MainWindow.tsx", "screens/main/component-model.ts", "screens/main/drawing/DrawingStage.tsx", "screens/main/drawing/use-drawing-workspace.ts", "screens/main/isolation-model.ts", "screens/main/part-pick.ts", "screens/main/part-rows.ts", "screens/main/scene-places.ts", "screens/main/timeline-assembly.ts", "screens/main/timeline-filter.ts", "screens/main/tree-model.ts", "screens/main/use-components.tsx", "screens/main/use-workspace-switch.ts"];

describe("new steps belong to the active component", () => {
  it("only the named files use the top component", () => {
    expect(sources.filter((path) => code(path).includes("ROOT_COMPONENT")).sort()).toEqual(ALLOWED);
    expect(sources.filter((path) => /component:\s*["'`]root["'`]/.test(code(path)))).toEqual([]);
  });

  it("every file that gives out the id of a new step takes its component from newStepBase, or from the step it shows", () => {
    const starters = sources.filter((path) => path.startsWith("steps/") && /\bnewId\("f"\)/.test(code(path)));
    expect(starters.length).toBeGreaterThan(20);
    expect(starters.filter((path) => !/newStepBase\(|this\.start\.rest/.test(code(path)))).toEqual([]);
  });
});
