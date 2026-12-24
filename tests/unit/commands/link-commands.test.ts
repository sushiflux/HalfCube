// The commands of a part from a file (commands/builtin-link.ts): what they answer, that each is one undo step or none, who holds the model while the list of a new
// state is open, and the two ways a step can be red in it.
import { describe, expect, it } from "vitest";
import { directLinks, linkOf, linksOf, partMark } from "../../../app/src/document/links.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { FileService } from "../../../app/src/commands/workspace.ts";
import { LINK_COMMANDS, type SourceFile, type TakeOverStep } from "../../../app/src/files/link-types.ts";
import { hostDocument, linkedDocument, partFile } from "../../fixtures/links/linked-document.ts";
import { newer, sourceOf, withStep } from "../../fixtures/links/source.ts";
import { okResult, setup, undoDepth, type FakeEngineOptions } from "./helpers.ts";

const L = linkedDocument();
const file = partFile();
const changed = sourceOf(newer(file, (d) => withStep(d, "f13", { name: "Anders" })));

function start(source: SourceFile | null, doc: HalfCubeDocument = L.doc, options: FakeEngineOptions = {}) {
  const s = setup(options);
  s.store.load(doc);
  const never = () => Promise.reject(new Error("not asked for"));
  const files: FileService = { newDocument: never, open: never, save: never, saveAs: never, importFile: never, pickProject: () => Promise.resolve(source) };
  s.commands.workspace.provideFiles(files);
  return s;
}
type Ready = Extract<TakeOverStep, { kind: "ready" }>;

describe("linkedPart.insert", () => {
  it("puts the chosen file in as one undo step, named like the file", async () => {
    const { commands, store } = start(sourceOf(file, "Bein v2.hcube"), hostDocument());
    const done = okResult<{ component: string; occurrence: string }>(await commands.run(LINK_COMMANDS.insert, {}));
    expect(done).toMatchObject({ cancelled: false, facts: { bodies: 3 }, notes: { alreadyHere: [], otherState: null } });
    expect(store.getSnapshot().components.find((c) => c.id === done.component)!.name).toBe("Bein v2");
    expect(linkOf(store.getSnapshot(), done.component)).toMatchObject({ file: "Bein v2.hcube" });
    expect(undoDepth(store)).toBe(1);
    expect(commands.workspace.claimBlock).toBeNull();
  });

  it("answers a refusal with its reason, and changes nothing; so does no choice", async () => {
    const { commands, store } = start(sourceOf({ ...file, documentId: "doc-tisch" }), hostDocument());
    const before = store.getSnapshot();
    expect(await commands.run(LINK_COMMANDS.insert, {})).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "itself", refusal: { reason: "itself" } } } });
    expect(store.getSnapshot()).toBe(before);
    const none = start(null, hostDocument());
    expect(okResult(await none.commands.run(LINK_COMMANDS.insert, { parent: "root", name: "Bein" }))).toEqual({ cancelled: true });
    expect(none.store.canUndo).toBe(false);
  });

  it("puts it into the active component, and never into a linked part", async () => {
    const { commands, store } = start(sourceOf({ ...file, documentId: "doc-rad" }, "Rad.hcube"));
    store.activateComponent("h6");
    const { occurrence } = okResult<{ occurrence: string }>(await commands.run(LINK_COMMANDS.insert, {}));
    expect(store.getSnapshot().occurrences!.find((o) => o.id === occurrence)!.in).toBe("h6");
    expect(await commands.run(LINK_COMMANDS.insert, { parent: L.part })).toMatchObject({ ok: false, error: { details: { reason: "linked" } } });
  });

  it("is not there without a way to choose files", async () => {
    const s = setup();
    expect(await s.commands.run(LINK_COMMANDS.insert, {})).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "needs_file_service" } } });
  });
});

