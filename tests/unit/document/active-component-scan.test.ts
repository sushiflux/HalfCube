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
 * Where the top component is meant: the tree itself, a new document, what has lost its component, an import into a new document.
 * The rest only show or ask: what stands at the top of the tree, what the top component cannot do, what an analysis points at without an active one.
 */
const ALLOWED = ["analyses/common/rows.tsx", "analyses/common/start.ts", "document/components.ts", "document/create.ts", "document/kinds/reconcile.ts", "document/store.ts", "files/import.ts", "model/component-edit.ts", "model/doc-edit.ts", "screens/main/BrowserTree.tsx", "screens/main/ComponentPropertiesDialog.tsx", "screens/main/MainWindow.tsx", "screens/main/component-model.ts", "screens/main/isolation-model.ts", "screens/main/timeline-assembly.ts", "screens/main/timeline-filter.ts", "screens/main/tree-model.ts", "screens/main/use-components.tsx"];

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
