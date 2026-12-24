// The step "insert mesh" (app/src/steps/meshImport): the guessed unit, the place fields, the command from the file to the step (new, edited, another file,
// cancelled at every moment), the words for every way a file can be refused, the two commands of the command interface, the dialog as it is drawn, and the
// guard that keeps functions from mesh bodies. A scripted engine answers; the real one is in tests/unit/engine/mesh-engine.test.ts.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bodiesBefore } from "../../../app/src/document/extrude-input.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { EngineCommandError } from "../../../app/src/engine/errors.ts";
import type { ErrorMessage, Problem } from "../../../app/src/engine/generated/protocol.ts";
import type { MeshOpenResult } from "../../../app/src/files/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { MAX_DOCUMENT_MESH_BYTES, ModelMeshes } from "../../../app/src/model/meshes.ts";
import { ModelSync } from "../../../app/src/model/model-sync.ts";
import { buildTree } from "../../../app/src/screens/main/tree-model.ts";
import { MeshImportCommand, type MeshImportState } from "../../../app/src/steps/meshImport/command.ts";
import { MeshImportPanel } from "../../../app/src/steps/meshImport/Dialog.tsx";
import { chooseAndRead, type MeshFileFailure } from "../../../app/src/steps/meshImport/file.ts";
import { formOf, ORIGIN_PLACEMENT, readForm } from "../../../app/src/steps/meshImport/form.ts";
import { failureText, fileFailureWords, shortName } from "../../../app/src/steps/meshImport/messages.ts";
import { meshBodyOf, refusesMeshBodies, withoutMeshBodies } from "../../../app/src/steps/meshImport/pick-guard.ts";
import { guessUnit, sizeOf } from "../../../app/src/steps/meshImport/spec.ts";
import { okResult, undoDepth } from "../commands/helpers.ts";
import { twoBodies } from "../model/crash-fixture.ts";
import { at, meshDocument, meshStep, sum } from "../model/mesh-fixture.ts";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const box = (x: number, y = x, z = x) => ({ min: { x: 0, y: 0, z: 0 }, max: { x, y, z } });
const refusal = (message: Partial<ErrorMessage>) => new EngineCommandError({ type: "error", code: "mesh_unreadable", message: "", ...message } as ErrorMessage, 1);

/** An engine that reads a file by its first letter (its checksum) and second byte (its size in units), and builds every mesh step. */
function engine() {
  const loads: string[] = [];
  const box0 = { refuse: null as Error | null, problem: null as Problem | null, crash: false, hold: null as Promise<void> | null };
  const link: EngineLink = {
    isReady: () => true,
    onReady: () => () => undefined,
    request: ((command: { type: string; format: string; purpose: string; revision: number; document: HalfCubeDocument }, options: { payload?: ArrayBuffer }) => {
      const answer = async () => {
        if (command.type === "mesh.load") {
          const [letter, size] = new Uint8Array(options.payload!);
          loads.push(String.fromCharCode(letter!));
          if (box0.hold) await box0.hold;
          if (box0.refuse) throw box0.refuse;
          return { message: { type: "meshLoadResult", checksum: sum(String.fromCharCode(letter!)), format: command.format, triangleCount: 1234, vertexCount: 8, bbox: box((size ?? 0) / 10), closed: letter !== 111, timeMs: 1 }, payload: null };
        }
        if (box0.crash) throw new Error("The engine ended unexpectedly (test).");
        const steps = command.document.timeline.map((f) => ({ featureId: f.id, state: f.type === "meshImport" && box0.problem ? "error" : "ok", cached: false, ms: 0, ...(f.type === "meshImport" && box0.problem ? { problem: box0.problem } : {}) }));
        return { message: { type: "modelResult", replyTo: 1, revision: command.revision, purpose: command.purpose, outcome: box0.problem ? "failed" : "ok", steps, bodies: [], timings: { rebuildMs: 0, meshMs: 0, encodeMs: 0, totalMs: 0 } }, payload: null };
      };
      return { id: 1, reply: answer() };
    }) as unknown as EngineLink["request"],
    cancel: () => undefined,
  };
  return { link, loads, script: box0 };
}

