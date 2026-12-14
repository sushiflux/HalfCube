// The protocol generator's parts: protocol/parts/**/*.json are merged into protocol/engine-protocol.json, in a fixed order,
// and nothing is overwritten silently. Every test runs the real generator (node protocol/generate.mjs) on a small protocol
// in a temporary folder (--source-dir and --out-root), so the repository's own generated files are never touched.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const repoRoot = resolve(import.meta.dirname, "..", "..", "..");
const generator = join(repoRoot, "protocol", "generate.mjs");

type Json = Record<string, unknown>;

const temporary: string[] = [];
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "halfcube-protocol-parts-"));
  temporary.push(dir);
  return dir;
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2));
}

interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Runs the generator on a source folder; the generated files go to outRoot. */
function generate(sourceDir: string, outRoot: string, ...extra: string[]): Run {
  const r = spawnSync(process.execPath, [generator, "--source-dir", sourceDir, "--out-root", outRoot, ...extra], { encoding: "utf8" });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** Every file below a folder with its text, by slash-separated relative path. */
function readTree(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(dir, { recursive: true })) {
    const path = join(dir, String(entry));
    if (statSync(path).isFile()) files[relative(dir, path).replace(/\\/g, "/")] = readFileSync(path, "utf8");
  }
  return files;
}

/** A complete small protocol: a document with a timeline whose union Feature has no variants yet. */
function mainSource(): Json {
  return {
    protocol: { name: "test", version: 1, doc: "A test protocol." },
    constants: [{ name: "maxRequestId", type: "i64", value: 100 }],
    errors: [{ code: "bad_message", doc: "Bad." }],
    problems: [{ code: "first_problem", doc: "The first problem." }],
    fieldGroups: {
      Step: { doc: "Common step fields.", fields: { suppressed: { type: "boolean", const: true, optional: true, doc: "Off." } } },
    },
    documentTypes: {
      Quantity: { doc: "A number.", fields: { value: { type: "number" } } },
      $parts: "Placeholder: the types of the parts go here.",
      Feature: { doc: "A step.", union: { tag: "type", variants: [] } },
      HalfCubeDocument: { doc: "A document.", fields: { timeline: { type: "array", items: { ref: "Feature" } } } },
    },
    types: {},
    commands: { ping: { doc: "Ping.", fields: {}, reply: "pong" } },
    messages: { pong: { doc: "Pong.", fields: {} }, error: { doc: "Error.", fields: { code: { type: "string" } } } },
  };
}

/** A step type with the tag value `kind`. */
function stepType(kind: string, extra: Json = {}): Json {
  return { doc: `The ${kind} step.`, include: ["Step"], fields: { type: { type: "string", const: kind }, name: { type: "string" }, ...extra } };
}

function partOf(kind: string, name: string): Json {
  return { documentTypes: { [name]: stepType(kind) }, unionVariants: { Feature: [name] } };
}

/** Sets up a source folder: engine-protocol.json plus the parts, given as relative path -> content. */
function source(parts: Record<string, unknown>, main: Json = mainSource()): string {
  const dir = tempDir();
  writeJson(join(dir, "engine-protocol.json"), main);
  for (const [path, content] of Object.entries(parts)) writeJson(join(dir, "parts", path), content);
  return dir;
}

function generated(sourceDir: string): Record<string, string> {
  const out = tempDir();
  const run = generate(sourceDir, out);
  expect(run.stderr).toBe("");
  expect(run.status).toBe(0);
  return readTree(out);
}

function failure(sourceDir: string): string {
  const run = generate(sourceDir, tempDir());
  expect(run.status).toBe(2);
  return run.stderr;
}

