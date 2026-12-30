// What the interface says about a part from a file: its sign, the rows of the take-over list, the sentences of a refusal, and how its steps sit in the timeline.
import { describe, expect, it } from "vitest";
import type { LinkRefusal, TakeOverLoss, TakeOverReport } from "../../../app/src/files/link-types.ts";
import type { PartFile, PartFileState, TakeOverAllResult } from "../../../app/src/files/link-watch.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { alreadyLinked, copyInstead, doubtRows, fileStateText, linkedFileCounts, linkedPartHolding, linkedPartInfo, linkFailure, openingFocus, reportRows, signText, summaryRows, unavailableText, windowWarning } from "../../../app/src/screens/main/linked-part-model.ts";
import { markerSteps, positionPastParts, positionsInParts, timelinePartsOf } from "../../../app/src/screens/main/timeline-parts.ts";
import { hostDocument, linkedDocument, partFile } from "../../fixtures/links/linked-document.ts";

const t = makeState("de").t;
const none = { count: 0, names: [] };
const report = (more: Partial<TakeOverReport> = {}): TakeOverReport => ({
  state: "newer",
  file: "Bein.hcube",
  bodies: { changed: { count: 1, names: ["Stift"] }, added: none, removed: none },
  innerParts: 0,
  losses: [],
  failing: none,
  ...more,
});
const keys = (r: TakeOverReport, joints = true): string[] => reportRows(t, r, { joints }).map((row) => row.key);

describe("the part a thing belongs to", () => {
  const { doc, part, id } = linkedDocument();

  it("is named with its file, from the component and from anything inside it", () => {
    expect(linkedPartInfo(doc, part)).toMatchObject({ component: part, file: "Bein.hcube", state: "ok", outer: null });
    expect(linkedPartHolding(doc, id("f2"))?.component).toBe(part);
    expect(linkedPartHolding(doc, "f4")).toBeNull();
    expect(linkedPartInfo(doc, "h1")).toBeNull();
  });

  it("is known again when the same project is read once more", () => {
    const file = partFile();
    const link = doc.links![0]!;
    expect(alreadyLinked(doc, { doc: file, digest: link.digest })).toMatchObject({ component: part, state: null });
    expect(alreadyLinked(doc, { doc: { documentId: file.documentId, nextId: link.counter + 1 }, digest: "other" })?.state).toBe("older");
    expect(alreadyLinked(doc, { doc: { documentId: file.documentId, nextId: link.counter - 1 }, digest: "other" })?.state).toBe("newer");
    expect(alreadyLinked(hostDocument(), { doc: file, digest: link.digest })).toBeNull();
  });
});

describe("the list of a newer state", () => {
  it("says that all connections hold only where there are some and none loses anything", () => {
    expect(keys(report())).toEqual(["changed", "holds"]);
    expect(keys(report(), false)).toEqual(["changed"]);
  });

  it("names the lamps that lose their place or their target, one by name and several by count", () => {
    const lamp = (kind: "lampSeat" | "lampTarget", id: string, name: string): TakeOverLoss => ({ kind, lamp: id, name });
    const rows = reportRows(t, report({ losses: [lamp("lampSeat", "z1", "Unten"), lamp("lampTarget", "z2", "Oben"), lamp("lampTarget", "z3", "Seite")] }), { joints: true });
    expect(rows.slice(1).map((r) => [r.key, r.title, r.sub])).toEqual([
      ["lampSeat", "Leuchte „Unten“ verliert ihre Stelle", undefined],
      ["lampTarget", "2 Leuchten verlieren ihr Ziel", "Oben, Seite"],
      // Lamps are no connections: all of those still hold.
      ["holds", "Alle Verbindungen halten", undefined],
    ]);
  });

  it.each(["jointReference", "jointDeleted", "jointLink"] as const)("names a connection that loses something (%s) and does not say that all hold", (kind) => {
    const loss = { kind, joint: "j1", name: "Halter", ...(kind === "jointReference" ? { side: "a" } : {}) } as TakeOverLoss;
    const rows = reportRows(t, report({ losses: [loss] }), { joints: true });
    expect(rows.map((row) => row.key)).toEqual(["changed", kind]);
    expect(rows[1]).toMatchObject({ tone: "warn" });
    expect(rows[1]!.title).toContain("Halter");
  });

  it("names a connection once when both of its sides are lost, and counts several", () => {
    const side = (joint: string, name: string, at: "a" | "b"): TakeOverLoss => ({ kind: "jointReference", joint, name, side: at });
    expect(reportRows(t, report({ losses: [side("j1", "Eins", "a"), side("j1", "Eins", "b")] }), { joints: true })[1]!.sub).toBeUndefined();
    expect(reportRows(t, report({ losses: [side("j1", "Eins", "a"), side("j2", "Zwei", "a")] }), { joints: true })[1]!.sub).toBe("Eins, Zwei");
  });

  it("tells an analysis that goes from one that only loses its target", () => {
    const analysis = (deleted?: true): TakeOverLoss => ({ kind: "analysis", analysis: "a1", name: "Schnitt", ...(deleted ? { deleted } : {}) });
    const title = (loss: TakeOverLoss): string => reportRows(t, report({ losses: [loss] }), { joints: false })[1]!.title;
    expect(title(analysis(true))).toBe(t("main.linkedPart.analysisGone", { name: "Schnitt" }));
    expect(title(analysis())).toBe(t("main.linkedPart.analysisLoses", { name: "Schnitt" }));
  });

  it("is not empty when no body measures differently", () => {
    const same = { changed: none, added: none, removed: none };
    expect(keys(report({ bodies: same }), false)).toEqual(["shape"]);
    expect(keys(report({ bodies: same, state: "sameContent" }), false)).toEqual([]);
  });

  it("warns for an older state and for another project only", () => {
    expect(windowWarning(t, "newer")).toBeNull();
    expect(windowWarning(t, "older")).not.toBeNull();
    expect(windowWarning(t, "otherProject")).not.toBeNull();
  });
});

