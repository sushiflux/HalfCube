// The words and numbers of the largest value under a value field (steps/common/max-value-texts.ts) and the limit row of the dialog frame
// (feature-dialog/LimitField.tsx): rounded down, never up; the check while typing; the slider's ends; the same room in every state.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import type { DocumentSettings } from "../../../app/src/document/types.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { MaxResult } from "../../../app/src/model/max-value.ts";
import { boundSlider, fieldText, floorTo, limitProblem, limitReserve, limitRow, limitText, limitTolerance, namedProblem, roundBound, shownLimit, type LimitFormat } from "../../../app/src/steps/common/max-value-texts.ts";
import { markShown } from "../../../app/src/steps/common/use-limit-ui.tsx";
import { limitKeyValue, limitPointerValue } from "../../../app/src/ui/feature-dialog/LimitField.tsx";
import type { FieldSpec, LimitFieldSpec } from "../../../app/src/ui/feature-dialog/types.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { FeatureDialog } = await load<{ FeatureDialog: ComponentType<Record<string, unknown>> }>("../../../app/src/ui/feature-dialog/FeatureDialog.tsx");

const settings = { lengthUnit: "mm", lengthDecimals: 2, angleDecimals: 1 } as DocumentSettings;
const mm: LimitFormat = { kind: "length", settings, decimalComma: true };
const deg: LimitFormat = { kind: "angle", settings, decimalComma: true };
const found = (valid: number, extra: Partial<Extract<MaxResult, { state: "found" }>> = {}): MaxResult => ({ state: "found", valid, invalid: valid + 0.002, limit: { problem: "fillet_failed", element: 2, body: "b1", kind: "edge", name: "f2:end:l3", point: { x: 1, y: 2, z: 3 } }, ...extra });
const t = (...args: Parameters<ReturnType<typeof i18n.getState>["t"]>) => i18n.getState().t(...args);

beforeAll(() => {
  i18n.setLanguage("de");
});

describe("the numbers", () => {
  it("are rounded down to the shown digits, never up, and a hair of noise costs no digit", () => {
    expect(floorTo(17.0711, 2)).toBe(17.07);
    expect(floorTo(17.0799999, 2)).toBe(17.07);
    expect(floorTo(17.07, 2)).toBe(17.07);
    expect(floorTo(16.999999999, 2)).toBe(17);
    expect(shownLimit(17.0711, mm)).toBe(17.07);
    expect(shownLimit(25.4 * 1.23456, { ...mm, settings: { ...settings, lengthUnit: "in", lengthDecimals: 3 } })).toBe(1.234);
  });

  it("keep every digit of the precision in the words, and none the field does not need in its text", () => {
    expect(limitText(20, mm)).toBe("20,00 mm");
    expect(limitText(6.2, mm)).toBe("6,20 mm");
    expect(limitText(-6.2, mm)).toBe("−6,20 mm");
    expect(limitText(11.3, deg)).toBe("11,3°");
    expect(fieldText(17.07, mm)).toBe("17,07");
    expect(fieldText(20, mm)).toBe("20");
    expect(fieldText(-6.2, { ...mm, decimalComma: false })).toBe("-6.2");
  });

  it("search to a quarter of the last shown digit, and round a bound to 1, 2 or 5 of a power of ten", () => {
    expect(limitTolerance(mm)).toBeCloseTo(0.0025, 10);
    expect(limitTolerance(deg)).toBeCloseTo(0.025, 10);
    expect(roundBound(72.8)).toBe(100);
    expect(roundBound(40)).toBe(50);
    expect(roundBound(10)).toBe(10);
    expect(roundBound(0.3)).toBe(1);
    expect(roundBound(130)).toBe(200);
  });
});

describe("the check while typing", () => {
  it("names the typed value and the largest one rounded down; nothing while it fits or the limit is not known", () => {
    expect(limitProblem(t, 18, { up: found(17.0711) }, mm)).toBe("Zu groß: 18 mm, höchstens 17,07 mm möglich.");
    expect(limitProblem(t, 17.07, { up: found(17.0711) }, mm)).toBeNull();
    expect(limitProblem(t, 17.0711, { up: found(17.0711) }, mm)).toBeNull();
    expect(limitProblem(t, 18, { up: { state: "calc" } }, mm)).toBeNull();
    expect(limitProblem(t, 18, { up: { state: "unknown", reason: "time" } }, mm)).toBeNull();
    expect(limitProblem(t, null, { up: found(17.0711) }, mm)).toBeNull();
  });

  it("names the number when a step checks several (a second distance, the taper of a side), also behind the set, and the reserve holds the longest of them", () => {
    const said = limitProblem(t, 18, { up: found(17.0711) }, mm);
    expect(namedProblem("Abstand 2", said ?? "")).toBe("Abstand 2: Zu groß: 18 mm, höchstens 17,07 mm möglich.");
    const reserve = limitReserve(t, ["length", "angle"], false, true, ["Abstand 2", "Winkel"]);
    expect(reserve).toContain("Abstand 2: Zu groß: 99999,999999 mm, höchstens 99999,99 mm möglich.");
    expect(reserve).toContain("Satz 99: Winkel: Zu groß: 179,999999°, höchstens 179,99° möglich.");
    // Without names and sets it is what it was.
    expect(limitReserve(t, ["length"], false)).toEqual(["Zu groß: 99999,999999 mm, höchstens 99999,99 mm möglich."]);
  });

  it("checks a value below zero against the search down", () => {
    expect(limitProblem(t, -8, { up: found(31.4), down: found(6.2) }, mm)).toBe("Zu klein: −8 mm, mindestens −6,20 mm möglich.");
    expect(limitProblem(t, -6, { up: found(31.4), down: found(6.2) }, mm)).toBeNull();
    expect(limitProblem(t, -8, { up: found(31.4) }, mm)).toBeNull();
  });
});