describe("merging the parts", () => {
  it("adds the types of a part where the main file has its marker and builds the union from the parts", () => {
    const files = generated(source({ "a.json": partOf("alpha", "AlphaFeature") }));
    const ts = files["app/src/engine/generated/protocol.ts"] ?? "";
    expect(ts).toContain("export type Feature = AlphaFeature;");
    // The marker sits between Quantity and Feature, so the part's type is declared between them.
    expect(ts.indexOf("interface Quantity")).toBeLessThan(ts.indexOf("interface AlphaFeature"));
    expect(ts.indexOf("interface AlphaFeature")).toBeLessThan(ts.indexOf("type Feature ="));
    expect(files["engine/src/generated/protocol.hpp"]).toContain("using Feature = std::variant<AlphaFeature>;");
    expect(files["protocol/document.schema.json"]).toContain('"#/$defs/AlphaFeature"');
  });

  it("appends the types to the end when the main file has no marker", () => {
    const main = mainSource();
    delete (main.documentTypes as Json).$parts;
    const files = generated(source({ "a.json": partOf("alpha", "AlphaFeature") }, main));
    const ts = files["app/src/engine/generated/protocol.ts"] ?? "";
    expect(ts.indexOf("interface HalfCubeDocument")).toBeLessThan(ts.indexOf("interface AlphaFeature"));
  });

  it("merges the parts in the order of their paths, whatever order the files were created in", () => {
    const parts = {
      "solid/b.json": partOf("beta", "BetaFeature"),
      "sketch/z.json": partOf("zeta", "ZetaFeature"),
      "sketch/a.json": partOf("alpha", "AlphaFeature"),
    };
    const forward = generated(source(parts));
    const backward = generated(source(Object.fromEntries(Object.entries(parts).reverse())));
    expect(backward).toEqual(forward);
    expect(forward["app/src/engine/generated/protocol.ts"]).toContain("export type Feature = AlphaFeature | ZetaFeature | BetaFeature;");
    expect(forward["engine/src/generated/protocol.hpp"]).toContain("using Feature = std::variant<AlphaFeature, ZetaFeature, BetaFeature>;");
  });

  it("gives the same files as one big file: moving a type into a part changes nothing", () => {
    const split = source({
      "sketch/alpha.json": partOf("alpha", "AlphaFeature"),
      "solid/beta.json": { ...partOf("beta", "BetaFeature"), problems: [{ code: "beta_failed", doc: "Failed." }], commands: { "beta.run": { doc: "Run.", fields: { target: { type: "string" } }, reply: "pong" } } },
    });
    const single = mainSource();
    const main = single as { documentTypes: Json; problems: Json[]; commands: Json };
    const documentTypes: Json = {};
    for (const [name, type] of Object.entries(main.documentTypes)) {
      if (name === "$parts") {
        documentTypes.AlphaFeature = stepType("alpha");
        documentTypes.BetaFeature = stepType("beta");
      } else documentTypes[name] = type;
    }
    (documentTypes.Feature as { union: { variants: string[] } }).union.variants = ["AlphaFeature", "BetaFeature"];
    main.documentTypes = documentTypes;
    main.problems.push({ code: "beta_failed", doc: "Failed." });
    main.commands["beta.run"] = { doc: "Run.", fields: { target: { type: "string" } }, reply: "pong" };
    expect(generated(source({}, single))).toEqual(generated(split));
  });

  it("appends the problem codes and commands of the parts after those of the main file", () => {
    const files = generated(
      source({
        "a.json": { problems: [{ code: "second_problem", doc: "Second." }], commands: { "a.run": { doc: "A.", fields: {}, reply: "pong" } }, ...partOf("alpha", "AlphaFeature") },
        "b.json": { problems: [{ code: "third_problem", doc: "Third." }], commands: { "b.run": { doc: "B.", fields: {}, reply: "pong" } } },
      }),
    );
    const ts = files["app/src/engine/generated/protocol.ts"] ?? "";
    expect(ts).toMatch(/"first_problem",\s+"second_problem",\s+"third_problem",/);
    expect(ts).toMatch(/"ping",\s+"a\.run",\s+"b\.run",/);
  });

  it("lets a part add variants to a union of another part", () => {
    const files = generated(
      source({
        "a.json": {
          documentTypes: {
            ShapeRef: { doc: "A shape.", union: { tag: "kind", variants: ["Circle"] } },
            Circle: { fields: { kind: { type: "string", const: "circle" } } },
            AlphaFeature: stepType("alpha"),
          },
          unionVariants: { Feature: ["AlphaFeature"] },
        },
        "b.json": { documentTypes: { Square: { fields: { kind: { type: "string", const: "square" } } } }, unionVariants: { ShapeRef: ["Square"] } },
      }),
    );
    expect(files["app/src/engine/generated/protocol.ts"]).toContain("export type ShapeRef = Circle | Square;");
  });

  it("takes the fields of an included group over, after the own fields", () => {
    const files = generated(source({ "a.json": partOf("alpha", "AlphaFeature") }));
    const ts = files["app/src/engine/generated/protocol.ts"] ?? "";
    expect(ts).toMatch(/interface AlphaFeature \{[^}]*name: string;[^}]*suppressed\?: true;/);
    expect(files["engine/src/generated/protocol.hpp"]).toContain("std::optional<bool> suppressed;");
    expect(files["engine/src/generated/protocol.hpp"]).toContain('readBoolConst((*p), cmd, path + ".suppressed", true)');
    expect(files["protocol/document.schema.json"]).toMatch(/"suppressed": \{[^}]*"type": "boolean",\s+"const": true/);
  });

  it("works without any part, and then needs no readBoolConst when no field uses it", () => {
    const main = mainSource();
    delete main.fieldGroups;
    (main.documentTypes as Json).Feature = { doc: "A step.", union: { tag: "type", variants: ["Solo"] } };
    (main.documentTypes as Json).Solo = { fields: { type: { type: "string", const: "solo" } } };
    delete (main.documentTypes as Json).$parts;
    const files = generated(source({}, main));
    expect(files["engine/src/generated/protocol.hpp"]).not.toContain("readBoolConst");
  });
});

