// The room under the fields of every function dialog: each kind hands the frame every text its message line can show (hints, refusals, the words of
// a value that does not read), in the active language, so the longest of them never pushes a row below. This checks the lists against the text
// catalogue itself: a hint, a refusal or an error text that a kind adds later and forgets to reserve fails here.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { catalogues, makeState, type Translate } from "../../../app/src/i18n/core.ts";
import type { ContentLanguage as Language } from "../../../app/src/i18n/registry.ts";
import { messageReserve as chamferReserve } from "../../../app/src/steps/chamfer/messages.ts";
import { messageReserve as combineReserve } from "../../../app/src/steps/combine/messages.ts";
import { messageReserve as constructionReserve } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { EXPRESSION_ERROR_CODES } from "../../../app/src/document/expressions.ts";
import { expressionReserve, inUseText, namedTexts, quantityReserve, SAMPLE_BODY, SAMPLE_STEPS } from "../../../app/src/steps/common/message-reserve.ts";
import { messageReserve as draftReserve } from "../../../app/src/steps/draft/messages.ts";
import { messageReserve as embossReserve } from "../../../app/src/steps/emboss/messages.ts";
import { messageReserve as extrudeReserve } from "../../../app/src/steps/extrude/extrude-messages.ts";
import { messageReserve as filletReserve } from "../../../app/src/steps/fillet/messages.ts";
import { messageReserve as loftReserve } from "../../../app/src/steps/loft/loft-messages.ts";
import { messageReserve as meshImportReserve } from "../../../app/src/steps/meshImport/messages.ts";
import { messageReserve as mirrorReserve } from "../../../app/src/steps/mirror/mirror-messages.ts";
import { messageReserve as motionReserve } from "../../../app/src/steps/move/messages.ts";
import { messageReserve as offsetFaceReserve } from "../../../app/src/steps/offsetFace/messages.ts";
import { patternMessageReserve as patternReserve } from "../../../app/src/steps/pattern/pattern-messages.ts";
import { messageReserve as primitiveReserve } from "../../../app/src/steps/primitive-common/messages.ts";
import { messageReserve as removeReserve } from "../../../app/src/steps/remove/messages.ts";
import { messageReserve as replaceFaceReserve } from "../../../app/src/steps/replaceFace/messages.ts";
import { messageReserve as revolveReserve } from "../../../app/src/steps/revolve/revolve-messages.ts";
import { messageReserve as scaleReserve } from "../../../app/src/steps/scale/messages.ts";
import { messageReserve as shellReserve } from "../../../app/src/steps/shell/messages.ts";
import { messageReserve as splitBodyReserve } from "../../../app/src/steps/splitBody/messages.ts";
import { messageReserve as splitFaceReserve } from "../../../app/src/steps/splitFace/messages.ts";
import { messageReserve as splitSilhouetteReserve } from "../../../app/src/steps/splitSilhouette/messages.ts";
import { messageReserve as sweepReserve } from "../../../app/src/steps/sweep/sweep-messages.ts";
import { messageReserve as threadReserve } from "../../../app/src/steps/thread/messages.ts";
import { messageReserve as thickenReserve } from "../../../app/src/steps/thicken/messages.ts";
import { messageReserve as wallReserve } from "../../../app/src/steps/wall-common/messages.ts";
import { messageReserve as coilReserve } from "../../../app/src/steps/coil/CoilDialog.tsx";
import { messageReserve as holeReserve } from "../../../app/src/steps/hole/HoleDialog.tsx";
import { messageReserve as pipeReserve } from "../../../app/src/steps/pipe/PipeDialog.tsx";

/** The errors a field can show itself; the other two stand only in the message of a change elsewhere. */
const FIELD_ERRORS = EXPRESSION_ERROR_CODES.filter((code) => code !== "countLimit" && code !== "countInUse");

interface KindCase {
  /** The text namespace of the kind: steps.<namespace>.* of the catalogue. */
  namespace: string;
  reserve: (t: Translate, decimalComma: boolean) => string[];
  /**
   * Texts of the namespace that look like a message but are not one the message line shows: a state the pick field says in its own words (the
   * dialog calls it "not a problem to scold about"), a tooltip, a text of the status line or of the notice under the dialog.
   */
  notInTheLine: readonly string[];
}

