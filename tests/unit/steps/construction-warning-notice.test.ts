// The card under the dialog for a step that built with a remark: what it says in both languages, that it shows only where the engine really reports a
// warning (and not for a stale answer), and that the dialog room is kept for it from the start.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import type { DatumState } from "../../../app/src/steps/construction-common/datum-command.ts";
import { datumFailureReserve, datumWarningNotice, firstSentence } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { START_EXTRAS } from "../../../app/src/steps/construction-common/methods.ts";

const { t } = makeState("de");
const { t: en } = makeState("en");
const doc = createEmptyDocument({ rootName: "Teil", documentId: "x" });

const BEYOND: Problem = {
  code: "datum_point_beyond_curve",
  message: "Construction plane f9: its point lies beyond the end of the curve (36 mm from it), where the curve has no perpendicular through the point; the plane stands at the end of the curve.",
  refs: ["f9"],
  values: { distance: 36 },
};
const warned = (over: Partial<DatumState["view"]> = {}, method: DatumState["method"] = "normalToCurve"): DatumState => ({
  phase: "dialog",
  mode: "create",
  featureId: "f9",
  name: "Ebene 1",
  method,
  refs: {},
  text: "",
  value: null,
  extras: START_EXTRAS,
  whichText: "1",
  whichOk: true,
  touched: false,
  view: { step: { featureId: "f9", state: "warning", cached: false, ms: 0, problem: BEYOND }, pending: false, error: null, invalid: null, ...over },
  confirming: false,
  failure: null,
});

describe("the card of a step built with a remark", () => {
  it("names what was built and the first sentence, with the code, and keeps the engine line for the copy button", () => {
    const notice = datumWarningNotice(t, warned(), doc, true);
    expect(notice).toMatchObject({ code: "HC-CONSTRUCT-DATUM_POINT_BEYOND_CURVE", testId: "construction-warning" });
    expect(notice?.headline.startsWith("Ebene mit Hinweis gebaut: ")).toBe(true);
    expect(notice?.details.at(-1)).toMatchObject({ kind: "code", copyOnly: true, text: BEYOND.message });
    expect(datumWarningNotice(en, warned(), doc, false)?.headline.startsWith("Plane built with a note: ")).toBe(true);
  });

  it("shows only for a warning the engine reported and that is not stale", () => {
    expect(datumWarningNotice(t, warned({ pending: true }), doc, true)).toBeNull();
    expect(datumWarningNotice(t, warned({ step: { featureId: "f9", state: "ok", cached: false, ms: 0 } }), doc, true)).toBeNull();
    expect(datumWarningNotice(t, warned({ step: null }), doc, true)).toBeNull();
  });

  it("reserves the room of its headline for the plane normal to a curve only", () => {
    expect(datumFailureReserve(t, "normalToCurve").length).toBeGreaterThan(datumFailureReserve(t, "offset").length);
  });
});

describe("firstSentence", () => {
  it("cuts at a full stop followed by a new sentence and not inside a number", () => {
    expect(firstSentence("Der Punkt liegt 1.5 mm daneben. Wähle einen anderen.")).toEqual({ lead: "Der Punkt liegt 1.5 mm daneben.", rest: "Wähle einen anderen." });
    expect(firstSentence("Nur ein Satz.")).toEqual({ lead: "Nur ein Satz.", rest: "" });
  });
});