/** A file whose checksum is its letter and whose size is `tenths` / 10 units. */
const opened = (letter: string, tenths = 200, name = `${letter}.stl`, format: "stl" | "obj" = "stl"): MeshOpenResult => ({ kind: "opened", displayName: name, format, bytes: Uint8Array.from([letter.charCodeAt(0), tenths]) });

function rig(doc: HalfCubeDocument = meshDocument([])) {
  const e = engine();
  const store = new DocumentStore(doc);
  const meshes = new ModelMeshes(e.link, store);
  for (const f of doc.timeline) if (f.type === "meshImport") meshes.add(f.checksum, Uint8Array.from([f.checksum.charCodeAt(0), 200]));
  const sync = new ModelSync(e.link, store, { meshes });
  const answers: (MeshOpenResult | Promise<MeshOpenResult>)[] = [];
  const committed: unknown[] = [];
  const noFile: MeshFileFailure[] = [];
  const command = new MeshImportCommand(
    { store, sync, meshes, names: { step: (n) => `Netz${n}`, body: (n) => `Körper${n}` } },
    () => Promise.resolve(answers.shift() ?? { kind: "cancelled" }),
    { decimalComma: true, onCommitted: (s) => committed.push(s), onNoFile: (f) => noFile.push(f) },
  );
  const steps = () => store.getSnapshot().timeline.filter((f) => f.type === "meshImport");
  return { ...e, store, meshes, sync, answers, command, committed, noFile, steps, state: () => command.getState() };
}

describe("the unit that is guessed", () => {
  it("is millimetres, and metres for a mesh that is nowhere longer than one unit", () => {
    expect(guessUnit(box(20))).toBe("mm");
    expect(guessUnit(box(1))).toBe("mm");
    expect(guessUnit(box(0.2, 0.1, 0.999))).toBe("m");
    expect(guessUnit({ min: { x: -500, y: 0, z: 0 }, max: { x: -499.5, y: 3, z: 0 } })).toBe("mm");
  });

  it("gives the size in mm with the factor of the unit", () => {
    expect(sizeOf({ min: { x: -1, y: 0, z: 2 }, max: { x: 1, y: 3, z: 2.5 } }, 25.4)).toEqual([50.8, 25.4 * 3, 12.7]);
  });
});

describe("the place fields", () => {
  const { settings } = meshDocument([]);
  const ctx = { settings, decimalComma: true };

  it("read back what they show, a rounded text as the exact value it stands for, and negative numbers", () => {
    const exact = at(1 / 3, -2, 0);
    const form = formOf(exact, ctx);
    expect(readForm(form, ctx)).toEqual({ ok: true, placement: exact });
    const typed = { ...form, texts: { ...form.texts, y: "-7,5" } };
    expect(readForm(typed, ctx)).toEqual({ ok: true, placement: { ...exact, y: { value: -7.5, unit: "mm" } } });
  });

  it("name every field that does not read", () => {
    const form = formOf(ORIGIN_PLACEMENT, ctx);
    const read = readForm({ ...form, texts: { x: "", y: "3", z: "abc" } }, ctx);
    expect(read.ok).toBe(false);
    expect(read.ok ? [] : read.errors.map((e) => e.key)).toEqual(["x", "z"]);
  });
});