describe("a part never overwrites anything silently", () => {
  it("refuses a type that two parts define, naming both files", () => {
    const message = failure(source({ "a.json": partOf("alpha", "AlphaFeature"), "b.json": { documentTypes: { AlphaFeature: stepType("other") } } }));
    expect(message).toContain('protocol/parts/b.json: type "AlphaFeature" is already defined in protocol/parts/a.json');
  });

  it("refuses a type that the main file defines", () => {
    const message = failure(source({ "a.json": { documentTypes: { Quantity: { fields: {} } } } }));
    expect(message).toContain('protocol/parts/a.json: type "Quantity" is already defined in protocol/engine-protocol.json');
  });

  it("refuses a type that the main file defines among its shared types", () => {
    const main = mainSource();
    main.types = { Shared: { fields: {} } };
    const message = failure(source({ "a.json": { documentTypes: { Shared: { fields: {} } } } }, main));
    expect(message).toContain('type "Shared" is already defined in protocol/engine-protocol.json');
  });

  it("refuses a problem code twice", () => {
    expect(failure(source({ "a.json": { problems: [{ code: "first_problem", doc: "Again." }] } }))).toContain(
      'protocol/parts/a.json: problem code "first_problem" is already defined in protocol/engine-protocol.json',
    );
    const message = failure(source({ "a.json": { problems: [{ code: "same", doc: "A." }] }, "b.json": { problems: [{ code: "same", doc: "B." }] } }));
    expect(message).toContain('protocol/parts/b.json: problem code "same" is already defined in protocol/parts/a.json');
  });

  it("refuses a command twice", () => {
    const message = failure(source({ "a.json": { commands: { ping: { doc: "Again.", fields: {}, reply: "pong" } } } }));
    expect(message).toContain('protocol/parts/a.json: command "ping" is already defined in protocol/engine-protocol.json');
  });

  it("refuses a field group twice", () => {
    const message = failure(source({ "a.json": { fieldGroups: { Step: { fields: {} } } } }));
    expect(message).toContain('protocol/parts/a.json: field group "Step" is already defined in protocol/engine-protocol.json');
  });

  it("refuses a variant that is already in the union, from a part or from the main file", () => {
    const twice = failure(source({ "a.json": partOf("alpha", "AlphaFeature"), "b.json": { unionVariants: { Feature: ["AlphaFeature"] } } }));
    expect(twice).toContain('protocol/parts/b.json: "AlphaFeature" is already a variant of the union Feature');
    const main = mainSource();
    (main.documentTypes as Json).Feature = { doc: "A step.", union: { tag: "type", variants: ["Solo"] } };
    (main.documentTypes as Json).Solo = { fields: { type: { type: "string", const: "solo" } } };
    const again = failure(source({ "a.json": { unionVariants: { Feature: ["Solo"] } } }, main));
    expect(again).toContain('protocol/parts/a.json: "Solo" is already a variant of the union Feature (in protocol/engine-protocol.json)');
  });

  it("refuses two variants of one union with the same tag value", () => {
    const message = failure(source({ "a.json": partOf("alpha", "AlphaFeature"), "b.json": partOf("alpha", "OtherAlpha") }));
    expect(message).toContain('tag value "alpha" is used by "AlphaFeature" and "OtherAlpha"');
  });

  it("refuses a field that clashes with a field of an included group", () => {
    const message = failure(source({ "a.json": { documentTypes: { Clash: stepType("clash", { suppressed: { type: "boolean" } }) } } }));
    expect(message).toContain('type Clash: field "suppressed" of the group "Step" clashes with a field of the type');
  });
});

