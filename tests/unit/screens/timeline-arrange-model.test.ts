// The timeline's playback, layout and arranging as pure functions (screens/main/timeline-play-model.ts, timeline-layout.ts, timeline-arrange-model.ts): where
// each playback button puts the marker, what a run waits for, the tempo, which items the track shows with groups, where a dragged step lands, the keys of
// Alt + arrow, and the sentences of a refused move or group in both languages.
import { describe, expect, it } from "vitest";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import type { Translate } from "../../../app/src/i18n/core.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { makeGroup } from "../../../app/src/model/timeline-groups.ts";
import { checkMove, dropText, groupRefusalText, groupWhy, moveRefusalText } from "../../../app/src/screens/main/timeline-arrange-model.ts";
import { beforeOfGap, groupCount, keyGap, keyGapOfGroup, layoutGroupOf, layoutTimeline, nearestGap } from "../../../app/src/screens/main/timeline-layout.ts";
import { answerIsForMarker, nextSpeed, playCheck, playCheckShown, playTargets, runLeavesStep, stepDelay, stepSeconds } from "../../../app/src/screens/main/timeline-play-model.ts";
import type { TimelineStep } from "../../../app/src/screens/main/timeline-model.ts";
import { planMove } from "../../../app/src/model/timeline-edit.ts";
import { fixture } from "../model/timeline-fixture.ts";

const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const en: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);
const ids = ["a", "b", "c"];

describe("the playback buttons", () => {
  it("each button names the step it puts the marker before, and none where the marker already is", () => {
    expect(playTargets(ids, 3)).toEqual({ first: "a", back: "c", forward: undefined, last: undefined });
    expect(playTargets(ids, 0)).toEqual({ first: undefined, back: undefined, forward: "b", last: null });
    expect(playTargets(ids, 1)).toEqual({ first: "a", back: "a", forward: "c", last: null });
    // One step on from the last-but-one position goes to the end.
    expect(playTargets(ids, 2)).toMatchObject({ forward: null });
    expect(playTargets([], 0)).toEqual({ first: undefined, back: undefined, forward: undefined, last: undefined });
  });

  it("the tempo cycles 1, 2, 0.5 and the step takes 0.8 seconds at 1", () => {
    expect([nextSpeed(1), nextSpeed(2), nextSpeed(0.5)]).toEqual([2, 0.5, 1]);
    expect([stepDelay(1), stepDelay(2), stepDelay(0.5)]).toEqual([800, 400, 1600]);
    expect(stepSeconds(1)).toBe(0.8);
  });

  it("a run waits for the answer of the step the marker passed, goes on after a built one and stops at a failed one", () => {
    const states: Record<string, "ok" | "error" | "rolledBack" | "suppressed"> = { a: "ok", b: "error", c: "rolledBack" };
    const of = (id: string) => (states[id] ? { state: states[id] } : undefined);
    expect(playCheck(ids, 0, of)).toEqual({ kind: "ok" });
    expect(playCheck(ids, 1, of)).toEqual({ kind: "ok" });
    expect(playCheck(ids, 2, of)).toEqual({ kind: "failed", id: "b" });
    expect(playCheck(ids, 3, of)).toEqual({ kind: "waiting" });
    expect(playCheck(ids, 1, () => undefined)).toEqual({ kind: "waiting" });
    expect(playCheck(ids, 1, () => ({ state: "suppressed" }))).toEqual({ kind: "ok" });
  });

  it("a run does not read the answer of the place before: after a jump to the start the old end state (all built) is waited out", () => {
    // The answers the engine gives for a marker at 0, 1 and at the end of [a, b, c] (b fails where it is built).
    const answer = (marker: number): ((id: string) => { state: "ok" | "error" | "rolledBack" } | undefined) => {
      const built: Record<string, "ok" | "error"> = { a: "ok", b: "error", c: "ok" };
      return (id) => ({ state: ids.indexOf(id) >= marker ? "rolledBack" : built[id]! });
    };
    const end = answer(3);
    // The marker went to the start and the shown answer is still the end state: waiting, not "ok" at the start and not the failure of b.
    expect(playCheckShown(ids, 0, end)).toEqual({ kind: "waiting" });
    expect(playCheckShown(ids, 1, end)).toEqual({ kind: "waiting" });
    expect(playCheckShown(ids, 2, end)).toEqual({ kind: "waiting" });
    // The answer for the place comes in: now the check decides.
    expect(playCheckShown(ids, 0, answer(0))).toEqual({ kind: "ok" });
    expect(playCheckShown(ids, 1, answer(1))).toEqual({ kind: "ok" });
    expect(playCheckShown(ids, 2, answer(2))).toEqual({ kind: "failed", id: "b" });
    // The marker moved on and the answer is the one of the place before.
    expect(playCheckShown(ids, 1, answer(0))).toEqual({ kind: "waiting" });
    expect(playCheckShown(ids, 2, answer(1))).toEqual({ kind: "waiting" });
    // The end: the last step built.
    expect(playCheckShown(ids, 3, answer(3))).toEqual({ kind: "ok" });
    expect(answerIsForMarker(ids, 3, answer(2))).toBe(false);
    expect(answerIsForMarker([], 0, () => undefined)).toBe(true);
    // Steps the answer does not name yet are waited for.
    expect(playCheckShown(ids, 1, () => undefined)).toEqual({ kind: "waiting" });
  });

  it("a run leaves one undo step only when the marker ends elsewhere than it began, never after Esc", () => {
    expect(runLeavesStep("end", "b", null)).toBe(true);
    expect(runLeavesStep("pause", null, "c")).toBe(true);
    expect(runLeavesStep("fail", null, "b")).toBe(true);
    expect(runLeavesStep("end", null, null)).toBe(false);
    expect(runLeavesStep("pause", "b", "b")).toBe(false);
    expect(runLeavesStep("cancel", null, "c")).toBe(false);
  });
});

