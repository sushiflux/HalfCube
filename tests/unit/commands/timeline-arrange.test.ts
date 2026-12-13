// The commands that arrange the timeline: timeline.move, timeline.group, timeline.renameGroup and timeline.ungroup. Parameters, answers, refusals with their
// reason, exactly one undo step per call, and that they wait while a sketch is open or a gesture's undo group is open.
import { describe, expect, it } from "vitest";
import { fixture } from "../model/timeline-fixture.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

function loaded() {
  const s = setup();
  s.store.load(fixture());
  return s;
}
const order = (s: ReturnType<typeof loaded>) => s.store.getSnapshot().timeline.map((f) => f.id);

describe("timeline.move", () => {
  it("moves a block as one undo step and answers what changed", async () => {
    const s = loaded();
    const base = undoDepth(s.store);
    expect(okResult(await s.commands.run("timeline.move", { steps: ["f5", "f6", "f7"], before: "f1" }))).toEqual({ steps: ["f5", "f6", "f7"], before: "f1", changed: true, firstChanged: "f5" });
    expect(order(s)).toEqual(["f5", "f6", "f7", "f1", "f2", "f3", "f4"]);
    expect(undoDepth(s.store)).toBe(base + 1);
    s.store.undo();
    expect(order(s)).toEqual(["f1", "f2", "f3", "f4", "f5", "f6", "f7"]);
  });

  it("answers refused with the reason and the steps, and changes nothing", async () => {
    const s = loaded();
    const before = s.store.getSnapshot();
    const answer = await s.commands.run("timeline.move", { steps: ["f2"], before: "f1" });
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "needs_step", id: "f2", blocker: "f1" } } });
    expect(answer.ok ? "" : answer.error.message).toContain("Extrusion1");
    expect(answer.ok ? "" : answer.error.message).toContain("Skizze1");
    expect(s.store.getSnapshot()).toBe(before);
    expect(await s.commands.run("timeline.move", { steps: ["zz"] })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("changes nothing when the steps already stand there, and refuses with the marker in the way", async () => {
    const s = loaded();
    const base = undoDepth(s.store);
    expect(okResult(await s.commands.run("timeline.move", { steps: ["f7"] }))).toMatchObject({ changed: false });
    expect(undoDepth(s.store)).toBe(base);
    await s.commands.run("timeline.rollTo", { before: "f4" });
    expect(await s.commands.run("timeline.move", { steps: ["f5"], before: "f1" })).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "marker_not_at_end" } } });
  });

  it("checks its parameters and waits while a gesture is open", async () => {
    const s = loaded();
    expect(await s.commands.run("timeline.move", {})).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await s.commands.run("timeline.move", { steps: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    const group = s.store.beginGroup();
    expect(await s.commands.run("timeline.move", { steps: ["f5", "f6", "f7"], before: "f1" })).toMatchObject({ ok: false, error: { code: "busy" } });
    group.close();
  });
});

describe("timeline.group, timeline.renameGroup, timeline.ungroup", () => {
  it("groups, renames and ungroups, each one undo step", async () => {
    const s = loaded();
    const base = undoDepth(s.store);
    const made = okResult<{ group: string; name: string; steps: string[] }>(await s.commands.run("timeline.group", { steps: ["f2", "f1"], name: "Basis" }));
    expect(made).toMatchObject({ name: "Basis", steps: ["f1", "f2"] });
    expect(okResult(await s.commands.run("timeline.renameGroup", { group: made.group, name: "Grund" }))).toEqual({ name: "Grund", changed: true });
    expect(okResult(await s.commands.run("timeline.ungroup", { group: made.group }))).toEqual({ name: "Grund", steps: ["f1", "f2"] });
    expect(undoDepth(s.store)).toBe(base + 3);
    expect(s.store.getSnapshot().stepGroups).toBeUndefined();
  });

  it("gives the default name in English when none is given", async () => {
    const s = loaded();
    expect(okResult(await s.commands.run("timeline.group", { steps: ["f1", "f2"] }))).toMatchObject({ name: "Group1" });
  });

  it("refuses with the reason: not neighbours, a group inside a group, a taken name", async () => {
    const s = loaded();
    const apart = await s.commands.run("timeline.group", { steps: ["f1", "f3"] });
    expect(apart).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "not_adjacent", between: "f2" } } });
    expect(apart.ok ? "" : apart.error.message).toContain("Extrusion1");
    await s.commands.run("timeline.group", { steps: ["f1", "f2"], name: "A" });
    expect(await s.commands.run("timeline.group", { steps: ["f2", "f3"] })).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "in_group" } } });
    expect(await s.commands.run("timeline.group", { steps: ["f3", "f4"], name: "a" })).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(await s.commands.run("timeline.group", { steps: ["f3", "f4"], name: "Skizze3" })).toMatchObject({ ok: false, error: { code: "refused" } });
  });

  it("checks its parameters and answers not_found for a group that is not there", async () => {
    const s = loaded();
    expect(await s.commands.run("timeline.group", { steps: ["f1"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await s.commands.run("timeline.renameGroup", { group: "zz", name: "A" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await s.commands.run("timeline.ungroup", { group: "zz" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});
