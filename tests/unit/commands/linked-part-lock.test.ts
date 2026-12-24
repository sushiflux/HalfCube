// The same commands against a linked part with the question before the command left out (linked-policy.ts always says yes): the lock of the document store alone keeps the
// part as it is, so a command or a dialog that forgets to ask, or one written later, cannot change it.
import { describe, expect, it, vi } from "vitest";
import type { LinkedRefusal } from "../../../app/src/document/link-lock.ts";
import { COMMAND_CASES } from "../../fixtures/links/linked-commands.ts";
import { linkedDocument } from "../../fixtures/links/linked-document.ts";
import { partContent } from "../../fixtures/links/part-content.ts";
import { okResult, setup } from "./helpers.ts";

vi.mock("../../../app/src/commands/linked-policy.ts", () => ({ linkedPolicy: () => null }));

describe("without asking first", () => {
  const cases = COMMAND_CASES.filter((c) => c.outcome === "locked" && !c.askOnly).map((c) => [`${c.command}${c.about ? ` (${c.about})` : ""}`, c] as const);
  it.each(cases)("%s", async (_title, c) => {
    const l = (c.document ?? linkedDocument)();
    const { store, commands } = setup();
    store.load(l.doc);
    if (c.first) okResult(await commands.run(...c.first));
    const before = store.getSnapshot();
    const answer = await commands.run(c.command, c.params!(l));
    const said = answer.ok ? null : (answer.error.details?.["linked"] as LinkedRefusal | undefined);
    // Either the lock said no, or something else had before.
    expect(said?.component ?? (c.earlier ? l.part : null)).toBe(l.part);
    expect(store.getSnapshot()).toBe(before);
    expect(partContent(store.getSnapshot(), l.part)).toBe(partContent(l.doc, l.part));
    expect(store.grouping).toBe(false);
  });
});

it("a sketch of the part that was opened all the same takes no change", async () => {
  const l = linkedDocument();
  const { store, commands } = setup();
  store.load(l.doc);
  okResult(await commands.run("sketch.edit", { sketch: l.id("f1") }));
  for (const [command, params] of [
    ["sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 10 } }],
    ["sketch.dimension.set", { dimension: l.id("d2"), value: "50 mm" }],
    ["sketch.remove", { ids: [l.id("l3")] }],
  ] as const) {
    const answer = await commands.run(command, params);
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "linked" } } });
    expect(partContent(store.getSnapshot(), l.part)).toBe(partContent(l.doc, l.part));
  }
});

it("what a command did to other things before it was refused is taken back with it", async () => {
  const l = linkedDocument();
  const { store, commands } = setup();
  store.load(l.doc);
  const before = store.getSnapshot();
  // The free body comes first, the one of the part after it.
  const answer = await commands.run("body.setMaterial", { bodies: ["b8", l.id("b1")], material: "x7" });
  expect(answer).toMatchObject({ ok: false, error: { details: { reason: "linked" } } });
  expect(store.getSnapshot()).toBe(before);
  expect(store.canUndo).toBe(false);
});