describe("the command", () => {
  it("asks for a file, shows it with its guessed unit, and makes one step and its body in one undo step", async () => {
    const r = rig();
    r.answers.push(opened("a"));
    await r.command.begin();
    expect(r.state()).toMatchObject({ phase: "dialog", mode: "create", name: "Netz1", fileName: "a.stl", unit: "mm", unitGuessed: true, format: "stl", facts: { triangleCount: 1234 } });
    expect(r.steps()).toEqual([]);
    r.command.setText("x", "12,5");
    r.command.setUnit("in");
    expect(r.state()).toMatchObject({ unit: "in", unitGuessed: false });
    const depth = undoDepth(r.store);
    await r.command.confirm();
    expect(r.state().phase).toBe("idle");
    expect(undoDepth(r.store)).toBe(depth + 1);
    expect(r.steps()).toEqual([expect.objectContaining({ type: "meshImport", name: "Netz1", checksum: sum("a"), format: "stl", unit: "in", placement: at(12.5), component: "root" })]);
    const [step] = r.steps();
    expect(r.committed).toEqual([{ featureId: step!.id, bodyId: "body" in step! ? step.body : "", mode: "create" }]);
    expect(r.store.getSnapshot().components[0]!.bodies).toEqual([expect.objectContaining({ createdBy: step!.id, visible: true })]);
    // Undo takes the step and its body away; the file stays for a redo.
    r.store.undo();
    expect(r.steps()).toEqual([]);
    expect(r.meshes.bytesOf(sum("a"))).toBeDefined();
    r.store.redo();
    expect(r.steps()).toHaveLength(1);
    expect(r.loads).toEqual(["a"]);
  });

  it("guesses metres for a mesh below one unit, and guesses again for another file until the user has chosen", async () => {
    const r = rig();
    r.answers.push(opened("a", 5), opened("b", 200), opened("c", 5));
    await r.command.begin();
    expect(r.state().unit).toBe("m");
    await r.command.chooseFile();
    expect(r.state()).toMatchObject({ unit: "mm", unitGuessed: true, fileName: "b.stl" });
    r.command.setUnit("cm");
    await r.command.chooseFile();
    expect(r.state()).toMatchObject({ unit: "cm", unitGuessed: false, fileName: "c.stl" });
    await r.command.confirm();
    expect(r.steps()).toEqual([expect.objectContaining({ checksum: sum("c"), unit: "cm" })]);
  });

  it("ends without a trace when no file is chosen, and hands on what is wrong with a file", async () => {
    const r = rig();
    const before = r.store.getSnapshot();
    r.answers.push({ kind: "cancelled" });
    await r.command.begin();
    expect([r.state().phase, r.noFile]).toEqual(["idle", []]);
    r.script.refuse = refusal({ reason: "truncated" });
    r.answers.push(opened("a"));
    await r.command.begin();
    expect(r.state().phase).toBe("idle");
    expect(r.noFile).toEqual([{ kind: "engine", name: "a.stl", error: r.script.refuse }]);
    expect(r.store.getSnapshot()).toBe(before);
    expect(r.meshes.bytesOf(sum("a"))).toBeUndefined();
  });

  it("cancelled while the file is chosen or read, it opens no dialog when the answer comes", async () => {
    const r = rig();
    let answer: (result: MeshOpenResult) => void = () => undefined;
    r.answers.push(new Promise((resolve) => (answer = resolve)));
    const running = r.command.begin();
    expect(r.state().phase).toBe("choosing");
    r.command.cancel();
    expect(r.state().phase).toBe("idle");
    answer(opened("a"));
    await running;
    expect(r.state().phase).toBe("idle");
    expect(r.noFile).toEqual([]);
    r.answers.push(opened("b"));
    await r.command.begin();
    expect(r.state()).toMatchObject({ phase: "dialog", fileName: "b.stl" });
  });

  it("cancelled in the dialog, it leaves the document alone", async () => {
    const r = rig();
    const before = r.store.getSnapshot();
    r.answers.push(opened("a"));
    await r.command.begin();
    r.command.cancel();
    await flush();
    expect(r.store.getSnapshot()).toBe(before);
    expect(r.state().phase).toBe("idle");
  });

  it("keeps the file it had when the next one is refused or none is chosen, and says why", async () => {
    const r = rig();
    r.answers.push(opened("a"), opened("b"), { kind: "cancelled" });
    await r.command.begin();
    r.script.refuse = refusal({ reason: "syntax" });
    await r.command.chooseFile();
    expect(r.state()).toMatchObject({ fileName: "a.stl", choosingFile: false, failure: { kind: "file", failure: { kind: "engine", name: "b.stl" } } });
    r.script.refuse = null;
    await r.command.chooseFile();
    expect(r.state()).toMatchObject({ fileName: "a.stl", choosingFile: false, failure: null });
    await r.command.confirm();
    expect(r.steps()).toEqual([expect.objectContaining({ checksum: sum("a") })]);
  });

  it("does not confirm while a field does not read, and previews again when it does", async () => {
    const r = rig();
    r.answers.push(opened("a"));
    await r.command.begin();
    r.command.setText("z", "x?");
    expect(r.state().errors.map((e) => e.key)).toEqual(["z"]);
    await r.command.confirm();
    expect([r.state().phase, r.steps()]).toEqual(["dialog", []]);
    r.command.setText("z", "-4");
    await r.command.confirm();
    expect(r.steps()).toEqual([expect.objectContaining({ placement: at(0, 0, -4) })]);
  });

  it("edits a step in place: its name, body and position in the timeline stay", async () => {
    const r = rig(meshDocument([meshStep("f1", sum("a"), { placement: at(3) }), meshStep("f2", sum("b"))]));
    r.command.edit("f1");
    expect(r.state()).toMatchObject({ phase: "dialog", mode: "edit", featureId: "f1", fileName: null, unitGuessed: false, unit: "mm" });
    r.command.setText("y", "8");
    r.command.setUnit("cm");
    const depth = undoDepth(r.store);
    await r.command.confirm();
    expect(undoDepth(r.store)).toBe(depth + 1);
    expect(r.steps()).toEqual([{ ...meshStep("f1", sum("a")), unit: "cm", placement: at(3, 8) }, meshStep("f2", sum("b"))]);
    expect(r.store.getSnapshot().components[0]!.bodies).toHaveLength(2);
  });

  it("shows a failed preview and refuses OK with the engine's problem", async () => {
    const r = rig();
    r.script.problem = { code: "kernel_failed", message: "too many", refs: [] } as unknown as Problem;
    r.answers.push(opened("a"));
    await r.command.begin();
    await flush();
    expect(r.state().failure).toMatchObject({ kind: "preview", problem: { code: "kernel_failed" } });
    await r.command.confirm();
    expect(r.state()).toMatchObject({ phase: "dialog", confirming: false, failure: { kind: "rejected" } });
    expect(r.steps()).toEqual([]);
  });

  it("asks for the preview again when the engine is back", async () => {
    const r = rig();
    r.answers.push(opened("a"));
    r.script.crash = true;
    await r.command.begin();
    await flush();
    expect(r.state().failure).toMatchObject({ kind: "engine" });
    r.script.crash = false;
    r.command.engineReady();
    await flush();
    expect(r.state()).toMatchObject({ failure: null, pending: false });
    await r.command.confirm();
    expect(r.steps()).toHaveLength(1);
  });

  it("a file of nothing and one too many for the document are refused before and after the engine read them", async () => {
    const r = rig(meshDocument([meshStep("f1", sum("a"))]));
    const doc = () => r.store.getSnapshot();
    const read = r.loads.length;
    const empty = await chooseAndRead(() => Promise.resolve({ kind: "opened", displayName: "leer.stl", format: "stl", bytes: new Uint8Array(0) }), r.meshes, doc);
    expect(empty).toEqual({ kind: "failed", failure: { kind: "empty", name: "leer.stl" } });
    expect(r.loads).toHaveLength(read);
    // The files of the document are as large as it can hold: not one byte more, but a step may replace its own file.
    r.meshes.bytesIn = (_doc, replaced) => new Map(replaced === "f1" ? [] : [[sum("a"), MAX_DOCUMENT_MESH_BYTES]]);
    const full = await chooseAndRead(() => Promise.resolve(opened("b")), r.meshes, doc);
    expect(full).toEqual({ kind: "failed", failure: { kind: "documentBytes", name: "b.stl", bytes: MAX_DOCUMENT_MESH_BYTES + 2, allowed: MAX_DOCUMENT_MESH_BYTES } });
    expect(await chooseAndRead(() => Promise.resolve(opened("a")), r.meshes, doc)).toMatchObject({ kind: "read" });
    expect(await chooseAndRead(() => Promise.resolve(opened("b")), r.meshes, doc, "f1")).toMatchObject({ kind: "read" });
  });
});

