// An extrusion whose input cannot be found any more (a face an earlier step removed or cut into pieces, an area the sketch lost): what the
// dialog derives from the engine's answer, in which words, which pieces the view marks, and what the dialog shows and offers. Nothing here
// chooses for the user: a lost input stays lost until another one is picked.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { ExtrudeFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { CommandFailure, ExtrudeState } from "../../../app/src/steps/extrude/extrude-command.ts";
import { failureText } from "../../../app/src/steps/extrude/extrude-messages.ts";
import { failureBlocks } from "../../../app/src/ui/feature-dialog/failure.ts";
import { faceNameWords, inputReference, pieceFaces, referenceFieldText, referenceHint } from "../../../app/src/steps/extrude/extrude-reference.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { ExtrudeDialog } = await load<{ ExtrudeDialog: ComponentType<Record<string, unknown>> }>("../../../app/src/steps/extrude/ExtrudeDialog.tsx");

const face = { body: "b1", face: "f2:end" };

const lost = (extra: Partial<Problem> = {}): Problem => ({
  code: "reference_lost",
  message: "Step f4: the face f2:end of body b1 no longer exists.",
  refs: ["b1", "f2:end"],
  reference: { step: "f4", field: "face", kind: "face", body: "b1", name: "f2:end" },
  ...extra,
});
const ambiguous = (): Problem => ({
  code: "reference_ambiguous",
  message: "Step f4: the face f2:end of body b1 was cut into 3 pieces.",
  refs: ["b1", "f2:end"],
  reference: { step: "f4", field: "face", kind: "face", body: "b1", name: "f2:end", pieces: ["f2:end#1", "f2:end#2", "f2:end#3"] },
});
const refused = (problem: Problem): CommandFailure => ({ kind: "preview", problem });

const extrude = (id: string, name: string): ExtrudeFeature => ({
  id,
  type: "extrude",
  name,
  component: "root",
  face: { body: "b1", face: "f2:end" },
  extent: "oneSide",
  distance: { value: 5, unit: "mm" },
  operation: "join",
  body: "b1",
});
const doc = (): HalfCubeDocument => ({ ...createEmptyDocument({ rootName: "Teil" }), timeline: [extrude("f2", "Extrusion1"), extrude("f4", "Extrusion3")] });

describe("what is wrong with the input of the step", () => {
  const base = { featureId: "f4", face, profile: null, profileGone: false, failure: null };

  it("a face is lost when the engine's answer for this step says so, with the name it stores", () => {
    expect(inputReference({ ...base, failure: refused(lost()) })).toEqual({ kind: "lost", input: "face", body: "b1", name: "f2:end", pieces: [] });
    // A refused OK says the same.
    expect(inputReference({ ...base, failure: { kind: "rejected", problem: lost() } })).toMatchObject({ kind: "lost", input: "face" });
  });

  it("a face on a body an earlier step ended is lost, and the line says which step took the body", () => {
    const ended = { code: "body_ended", message: "x", refs: ["b1", "f3"] } as Problem;
    const reference = inputReference({ ...base, failure: refused(ended) });
    expect(reference).toEqual({ kind: "lost", input: "face", body: "b1", name: "f2:end", pieces: [], ended: { body: "b1", step: "f3" } });
    const removing = { ...doc(), timeline: [...doc().timeline, { id: "f3", type: "remove" as const, name: "Entfernen1", component: "root", bodies: ["b1"] }] };
    const hint = referenceHint(makeState("de").t, reference, false, removing);
    expect(hint?.problem).toBe(true);
    expect(hint?.text).toContain("entfernt");
    expect(hint?.text).toContain("Entfernen1");
    // Another body ended: not this input's.
    expect(inputReference({ ...base, failure: refused({ ...ended, refs: ["b2", "f3"] }) })).toBeNull();
  });

  it("a face cut into pieces is ambiguous and names the pieces the engine listed", () => {
    expect(inputReference({ ...base, failure: refused(ambiguous()) })).toEqual({ kind: "ambiguous", input: "face", body: "b1", name: "f2:end", pieces: ["f2:end#1", "f2:end#2", "f2:end#3"] });
  });

  it("the older code face_not_found and an answer without the reference still mean a lost face: the stored face is the name", () => {
    expect(inputReference({ ...base, failure: refused({ code: "face_not_found", message: "x" }) })).toEqual({ kind: "lost", input: "face", body: "b1", name: "f2:end", pieces: [] });
    expect(inputReference({ ...base, failure: refused({ code: "reference_lost", message: "x" }) })).toMatchObject({ kind: "lost", body: "b1", name: "f2:end" });
  });

  it("is nothing for every other problem, for no problem, and for a reference of another step or field", () => {
    expect(inputReference(base)).toBeNull();
    expect(inputReference({ ...base, failure: refused({ code: "result_invalid", message: "x" }) })).toBeNull();
    expect(inputReference({ ...base, failure: { kind: "engine", error: new Error("x") } })).toBeNull();
    expect(inputReference({ ...base, failure: refused(lost({ reference: { step: "f9", field: "face", kind: "face", body: "b1", name: "f2:end" } })) })).toBeNull();
    expect(inputReference({ ...base, failure: refused(lost({ reference: { step: "f4", field: "plane.face", kind: "face", body: "b1", name: "f2:end" } })) })).toBeNull();
  });

  it("a sketch area the sketch no longer has is lost; one that is chosen is not", () => {
    expect(inputReference({ featureId: "f3", face: null, profile: null, profileGone: true, failure: null })).toEqual({ kind: "lost", input: "profile", pieces: [] });
    expect(inputReference({ featureId: "f3", face: null, profile: { sketchId: "f1", regionId: "r1" }, profileGone: false, failure: null })).toBeNull();
  });

  it("only the listed pieces are marked in the view, and only for an ambiguous face", () => {
    expect(pieceFaces(inputReference({ ...base, failure: refused(ambiguous()) }))).toEqual([
      { body: "b1", face: "f2:end#1" },
      { body: "b1", face: "f2:end#2" },
      { body: "b1", face: "f2:end#3" },
    ]);
    expect(pieceFaces(inputReference({ ...base, failure: refused(lost()) }))).toEqual([]);
    expect(pieceFaces(null)).toEqual([]);
  });
});