const step = (featureId: string, state: TimelineStep["state"] = "ok"): TimelineStep => ({ featureId, kind: "extrude", glyph: "extrude", label: featureId, state, subSteps: [] }) as unknown as TimelineStep;

describe("the layout of the track with groups", () => {
  const steps = ["a", "b", "c", "d", "e"].map((id) => step(id));
  const groups = [{ id: "g1", name: "G", steps: ["b", "c", "d"] }];

  it("shows loose steps and one item per group, with its members", () => {
    const items = layoutTimeline(steps, groups, new Set(), 5);
    expect(items.map((i) => (i.kind === "step" ? i.member.step.featureId : `group:${i.group.id}`))).toEqual(["a", "group:g1", "e"]);
    const g = items[1];
    expect(g?.kind === "group" && { first: g.group.first, last: g.group.last, open: g.group.open, n: g.group.members.length, inside: g.group.markerInside }).toEqual({ first: 1, last: 3, open: false, n: 3, inside: false });
    expect(layoutGroupOf(items, 2)?.id).toBe("g1");
    expect(layoutGroupOf(items, 0)).toBeUndefined();
  });

  it("counts built steps while the marker stands inside, and collects the failed built ones", () => {
    const bad = ["a", "b", "c", "d", "e"].map((id) => step(id, id === "b" || id === "d" ? "error" : "ok"));
    const items = layoutTimeline(bad, groups, new Set(["g1"]), 3);
    const g = items[1]?.kind === "group" ? items[1].group : undefined;
    expect(g).toMatchObject({ open: true, markerInside: true, built: 2 });
    // d lies behind the marker: it is not built, so it does not count as failed.
    expect(g?.failed.map((s) => s.featureId)).toEqual(["b"]);
    expect(groupCount(g!)).toEqual({ built: 2, total: 3, partial: true });
    const whole = layoutTimeline(bad, groups, new Set(), 5)[1];
    expect(whole?.kind === "group" && groupCount(whole.group)).toEqual({ built: 3, total: 3, partial: false });
  });

  it("leaves out a group whose steps are not in the list", () => {
    expect(layoutTimeline(steps, [{ id: "g9", name: "X", steps: ["zz"] }], new Set(), 5)).toHaveLength(5);
  });
});

describe("where a dragged step lands, and the keys", () => {
  it("lands in the gap nearest to the pointer, the first of two that are equally near", () => {
    const gaps = [{ position: 0, x: 0 }, { position: 1, x: 40 }, { position: 2, x: 80 }];
    expect(nearestGap(gaps, 55)?.position).toBe(1);
    expect(nearestGap(gaps, 60)?.position).toBe(1);
    expect(nearestGap(gaps, 61)?.position).toBe(2);
    expect(nearestGap([], 5)).toBeNull();
    expect(beforeOfGap(ids, 1)).toBe("b");
    expect(beforeOfGap(ids, 3)).toBeNull();
  });

  const steps = ["a", "b", "c", "d", "e"].map((id) => step(id));
  const items = layoutTimeline(steps, [{ id: "g1", name: "G", steps: ["b", "c"] }], new Set(), 5);

  it("Alt + arrow moves a loose step one item: over a folded group as a whole", () => {
    expect(keyGap(items, 0, 1)).toBe(3);
    expect(keyGap(items, 3, -1)).toBe(1);
    expect(keyGap(items, 0, -1)).toBeNull();
    expect(keyGap(items, 4, 1)).toBeNull();
    expect(keyGap(items, 3, 1)).toBe(5);
  });

  it("Alt + arrow on a member of a group moves it one place inside, or tries to leave it at the border", () => {
    expect(keyGap(items, 1, 1)).toBe(3);
    expect(keyGap(items, 2, -1)).toBe(1);
    expect(keyGap(items, 1, -1)).toBe(0);
  });

  it("a group moves as a whole over its neighbours", () => {
    expect(keyGapOfGroup(items, "g1", 1)).toBe(4);
    expect(keyGapOfGroup(items, "g1", -1)).toBe(0);
    expect(keyGapOfGroup(items, "zz", 1)).toBeNull();
  });
});

