// Every command of the program against a linked part (tests/fixtures/links/linked-commands.ts), as the user runs it: what would change the part is refused with the reason
// and leaves the document as it is, what belongs to the document around it works, is one undo step, and leaves the part as it was.
import { describe, expect, it } from "vitest";
import { lockedPart, type LinkedRefusal } from "../../../app/src/document/link-lock.ts";
import { linkOf } from "../../../app/src/document/links.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { COMMAND_CASES, type CommandCase } from "../../fixtures/links/linked-commands.ts";
import { linkedDocument, type Linked } from "../../fixtures/links/linked-document.ts";
import { partContent } from "../../fixtures/links/part-content.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const title = (c: CommandCase): string => `${c.command}${c.about ? ` (${c.about})` : ""}`;
const cases = (outcome: CommandCase["outcome"]) => COMMAND_CASES.filter((c) => c.outcome === outcome).map((c) => [title(c), c] as const);

async function start(c: CommandCase, l: Linked = (c.document ?? linkedDocument)()) {
  const s = setup();
  s.store.load(l.doc);
  if (c.first) okResult(await s.commands.run(...c.first));
  return { ...s, l, before: s.store.getSnapshot() };
}

it("the list has every command of the program and no other", () => {
  const known = setup().commands.list().map((c) => c.id);
  expect([...new Set(COMMAND_CASES.map((c) => c.command))].sort()).toEqual([...known].sort());
  expect(COMMAND_CASES.filter((c) => (c.outcome === "own") !== (c.params === undefined)).map(title)).toEqual([]);
});

describe("refused with the reason, and nothing is changed", () => {
  it.each(cases("locked"))("%s", async (_title, c) => {
    const { store, commands, l, before } = await start(c);
    const answer = await commands.run(c.command, c.params!(l));
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "linked", linked: { component: l.part, name: "Bein" } } } });
    expect(store.getSnapshot()).toBe(before);
    expect(store.grouping).toBe(false);
  });
});

describe("free, and the part stays as it was", () => {
  it.each(cases("free").filter(([, c]) => c.askOnly))("%s: the answer before it is yes", async (_title, c) => {
    const { commands, l } = await start(c);
    expect(commands.linkedRefusal(c.command, c.params!(l))).toBeNull();
  });

  it.each(cases("free").filter(([, c]) => !c.askOnly && c.command !== "component.delete"))("%s", async (_title, c) => {
    const { store, commands, l, before } = await start(c);
    expect(commands.linkedRefusal(c.command, c.params!(l))).toBeNull();
    const depth = undoDepth(store);
    okResult(await commands.run(c.command, c.params!(l)));
    const after = store.getSnapshot();
    expect(documentProblems(after)).toEqual([]);
    expect(partContent(after, l.part)).toBe(partContent(before, l.part));
    expect(linkOf(after, l.part)).toEqual(linkOf(before, l.part));
    // One step when it changed something; without a change undo and redo have nothing to do here.
    const steps = after === before ? 0 : 1;
    expect(undoDepth(store)).toBe(depth + steps);
    for (let i = 0; i < steps; i++) store.undo();
    expect(store.getSnapshot()).toBe(before);
    for (let i = 0; i < steps; i++) store.redo();
    expect(store.getSnapshot()).toBe(after);
  });

  it("component.delete takes the part, its places, its joints and its link in one step", async () => {
    const { store, commands, l, before } = await start({ command: "component.delete", outcome: "free" });
    okResult(await commands.run("component.delete", { component: l.part }));
    const after = store.getSnapshot();
    expect(documentProblems(after)).toEqual([]);
    expect(after).not.toHaveProperty("links");
    expect(after).not.toHaveProperty("joints");
    expect([...after.components, ...after.timeline, ...after.occurrences!].filter((x) => x.id === l.part || lockedPart(before, x.id) !== null)).toEqual([]);
    store.undo();
    expect(store.getSnapshot()).toBe(before);
  });
});

describe("the answer before the command", () => {
  const l = linkedDocument();
  const ask = (command: string, params: object): LinkedRefusal | null => {
    const s = setup();
    s.store.load(l.doc);
    return s.commands.linkedRefusal(command, params);
  };

  it("names the part and what the command is about", () => {
    expect(ask("body.rename", { body: l.id("b1"), name: "x" })).toEqual({ what: "content", component: l.part, name: "Bein", id: l.id("b1") });
  });

  it("is a no for a command it does not know, as soon as it names something of the part", () => {
    expect(ask("something.new", { list: [{ deep: l.id("f1") }] })).not.toBeNull();
    expect(ask("something.new", { list: [{ deep: "f4" }] })).toBeNull();
  });

  it("takes no word of the user for a thing of the part", () => {
    expect(ask("timeline.rename", { step: "f4", name: l.id("f1") })).toBeNull();
    expect(ask("something.new", { target: l.id("f99") })).toBeNull();
  });

  it("does not take the number of a drawing for a component that is called the same", () => {
    expect(ask("drawing.setTitle", { id: "z1", number: l.part })).toBeNull();
  });

  it("is no question in a document without linked parts", () => {
    const s = setup();
    expect(s.commands.linkedRefusal("body.delete", { bodies: ["bbpz1"] })).toBeNull();
  });
});

it("a copy of a linked part, made independent, is a part of the document and can be changed", async () => {
  const { commands, store, l } = await start({ command: "", outcome: "free" });
  const { component } = okResult<{ component: string }>(await commands.run("occurrence.makeIndependent", { occurrence: l.places[0] }));
  const doc = store.getSnapshot();
  expect(linkOf(doc, component)).toBeUndefined();
  const body = doc.components.find((c) => c.id === component)!.bodies[0]!;
  expect(body.material).toBeDefined();
  expect(body.material).not.toBe(l.id("x9"));
  okResult(await commands.run("body.rename", { body: body.id, name: "Eigenes" }));
  const own = doc.parameters.filter((p) => !l.doc.parameters.some((q) => q.id === p.id)).map((p) => p.name);
  expect(own).toEqual(["Breite_2", "Hoehe_2"]);
  okResult(await commands.run("parameter.set", { id: doc.parameters.find((p) => p.name === "Breite_2")!.id, value: "70 mm" }));
  expect(partContent(store.getSnapshot(), l.part)).toBe(partContent(l.doc, l.part));
});

it("a material of the part on another body is a copy of the document, made once and with the appearance it has", async () => {
  const { commands, store, l } = await start({ command: "", outcome: "free" });
  const material = (body: string) => store.getSnapshot().components.flatMap((c) => c.bodies).find((b) => b.id === body)!.material;
  okResult(await commands.run("body.setMaterial", { bodies: ["b2"], material: l.id("x9") }));
  const copy = store.getSnapshot().materials!.find((m) => m.id === material("b2"))!;
  expect(copy).toMatchObject({ name: "Eiche", density: 0.7 });
  expect(lockedPart(store.getSnapshot(), copy.id)).toBeNull();
  expect(lockedPart(store.getSnapshot(), copy.appearance!)).toBeNull();
  okResult(await commands.run("body.setMaterial", { bodies: ["b8"], material: l.id("x9") }));
  expect(material("b8")).toBe(copy.id);
  expect(store.getSnapshot().materials).toHaveLength(3);
  expect(store.getSnapshot().appearances).toHaveLength(3);
});