describe("the words", () => {
  const t = makeState("de").t;
  const te = makeState("en").t;

  it("a stored face name of a known step reads as a face of that step, a piece with its number; anything else stays as it is stored", () => {
    expect(faceNameWords(t, doc(), "f2:end")).toBe("Endfläche von Extrusion1");
    expect(faceNameWords(t, doc(), "f2:side:l7")).toBe("Seitenfläche von Extrusion1");
    expect(faceNameWords(t, doc(), "f2:start#2")).toBe("Startfläche von Extrusion1 (Stück 2)");
    expect(faceNameWords(te, doc(), "f2:end")).toBe("End face of Extrusion1");
    expect(faceNameWords(t, doc(), "f9:end")).toBe("f9:end");
    expect(faceNameWords(t, doc(), "f2:fillet:e3")).toBe("f2:fillet:e3");
  });

  it("the field says how many pieces; a lost face keeps the frame's own words", () => {
    const a = inputReference({ featureId: "f4", face, profile: null, profileGone: false, failure: refused(ambiguous()) })!;
    expect(referenceFieldText(t, a)).toBe("Mehrdeutig: 3 Stücke");
    expect(referenceFieldText(te, a)).toBe("Ambiguous: 3 pieces");
    expect(referenceFieldText(t, { ...a, pieces: [] })).toBe("Mehrdeutig");
    expect(referenceFieldText(t, { kind: "lost", input: "face", pieces: [] })).toBeUndefined();
  });

  it("the line under the distance says what to do, calm after 'Neu wählen', and nothing while all is well", () => {
    const l = { kind: "lost", input: "face", pieces: [] } as const;
    expect(referenceHint(t, l, false)).toMatchObject({ problem: true });
    expect(referenceHint(t, l, false)?.text).toContain("Klicke in der Ansicht");
    expect(referenceHint(t, l, true)).toEqual({ text: "Klicke in der Ansicht die neue Fläche an.", problem: false });
    expect(referenceHint(t, null, false)).toBeNull();
    expect(referenceHint(t, { ...l, kind: "ambiguous" }, false)?.text).toContain("Stück");
  });

  it("every text of the lost and ambiguous states exists in both languages and fits two lines of the hint (about 57 characters each)", () => {
    for (const tr of [t, te]) {
      for (const reference of [
        { kind: "lost", input: "face", pieces: [] },
        { kind: "ambiguous", input: "face", pieces: ["a"] },
        { kind: "lost", input: "profile", pieces: [] },
      ] as const) {
        const hint = referenceHint(tr, reference, false)!;
        expect(hint.text.length).toBeLessThanOrEqual(110);
      }
      expect(referenceHint(tr, null, true)!.text.length).toBeLessThanOrEqual(110);
    }
  });
});

describe("the failure notice of a lost or cut face", () => {
  const t = makeState("de").t;
  const te = makeState("en").t;
  const context = { doc: doc(), decimalComma: true };

  it("names the face and what to do in the dialog, and keeps the stored name and the engine's line for the copy button", () => {
    const text = failureText(t, refused(lost()), context);
    expect(text.headline).toBe("Vorschau nicht möglich");
    expect(text.reason).toBe("Die Fläche „Endfläche von Extrusion1“ gibt es nicht mehr");
    expect(text.code).toBe("HC-EXTRUDE-REFERENCE_LOST");
    // Behind the arrow: the reason first, then what to do, the stored name, the engine's line.
    const blocks = failureBlocks(text);
    expect(blocks[0]?.text).toBe(text.reason);
    expect(blocks[1]?.text).toContain("Klicke in der Ansicht eine neue Fläche an");
    expect(blocks[2]?.text).toContain("f2:end");
    expect(blocks.at(-1)?.kind).toBe("code");
  });

  it("an ambiguous face says how many pieces and lists them; a refused OK says so", () => {
    const text = failureText(te, { kind: "rejected", problem: ambiguous() }, context);
    expect(text.headline).toBe("Extrusion not applied");
    expect(text.reason).toBe("The face “End face of Extrusion1” is cut into 3 pieces");
    expect(text.code).toBe("HC-EXTRUDE-REFERENCE_AMBIGUOUS");
    expect(failureBlocks(text).map((b) => b.text).join("\n")).toContain("f2:end#1, f2:end#2, f2:end#3");
  });

  it("without the document or the reference it falls back to the general words of the problem", () => {
    expect(failureText(t, refused(lost()), undefined).reason).toContain("früherer Schritt");
    expect(failureText(t, refused(lost({ reference: undefined })), context).reason).toContain("früherer Schritt");
  });
});

