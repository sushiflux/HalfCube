// The words of the drawing workspace: every problem of the calculation has a headline and a sentence in German and English, and the warnings of a sheet
// become sentences, each once.
import { describe, expect, it } from "vitest";
import type { DrawingProblemCode } from "../../../app/src/drawing/service.ts";
import type { SheetScene, SheetWarning } from "../../../app/src/drawing/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { dimensionCounts, drawingFailure, sheetNotices, viewTitle } from "../../../app/src/screens/main/drawing/drawing-words.ts";

/** Every code of the service; a new one does not compile until it is listed here. */
const CODES: Record<DrawingProblemCode, true> = {
  nothing_shown: true,
  not_built: true,
  model_failed: true,
  model_cancelled: true,
  model_busy: true,
  engine_down: true,
  engine_crashed: true,
  engine_refused: true,
  cancelled: true,
  too_large: true,
  unsupported: true,
  broken_answer: true,
  engine_error: true,
  font: true,
  internal: true,
};

const scene = (warnings: SheetWarning[], states: ("ok" | "changed" | "lost")[] = []): SheetScene => ({
  width: 420,
  height: 297,
  scale: { paper: 1, model: 10 },
  marks: [],
  views: new Map(),
  dimensions: new Map(states.map((state, i) => [`z${i}`, { state, value: 1, text: "1", box: { x: 0, y: 0, width: 1, height: 1 } }])),
  fields: new Map(),
  warnings,
  pending: false,
});

describe.each(["de", "en"] as const)("the words of a drawing (%s)", (language) => {
  const { t } = makeState(language);

  it("every problem but the empty sheet has a headline, a code and a sentence", () => {
    const codes = Object.keys(CODES) as DrawingProblemCode[];
    const failures = codes.map((code) => ({ code, failure: drawingFailure(t, { code, cause: "the engine said no" }) }));
    expect(failures.filter((f) => f.failure === null).map((f) => f.code)).toEqual(["nothing_shown"]);
    const missing: string[] = [];
    for (const { code, failure } of failures) {
      if (!failure) continue;
      if (failure.code !== `HC-DRAWING-${code.toUpperCase()}`) missing.push(`${code}: code ${failure.code}`);
      for (const text of [failure.headline, failure.details[0]!.text]) if (/main\.|[{}]/.test(text) || text.length <= 5) missing.push(`${code}: "${text}"`);
      if (failure.details.at(-1)?.text !== "the engine said no") missing.push(`${code}: the cause is not shown`);
    }
    expect(missing).toEqual([]);
  });

  it("names the rows of a table of holes of which only the diameter is known", () => {
    const [notice, ...more] = sheetNotices(t, scene([5, 7].map((number) => ({ kind: "holeRowOpen", table: "z1", number }))), (id) => id);
    expect([notice?.id, notice?.tone, more]).toEqual(["holeUnchecked", "remark", []]);
    for (const number of ["5", "7"]) expect(notice!.text).toContain(t("main.drawingSheetSetup.name.holeRow", { number }));
  });

  it("says each reason once, names the views and the bodies left out", () => {
    const view = (id: string, kind: "viewDoubtful" | "viewEmpty", reason: "timeLimit" | "lineLost" | "bodyLeftOut"): SheetWarning => ({
      kind,
      view: id,
      doubts: [{ reason, count: 1, entries: [] }],
      leftOut: reason === "bodyLeftOut" ? [{ body: "b1", name: "Netz", reason: "mesh" }] : [],
    });
    const notices = sheetNotices(
      t,
      scene([view("v1", "viewEmpty", "timeLimit"), view("v2", "viewEmpty", "timeLimit"), view("v3", "viewDoubtful", "bodyLeftOut"), view("v4", "viewDoubtful", "bodyLeftOut"), { kind: "openingWithoutDimension", face: "f", edges: [] }, { kind: "tooFine" }]),
      (id) => `View ${id}`,
    );
    expect(notices.map((n) => n.tone)).toEqual(["error", "remark", "remark"]);
    expect(notices[0]!.text).toContain("View v1, View v2");
    expect(notices[1]!.text).toContain("Netz");
    expect(notices.filter((n) => /main\.|[{}]/.test(n.text))).toEqual([]);
  });

  it("has a sentence for everything else a sheet may warn about, and names what it means", () => {
    const d = (id: string) => ({ dimension: id });
    const warnings: SheetWarning[] = [
      ...(["unknownClass", "tooLarge", "notForSize"] as const).map((reason): SheetWarning => ({ kind: "toleranceOpen", ...d("z0"), reason, code: "h7" })),
      { kind: "toleranceRounded", ...d("z1"), nominal: 40, value: 40.04 },
      ...(["changed", "unchecked", "unclear", "differ"] as const).map((hint): SheetWarning => ({ kind: "holeOpen", ...d("z0"), hint })),
      ...(["changed", "unplaced", "noRoom", "slanted"] as const).map((problem): SheetWarning => ({ kind: "threadOpen", step: "f1", name: "Gewinde 1", problem })),
      { kind: "massOpen", withoutMaterial: ["Platte"], withoutVolume: ["Netz"] },
      ...(["uneven", "nothing", "everything"] as const).map((problem, i): SheetWarning => ({ kind: "halfOff", view: `v${i}`, letter: "A", problem })),
      ...(["overlap", "noDepth", "empty", "lost", "unknown"] as const).map((problem, index): SheetWarning => ({ kind: "brokenOutOff", view: "v1", index, problem })),
      { kind: "breakOverlap", view: "v1" },
      { kind: "breakNothing", view: "v2" },
      { kind: "facingLost", view: "v1", letter: "B" },
      { kind: "facingUnknown", view: "v2", letter: "C" },
      { kind: "notExploded", view: "v1" },
      { kind: "centreLost", centre: "z1" },
      { kind: "centreLost", centre: "z2" },
      { kind: "centreUnknown", centre: "z3" },
      { kind: "motherOff", view: "v1", of: "auxiliary", letter: "B" },
    ];
    const notices = sheetNotices(t, scene(warnings, ["ok", "ok"]), (id) => `View ${id}`);
    expect(notices).toHaveLength(30);
    expect(new Set(notices.map((n) => n.id)).size).toBe(30);
    expect(notices.filter((n) => /main\.|[{}]/.test(n.text))).toEqual([]);
    expect(notices.filter((n) => n.text.includes("Gewinde 1"))).toHaveLength(4);
    expect(notices.filter((n) => n.text.includes("View v1"))).toHaveLength(7);
    expect(notices.find((n) => n.id === "centreLost")).toMatchObject({ tone: "error", text: expect.stringContaining("2") as string });
  });

  it("counts changed and lost values", () => {
    expect(dimensionCounts(scene([], ["ok", "changed", "changed", "lost"]))).toEqual({ changed: 2, lost: 1, hidden: 0 });
  });

  it("counts apart what is still there and only not shown by its view", () => {
    const warnings: SheetWarning[] = [{ kind: "dimensionLost", dimension: "z0", notShown: true }, { kind: "dimensionLost", dimension: "z1" }, { kind: "dimensionLost", dimension: "z2", notShown: true }];
    expect(dimensionCounts(scene(warnings, ["lost", "lost", "lost"]))).toEqual({ changed: 0, lost: 1, hidden: 2 });
    expect([t("main.drawingWorkspace.badge.hiddenOne"), t("main.drawingWorkspace.badge.hiddenMany", { count: 2 })]).toEqual(
      language === "de" ? ["1 Maß zeigt auf eine Stelle, die hier nicht zu sehen ist", "2 Maße zeigen auf Stellen, die hier nicht zu sehen sind"] : ["1 dimension points at a place not shown here", "2 dimensions point at places not shown here"],
    );
  });
});

