import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { buildErrorText } from "../../../app/src/ui/errorText.ts";
import { failureBlocks } from "../../../app/src/ui/feature-dialog/failure.ts";
import { failureText } from "../../../app/src/steps/extrude/extrude-messages.ts";
import type { CommandFailure } from "../../../app/src/steps/extrude/extrude-command.ts";

const problem = { code: "result_implausible" as const, message: "Volume 1 does not match 2.", values: { volume: 1, expectedVolume: 2 } };

describe("the words of a failure in the extrude dialog", () => {
  const t = makeState("de").t;
  const te = makeState("en").t;

  it("a refused preview says what failed and why, with the engine's own line for the copy button", () => {
    const text = failureText(t, { kind: "preview", problem });
    // The headline is only what failed; the reason is its own field and the first block behind the arrow.
    expect(text.headline).toBe("Vorschau nicht möglich");
    expect(text.reason).toContain("Das Ergebnis dieses Schritts passt nicht zur Skizze (Volumen 1 mm³ statt 2 mm³)");
    expect(failureBlocks(text)[0]).toEqual({ kind: "text", text: text.reason });
    expect(text.code).toBe("HC-EXTRUDE-RESULT_IMPLAUSIBLE");
    expect(text.details.at(-1)).toEqual({ kind: "code", text: "Engine: Volume 1 does not match 2.", copyOnly: true });
  });

  it("the engine's English line is only in the copied text: the dialog shows nothing of it, in either language, general and face failures alike", () => {
    const faceProblem = { code: "reference_lost" as const, message: "Face f2:gone is gone.", reference: { step: "f4", field: "face", kind: "face" as const, body: "b1", name: "f2:gone" } };
    for (const tr of [t, te]) {
      for (const f of [{ kind: "preview", problem } as const, { kind: "rejected", problem } as const, { kind: "preview", problem: faceProblem } as const]) {
        const context = f.problem === faceProblem ? { doc: createEmptyDocument({ rootName: "Teil" }), decimalComma: tr === t } : undefined;
        const text = failureText(tr, f, context);
        const shown = failureBlocks(text).filter((b) => !b.copyOnly).map((b) => b.text).join("\n");
        expect(shown).not.toContain("Engine:");
        expect(shown).not.toContain("Volume 1 does not match");
        expect(shown).not.toContain("Face f2:gone is gone");
        const copied = buildErrorText({ headline: text.headline, code: text.code, blocks: failureBlocks(text), version: "v1", environment: "Desktop win32", time: "now" });
        expect(copied).toMatch(/Engine: (Volume 1 does not match 2\.|Face .* is gone\.)/);
      }
    }
  });

  it("a refused OK names the document as unchanged", () => {
    const text = failureText(t, { kind: "rejected", problem });
    expect(text.headline).toBe("Extrusion nicht übernommen");
    expect(text.details[0]?.text).toContain("das Dokument bleibt unverändert");
  });

  it("an engine that did not answer says the values are kept and carries the error for the copy button", () => {
    const text = failureText(te, { kind: "engine", error: new Error("The engine worker was terminated") });
    expect(text.code).toBe("HC-EXTRUDE-ENGINE");
    // No reason: the headline says it all, and nothing is cut off the title.
    expect(text.reason).toBeUndefined();
    expect(text.details[0]?.text).toContain("Your input is kept");
    expect(text.details[1]?.text).toBe("Error: The engine worker was terminated");
  });

  it("every failure has a headline, a code and technical details, in both languages", () => {
    const failures: CommandFailure[] = [
      { kind: "preview", problem },
      { kind: "rejected", problem },
      { kind: "engine", error: new Error("x") },
      { kind: "invalid", message: "Choose a profile to extrude first." },
    ];
    for (const tr of [t, te]) {
      for (const f of failures) {
        const text = failureText(tr, f);
        expect(text.headline).not.toBe("");
        expect(text.code).toMatch(/^HC-EXTRUDE-/);
        expect(text.details.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("a failure names the steps and shapes of the document, not their ids", () => {
  const sketch: SketchFeature = {
    id: "f1",
    type: "sketch",
    name: "Skizze1",
    component: "root",
    visible: true,
    plane: { kind: "originPlane", plane: "xy" },
    sketch: {
      points: [],
      lines: [{ id: "l2", p1: "p1", p2: "p2", construction: false }],
      circles: [{ id: "c3", center: "p9", radius: 4, construction: false }],
      constraints: [],
      steps: [
        { id: "s5", kind: "rectangle", number: 1, members: ["p1", "p2", "l2"] },
        { id: "s6", kind: "circle", number: 2, members: ["p9", "c3"] },
      ],
    },
  };
  const doc: HalfCubeDocument = { ...createEmptyDocument({ rootName: "Teil" }), timeline: [sketch] };
  const ID = /\b[plckfs]\d+\b/;
  const crossing = { code: "sketch_conflicting" as const, message: "Curves l2 and c3 conflict.", refs: ["l2", "c3"] };
  const upstream = { code: "upstream_failed" as const, message: "Step f1 failed.", refs: ["f1"] };

  it("German and English: Rechteck 1, Kreis 2 and Skizze1 in the headline and in the engine's line", () => {
    const de = failureText(makeState("de").t, { kind: "preview", problem: crossing }, { doc, decimalComma: true });
    expect(de.reason).toContain("Rechteck 1, Kreis 2");
    expect(de.details.at(-1)).toEqual({ kind: "code", text: "Engine: Curves Rechteck 1 and Kreis 2 conflict.", copyOnly: true });
    const en = failureText(makeState("en").t, { kind: "rejected", problem: crossing }, { doc, decimalComma: false });
    expect(en.reason).toContain("Rectangle 1, Circle 2");
    const up = failureText(makeState("de").t, { kind: "preview", problem: upstream }, { doc, decimalComma: true });
    expect(up.reason).toContain("(Skizze1)");
    expect(up.details.at(-1)).toEqual({ kind: "code", text: "Engine: Step Skizze1 failed.", copyOnly: true });
    for (const text of [de, en, up]) expect(JSON.stringify(text)).not.toMatch(ID);
  });

  it("without a document the kind words stand in, still no id", () => {
    const text = failureText(makeState("de").t, { kind: "preview", problem: crossing });
    expect(text.reason).toContain("Linie, Kreis");
    expect(JSON.stringify(text.reason)).not.toMatch(ID);
  });
});