describe("the dialog of a step whose input is lost", () => {
  beforeAll(() => i18n.setLanguage("de"));
  const settings = createEmptyDocument({ rootName: "Teil" }).settings;

  function state(patch: Partial<ExtrudeState>): ExtrudeState {
    return {
      phase: "dialog",
      mode: "edit",
      featureId: "f4",
      name: "Extrusion3",
      bodyId: "b1",
      sketchId: null,
      profile: null,
      face,
      operation: "join",
      target: "b1",
      moreTargets: [],
      toObject: null,
      regions: [],
      extraErrors: [],
      facePlane: null,
      invalid: null,
      form: { text: "5", reversed: false, extent: "oneSide" },
      distance: { ok: true, value: { value: 5, unit: "mm" } },
      distanceTouched: false,
      pending: false,
      confirming: false,
      failure: null,
      profileGone: false,
      repicking: false,
      ...patch,
    };
  }
  const render = (s: ExtrudeState, repick = () => undefined): string =>
    renderToStaticMarkup(
      createElement(ExtrudeDialog, { command: { repick, setText: () => undefined, setExtent: () => undefined, flip: () => undefined, setOperation: () => undefined, setTarget: () => undefined, confirm: () => undefined, cancel: () => undefined }, state: s, profileLabel: null, faceLabel: "Fläche · Körper1", settings, doc: doc() }),
    );
  // The OK button's own tag, and whether it carries the attribute (its class names contain "disabled:" for the styles, so the word alone proves nothing).
  const okDisabled = (html: string): boolean => /<button[^>]*data-testid="extrude-ok"[^>]*>/.exec(html)?.[0].includes(' disabled=""') ?? false;

  it("shows the face as chosen while the engine has no complaint, and OK is on", () => {
    const html = render(state({}));
    expect(html).toContain("Fläche · Körper1");
    expect(html).not.toContain("data-lost");
    expect(okDisabled(html)).toBe(false);
  });

  it("a lost face turns the field red with 'Bezug verloren' and 'Neu wählen', says what to do, and keeps OK off", () => {
    const html = render(state({ failure: refused(lost()) }));
    expect(html).toContain('data-lost="true"');
    expect(html).toContain('data-lost-kind="lost"');
    expect(html).toContain("Bezug verloren");
    expect(html).toContain('data-testid="extrude-face-repick"');
    expect(html).toContain("Die Fläche gibt es nach einem früheren Schritt nicht mehr.");
    expect(html).toContain("data-invalid");
    expect(html).not.toContain("Fläche · Körper1");
    expect(okDisabled(html)).toBe(true);
  });

  it("a cut face says 'Mehrdeutig: 3 Stücke' and offers 'Neu wählen', never a choice of its own", () => {
    const html = render(state({ failure: refused(ambiguous()) }));
    expect(html).toContain('data-lost-kind="ambiguous"');
    expect(html).toContain("Mehrdeutig: 3 Stücke");
    expect(html).toContain('data-testid="extrude-face-repick"');
    expect(html).not.toContain("Fläche · Körper1");
    expect(okDisabled(html)).toBe(true);
  });

  it("after 'Neu wählen' the field is empty and waits for a click, calm, with OK off", () => {
    const html = render(state({ failure: refused(lost()), repicking: true }));
    expect(html).not.toContain("data-lost");
    expect(html).toContain("In der Ansicht wählen");
    expect(html).toContain("Klicke in der Ansicht die neue Fläche an.");
    expect(html).not.toContain("data-invalid");
    expect(okDisabled(html)).toBe(true);
  });

  it("a sketch area the sketch lost shows the same state, and the choice again leaves the field empty", () => {
    const gone = render(state({ face: null, sketchId: "f1", profileGone: true }));
    expect(gone).toContain('data-testid="extrude-profile"');
    expect(gone).toContain("Bezug verloren");
    expect(gone).toContain('data-testid="extrude-profile-repick"');
    const again = render(state({ face: null, sketchId: "f1", profileGone: true, repicking: true }));
    expect(again).toContain("In der Ansicht wählen");
    expect(again).not.toContain("data-lost");
  });

  it("a distance that is not valid is still said first, before the lost face", () => {
    const html = render(state({ failure: refused(lost()), distance: { ok: false, error: "zero", text: "0" }, distanceTouched: true }));
    expect(html).toContain("Der Abstand ist 0.");
  });
});