// What is chosen is said by the pick fields, not as a problem in the line: a choice not made yet ("invalidNo…") is no text of the line, and
// every kind has its own pick hint and key.
const PICK_ONLY: readonly string[] = ["pickHint", "pickHintKey"];

const CASES: readonly KindCase[] = [
  // A lost reference is said at its field only (one message, once): its text is no text of the line. A reference that is there but does not
  // fit is said in the line, once (its key ends in Unsuitable, NotPlanar or InPlane). The faceNotPlanar of a pick is said in the status bar
  // while picking, not by the dialog; coil planeUnsuitable is the headline of the notice under the dialog.
  { namespace: "align", reserve: (t, c) => motionReserve(t, "align", c), notInTheLine: PICK_ONLY },
  { namespace: "coil", reserve: coilReserve, notInTheLine: ["hintNarrow", "planeUnsuitable", "faceNotPlanar"] },
  { namespace: "chamfer", reserve: chamferReserve, notInTheLine: ["pickHint", "pickHintKey"] },
  { namespace: "combine", reserve: (t) => combineReserve(t), notInTheLine: ["invalidNoTarget", "invalidNoTools", ...PICK_ONLY] },
  { namespace: "draft", reserve: draftReserve, notInTheLine: ["invalidNoFaces", "invalidNoNeutral"] },
  { namespace: "emboss", reserve: embossReserve, notInTheLine: ["invalidNoProfile", "invalidNoFaces", "pickHint", "pickHintKey"] },
  { namespace: "extrude", reserve: extrudeReserve, notInTheLine: ["pickHint", "pickHintKey", "lostHeadline", "lostLead", "ambiguousHeadline", "ambiguousHeadlineNone", "ambiguousLead", "invalidTitle", "faceNotPlanar"] },
  { namespace: "fillet", reserve: filletReserve, notInTheLine: PICK_ONLY },
  { namespace: "hole", reserve: holeReserve, notInTheLine: ["faceNotPlanar"] },
  { namespace: "loft", reserve: loftReserve, notInTheLine: ["invalidFewSections", "invalidNoRail", "invalidNoCentreLine", "railLost", "centreLineLost", "startLost"] },
  { namespace: "meshImport", reserve: meshImportReserve, notInTheLine: [] },
  { namespace: "mirror", reserve: (t) => mirrorReserve(t), notInTheLine: ["invalidNoObject", "invalidNoPlane", "pickHint", "pickHintKey"] },
  { namespace: "move", reserve: (t, c) => motionReserve(t, "move", c), notInTheLine: PICK_ONLY },
  // The dialog of "Drücken/Ziehen" is this dialog (the command starts it with the tool "pressPull"): its message line says these texts.
  { namespace: "offsetFace", reserve: offsetFaceReserve, notInTheLine: ["invalidNoFaces", ...PICK_ONLY] },
  // The objects and the reference of the layout not chosen yet are said by the pick fields, not as a problem (pattern-messages isNotChosenYet).
  { namespace: "pattern", reserve: patternReserve, notInTheLine: ["invalidNoObject", "invalidNoDirection", "invalidNoAxis", "invalidNoPath", "pickHint", "pickHintKey", "faceUnsuitable"] },
  { namespace: "pipe", reserve: pipeReserve, notInTheLine: ["pickHint", "pickHintKey"] },
  // A box has the symmetric height, a torus the tube that must stay thinner than the ring: together they have every text.
  { namespace: "primitive", reserve: (t, c) => [...primitiveReserve(t, "box", c), ...primitiveReserve(t, "torus", c)], notInTheLine: ["invalidNoPlane", "pickHint", "pickHintKey", "faceNotPlanar"] },
  { namespace: "remove", reserve: (t) => removeReserve(t), notInTheLine: PICK_ONLY },
  { namespace: "replaceFace", reserve: (t) => replaceFaceReserve(t), notInTheLine: ["invalidNoFaces", "invalidNoTarget", ...PICK_ONLY] },
  { namespace: "revolve", reserve: revolveReserve, notInTheLine: ["invalidNoProfile", "invalidNoAxis", "pickHint", "pickHintKey"] },
  { namespace: "scale", reserve: scaleReserve, notInTheLine: ["invalidNoBody", "pickHint", "pickHintKey"] },
  { namespace: "shell", reserve: shellReserve, notInTheLine: PICK_ONLY },
  { namespace: "splitBody", reserve: (t) => splitBodyReserve(t), notInTheLine: PICK_ONLY },
  { namespace: "splitFace", reserve: (t) => splitFaceReserve(t), notInTheLine: PICK_ONLY },
  { namespace: "splitSilhouette", reserve: (t) => splitSilhouetteReserve(t), notInTheLine: PICK_ONLY },
  { namespace: "sweep", reserve: sweepReserve, notInTheLine: ["invalidNoProfile", "invalidNoPath", "pickHint", "pickHintKey"] },
  { namespace: "thicken", reserve: thickenReserve, notInTheLine: ["invalidNoFaces", "pickHint", "pickHintKey"] },
  { namespace: "thread", reserve: threadReserve, notInTheLine: ["invalidNoFace", "pickHint", "pickHintKey"] },
  { namespace: "wall", reserve: (t, c) => wallReserve(t, "rib", c), notInTheLine: ["invalidNoCurves", "invalidNoBody", "pickHint", "pickHintKey", "directionInPlane"] },
];