describe("the name of a view", () => {
  const { t } = makeState("de");
  const cut = { along: { u: 1, v: 0 }, legs: [{ at: 0 }], half: { at: 0, keep: "before" } } as never;
  const section = { id: "z9", kind: "section", letter: "B", cut } as const;
  const named = (name: string): SheetScene => ({ ...scene([]), marks: [{ kind: "text", owner: { kind: "view", id: "z9" }, text: name, at: { x: 0, y: 0 }, height: 3.5, bold: false, anchor: "start" }] as never });
  it("says half section with its letter, and without it where the sheet has no letter either", () => {
    expect(viewTitle(t, section)).toBe("Halbschnitt B–B");
    expect(viewTitle(t, section, named("Halbschnitt B–B"))).toBe("Halbschnitt B–B");
    expect(viewTitle(t, section, named("Halbschnitt"))).toBe("Halbschnitt");
  });
  it("keeps the names of the other views", () => {
    expect(viewTitle(t, { id: "z1", kind: "section", letter: "A" })).toBe("Schnitt A–A");
    expect(viewTitle(t, { id: "z1", kind: "auxiliary", letter: "C" })).toBe("Hilfsansicht C");
    expect(viewTitle(t, { id: "z1", kind: "front" }, named("Vorderansicht"))).toBe("Vorderansicht");
    expect(viewTitle(t, { id: "z1", kind: "pictorial", explode: { amount: 1 } })).toBe("Explosionsansicht");
  });
});