for (const language of ["de", "en"] as const) {
  describe(`what is wrong with a file, in words (${language})`, () => {
    const { t } = makeState(language);
    const words = (failure: MeshFileFailure) => fileFailureWords(t, language, failure);
    const REASONS = ["checksum", "truncated", "syntax", "notFinite", "badIndex", "empty"] as const;

    it("every reason of the engine has its own sentence with the name of the file, a code, and the engine's line as a detail", () => {
      const all = REASONS.map((reason) => words({ kind: "engine", name: "Halter.stl", error: refusal({ reason, message: "The file ends early." }) }));
      expect(new Set(all.map((w) => w.text)).size).toBe(REASONS.length);
      expect(all.map((w) => w.code)).toEqual(["HC-MESH-CHECKSUM", "HC-MESH-TRUNCATED", "HC-MESH-SYNTAX", "HC-MESH-NOTFINITE", "HC-MESH-BADINDEX", "HC-MESH-EMPTY"]);
      for (const w of all) {
        expect(w.text).toContain("Halter.stl");
        expect(w.text).not.toMatch(/\{\w+\}/);
        expect(w.details.map((d) => d.text).join()).toContain("The file ends early.");
      }
    });

    it("the place the engine names is in the sentence", () => {
      expect(words({ kind: "engine", name: "a.obj", error: refusal({ reason: "syntax", message: "There is an unknown word in line 4711." }) }).text).toContain(language === "de" ? "Zeile 4711" : "line 4711");
      expect(words({ kind: "engine", name: "a.stl", error: refusal({ reason: "notFinite", message: "A coordinate of triangle 12 is not a finite number." }) }).text).toContain(language === "de" ? "Dreieck 12" : "triangle 12");
    });

    it("the limits say what is allowed, in the numbers of the language", () => {
      const limit = (what: "meshTriangles" | "meshBytes", allowed: number) => words({ kind: "engine", name: "a.stl", error: refusal({ code: "limit_exceeded", limit: { what, actual: allowed + 1, allowed } }) });
      expect(limit("meshTriangles", 5_000_000).text).toContain(language === "de" ? "5.000.000" : "5,000,000");
      expect(limit("meshBytes", 256 * 1024 * 1024).text).toContain("256");
      expect(limit("meshBytes", 256 * 1024 * 1024).code).toBe("HC-MESH-LIMIT");
      const full = words({ kind: "documentBytes", name: "a.stl", bytes: 300 * 1024 * 1024, allowed: MAX_DOCUMENT_MESH_BYTES });
      expect(full.text).toContain("300");
      expect(full.text).toContain("240");
    });

    it("all meshes of a document together with too many triangles have their own sentence with both numbers, not the general one of the kernel", () => {
      const problem = { code: "kernel_failed", message: "too many", refs: [], values: { meshTriangles: 12_000_000, allowed: 10_000_000 } } as unknown as Problem;
      const { reason } = failureText(t, language, { kind: "preview", problem }, meshDocument([]));
      expect(reason).toContain(language === "de" ? "12.000.000" : "12,000,000");
      expect(reason).toContain(language === "de" ? "10.000.000" : "10,000,000");
    });

    it("a file the main process could not read, and an engine that did not answer, have words too", () => {
      const bridge = words({ kind: "bridge", name: "a.stl", error: { code: "HC-FILE-002", path: "a.stl", message: "File too large" } as never });
      expect(bridge.code).toBe("HC-FILE-002");
      expect(bridge.text).not.toBe("");
      expect(words({ kind: "engine", name: "", error: new Error("gone") })).toMatchObject({ code: "HC-MESH-ENGINE" });
      const notice = failureText(t, language, { kind: "file", failure: { kind: "empty", name: "a.stl" } }, meshDocument([]));
      expect(notice).toMatchObject({ code: "HC-MESH-EMPTY", headline: t("steps.meshImport.fileFailedTitle") });
    });
  });
}