describe("why a file cannot be a part's file", () => {
  const refusals: LinkRefusal[] = [
    { reason: "itself" },
    { reason: "circle", through: [] },
    { reason: "circle", through: ["A.hcube"] },
    { reason: "unsafe_name", file: "a:b.hcube" },
    { reason: "too_many_links", actual: 3, allowed: 2 },
    { reason: "marker", name: "Bein" },
    { reason: "not_linked", component: "h1" },
    { reason: "step_failed", step: "Extrusion", message: "engine words" },
  ];

  it.each(refusals)("has whole sentences and a code ($reason)", (refusal) => {
    const failure = linkFailure(t, "de", hostDocument(), "takeOver", "Bein", refusal);
    expect(failure.code).toBe("HC-FILE-022");
    expect(failure.headline).toContain("Bein");
    const text = failure.details.map((block) => ("text" in block ? block.text : "")).join(" ");
    expect(text).not.toMatch(/\{\w+\}|main\.linkedPart/);
    expect(text.length).toBeGreaterThan(20);
  });

  it("offers the copy where only the connection is the trouble", () => {
    expect(refusals.filter(copyInstead).map((r) => r.reason)).toEqual(["itself", "circle", "circle", "unsafe_name", "too_many_links"]);
  });
});

describe("its steps in the timeline", () => {
  const { doc, part, id } = linkedDocument();
  const parts = timelinePartsOf(doc);
  const ids = doc.timeline.map((f) => f.id);

  it("belong to the part, the document's own steps do not", () => {
    expect(parts.get(id("f2"))).toMatchObject({ component: part, file: "Bein.hcube" });
    expect(parts.has("f4")).toBe(false);
    expect(timelinePartsOf(hostDocument()).size).toBe(0);
  });

  it("are passed by the marker as a whole", () => {
    const inside = positionsInParts(ids, parts);
    const first = ids.findIndex((x) => parts.has(x));
    expect(inside.has(first)).toBe(false);
    expect(inside.has(first + 1)).toBe(true);
    const end = first + parts.size;
    expect(positionPastParts(first, first + 1, inside)).toBe(end);
    expect(positionPastParts(end, end - 1, inside)).toBe(first);
  });

  it("count as one step for playing and the step buttons", () => {
    const filter = { ids, component: null } as unknown as Parameters<typeof markerSteps>[1];
    const walked = markerSteps(doc, filter).ids;
    expect(walked.filter((x) => parts.has(x))).toHaveLength(1);
    expect(walked.length).toBe(ids.length - parts.size + 1);
    expect(markerSteps(hostDocument(), filter)).toBe(filter);
  });
});

describe("things to look at after a take-over", () => {
  const doubts: NonNullable<TakeOverReport["doubts"]> = [
    { kind: "selectionSet", id: "w1", name: "Zapfen", things: [{ before: "Zapfen", after: "Deckel" }, { before: "Zapfen", after: "Deckel" }] },
    { kind: "joint", id: "j1", name: "Tür", things: [{ after: "Scharnier" }] },
  ];

  it("says what each pointed at before and points at now, each sentence once", () => {
    const rows = doubtRows(t, report({ doubts }));
    expect(rows.map((r) => r.title)).toEqual(["Auswahlsatz „Zapfen“", "Verbindung „Tür“"]);
    expect(rows[0]!.lines).toEqual(["zeigte auf „Zapfen“, jetzt auf „Deckel“"]);
    expect(rows[1]!.lines).toEqual(["zeigte ins Leere, jetzt auf „Scharnier“"]);
    expect(doubtRows(t, report())).toEqual([]);
  });

  it("does not say that all connections hold above them", () => {
    expect(keys(report({ doubts }))).toEqual(["changed"]);
  });
});