/** The keys of a namespace that read as something the message line says: hints, refusals, errors, problems, what was lost. */
const MESSAGE_KEY = /^(hint[A-Za-z]*|invalid[A-Za-z]+|error[A-Za-z]+|problem[A-Za-z]+|[a-z]+Lost|[a-z]+Ambiguous|[a-z]+Unsuitable[A-Za-z]*|[a-z]+NotPlanar|[a-z]+InPlane|notBefore|pending|ready)$/;

/** A catalogue text as a pattern: its placeholders stand for any text (the reserve fills them with sample names). It may be a part of a longer line (a hint made of two sentences). */
function asPattern(template: string): RegExp {
  const escaped = template.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{\w+\\\}/g, ".+");
  return new RegExp(escaped, "s");
}

for (const language of ["de", "en"] as Language[]) {
  describe(`message reserve: ${language === "de" ? "German" : "English"}`, () => {
    const { t } = makeState(language);
    const comma = language === "de";
    let namespaces: Record<string, Record<string, unknown>>;
    beforeAll(() => {
      namespaces = catalogues[language].steps;
    });

    for (const kind of CASES) {
      it(`${kind.namespace}: every hint, refusal and error text of its catalogue is in the room under the fields`, () => {
        const reserved = kind.reserve(t, comma);
        expect(reserved.length).toBeGreaterThan(0);
        expect(reserved.every((text) => text !== "")).toBe(true);
        const missing: string[] = [];
        for (const [key, value] of Object.entries(namespaces[kind.namespace] ?? {})) {
          if (typeof value !== "string" || !MESSAGE_KEY.test(key) || key.endsWith("Title") || kind.notInTheLine.includes(key)) continue;
          const pattern = asPattern(value);
          if (!reserved.some((text) => pattern.test(text))) missing.push(key);
        }
        expect(missing).toEqual([]);
      });

      it(`${kind.namespace}: no placeholder is left open in the reserved texts`, () => {
        for (const text of kind.reserve(t, comma)) expect(text).not.toMatch(/\{\w+\}/);
      });
    }

    it("the construction dialogs reserve the hint, the states of the preview and what their number says when it does not read", () => {
      for (const [method, kind, value] of [
        ["offset", "constructionPlane", "length"],
        ["angle", "constructionPlane", "angle"],
        ["midplane", "constructionPlane", null],
        ["faceAxis", "constructionAxis", null],
        ["vertex", "constructionPoint", null],
      ] as const) {
        const reserved = constructionReserve(t, method, comma);
        for (const key of ["notBefore", "pending", "ready"] as const) expect(reserved).toContain(t(`steps.${kind}.${key}`));
        const withNumber = quantityReserve(t, ["length", "angle"], comma);
        const numberTexts = reserved.filter((text) => withNumber.includes(text));
        expect(numberTexts.length > 0).toBe(value !== null);
      }
    });

    it("every formula error of the catalogue is reserved, with its placeholders filled", () => {
      const reserved = expressionReserve(t);
      expect(reserved).toHaveLength(FIELD_ERRORS.length);
      for (const text of reserved) expect(text).not.toMatch(/{w+}/);
      const errors = (catalogues[language].expression as { error: Record<string, string> }).error;
      expect(Object.keys(errors).sort()).toEqual([...EXPRESSION_ERROR_CODES].sort());
      for (const code of FIELD_ERRORS) {
        const pattern = asPattern(errors[code]!);
        expect(reserved.some((text) => pattern.test(text)), `${code}`).toBe(true);
      }
    });

    it("every kind with a number field and every construction dialog with a value reserves the formula errors", () => {
      const formula = expressionReserve(t);
      // A dialog without a number field has no formula to get wrong: the pick-only dialogs (align, combine, remove, replace face, the three splits), the loft and the mirror.
      const withoutNumbers = ["loft", "mirror", "align", "combine", "remove", "replaceFace", "splitBody", "splitFace", "splitSilhouette"];
      const withNumbers = CASES.filter((c) => !withoutNumbers.includes(c.namespace));
      for (const kind of withNumbers) expect(kind.reserve(t, comma), `${kind.namespace}`).toEqual(expect.arrayContaining(formula));
      for (const method of ["offset", "angle"] as const) expect(constructionReserve(t, method, comma)).toEqual(expect.arrayContaining(formula));
      // A dialog without a number has no formula to get wrong.
      expect(constructionReserve(t, "vertex", comma).some((text) => formula.includes(text))).toBe(false);
    });

    it("the shared pieces fill the placeholders with names as long as real ones", () => {
      const inUse = inUseText(t, "steps.extrude.invalidInUse");
      expect(inUse).toContain(SAMPLE_BODY);
      expect(inUse).toContain(SAMPLE_STEPS);
      expect(namedTexts(t, "steps.extrude.errorPositive", ["Verjüngung", "Startversatz"])).toEqual([t("steps.extrude.errorPositive", { name: "Verjüngung" }), t("steps.extrude.errorPositive", { name: "Startversatz" })]);
      // Every way a typed number can fail has its words, for a length and for an angle.
      expect(quantityReserve(t, ["length", "angle"], comma)).toHaveLength(16 + FIELD_ERRORS.length);
      expect(new Set(quantityReserve(t, ["length"], comma)).size).toBeGreaterThan(5);
    });
  });
}

