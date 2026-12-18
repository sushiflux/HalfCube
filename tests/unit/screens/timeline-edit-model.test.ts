// What the menus, the marker and the delete question show (screens/main/timeline-edit-model.ts) and how the timeline and the tree rows show
// a step that is switched off or lies behind the rollback marker: the entries and why one is off, the look of a step from the engine's
// answer, where a dragged marker lands, the keys of the marker, the draft step going to the marker, and the bodies the tree does not list.
import { describe, expect, it } from "vitest";
import type { Problem, StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { planDelete } from "../../../app/src/model/timeline-edit.ts";
import { buildTimeline, type TimelineText } from "../../../app/src/screens/main/timeline-model.ts";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import type { ContentLanguage as Language } from "../../../app/src/i18n/registry.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import { bodyIsBuilt, deleteSummary, dependentsText, editBlockReason, editEntries, hasLostInput, isGroupKey, lineAboveEntry, markerIndexAt, markerKey, markerPosition, markerStepAt, renameBlockReason, stepLook, type DependentsText, type RepairInfo } from "../../../app/src/screens/main/timeline-edit-model.ts";
import { buildTree, type TreeText } from "../../../app/src/screens/main/tree-model.ts";
import { fixture } from "../model/timeline-fixture.ts";

const idle = { sketchOpen: false, commandRunning: false };
const ok = (featureId: string): StepStatus => ({ featureId, state: "ok", cached: false, ms: 0 });
const status = (featureId: string, state: StepStatus["state"], origin?: string): StepStatus => ({
  featureId,
  state,
  cached: false,
  ms: 0,
  ...(origin ? { problem: { code: "upstream_suppressed", message: "x", refs: [origin] } } : {}),
});

describe("the entries of the menu", () => {
  it("a step has rename, suppress, both marker entries and delete, with the groups separated", () => {
    const entries = editEntries(fixture(), { kind: "step", stepId: "f2" }, idle);
    expect(entries.map((e) => e.action)).toEqual(["rename", "suppress", "rollBefore", "rollEnd", "delete"]);
    expect(entries.map((e) => e.separatorAbove)).toEqual([false, true, false, false, true]);
    expect(entries.map((e) => e.destructive)).toEqual([false, false, false, false, true]);
    expect(entries.every((e) => e.reason === null || e.action === "rollEnd")).toBe(true);
    // The marker is at the end already, so "Marke ans Ende" has nothing to do.
    expect(entries.find((e) => e.action === "rollEnd")?.reason).toBe("MarkerEnd");
  });

  it("turns suppress into its opposite for a step that is switched off itself, not for one that only follows", () => {
    const doc = { ...fixture(), timeline: fixture().timeline.map((f) => (f.id === "f2" ? { ...f, suppressed: true as const } : f)) };
    expect(editEntries(doc, { kind: "step", stepId: "f2" }, idle).map((e) => e.action)).toContain("unsuppress");
    expect(editEntries(doc, { kind: "step", stepId: "f3" }, idle).map((e) => e.action)).toContain("suppress");
  });

  it("says the marker is already before the step, and that it is at the end", () => {
    const doc = { ...fixture(), rollbackBefore: "f4" };
    const entries = editEntries(doc, { kind: "step", stepId: "f4" }, idle);
    expect(entries.find((e) => e.action === "rollBefore")?.reason).toBe("MarkerHere");
    expect(entries.find((e) => e.action === "rollEnd")?.reason).toBeNull();
    expect(editEntries(doc, { kind: "step", stepId: "f5" }, idle).find((e) => e.action === "rollBefore")?.reason).toBeNull();
  });

  it("keeps the entries that change what is built off while a sketch is open or a step runs, but not the rename of an open sketch", () => {
    const sketchOpen = editEntries(fixture(), { kind: "step", stepId: "f1" }, { sketchOpen: true, commandRunning: false });
    expect(sketchOpen.map((e) => [e.action, e.reason])).toEqual([
      ["rename", null],
      ["suppress", "SketchOpen"],
      ["rollBefore", "SketchOpen"],
      ["rollEnd", "SketchOpen"],
      ["delete", "SketchOpen"],
    ]);
    const running = editEntries(fixture(), { kind: "step", stepId: "f1" }, { sketchOpen: false, commandRunning: true });
    expect(running.every((e) => e.reason === "StepRunning")).toBe(true);
  });

  it("a body has the rename of the body, the switch of its step and the delete, and no marker entries", () => {
    const entries = editEntries(fixture(), { kind: "body", bodyId: "b1", stepId: "f2" }, idle);
    expect(entries.map((e) => e.action)).toEqual(["rename", "suppress", "delete"]);
  });

  it("is empty for a step the document does not have", () => {
    expect(editEntries(fixture(), { kind: "step", stepId: "zz" }, idle)).toEqual([]);
  });
});

describe("why editing waits", () => {
  it("an open sketch comes first, then a running step, else nothing waits", () => {
    expect(editBlockReason({ sketchOpen: true, commandRunning: false })).toBe("SketchOpen");
    expect(editBlockReason({ sketchOpen: true, commandRunning: true })).toBe("SketchOpen");
    expect(editBlockReason({ sketchOpen: false, commandRunning: true })).toBe("StepRunning");
    expect(editBlockReason(idle)).toBeNull();
  });

  it("is the reason the menu gives for the entries that change what is built, so the Delete key and the marker say the same as the menu", () => {
    for (const block of [{ sketchOpen: true, commandRunning: false }, { sketchOpen: false, commandRunning: true }, { sketchOpen: true, commandRunning: true }, idle]) {
      const entries = editEntries(fixture(), { kind: "step", stepId: "f3" }, block);
      const reason = editBlockReason(block);
      const reasons = ["delete", "suppress", "rollBefore", "rollEnd"].map((action) => [action, entries.find((e) => e.action === action)!.reason]);
      // While something blocks, every one of these entries gives that reason. Without a block none is off, except the marker entry that has
      // nothing to do (the marker is at the end already).
      expect(reasons).toEqual(
        reason === null
          ? [["delete", null], ["suppress", null], ["rollBefore", null], ["rollEnd", "MarkerEnd"]]
          : [["delete", reason], ["suppress", reason], ["rollBefore", reason], ["rollEnd", reason]],
      );
    }
  });
});

describe("why renaming waits (the F2 key and the entry “Umbenennen”)", () => {
  it("only a running step waits it, an open sketch does not", () => {
    expect(renameBlockReason({ sketchOpen: false, commandRunning: true })).toBe("StepRunning");
    expect(renameBlockReason({ sketchOpen: true, commandRunning: true })).toBe("StepRunning");
    expect(renameBlockReason({ sketchOpen: true, commandRunning: false })).toBeNull();
    expect(renameBlockReason(idle)).toBeNull();
  });

  it("is the reason the menu gives the entry, so F2 refuses exactly where the entry is off", () => {
    for (const block of [idle, { sketchOpen: true, commandRunning: false }, { sketchOpen: false, commandRunning: true }, { sketchOpen: true, commandRunning: true }]) {
      for (const target of [{ kind: "step", stepId: "f3" }, { kind: "body", bodyId: "b1", stepId: "f2" }] as const) {
        expect(editEntries(fixture(), target, block).find((e) => e.action === "rename")?.reason).toBe(renameBlockReason(block));
      }
    }
  });
});

describe("the texts that count the steps that build on a step", () => {
  const translate = (language: Language) => (key: MessageKey, params?: Record<string, string | number>) => formatMessage(lookup(catalogues[language], key), params);
  const texts = (language: Language, text: DependentsText, count: number) => dependentsText(translate(language), text, "Extrusion1", count);

  it("say 1 step in the singular, in both languages and for all four texts", () => {
    expect(texts("de", "suppressOn", 1)).toBe("„Extrusion1“ ist unterdrückt, ebenso 1 Schritt, der darauf aufbaut");
    expect(texts("de", "deleteTitle", 1)).toBe("„Extrusion1“ und 1 abhängigen Schritt löschen?");
    expect(texts("de", "deleteTitleBody", 1)).toBe("Körper „Extrusion1“ und 1 abhängigen Schritt löschen?");
    expect(texts("de", "deleteDone", 1)).toBe("Gelöscht: Extrusion1 und 1 abhängiger Schritt");
    expect(texts("en", "suppressOn", 1)).toBe("“Extrusion1” is suppressed, and so is 1 step that builds on it");
    expect(texts("en", "deleteTitle", 1)).toBe("Delete “Extrusion1” and 1 step that depends on it?");
    expect(texts("en", "deleteTitleBody", 1)).toBe("Delete the body “Extrusion1” and 1 step that depends on it?");
    expect(texts("en", "deleteDone", 1)).toBe("Deleted: Extrusion1 and 1 step that depends on it");
  });

  it("keep the plural for 2 and more, with the number in it", () => {
    expect(texts("de", "suppressOn", 2)).toBe("„Extrusion1“ ist unterdrückt, ebenso 2 Schritte, die darauf aufbauen");
    expect(texts("de", "deleteTitle", 3)).toBe("„Extrusion1“ und 3 abhängige Schritte löschen?");
    expect(texts("de", "deleteTitleBody", 3)).toBe("Körper „Extrusion1“ und 3 abhängige Schritte löschen?");
    expect(texts("de", "deleteDone", 12)).toBe("Gelöscht: Extrusion1 und 12 abhängige Schritte");
    expect(texts("en", "suppressOn", 2)).toBe("“Extrusion1” is suppressed, and so are 2 steps that build on it");
    expect(texts("en", "deleteTitle", 3)).toBe("Delete “Extrusion1” and 3 steps that depend on it?");
    expect(texts("en", "deleteTitleBody", 3)).toBe("Delete the body “Extrusion1” and 3 steps that depend on it?");
    expect(texts("en", "deleteDone", 12)).toBe("Deleted: Extrusion1 and 12 steps that depend on it");
  });

  it("have no number in the text for no dependent step", () => {
    expect(texts("en", "suppressOn", 0)).toBe("“Extrusion1” is suppressed");
    expect(texts("en", "deleteTitle", 0)).toBe("Delete “Extrusion1”?");
    expect(texts("en", "deleteTitleBody", 0)).toBe("Delete the body “Extrusion1”?");
    expect(texts("en", "deleteDone", 0)).toBe("Deleted: Extrusion1");
    expect(texts("de", "deleteTitle", 0)).toBe("„Extrusion1“ löschen?");
  });

  it("never print “1 steps”, “1 Schritte” or a number left unbound", () => {
    for (const language of ["de", "en"] as const) {
      for (const text of ["suppressOn", "deleteTitle", "deleteTitleBody", "deleteDone"] as const) {
        for (const count of [0, 1, 2, 5]) {
          const line = texts(language, text, count);
          expect(line).not.toMatch(/\{\w+\}/);
          expect(line).not.toMatch(/\b1 (steps|Schritte)\b/);
        }
      }
    }
  });
});

describe("the repair entry “Neu wählen”", () => {
  const failed = (code: Problem["code"], over: Partial<StepStatus> = {}): Pick<StepStatus, "state" | "problem"> => ({
    state: "error",
    problem: { code, message: "x", reference: { step: "f7", field: "face", kind: "face", body: "b2", name: "f6:end" } },
    ...over,
  });
  const lost = (over: Partial<RepairInfo> = {}): RepairInfo => ({ status: failed("reference_lost"), repickable: true, ...over });

  it("comes right after the error entry for a step whose face is lost or ambiguous, apart from the rest by a line", () => {
    for (const code of ["reference_lost", "reference_ambiguous"] as const) {
      const entries = editEntries(fixture(), { kind: "step", stepId: "f7" }, idle, lost({ status: failed(code) }));
      expect(entries.map((e) => e.action)).toEqual(["showError", "repick", "rename", "suppress", "rollBefore", "rollEnd", "delete"]);
      expect(entries.map((e) => e.separatorAbove)).toEqual([false, false, true, true, false, false, true]);
      expect(entries[1]).toEqual({ action: "repick", reason: null, destructive: false, separatorAbove: false });
    }
  });

  it("also covers the older face_not_found and an area the sketch lost (profile_not_found), the two cases the dialog offers the same button for", () => {
    for (const code of ["face_not_found", "profile_not_found"] as const) {
      expect(editEntries(fixture(), { kind: "step", stepId: "f2" }, idle, lost({ status: failed(code) })).map((e) => e.action)).toContain("repick");
    }
  });

  it("also covers a body an earlier step took out of the result (body_ended): the dialog of the step chooses another body", () => {
    expect(hasLostInput(failed("body_ended"))).toBe(true);
    expect(editEntries(fixture(), { kind: "step", stepId: "f7" }, idle, lost({ status: failed("body_ended") })).map((e) => e.action)).toContain("repick");
  });

    it("is not there for any other state: a step that works, one that failed for another reason, one that only builds on a failed step, a step that is not built", () => {
    const others: Pick<StepStatus, "state" | "problem">[] = [
      { state: "ok" },
      { state: "warning", problem: { code: "reference_lost", message: "x" } },
      failed("result_invalid"),
      failed("upstream_failed"),
      failed("join_disjoint"),
      { state: "suppressed", problem: { code: "upstream_suppressed", message: "x", refs: ["f1"] } },
      { state: "rolledBack" },
    ];
    for (const status of others) {
      expect(hasLostInput(status)).toBe(false);
      expect(editEntries(fixture(), { kind: "step", stepId: "f7" }, idle, { status, repickable: true }).map((e) => e.action)).not.toContain("repick");
    }
    expect(hasLostInput(undefined)).toBe(false);
    expect(editEntries(fixture(), { kind: "step", stepId: "f7" }, idle, { status: undefined, repickable: true }).map((e) => e.action)).not.toContain("repick");
  });

  it("is not there for a kind of step that cannot choose again, and the menu is the old one without repair information", () => {
    expect(editEntries(fixture(), { kind: "step", stepId: "f3" }, idle, lost({ repickable: false })).map((e) => e.action)).toEqual(["showError", "rename", "suppress", "rollBefore", "rollEnd", "delete"]);
    expect(editEntries(fixture(), { kind: "step", stepId: "f7" }, idle)).toEqual(editEntries(fixture(), { kind: "step", stepId: "f7" }, idle, undefined));
    expect(editEntries(fixture(), { kind: "step", stepId: "f7" }, idle)[0]?.action).toBe("rename");
  });

  it("stays in the menu but does nothing while a sketch is open or a step runs, and says why", () => {
    expect(editEntries(fixture(), { kind: "step", stepId: "f7" }, { sketchOpen: true, commandRunning: false }, lost()).find((e) => e.action === "repick")).toMatchObject({ reason: "SketchOpen" });
    expect(editEntries(fixture(), { kind: "step", stepId: "f7" }, { sketchOpen: false, commandRunning: true }, lost()).find((e) => e.action === "repick")).toMatchObject({ reason: "StepRunning" });
  });

  it("a body row gets it for the step that failed on the body, first, without the marker entries", () => {
    const entries = editEntries(fixture(), { kind: "body", bodyId: "b2", stepId: "f6" }, idle, lost());
    expect(entries.map((e) => e.action)).toEqual(["showError", "repick", "rename", "suppress", "delete"]);
    expect(entries.map((e) => e.separatorAbove)).toEqual([false, false, true, true, true]);
  });
});

describe("the entry “Fehler anzeigen”", () => {
  const status = (state: StepStatus["state"], code: Problem["code"] = "kernel_failed"): Pick<StepStatus, "state" | "problem"> => ({ state, problem: { code, message: "x" } });
  const actions = (stepId: string, repair?: RepairInfo) => editEntries(fixture(), { kind: "step", stepId }, idle, repair).map((e) => e.action);

  it("is the first entry of a step that failed, whatever the reason, and apart from the rest by a line", () => {
    for (const code of ["kernel_failed", "join_disjoint", "upstream_failed", "result_invalid"] as const) {
      const entries = editEntries(fixture(), { kind: "step", stepId: "f7" }, idle, { status: status("error", code), repickable: false });
      expect(entries.map((e) => e.action)).toEqual(["showError", "rename", "suppress", "rollBefore", "rollEnd", "delete"]);
      expect(entries.map((e) => e.separatorAbove)).toEqual([false, true, true, false, false, true]);
      expect(entries[0]).toEqual({ action: "showError", reason: null, destructive: false, separatorAbove: false });
    }
  });

  it("is there for a body row too (for the step that failed on the body), and not for a step that works, only warns or is not built", () => {
    expect(editEntries(fixture(), { kind: "body", bodyId: "b2", stepId: "f6" }, idle, { status: status("error"), repickable: false }).map((e) => e.action)).toEqual(["showError", "rename", "suppress", "delete"]);
    for (const state of ["ok", "warning", "suppressed", "rolledBack", "skipped"] as const) expect(actions("f7", { status: status(state), repickable: true })).not.toContain("showError");
    // An error without a problem has nothing to show.
    expect(actions("f7", { status: { state: "error" }, repickable: true })).not.toContain("showError");
    expect(actions("f7")).not.toContain("showError");
  });

  it("is never off: it works while a sketch is open or a step runs, because it changes nothing", () => {
    for (const block of [{ sketchOpen: true, commandRunning: false }, { sketchOpen: false, commandRunning: true }]) {
      expect(editEntries(fixture(), { kind: "step", stepId: "f7" }, block, { status: status("error"), repickable: false })[0]).toMatchObject({ action: "showError", reason: null });
    }
  });
});

describe("the lines between the entries of a menu", () => {
  const entriesOf = (stepId: string, repair?: RepairInfo) => editEntries(fixture(), { kind: "step", stepId }, idle, repair);
  /** Where a line is drawn in a menu: the indexes of the entries it stands above. */
  const linesOf = (entries: ReturnType<typeof entriesOf>, separatorFirst: boolean) => entries.flatMap((e, i) => (lineAboveEntry(i, e, separatorFirst) ? [i] : []));

  it("a menu that has an entry of its own first (a sketch, a body) has a line above the first editing entry, whatever that entry is", () => {
    const plain = entriesOf("f3");
    expect(plain[0]?.separatorAbove).toBe(false);
    // The first editing entry "Umbenennen" says no line of its own, yet it must be set apart from the entry of the menu above it.
    expect(lineAboveEntry(0, plain[0]!, true)).toBe(true);
    expect(linesOf(plain, true)).toEqual([0, 1, 4]);
  });

  it("also above the error entry that comes first, and above the rest that follows the repair", () => {
    const repair: RepairInfo = { status: { state: "error", problem: { code: "reference_lost", message: "x" } }, repickable: true };
    const entries = entriesOf("f7", repair);
    expect(entries.slice(0, 2).map((e) => e.action)).toEqual(["showError", "repick"]);
    expect(linesOf(entries, true)).toEqual([0, 2, 3, 6]);
  });

  it("a menu of its own (the step menu of an extrusion) has no line above its first entry", () => {
    expect(lineAboveEntry(0, entriesOf("f3")[0]!, false)).toBe(false);
    expect(linesOf(entriesOf("f3"), false)).toEqual([1, 4]);
  });

  it("every later entry has a line exactly where it begins a group", () => {
    const entries = entriesOf("f3");
    for (const separatorFirst of [true, false]) {
      const later = entries.map((e, i) => lineAboveEntry(i, e, separatorFirst)).slice(1);
      expect(later).toEqual(entries.map((e) => e.separatorAbove).slice(1));
    }
  });
});

describe("the look of a step", () => {
  it("is suppressed, naming whether the step is switched off itself and which step causes it otherwise", () => {
    const doc = { ...fixture(), timeline: fixture().timeline.map((f) => (f.id === "f2" ? { ...f, suppressed: true as const } : f)) };
    expect(stepLook(doc, status("f2", "suppressed"))).toEqual({ kind: "suppressed", own: true, origin: null });
    expect(stepLook(doc, status("f3", "suppressed", "f2"))).toEqual({ kind: "suppressed", own: false, origin: "f2" });
    expect(stepLook(doc, status("f4", "suppressed"))).toEqual({ kind: "suppressed", own: false, origin: null });
  });

  it("is rolledBack behind the marker and nothing for every other state", () => {
    const doc = fixture();
    expect(stepLook(doc, status("f5", "rolledBack"))).toEqual({ kind: "rolledBack" });
    for (const state of ["ok", "warning", "error", "skipped"] as const) expect(stepLook(doc, status("f1", state))).toBeNull();
    expect(stepLook(doc, undefined)).toBeNull();
  });

  it("a body is listed unless the step that makes it is not built", () => {
    expect(bodyIsBuilt("ok")).toBe(true);
    expect(bodyIsBuilt(undefined)).toBe(true);
    expect(bodyIsBuilt("error")).toBe(true);
    expect(bodyIsBuilt("suppressed")).toBe(false);
    expect(bodyIsBuilt("rolledBack")).toBe(false);
  });
});

describe("the marker", () => {
  it("lands in the gap nearest to the pointer: the number of steps whose middle is left of it", () => {
    const centres = [10, 30, 50, 70];
    expect(markerIndexAt(0, centres)).toBe(0);
    expect(markerIndexAt(10, centres)).toBe(0);
    expect(markerIndexAt(11, centres)).toBe(1);
    expect(markerIndexAt(40, centres)).toBe(2);
    expect(markerIndexAt(500, centres)).toBe(4);
    expect(markerIndexAt(5, [])).toBe(0);
  });

  it("maps a position to the step it stands before and back", () => {
    const ids = ["a", "b", "c"];
    expect(markerStepAt(ids, 0)).toBe("a");
    expect(markerStepAt(ids, 2)).toBe("c");
    expect(markerStepAt(ids, 3)).toBeNull();
    expect(markerPosition(ids, "b")).toBe(1);
    expect(markerPosition(ids, null)).toBe(3);
    expect(markerPosition(ids, "zz")).toBe(3);
  });

  it("is moved by the arrows one step, by Home and End to the ends, and stays in range", () => {
    expect(markerKey("ArrowLeft", 3, 5)).toBe(2);
    expect(markerKey("ArrowRight", 3, 5)).toBe(4);
    expect(markerKey("ArrowLeft", 0, 5)).toBe(0);
    expect(markerKey("ArrowRight", 5, 5)).toBe(5);
    expect(markerKey("Home", 3, 5)).toBe(0);
    expect(markerKey("End", 3, 5)).toBe(5);
    expect(markerKey("a", 3, 5)).toBeNull();
  });
});

describe("the delete question", () => {
  it("lists steps, bodies and analyses by their names, never ids", () => {
    const doc = { ...fixture(), analyses: [{ id: "a1", name: "Zebra 1", kind: "zebra" as const, visible: true, target: { kind: "faces" as const, faces: [{ body: "b1", face: "f2:end" }] }, stripes: 12, angle: 0, direction: "u" as never }] };
    const plan = planDelete(doc as never, ["f2"]);
    if (!plan.ok) throw new Error("refused");
    expect(deleteSummary(doc as never, plan.impact)).toEqual({ requested: ["Extrusion1"], dependents: ["Skizze2", "Extrusion2"], removedBodies: ["Körper1"], changedBodies: [], analyses: ["Zebra 1"] });
  });
});

describe("the rows", () => {
  const text: TimelineText = {
    line: "Linie",
    construction: "Hilfslinie",
    rectangle: "Rechteck",
    circle: "Kreis",
    shape: (kind, n) => `${kind} ${n}`,
    constructionNamed: (name) => name,
    dimension: () => "d",
    constraint: () => "c",
  };
  const treeText: TreeText = { origin: "Ursprung", planes: { xy: "XY", xz: "XZ", yz: "YZ" }, axes: { x: "X", y: "Y", z: "Z" }, sketches: "Skizzen", bodies: "Körper" };

  it("a timeline step carries its look only when it has one", () => {
    const doc = { ...fixture(), rollbackBefore: "f5" };
    const steps = doc.timeline.map((f) => (["f5", "f6", "f7"].includes(f.id) ? status(f.id, "rolledBack") : ok(f.id)));
    const rows = buildTimeline(doc, steps, text);
    expect(rows.map((r) => r.look?.kind ?? null)).toEqual([null, null, null, null, "rolledBack", "rolledBack", "rolledBack"]);
    expect(rows.find((r) => r.featureId === "f1")).not.toHaveProperty("look");
  });

  it("a draft step is shown at the marker, where the new step will go, and at the end without one", () => {
    const doc = fixture();
    const draft = { featureId: "f99", label: "Extrusion9" };
    expect(buildTimeline(doc, [], text, draft).map((r) => r.featureId)).toEqual(["f1", "f2", "f3", "f4", "f5", "f6", "f7", "f99"]);
    expect(buildTimeline({ ...doc, rollbackBefore: "f5" }, [], text, draft).map((r) => r.featureId)).toEqual(["f1", "f2", "f3", "f4", "f99", "f5", "f6", "f7"]);
    expect(buildTimeline({ ...doc, rollbackBefore: "f5" }, [], text, draft).find((r) => r.featureId === "f99")?.draft).toBe(true);
  });

  it("the tree does not list a body whose step is not built, and a sketch row has its look", () => {
    const doc = fixture();
    const expanded = new Set(["component:root", "folder:sketches", "folder:bodies"]);
    const all = buildTree({ doc, steps: doc.timeline.map((f) => ok(f.id)), expanded, text: treeText });
    expect(all.filter((r) => r.kind === "body").map((r) => r.bodyId)).toEqual(["b1", "b2"]);
    const rolled = doc.timeline.map((f) => (["f6", "f7"].includes(f.id) ? status(f.id, "rolledBack") : ok(f.id)));
    const behind = buildTree({ doc, steps: rolled, expanded, text: treeText });
    expect(behind.filter((r) => r.kind === "body").map((r) => r.bodyId)).toEqual(["b1"]);
    const off = doc.timeline.map((f) => (f.id === "f1" ? status(f.id, "suppressed") : f.id === "f2" ? status(f.id, "suppressed", "f1") : ok(f.id)));
    const suppressed = buildTree({ doc, steps: off, expanded, text: treeText });
    expect(suppressed.filter((r) => r.kind === "body").map((r) => r.bodyId)).toEqual(["b2"]);
    expect(suppressed.find((r) => r.id === "sketch:f1")?.look).toEqual({ kind: "suppressed", own: false, origin: null });
    expect(suppressed.find((r) => r.id === "sketch:f3")).not.toHaveProperty("look");
  });
});

describe("the grouping key", () => {
  const key = (over: Partial<Parameters<typeof isGroupKey>[0]> = {}): Parameters<typeof isGroupKey>[0] => ({ key: "g", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, defaultPrevented: false, ...over });

  it("is Ctrl + G (or Cmd + G), nothing else", () => {
    expect(isGroupKey(key(), false)).toBe(true);
    expect(isGroupKey(key({ key: "G" }), false)).toBe(true);
    expect(isGroupKey(key({ ctrlKey: false, metaKey: true }), false)).toBe(true);
    expect(isGroupKey(key({ ctrlKey: false }), false)).toBe(false);
    expect(isGroupKey(key({ shiftKey: true }), false)).toBe(false);
    expect(isGroupKey(key({ altKey: true }), false)).toBe(false);
    expect(isGroupKey(key({ key: "h" }), false)).toBe(false);
    expect(isGroupKey(key({ defaultPrevented: true }), false)).toBe(false);
  });

  it("is not Ctrl + G typed into a field (the rename field of a step, an input, a textarea or an editable element)", () => {
    expect(isGroupKey(key(), true)).toBe(false);
  });
});