describe("a long file name", () => {
  it("keeps its beginning and its ending, and no character is cut in half", () => {
    expect(shortName("Halter.stl")).toBe("Halter.stl");
    const short = shortName("Gehäuse-Oberteil-mit-Rippen-Version-12-final.stl");
    expect(short).toHaveLength(24);
    expect(short).toMatch(/^Gehäuse.*….*final\.stl$/);
    expect(shortName("😀".repeat(40))).toMatch(/^😀+…😀+$/u);
  });
});

describe("the dialog", () => {
  const doc = meshDocument([meshStep("f1", sum("a"))]);
  const idle = rig().state();
  const base: MeshImportState = {
    ...idle,
    phase: "dialog",
    featureId: "f2",
    name: "Netz2",
    fileName: "Halter.stl",
    facts: { checksum: sum("a"), format: "stl", triangleCount: 12345, vertexCount: 8, bbox: box(20, 10, 5), closed: true },
    unit: "cm",
    unitGuessed: true,
    form: formOf(ORIGIN_PLACEMENT, { settings: doc.settings, decimalComma: true }),
  };
  const command = new Proxy({}, { get: () => () => undefined }) as unknown as MeshImportCommand;
  const html = (patch: Partial<MeshImportState> = {}) => renderToStaticMarkup(createElement(MeshImportPanel, { command, state: { ...base, ...patch }, doc }));
  const hintOf = (markup: string): string => /data-testid="mesh-import-hint"[^>]*>([^<]*)</.exec(markup)?.[1] ?? "";
  beforeEach(() => i18n.setLanguage("de"));
  afterEach(() => i18n.setLanguage("de"));

  it("shows the file, what is in it, the size in the document's unit, and says that the unit is a guess", () => {
    const out = html();
    expect(out).toContain("Halter.stl");
    expect(out).toContain("12.345 Dreiecke, geschlossen");
    expect(out).toContain("200 × 100 × 50 mm");
    expect(out).toContain("(geschätzt)");
    expect(hintOf(out)).toContain("geschätzt");
  });

  it("once the unit is chosen it says what a mesh body can do, or that the mesh is open", () => {
    const chosen = html({ unitGuessed: false });
    expect(chosen).not.toContain("(geschätzt)");
    expect(hintOf(chosen)).toContain("messen");
    expect(hintOf(html({ unitGuessed: false, facts: { ...base.facts!, closed: false } }))).toContain("offen");
  });

  it("a lost file is said at its field with the way to choose it again, and OK is off", () => {
    const out = html({ mode: "edit", featureId: "f1", fileName: null, facts: null, unitGuessed: false, failure: { kind: "preview", problem: { code: "mesh_missing", message: "", refs: ["f1", sum("a")] } as unknown as Problem } });
    expect(out).toContain("Datei fehlt");
    expect(out).not.toContain("mesh-import-other-file");
    expect(out).not.toContain(sum("a"));
  });

  it("a refused file is said under the dialog, with its code; the file in the field stays", () => {
    const out = html({ failure: { kind: "file", failure: { kind: "engine", name: "neu.stl", error: refusal({ reason: "badIndex" }) } } });
    expect(out).toContain("HC-MESH-BADINDEX");
    expect(out).toContain("Die Datei wurde nicht eingefügt");
    expect(out).toContain("Halter.stl");
  });

  it("speaks English too", () => {
    i18n.setLanguage("en");
    expect(html()).toContain("12,345 triangles, closed");
  });
});