describe("a part with a mistake stops the generator with a clear message", () => {
  it("names a union that does not exist, or is no union", () => {
    expect(failure(source({ "a.json": { unionVariants: { Missing: ["X"] } } }))).toContain('protocol/parts/a.json: unionVariants names "Missing", which is no union type');
    expect(failure(source({ "a.json": { unionVariants: { Quantity: ["X"] } } }))).toContain('unionVariants names "Quantity", which is no union type');
  });

  it("names a section a part may not have", () => {
    expect(failure(source({ "a.json": { messages: {} } }))).toContain('protocol/parts/a.json: unknown section "messages"');
  });

  it("names a file that is not valid JSON", () => {
    const dir = source({});
    mkdirSync(join(dir, "parts"), { recursive: true });
    writeFileSync(join(dir, "parts", "broken.json"), "{ not json");
    expect(failure(dir)).toContain("cannot read protocol/parts/broken.json");
  });

  it("names a part that is not an object, and sections of the wrong kind", () => {
    expect(failure(source({ "a.json": [] }))).toContain("protocol/parts/a.json: a part must be a JSON object");
    expect(failure(source({ "a.json": { documentTypes: [] } }))).toContain('protocol/parts/a.json: "documentTypes" must be an object');
    expect(failure(source({ "a.json": { problems: {} } }))).toContain('protocol/parts/a.json: "problems" must be an array');
  });

  it("names an included group that does not exist", () => {
    const message = failure(source({ "a.json": { documentTypes: { Lonely: { include: ["Nowhere"], fields: {} } } } }));
    expect(message).toContain('type Lonely: include names the field group "Nowhere", which does not exist');
  });

  it("names a type that includes a group but has no fields, instead of crashing", () => {
    const message = failure(source({ "a.json": { documentTypes: { Lonely: { include: ["Step"] } } } }));
    expect(message).toContain('type Lonely: include needs a "fields" object');
    expect(message).not.toContain("TypeError");
  });

  it("leaves a union without any variant to the generator's own check", () => {
    expect(failure(source({}))).toContain("type Feature: union needs tag and variants");
  });

  it("refuses a boolean const that is no boolean", () => {
    const main = mainSource();
    main.fieldGroups = { Step: { fields: { suppressed: { type: "boolean", const: "yes", optional: true } } } };
    expect(failure(source({ "a.json": partOf("alpha", "AlphaFeature") }, main))).toContain("the const of a boolean must be true or false");
  });
});

describe("--check", () => {
  it("passes on files the generator wrote and fails when one is changed", () => {
    const sourceDir = source({ "a.json": partOf("alpha", "AlphaFeature") });
    const out = tempDir();
    expect(generate(sourceDir, out).status).toBe(0);
    expect(generate(sourceDir, out, "--check").status).toBe(0);
    writeFileSync(join(out, "protocol", "document.schema.json"), "{}\n");
    const stale = generate(sourceDir, out, "--check");
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain("stale: protocol/document.schema.json");
  });

  it("fails when a part was added after the files were generated", () => {
    const sourceDir = source({ "a.json": partOf("alpha", "AlphaFeature") });
    const out = tempDir();
    generate(sourceDir, out);
    writeJson(join(sourceDir, "parts", "b.json"), partOf("beta", "BetaFeature"));
    expect(generate(sourceDir, out, "--check").status).toBe(1);
  });
});

describe("the real protocol", () => {
  it("is generated from engine-protocol.json and the parts below protocol/parts, and its files are up to date", () => {
    expect(existsSync(join(repoRoot, "protocol", "parts"))).toBe(true);
    const run = spawnSync(process.execPath, [generator, "--check"], { encoding: "utf8" });
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
  });

  it("builds the union Feature from the parts: every step kind once, the sketch before the extrusion, as it always was", () => {
    // The parts are merged in path order (construction/, sketch/, solid/), so the step kinds of Blocks 4 and 5 sit around the
    // two older ones; the readers dispatch on the type tag, never on the position.
    const kinds = ["ConstructionAxis", "CoordinateSystem", "Curve3d", "ConstructionPlane", "ConstructionPoint", "Sketch", "CadImport", "Chamfer", "Coil", "Combine", "Draft", "Emboss", "Extrude",
      "Fillet", "Hole", "Loft", "MeshImport", "Mirror", "Move", "Align", "OffsetFace", "Pattern", "Pipe", "Box", "Cylinder", "Sphere", "Torus", "Remove",
      "ReplaceFace", "Revolve", "Rib", "Web", "Scale", "Shell", "SplitBody", "SplitFace", "SplitSilhouette", "Sweep", "Thicken", "Thread"].map(
      (k) => `${k}Feature`,
    );
    const ts = readFileSync(join(repoRoot, "app", "src", "engine", "generated", "protocol.ts"), "utf8");
    expect(ts).toContain(`export type Feature = ${kinds.join(" | ")};`);
    const hpp = readFileSync(join(repoRoot, "engine", "src", "generated", "protocol.hpp"), "utf8");
    expect(hpp).toContain(`using Feature = std::variant<${kinds.join(", ")}>;`);
    expect(kinds.indexOf("SketchFeature")).toBeLessThan(kinds.indexOf("ExtrudeFeature"));
  });
});