describe("the limit row", () => {
  const written: string[] = [];
  const base = { id: "r", testId: "t-limit", name: "Radius", format: mm, setText: (s: string) => written.push(s), slider: true };

  it("says the largest value with the place, takes it rounded down, and runs the slider from 0 to it with the stop", () => {
    const spec = limitRow(t, { ...base, answers: { up: found(17.0711) }, value: 3 });
    expect(spec.max?.text).toBe("max. 17,07 mm");
    expect(spec.max?.tip).toContain("17,07 mm");
    expect(spec.detail).toBe("Kante 3 begrenzt");
    expect(spec.note).toBeUndefined();
    expect(spec.slider).toMatchObject({ min: 0, max: 17.07, value: 3, step: 0.01, maxStop: true });
    expect(spec.slider?.disabled).toBeUndefined();
    spec.max?.onTake();
    expect(written.at(-1)).toBe("17,07");
    spec.slider?.onChange(0);
    expect(written.at(-1)).toBe("0,01");
  });

  it("waits with a dashed slider while the maximum is computed, not known or not started", () => {
    for (const [answer, note, detail] of [
      [{ state: "calc" }, "Maximum wird berechnet …", undefined],
      [{ state: "unknown", reason: "time" }, "max. nicht ermittelt", "Zeitgrenze erreicht"],
      [{ state: "unknown", reason: "failed" }, "max. nicht ermittelt", undefined],
      [null, "max. noch offen", undefined],
    ] as const) {
      const spec = limitRow(t, { ...base, answers: { up: answer }, value: 3 });
      expect(spec.note).toBe(note);
      expect(spec.detail).toBe(detail);
      expect(spec.max).toBeUndefined();
      expect(spec.slider?.disabled).toBe(true);
    }
  });

  it("has both ends for an offset, and a round end without stop where nothing limits", () => {
    const both = limitRow(t, { ...base, answers: { up: found(31.4), down: found(6.2) }, value: 4 });
    expect(both.min?.text).toBe("min. −6,20 mm");
    expect(both.max?.text).toBe("max. 31,40 mm");
    expect(both.slider).toMatchObject({ min: -6.2, max: 31.4, value: 4 });
    both.min?.onTake();
    expect(written.at(-1)).toBe("-6,2");
    const before = written.length;
    both.slider?.onChange(0);
    expect(written.length).toBe(before);
    const open = limitRow(t, { ...base, answers: { up: { state: "unbounded", bound: 72.8 }, down: found(6.2) }, value: 4 });
    expect(open.max).toBeUndefined();
    expect(open.min?.text).toBe("min. −6,20 mm");
    expect(open.slider).toMatchObject({ min: -6.2, max: 100, maxStop: false });
    const unbounded = limitRow(t, { ...base, answers: { up: { state: "unbounded", bound: 72.8 } }, value: 4 });
    expect(unbounded.note).toBe("Kein Maximum bis 72,80 mm");
    expect(unbounded.slider).toMatchObject({ min: 0, max: 100, maxStop: false });
  });

  it("keys and the pointer move on the grid and never beyond the ends; the right end takes the limit itself", () => {
    const s = { value: 3, min: 0, max: 17.07, step: 0.01 };
    expect(limitKeyValue("ArrowRight", s)).toBeCloseTo(3.01, 10);
    expect(limitKeyValue("PageDown", s)).toBeCloseTo(2.9, 10);
    expect(limitKeyValue("End", s)).toBe(17.07);
    expect(limitKeyValue("Home", s)).toBe(0);
    expect(limitKeyValue("ArrowRight", { ...s, value: 17.07 })).toBe(17.07);
    expect(limitKeyValue("a", s)).toBeNull();
    expect(limitPointerValue(1.2, s)).toBe(17.07);
    expect(limitPointerValue(-1, s)).toBe(0);
    expect(limitPointerValue(0.5, s)).toBeCloseTo(8.54, 10);
  });

  it("marks the place while the value is too large, at the largest value and while hovered", () => {
    const answer = found(17.0711);
    expect(markShown(answer, 3, mm, false)).toBe(false);
    expect(markShown(answer, 3, mm, true)).toBe(true);
    expect(markShown(answer, 18, mm, false)).toBe(true);
    expect(markShown(answer, 17.07, mm, false)).toBe(true);
    expect(markShown(found(17.0711, { limit: { problem: "fillet_failed" } }), 18, mm, false)).toBe(false);
  });

  it("gives a hole a slider from 0 to a round bound over its start value, which grows only past it", () => {
    const s = boundSlider(t, { name: "Durchmesser", value: 8, format: mm, setText: () => undefined, min: 0, start: 10 });
    expect(s).toMatchObject({ min: 0, max: 50, value: 8, maxStop: false });
    expect(boundSlider(t, { name: "Durchmesser", value: 70, format: mm, setText: () => undefined, min: 0, start: 10 }).max).toBe(100);
  });
});