describe("linkedPart.takeOver", () => {
  it("answers with the report and changes nothing until it is accepted, which is one undo step", async () => {
    const { commands, store, model } = start(changed);
    const before = store.getSnapshot();
    const step = okResult<Ready>(await commands.run(LINK_COMMANDS.takeOver, { component: L.part }, { source: "ui" }));
    expect(step).toMatchObject({ kind: "ready", report: { state: "newer", file: "Bein.hcube" } });
    expect(store.getSnapshot()).toBe(before);
    expect(model.getModelView().purpose).toBe("preview");
    // The window claims the model itself.
    const release = commands.workspace.claimDialog("linkedPart");
    expect(release).not.toBeNull();
    release!();
    expect(step.accept()).toEqual({ kind: "done", component: L.part });
    expect(undoDepth(store)).toBe(1);
    store.undo();
    expect(store.getSnapshot()).toBe(before);
  });

  it("holds the model for a caller that is no window, until it is decided", async () => {
    const { commands, store } = start(changed);
    const step = okResult<Ready>(await commands.run(LINK_COMMANDS.takeOver, { component: L.part }, { source: "test" }));
    expect(commands.workspace.claimBlock).toEqual({ kind: "dialog", dialog: "linkedPart" });
    expect(await commands.run("parameter.add", { name: "Neu", value: "1 mm" })).toMatchObject({ ok: false, error: { code: "busy" } });
    step.cancel();
    expect(commands.workspace.claimBlock).toBeNull();
    expect(store.canUndo).toBe(false);
  });

  it("answers no choice, the same state and a refusal as steps", async () => {
    const run = async (source: SourceFile | null, doc?: HalfCubeDocument) => okResult(await start(source, doc).commands.run(LINK_COMMANDS.takeOver, { component: L.part }, { source: "ui" }));
    expect(await run(null)).toEqual({ kind: "cancelled" });
    const source = sourceOf(file);
    const now = { ...L.doc, links: linksOf(L.doc).map((l) => ({ ...l, digest: source.digest })) };
    expect(await run(source, now)).toEqual({ kind: "same", file: "Bein.hcube" });
    expect(await run(changed, { ...L.doc, rollbackBefore: L.id("f1") })).toEqual({ kind: "refused", refusal: { reason: "marker", name: "Bein" } });
  });

  it("is refused for something inside a part before a file is asked for", async () => {
    const { commands } = start(changed);
    expect(await commands.run(LINK_COMMANDS.takeOver, { component: L.id("h3") })).toMatchObject({ ok: false, error: { details: { reason: "linked" } } });
  });

  const problem = { code: "kernel_failed", message: "Not built (test)." } as const;

  it("refuses a state with a step that is built in the file and fails here", async () => {
    const { commands, store, model } = start(changed, L.doc, { stepProblem: (f) => (f.id === L.id("f2") && store.getSnapshot() === before && model.getModelView().revision > 0 && asked ? problem : null) });
    const before = store.getSnapshot();
    let asked = false;
    await model.sync.refresh();
    asked = true;
    const answer = okResult(await commands.run(LINK_COMMANDS.takeOver, { component: L.part }, { source: "ui" }));
    expect(answer).toEqual({ kind: "refused", refusal: { reason: "step_failed", step: "Extrusion1", message: problem.message } });
    expect(store.getSnapshot()).toBe(before);
    expect(commands.workspace.claimBlock).toBeNull();
  });

  it("names a step that is red in the file as well, and takes the state", async () => {
    let asked = false;
    const { commands, model } = start(changed, L.doc, { stepProblem: (f) => (asked && (f.id === L.id("f2") || f.id === "f2") ? problem : null) });
    await model.sync.refresh();
    asked = true;
    const step = okResult<Ready>(await commands.run(LINK_COMMANDS.takeOver, { component: L.part }, { source: "ui" }));
    expect(step.report.failing).toEqual({ count: 1, names: ["Extrusion1"] });
    expect(step.accept().kind).toBe("done");
  });

  it("says when the engine does not answer, and changes nothing", async () => {
    const { commands, store } = start(changed, L.doc, { crash: new Set(["model.sync"]) });
    const before = store.getSnapshot();
    expect(okResult(await commands.run(LINK_COMMANDS.takeOver, { component: L.part }, { source: "ui" }))).toMatchObject({ kind: "failed", error: expect.any(Error) });
    expect(store.getSnapshot()).toBe(before);
  });
});

describe("linkedPart.detach", () => {
  it("lets go of the file in one undo step, and the part can be changed", async () => {
    const { commands, store } = start(null);
    const before = store.getSnapshot();
    expect(okResult(await commands.run(LINK_COMMANDS.detach, { component: L.part }))).toEqual({ stillLinked: { count: 0, names: [] } });
    expect(directLinks(store.getSnapshot())).toEqual([]);
    expect(undoDepth(store)).toBe(1);
    okResult(await commands.run("parameter.set", { id: `q${partMark(L.part)!}7`, value: "70 mm" }));
    store.undo();
    store.undo();
    expect(store.getSnapshot()).toBe(before);
  });

  it("is refused for a component that has no link", async () => {
    const { commands } = start(null);
    expect(await commands.run(LINK_COMMANDS.detach, { component: "h1" })).toMatchObject({ ok: false, error: { code: "refused", details: { refusal: { reason: "not_linked", component: "h1" } } } });
  });
});