describe("what is known about the file of a part", () => {
  const { doc, part } = linkedDocument();
  const at = Date.now();
  const file = (state: PartFileState): PartFile => ({ ...state, component: part, file: "Bein.hcube" });
  const files = (state: PartFileState) => new Map([[part, file(state)]]);
  const quiet: PartFileState[] = [
    { state: "unseen", why: "notYet" },
    { state: "unseen", why: "unconfirmed" },
    { state: "unseen", why: "network" },
    { state: "current", at },
    { state: "unreachable", at },
    { state: "unreadable", at, systemCode: "EACCES" },
    { state: "damaged", at },
    { state: "otherProject", at },
    { state: "refused", at, why: "link" },
  ];

  it("calls for attention only when there is a new state or the file is gone", () => {
    for (const state of quiet) expect(linkedPartInfo(doc, part, files(state))).toMatchObject({ state: "ok", watch: { state: state.state } });
    expect(linkedPartInfo(doc, part, files({ state: "newer", at }))?.state).toBe("newer");
    expect(linkedPartInfo(doc, part, files({ state: "onlineOnly", at }))?.state).toBe("newer");
    expect(linkedPartInfo(doc, part, files({ state: "missing", at }))?.state).toBe("missing");
    expect(linkedFileCounts(doc, files({ state: "newer", at })).newer.map((p) => p.component)).toEqual([part]);
    expect(linkedFileCounts(doc, files({ state: "current", at }))).toEqual({ newer: [], missing: [] });
  });

  it("has a sentence of its own for every state, with the time where there is one", () => {
    const states: PartFileState[] = [
      ...quiet,
      { state: "unseen", why: "drive" },
      { state: "unseen", why: "cloud" },
      { state: "unseen", why: "link" },
      { state: "unseen", why: "busy" },
      { state: "unseen", why: "nowhere" },
      { state: "newer", at },
      { state: "onlineOnly", at, modifiedAt: at },
      { state: "missing", at },
      { state: "refused", at, why: "name" },
      { state: "refused", at, why: "notAFile" },
    ];
    const texts = states.map((state) => fileStateText(t, "de", file(state)).text);
    expect(new Set(texts).size).toBe(states.length);
    for (const text of texts) expect(text).not.toMatch(/Verknüpf|\{|\}/);
    expect(fileStateText(t, "de", file({ state: "newer", at, modifiedAt: at })).text).toMatch(/gespeichert heute, \d\d:\d\d\./);
    expect(fileStateText(t, "de", file({ state: "current", at })).text).toMatch(/Nachgesehen heute, \d\d:\d\d\./);
  });

  it("says at the sign which file it is and whether the new state is only in the cloud", () => {
    expect(signText(t, linkedPartInfo(doc, part, files({ state: "newer", at }))!)).toBe("Neuer Stand da: Bein.hcube. Ein Klick holt ihn.");
    expect(signText(t, linkedPartInfo(doc, part, files({ state: "onlineOnly", at }))!)).toContain("nur in der Cloud");
    expect(signText(t, linkedPartInfo(doc, part, files({ state: "missing", at }))!)).toBe("Datei nicht gefunden: Bein.hcube");
  });

  it("sums up a run over all parts, with why one was not fetched", () => {
    const result: TakeOverAllResult = { taken: [part], unchanged: [], left: [], failed: [{ component: part, reason: { kind: "noFile", file: file({ state: "missing", at }) } }], stopped: "user" };
    const rows = summaryRows(t, "de", doc, result, [part]);
    expect(rows.map((r) => r.key)).toEqual(["taken", "failed", "cloud", "stopped"]);
    expect(rows[1]!.lines[0]).toContain("Datei nicht gefunden.");
  });
});

describe("the keyboard when a window of a part appears", () => {
  const main = { disabled: false };
  const close = { name: "close" };

  it("goes to the main button, and to the closing one where that cannot be pressed", () => {
    expect(openingFocus({ tagName: "BODY" }, main, close)).toBe(main);
    expect(openingFocus({ tagName: "BUTTON" }, main, close)).toBe(main);
    expect(openingFocus(null, { disabled: true }, close)).toBe(close);
    expect(openingFocus(null, undefined, close)).toBe(close);
  });

  it("stays where somebody types or chooses a value", () => {
    for (const active of [{ tagName: "INPUT", type: "text" }, { tagName: "INPUT", type: "range" }, { tagName: "TEXTAREA" }, { tagName: "SELECT" }, { tagName: "DIV", isContentEditable: true }])
      expect(openingFocus(active, main, close)).toBeNull();
    expect(openingFocus({ tagName: "INPUT", type: "checkbox" }, main, close)).toBe(main);
  });
});

describe("why a command of the parts cannot run", () => {
  it("is said in the words of the interface", () => {
    expect(unavailableText(t, "workspace")).toBe(t("main.workspace.locked"));
    expect(unavailableText(t, "sketch_open")).toBe(t("steps.component.reasonSketch"));
    expect(unavailableText(t, undefined)).toBe(t("steps.timeline.busy"));
  });
});

describe("a selection set that loses members", () => {
  it("counts in one and in many", () => {
    const row = (left: number): string => reportRows(t, report({ losses: [{ kind: "selectionSet", set: "s1", name: "Druck", lost: 1, left }] }), { joints: false }).find((r) => r.key === "set-s1")!.title;
    expect(row(1)).toBe("Auswahlsatz „Druck“: 1 weg, 1 bleibt");
    expect(row(2)).toBe("Auswahlsatz „Druck“: 1 weg, 2 bleiben");
  });
});