describe("the sentences of a refused move or group", () => {
  const doc = fixture();

  it("name both steps by their names, in German and English", () => {
    const needs = planMove(doc, ["f2"], "f1");
    expect(!needs.ok && moveRefusalText(de, doc, needs.refusal)).toBe("„Extrusion1“ baut auf „Skizze1“ auf und kann nicht davor stehen.");
    expect(!needs.ok && moveRefusalText(en, doc, needs.refusal)).toBe("“Extrusion1” builds on “Skizze1” and cannot stand before it.");
    const needed = planMove(doc, ["f1"], "f4");
    expect(!needed.ok && moveRefusalText(de, doc, needed.refusal)).toBe("„Extrusion1“ baut auf „Skizze1“ auf, deshalb kann „Skizze1“ nicht dahinter stehen.");
  });

  it("tell the owner what to do when the marker is not at the end", () => {
    const store = new DocumentStore(doc);
    store.commit({ ...doc, rollbackBefore: "f4" });
    const check = checkMove(de, store.getSnapshot(), ["f5"], "f1");
    expect(check).toEqual({ ok: false, text: "Schiebe die Marke ans Ende (Menü: „Marke ans Ende“), dann lässt sich umordnen.", blocker: null });
  });

  it("checkMove: allowed, the same place, or refused with the blocker", () => {
    expect(checkMove(de, doc, ["f5", "f6", "f7"], "f1")).toEqual({ ok: true, same: false });
    expect(checkMove(de, doc, ["f7"], null)).toEqual({ ok: true, same: true });
    expect(checkMove(de, doc, ["f2"], "f1")).toMatchObject({ ok: false, blocker: "f1" });
  });

  it("dropText says where releasing puts the step, that it stays, or why not", () => {
    expect(dropText(de, doc, ["f4"], null, "Extrusion2")).toBe("Loslassen legt „Extrusion2“ ans Ende.");
    expect(dropText(de, doc, ["f5", "f6", "f7"], "f1", "3 Schritte gewählt")).toBe("Loslassen legt „3 Schritte gewählt“ an den Anfang.");
    expect(dropText(de, doc, ["f4"], "f5", "Extrusion2")).toBe("„Extrusion2“ bleibt an ihrer Stelle.");
    expect(dropText(de, doc, ["f5"], "f4", "Skizze3")).toBe("Loslassen legt „Skizze3“ zwischen „Skizze2“ und „Extrusion2“ ab.");
    expect(dropText(de, doc, ["f2"], "f1", "Extrusion1")).toContain("baut auf");
  });

  it("group sentences: not next to each other names the step in between", () => {
    expect(groupWhy(de, doc, ["f1", "f3"])).toBe("Gruppieren geht nur mit Schritten, die in der Zeitleiste nebeneinander stehen: zwischen „Skizze1“ und „Skizze2“ steht noch „Extrusion1“.");
    expect(groupWhy(en, doc, ["f1", "f3"])).toContain("between “Skizze1” and “Skizze2” stands “Extrusion1”");
    expect(groupWhy(de, doc, ["f1"])).toContain("mindestens zwei");
    expect(groupWhy(de, doc, ["f1", "f2"])).toBeNull();
    const store = new DocumentStore(doc);
    makeGroup(store, ["f1", "f2"], { name: "Basis" });
    const inGroup = groupWhy(de, store.getSnapshot(), ["f2", "f3"]);
    expect(inGroup).toBe("„Extrusion1“ gehört schon zur Gruppe „Basis“. Eine Gruppe kann keine Gruppe enthalten.");
    expect(groupRefusalText(en, doc, { reason: "too_few" })).toContain("at least two");
  });
});