describe("the limit row in the dialog frame", () => {
  function dialog(fields: readonly FieldSpec[]): string {
    return renderToStaticMarkup(
      createElement(FeatureDialog, {
        id: "t",
        title: "Testfunktion",
        glyph: "fnExtrude",
        ariaLabel: "Testfunktion",
        closeLabel: "Fenster schließen",
        fields,
        message: { text: "Hinweis", problem: false },
        focusKey: "",
        canConfirm: true,
        confirming: false,
        onConfirm: () => undefined,
        onCancel: () => undefined,
      }),
    );
  }
  const row = (answer: MaxResult | null): LimitFieldSpec => limitRow(t, { id: "r", testId: "t-limit", name: "Radius", format: mm, setText: () => undefined, slider: true, answers: { up: answer }, value: 3 });

  it("says which of several values a line is about (the lead, \"Seite 2:\"), also while the value is not known", () => {
    const spec = limitRow(t, { id: "r", testId: "t-limit", name: "Verjüngung", format: deg, setText: () => undefined, slider: false, answers: { up: found(31.4), down: found(6.2) }, value: 3, lead: "Seite 2" });
    expect(spec.lead).toBe("Seite 2");
    const markup = dialog([spec]);
    expect(markup).toContain('data-limit-part="lead"');
    expect(markup).toContain("Seite 2:");
    const waiting = dialog([limitRow(t, { id: "r", testId: "t-limit", name: "Verjüngung", format: deg, setText: () => undefined, slider: false, answers: { up: { state: "calc" } }, value: 3, lead: "Seite 2" })]);
    expect(waiting).toContain("Seite 2:");
    expect(waiting).toContain("Maximum wird berechnet …");
  });

  it("keeps the room of the longest line, with \"min.\" where the value can go below zero, and never as page text", () => {
    const lines = row(null).reserve ?? [];
    expect(lines).toContainEqual({ max: "max. 8888,89 mm", detail: "Fläche 88 begrenzt" });
    expect(lines.some((l) => l.min !== undefined)).toBe(false);
    expect(lines).toContainEqual({ note: "max. nicht ermittelt", detail: "kein Wert möglich" });
    const draft = limitRow(t, { id: "r", testId: "t-limit", name: "Winkel", format: deg, setText: () => undefined, slider: true, below: true, answers: { up: null }, value: 3 });
    expect(draft.reserve?.filter((l) => l.min !== undefined)).toHaveLength(4);
    // A taper never names a place: no room for one, only for the two values and the notes.
    const taper = limitRow(t, { id: "r", testId: "t-limit", name: "Verjüngung", format: deg, setText: () => undefined, slider: true, places: false, answers: { up: null, down: null }, value: 3 });
    expect(taper.reserve?.filter((l) => l.min !== undefined)).toEqual([{ min: "min. −88,9°", max: "max. 88,9°" }]);
    // The same room in every state.
    expect(row(found(17.0711)).reserve).toEqual(lines);
    expect(dialog([row(null)])).not.toContain(">Fläche 88 begrenzt<");
  });

  it("draws the slider and the line in every state, the knob and the stop only once the end is known", () => {
    const known = dialog([row(found(17.0711))]);
    expect(known).toContain('data-testid="t-limit-slider"');
    expect(known).toContain('aria-valuemax="17.07"');
    expect(known).toContain('data-limit-part="stop"');
    expect(known).toContain("max. 17,07 mm");
    expect(known).toContain("Kante 3 begrenzt");
    const waiting = dialog([row({ state: "calc" })]);
    expect(waiting).toContain('data-testid="t-limit-slider"');
    expect(waiting).toContain('aria-disabled="true"');
    expect(waiting).not.toContain('data-limit-part="stop"');
    expect(waiting).toContain('data-testid="t-limit-line"');
    expect(waiting).toContain("Maximum wird berechnet …");
  });
});
