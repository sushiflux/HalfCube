// The register of the analysis kinds: every kind of the document has rules, a descriptor, a symbol and texts in both languages, its defaults are a valid
// entry, a kind that is not switched on is offered nowhere, and what the shared code needs of a kind can be loaded from any side.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { analysisMenuColumns, analysisMenuSections } from "../../../app/src/analyses/menu.ts";
import { allAnalyses, analysisOf, buildAnalysisRegister } from "../../../app/src/analyses/registry.ts";
import { allAnalysisRules, rulesOf } from "../../../app/src/analyses/rules.ts";
import type { AnalysisKind } from "../../../app/src/analyses/types.ts";
import { analysisUiOf, buildAnalysisUiRegister } from "../../../app/src/analyses/ui-registry.ts";
import { ANALYSIS_KINDS, createEmptyDocument, documentProblems } from "../../../app/src/document/index.ts";
import { DOCUMENT_SCHEMA } from "../../../app/src/document/generated/document-schema.ts";
import type { Analysis, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { catalogues, lookup } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { glyphData } from "../../../app/src/ui/glyph-data.ts";

const KINDS = allAnalysisRules().map((r) => r.kind);
const view = { steps: [], bodies: [] } as unknown as ModelView;

const docWith = (entries: Analysis[]): HalfCubeDocument => {
  const base = createEmptyDocument({ rootName: "Part" });
  return { ...base, components: [{ ...base.components[0]!, bodies: [{ id: "b1", name: "b1", createdBy: "f1", visible: true }] }], analyses: entries };
};

describe("the kinds", () => {
  it("are those of the document's schema, each with its descriptor", () => {
    const defs = DOCUMENT_SCHEMA.$defs as unknown as Record<string, { oneOf?: { $ref: string }[]; properties?: { kind?: { const?: string } } }>;
    const inSchema = defs.Analysis!.oneOf!.map((o) => defs[o.$ref.replace("#/$defs/", "")]!.properties!.kind!.const!);
    expect([...KINDS].sort()).toEqual([...inSchema].sort());
    expect(allAnalyses().map((d) => d.kind).sort()).toEqual([...KINDS].sort());
    for (const kind of KINDS) expect(rulesOf(kind).kind).toBe(kind);
  });

  it("stand in the menu under three headings in this order", () => {
    expect(allAnalysisRules().map((r) => `${r.group} ${r.kind}`)).toEqual([
      "faces zebra",
      "faces curvatureMap",
      "faces environmentMap",
      "faces draft",
      "faces minRadius",
      "faces accessibility",
      "bodies section",
      "bodies interference",
      "bodies centerOfMass",
      "bodies meshFaceGroups",
      "curves curvatureComb",
      "curves isocurves",
    ]);
    const places = allAnalysisRules().map((r) => `${r.group}/${r.rank}`);
    expect(new Set(places).size).toBe(places.length);
  });

  it.each(KINDS)("%s has a symbol of its own and its texts in both languages", (kind) => {
    const { glyph, entryName, noTarget, picks } = analysisOf(kind);
    expect(Object.keys(glyphData)).toContain(glyph);
    expect(allAnalyses().filter((d) => d.glyph === glyph)).toHaveLength(1);
    const keys: MessageKey[] = [`main.analysis.kind.${kind}`, `main.analysis.kindHint.${kind}`, `main.analysis.hint.${kind}`, ...Object.values(picks ?? {}).map((p) => p.hint)];
    if (entryName) keys.push(entryName);
    if (noTarget) keys.push(noTarget);
    for (const key of keys) for (const language of ["de", "en"] as const) expect([language, key, lookup(catalogues[language], key)]).not.toEqual([language, key, ""]);
  });

  it.each(KINDS)("%s starts with settings the document takes and the commands know, a fresh copy each time", (kind) => {
    const { targets } = rulesOf(kind);
    const target = kind === "curvatureComb" ? { kind: "edges", edges: [{ body: "b1", edge: "e" }] } : targets.kinds.includes("component") ? { kind: "component", component: "root" } : { kind: "allBodies" };
    const entry = { id: "a1", kind, name: "One", visible: true, target, ...rulesOf(kind).defaults() } as Analysis;
    expect(documentProblems(docWith([entry])).filter((p) => p.includes("analyses"))).toEqual([]);
    const { settings } = analysisOf(kind);
    expect(Object.keys(settings).sort()).toEqual(Object.keys(rulesOf(kind).defaults()).sort());
    for (const [name, value] of Object.entries(rulesOf(kind).defaults())) {
      expect([name, settings[name]!.optional]).toEqual([name, true]);
      expect([name, settings[name]!.parse(value, { settings: { lengthUnit: "mm" } }, name)]).toEqual([name, { ok: true, value }]);
    }
    const first = rulesOf(kind).defaults();
    expect(rulesOf(kind).defaults()).not.toBe(first);
  });

  // The comb needs a sketch and the face groups need a mesh body; the empty document has neither.
  it.each(KINDS.filter((k) => k !== "curvatureComb" && k !== "meshFaceGroups"))("%s starts on a target of its family even when nothing is selected", (kind) => {
    const target = analysisOf(kind).startTarget({ doc: docWith([]), view, selectedSketchId: null, selection: [] });
    expect(rulesOf(kind).targets.kinds).toContain(target?.kind);
  });

  it("a section never has a list of single bodies", () => {
    expect(rulesOf("section").targets.kinds).toEqual(["component", "allBodies"]);
  });
});

describe("the switches", () => {
  it("offer what is built and nothing else", () => {
    expect(ANALYSIS_KINDS).toEqual(KINDS.filter((k) => rulesOf(k).ready));
    expect(ANALYSIS_KINDS).toEqual(expect.arrayContaining(["zebra", "curvatureMap", "curvatureComb"]));
  });

  it("a kind that is offered has its properties", () => {
    expect(ANALYSIS_KINDS.filter((kind) => !analysisUiOf(kind))).toEqual([]);
  });
});

describe("the collected modules", () => {
  it("a module without a descriptor and a kind registered twice are mistakes that name the file or the kind", () => {
    const zebra = analysisOf("zebra");
    expect(() => buildAnalysisRegister([{ file: "./x/index.ts", descriptor: undefined }])).toThrow("./x/index.ts does not default-export");
    expect(() => buildAnalysisRegister([{ file: "./x/index.ts", descriptor: { kind: "zebra" } }])).toThrow("./x/index.ts does not default-export");
    expect(() => buildAnalysisRegister([{ file: "a", descriptor: zebra }, { file: "b", descriptor: zebra }])).toThrow("\"zebra\" is registered twice");
    expect(() => buildAnalysisUiRegister([{ file: "./x/ui.tsx", ui: {} }])).toThrow("./x/ui.tsx does not default-export");
    const ui = analysisUiOf("zebra");
    expect(() => buildAnalysisUiRegister([{ file: "a", ui }, { file: "b", ui }])).toThrow("\"zebra\" has two UI modules");
  });

  it("an unknown kind is named", () => {
    expect(() => analysisOf("nothing" as AnalysisKind)).toThrow("No analysis kind \"nothing\"");
  });

  // The commands load the register and the model layer loads the commands. A kind that loads either of them back is read before it exists,
  // depending on which module a window or a test loads first.
  it("the modules behind a descriptor never load the register or the commands that load it", () => {
    const src = resolve(import.meta.dirname, "../../../app/src");
    const start = readdirSync(join(src, "analyses"), { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== "common")
      .map((d) => join(src, "analyses", d.name, "index.ts"));
    const parent = new Map<string, string | null>(start.map((f) => [f, null]));
    const queue = [...start];
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      for (const match of readFileSync(file, "utf8").matchAll(/(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^;'"]*?\sfrom\s+)?["'](\.[^"']+)["']/g)) {
        const target = resolve(dirname(file), match[1]!);
        if (parent.has(target) || !statSync(target, { throwIfNoEntry: false })?.isFile()) continue;
        parent.set(target, file);
        queue.push(target);
      }
    }
    expect(parent.size).toBeGreaterThan(start.length + 10);
    const chain = (file: string | null | undefined): string[] => (file ? [...chain(parent.get(file)), relative(src, file).replaceAll("\\", "/")] : []);
    for (const shared of ["analyses/registry.ts", "commands/builtin-analysis.ts"]) {
      const file = join(src, shared);
      expect(parent.has(file) ? chain(file) : []).toEqual([]);
    }
  });
});

describe("the layout of the menu", () => {
  it("a short menu is one list without headings", () => {
    expect(analysisMenuSections([])).toEqual([]);
    expect(analysisMenuSections(["zebra", "curvatureMap", "curvatureComb"])).toEqual([{ group: null, kinds: ["zebra", "curvatureMap", "curvatureComb"] }]);
  });

  it("from four kinds on there are headings, only those that have a kind", () => {
    expect(analysisMenuSections(["zebra", "curvatureMap", "section", "interference"])).toEqual([
      { group: "faces", kinds: ["zebra", "curvatureMap"] },
      { group: "bodies", kinds: ["section", "interference"] },
    ]);
  });

  it("is one column where it fits and two where it does not, with nothing lost", () => {
    const sections = analysisMenuSections(KINDS);
    expect(analysisMenuColumns(sections, 2000)).toEqual([sections]);
    const two = analysisMenuColumns(sections, 600);
    expect(two.map((c) => c.map((s) => s.group))).toEqual([["faces"], ["bodies", "curves"]]);
    expect(two.flat()).toEqual(sections);
    expect(analysisMenuColumns(analysisMenuSections(["zebra"]), 10)).toHaveLength(1);
  });
});
