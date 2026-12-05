// The fillet dialog as the frame draws it: the rows of each course of a set (the fields of another course take no room), a pair of radii for a linear
// course, a place and a radius per support point, the sets with their own titles, the chosen edges by their words, the messages in both languages, and a
// failed step that names its set. Static markup of the real panel over a made-up state (a frame that gets an invalid field set throws, so rendering also
// checks the field list).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { FilletCommand, FilletState, SetState } from "../../../app/src/steps/fillet/command.ts";
import { FilletPanel } from "../../../app/src/steps/fillet/Dialog.tsx";
import { defaultSetForm, pointForm, pointKey } from "../../../app/src/steps/fillet/form.ts";
import { failureText } from "../../../app/src/steps/fillet/messages.ts";
import type { RadiusMode } from "../../../app/src/steps/fillet/spec.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";

const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const doc = KIND_SAMPLES.box();
const ctx = { settings: doc.settings, decimalComma: true };
const form = defaultSetForm(ctx);
const twoPoints = { ...form, points: [form.points[0]!, pointForm(0.75, form.radius, ctx)] };
const set = (key: number, mode: RadiusMode = "constant", edges = [{ body: "b1", edge: "f2:end:l1" }], f = form): SetState => ({ key, edges, mode, form: f, errors: {} });
const base: FilletState = {
  phase: "dialog",
  mode: "create",
  featureId: "f11",
  name: "Abrunden1",
  sets: [set(1)],
  active: 0,
  touched: false,
  baseReady: true,
  invalid: null,
  pending: false,
  confirming: false,
  failure: null,
};

const command = new Proxy({}, { get: (_t, name) => (name === "hasErrors" ? () => false : () => undefined) }) as unknown as FilletCommand;
const html = (state: FilletState) => renderToStaticMarkup(createElement(FilletPanel, { command, state, doc }));
/** The message line as the user sees it (the reserved copies of every other message are invisible and not part of it). */
const hintOf = (markup: string): string => /data-testid="fillet-hint"[^>]*>([^<]*)</.exec(markup)?.[1] ?? "";
/** The test ids of the number fields in the order of the page. */
const fieldIds = (markup: string) => [...markup.matchAll(/data-testid="(fillet-(?:radius|start|end|at|point-radius)-[\d-]+)"/g)].map((m) => m[1]);

describe("the fillet dialog", () => {
  beforeAll(() => i18n.setLanguage("de"));
  afterAll(() => i18n.setLanguage("de"));

  it("draws the number rows of the course of each set and no room for the fields of another course", () => {
    expect(fieldIds(html(base))).toEqual(["fillet-radius-1"]);
    expect(fieldIds(html({ ...base, sets: [set(1, "linear")] }))).toEqual(["fillet-start-1", "fillet-end-1"]);
    expect(fieldIds(html({ ...base, sets: [set(1, "points", undefined, twoPoints)] }))).toEqual([
      "fillet-radius-1",
      "fillet-at-1-0",
      "fillet-point-radius-1-0",
      "fillet-at-1-1",
      "fillet-point-radius-1-1",
    ]);
    expect(fieldIds(html({ ...base, sets: [set(1), set(2, "linear")], active: 1 }))).toEqual(["fillet-radius-1", "fillet-start-2", "fillet-end-2"]);
  });

  it("names the courses, the sets, the columns and the chosen edges by their words, never by an id", () => {
    const out = html({ ...base, sets: [set(1), set(2, "points", [{ body: "b1", edge: "f2:end:l2" }], twoPoints)] });
    for (const word of ["Satz 1", "Satz 2", "Gleich", "Linear", "Punkte", "Radius an den Enden", "Stützpunkte", "Lage", "Punkt 2", "Kante · Körper1"]) expect(out).toContain(word);
    expect(out).not.toContain("f2:end:l2");
    expect(html({ ...base, sets: [set(1, "linear")] })).toContain("Anfang");
  });

  it("says the hint of the active set's course, and the first field that does not read with its set once the form was used", () => {
    expect(hintOf(html(base))).toBe("Die Kanten werden mit dem Radius gerundet. Kanten, die glatt anschließen, werden mitgerundet.");
    expect(hintOf(html({ ...base, sets: [set(1), set(2, "linear")], active: 1 }))).toMatch(/^Der Radius geht gleichmäßig/);
    const bad: SetState = { ...set(2, "points", undefined, twoPoints), errors: { [pointKey(1, "at")]: { kind: "atOrder" as const } } };
    expect(hintOf(html({ ...base, sets: [set(1), bad] }))).toMatch(/^Die Kanten werden/);
    expect(hintOf(html({ ...base, sets: [set(1), bad], touched: true }))).toBe("Satz 2: Lage von Punkt 2 muss hinter dem Punkt davor liegen.");
  });

  it("names the set of a failed step in the notice, and words the code", () => {
    const failure = { kind: "preview" as const, problem: { code: "fillet_failed" as const, message: "too large (test)", refs: ["f11"], values: { radius: 45, set: 1 } } };
    // The notice is folded: its headline and code are drawn, the reason opens with it.
    const out = html({ ...base, failure });
    expect(out).toContain("Vorschau nicht möglich");
    expect(out).toContain("HC-FILLET-FILLET_FAILED");
    expect(failureText(de, failure, doc, true).reason).toMatch(/^Satz 1 lässt sich mit diesem Radius nicht abrunden/);
  });

  it("speaks English where the language is English", () => {
    i18n.setLanguage("en");
    try {
      const out = html({ ...base, sets: [set(1, "linear")] });
      for (const word of ["Set 1", "Same", "Linear", "Points", "Start", "End", "Edges"]) expect(out).toContain(word);
    } finally {
      i18n.setLanguage("de");
    }
  });
});