describe("every dialog hands the frame its reserve", () => {
  const root = fileURLToPath(new URL("../../../app/src/steps/", import.meta.url));
  const sources = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx$/.test(file))
    .map((file) => ({ file: file.replaceAll("\\", "/"), text: readFileSync(join(root, file), "utf8") }));

  it("passes messageReserve to each FeatureDialog and failureReserve to each FeatureDialogPanel", () => {
    const dialogs = sources.filter((s) => /<FeatureDialog\b(?!Panel)/.test(s.text));
    expect(dialogs.map((s) => s.file).sort()).toEqual(
      [
        "align/Dialog.tsx",
        "chamfer/Dialog.tsx",
        "coil/CoilDialog.tsx",
        "combine/Dialog.tsx",
        "construction-common/use-datum-step.tsx",
        "coordinateSystem/Dialog.tsx",
        "curve3d/Dialog.tsx",
        "draft/Dialog.tsx",
        "emboss/Dialog.tsx",
        "extrude/ExtrudeDialog.tsx",
        "fillet/Dialog.tsx",
        "hole/HoleDialog.tsx",
        "loft/LoftPanel.tsx",
        "meshImport/Dialog.tsx",
        "mirror/MirrorPanel.tsx",
        "move/Dialog.tsx",
        "offsetFace/Dialog.tsx",
        "pattern/PatternPanel.tsx",
        "pipe/PipeDialog.tsx",
        "primitive-common/Dialog.tsx",
        "remove/Dialog.tsx",
        "replaceFace/Dialog.tsx",
        "revolve/RevolvePanel.tsx",
        "scale/Dialog.tsx",
        "shell/Dialog.tsx",
        "splitBody/Dialog.tsx",
        "splitFace/Dialog.tsx",
        "splitSilhouette/Dialog.tsx",
        "sweep/SweepPanel.tsx",
        "thicken/Dialog.tsx",
        "thread/ThreadPanel.tsx",
        "wall-common/Dialog.tsx",
      ].sort(),
    );
    for (const { file, text } of dialogs) expect(text, `${file} passes messageReserve`).toMatch(/messageReserve=\{/);
    // The panel of the extrude command is its own file; every other kind has the panel in the file of its dialog.
    const panels = sources.filter((s) => /<FeatureDialogPanel\b/.test(s.text));
    for (const { file, text } of panels) expect(text, `${file} passes failureReserve`).toMatch(/failureReserve=\{/);
  });
});