describe("the commands of the command interface", () => {
  function model() {
    const e = engine();
    const m = new HalfCubeModelImpl(e.link, meshDocument([]), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
    return { ...e, model: m, store: m.document };
  }

  it("insert a mesh the program has read, and change it, each as one undo step", async () => {
    const m = model();
    await m.model.meshes.read("stl", Uint8Array.from([97, 200]));
    const release = m.model.meshes.hold(sum("a"));
    const depth = undoDepth(m.store);
    const made = okResult<{ feature: string; body: string }>(await m.model.commands.run("meshImport.create", { checksum: sum("a"), format: "stl", unit: "in", x: "3 mm" }));
    expect(m.store.getSnapshot().timeline).toEqual([expect.objectContaining({ id: made.feature, body: made.body, unit: "in", placement: at(3) })]);
    expect(undoDepth(m.store)).toBe(depth + 1);
    okResult(await m.model.commands.run("meshImport.edit", { feature: made.feature, z: "5 mm" }));
    expect(m.store.getSnapshot().timeline).toEqual([expect.objectContaining({ id: made.feature, unit: "in", placement: at(3, 0, 5) })]);
    release();
  });

  it("keep the limit of the dialog for all mesh files of a document together; a step may replace its own file", async () => {
    const m = model();
    for (const letter of [97, 98]) await m.model.meshes.read("stl", Uint8Array.from([letter, 200]));
    const release = [m.model.meshes.hold(sum("a")), m.model.meshes.hold(sum("b"))];
    const made = okResult<{ feature: string }>(await m.model.commands.run("meshImport.create", { checksum: sum("a"), format: "stl", unit: "mm" }));
    // The file of the step is as large as a document can hold.
    m.model.meshes.bytesIn = (doc, replaced) => new Map(doc.timeline.flatMap((f) => (f.type === "meshImport" && f.id !== replaced ? [[f.checksum, MAX_DOCUMENT_MESH_BYTES] as const] : [])));
    const before = m.store.getSnapshot();
    expect(await m.model.commands.run("meshImport.create", { checksum: sum("b"), format: "stl", unit: "mm" })).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "too_many_bytes", allowed: MAX_DOCUMENT_MESH_BYTES } } });
    expect(m.store.getSnapshot()).toBe(before);
    // The same file again takes no more room, and another file in its place fits.
    okResult(await m.model.commands.run("meshImport.create", { checksum: sum("a"), format: "stl", unit: "mm" }));
    m.store.undo();
    okResult(await m.model.commands.run("meshImport.edit", { feature: made.feature, checksum: sum("b") }));
    for (const r of release) r();
  });

  it("refuse a file the program does not have, a missing unit, and a step that is no mesh", async () => {
    const m = model();
    const create = (params: Record<string, unknown>) => m.model.commands.run("meshImport.create", params);
    expect(await create({ checksum: sum("a"), format: "stl", unit: "mm" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await create({ checksum: sum("a"), format: "stl" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await create({ checksum: "../../secret.stl", format: "stl", unit: "mm" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await m.model.commands.run("meshImport.edit", { feature: "f1" })).toMatchObject({ ok: false });
    expect(m.store.getSnapshot().timeline).toEqual([]);
  });
});

describe("mesh bodies and the functions that work on bodies", () => {
  const solid = twoBodies();
  const mesh = meshStep("f9", sum("a"));
  const doc: HalfCubeDocument = {
    ...solid,
    timeline: [...solid.timeline, mesh],
    components: [{ ...solid.components[0]!, bodies: [...solid.components[0]!.bodies, { id: mesh.body, name: "Scan", createdBy: "f9", visible: true }] }],
  };

  it("are not among the bodies a step may use", () => {
    expect(bodiesBefore(doc, null, null)).toEqual(["b1", "b2"]);
  });

  it("are recognised by every kind of reference of the view, and left out of what a function starts from", () => {
    expect(meshBodyOf(doc, { kind: "face", bodyId: mesh.body, faceId: 0 })).toEqual({ id: mesh.body, name: "Scan" });
    expect(meshBodyOf(doc, { kind: "body", bodyId: mesh.body })).not.toBeNull();
    expect(meshBodyOf(doc, { kind: "body", bodyId: "b1" })).toBeNull();
    expect(meshBodyOf(doc, { kind: "plane", plane: "xy" })).toBeNull();
    const chosen = [{ kind: "body", bodyId: "b1" }, { kind: "face", bodyId: mesh.body, faceId: 0 }, { kind: "plane", plane: "xy" }] as const;
    expect(withoutMeshBodies(doc, chosen)).toEqual([chosen[0], chosen[2]]);
    expect(withoutMeshBodies(solid, chosen)).toBe(chosen);
  });

  it("are kept from every function but measuring and the mesh step itself", () => {
    expect(["fillet", "combine", "move", "pressPull", "constructionPlane"].map(refusesMeshBodies)).toEqual([true, true, true, true, true]);
    expect(["measure", "meshImport", null].map(refusesMeshBodies)).toEqual([false, false, false]);
  });

  it("have their own mark in the tree", () => {
    const text = { origin: "", planes: { xy: "", xz: "", yz: "" }, axes: { x: "", y: "", z: "" }, sketches: "", bodies: "" };
    const rows = buildTree({ doc, steps: [], expanded: new Set(["component:root", "folder:bodies"]), text }).filter((r) => r.kind === "body");
    expect(rows.map((r) => [r.bodyId, r.mesh])).toEqual([["b1", undefined], ["b2", undefined], [mesh.body, true]]);
  });
});
