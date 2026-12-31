// The problem texts a step kind brings in its own files (i18n/de/problem/<kind>.ts, i18n/en/problem/<kind>.ts, put into model.problem.*), the
// cases of one code that the words tell apart by the problem's values (model/problem-variants.ts), and the lengths among the values.
import { describe, expect, it } from "vitest";
import { catalogues, lookup, makeState, mergeTexts } from "../../../app/src/i18n/core.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { problemKey } from "../../../app/src/model/problem-variants.ts";
import { problemText } from "../../../app/src/model/texts.ts";
import type { DocumentSettings } from "../../../app/src/document/types.ts";

const nameOf = (file: string) => file.replace(/^.*\/([^/]+)\.ts$/, "$1");
const deFiles = Object.keys(import.meta.glob("../../../app/src/i18n/de/problem/*.ts")).map(nameOf).sort();
const enFiles = Object.keys(import.meta.glob("../../../app/src/i18n/en/problem/*.ts")).map(nameOf).sort();

describe("the problem texts of a kind in their own files", () => {
  it("exist in both languages under the same names, with the same keys", () => {
    expect(deFiles).toContain("thread");
    expect(enFiles).toEqual(deFiles);
  });

  it("are put into model.problem next to the core texts, which stay", () => {
    for (const language of ["de", "en"] as const) {
      expect(lookup(catalogues[language], "model.problem.thread_not_cylinder")).not.toBe("");
      expect(lookup(catalogues[language], "model.problem.pattern_path_too_short")).not.toBe("");
    }
  });

  it("are merged like the other namespaces: groups merge, a code set twice (by two files or by a file and the core texts) throws and names the file", () => {
    const core = { face_not_found: "Fläche weg" };
    expect(mergeTexts("model.problem", core, { "./de/problem/a.ts": { a_code: "A" }, "./de/problem/b.ts": { b_code: "B" } })).toEqual({ face_not_found: "Fläche weg", a_code: "A", b_code: "B" });
    expect(core).toEqual({ face_not_found: "Fläche weg" });
    expect(() => mergeTexts("model.problem", core, { "./de/problem/a.ts": { face_not_found: "anders" } })).toThrow(
      "./de/problem/a.ts sets the text model.problem.face_not_found, which is set already (by another file or the core texts).",
    );
    expect(() => mergeTexts("model.problem", core, { "./a.ts": { x: "1" }, "./b.ts": { x: "2" } })).toThrow("./b.ts sets the text model.problem.x");
  });

  it("every file's texts are in the catalogue of both languages with the product name bound", () => {
    for (const language of ["de", "en"] as const) {
      const model = catalogues[language].model as { problem: Record<string, string> };
      expect(Object.keys(model.problem)).toEqual(expect.arrayContaining(["thread_not_cylinder", "thread_not_cylinder_inner", "thread_not_cylinder_outer", "thread_not_cylinder_offset"]));
      expect(Object.values(model.problem).filter((s) => s.includes("{product}"))).toEqual([]);
    }
  });
});

const notCylinder = (values?: Record<string, number>): Problem => ({ code: "thread_not_cylinder", message: "(test)", refs: ["b1", "f2:end"], ...(values ? { values } : {}) });

describe("thread_not_cylinder, its three cases", () => {
  it("picks the text by the values: none, internal 1 or 0, faceLength with offset", () => {
    expect(problemKey(notCylinder())).toBe("model.problem.thread_not_cylinder");
    expect(problemKey(notCylinder({ internal: 1 }))).toBe("model.problem.thread_not_cylinder_inner");
    expect(problemKey(notCylinder({ internal: 0 }))).toBe("model.problem.thread_not_cylinder_outer");
    expect(problemKey(notCylinder({ faceLength: 12.5, offset: 20 }))).toBe("model.problem.thread_not_cylinder_offset");
    // Another code is never changed.
    expect(problemKey({ code: "face_not_found", message: "x" })).toBe("model.problem.face_not_found");
  });

  it("says each case in its own words in both languages, with no placeholder left", () => {
    for (const language of ["de", "en"] as const) {
      const t = makeState(language).t;
      const texts = [notCylinder(), notCylinder({ internal: 1 }), notCylinder({ internal: 0 }), notCylinder({ faceLength: 12.5, offset: 20 })].map((p) => problemText(t, p, undefined, { decimalComma: language === "de" }));
      expect(new Set(texts).size).toBe(4);
      for (const text of texts) expect(text).not.toMatch(/[{}]/);
    }
  });

  it("names the two lengths of the offset case in the unit of the document and the decimal separator of the language", () => {
    const t = makeState("de").t;
    const text = problemText(t, notCylinder({ faceLength: 12.5, offset: 20 }), undefined, { decimalComma: true });
    expect(text).toContain("12,5 mm");
    expect(text).toContain("20 mm");
    const inch: DocumentSettings = { lengthUnit: "in" };
    const english = problemText(makeState("en").t, notCylinder({ faceLength: 25.4, offset: 50.8 }), undefined, { settings: inch });
    expect(english).toContain("1 in");
    expect(english).toContain("2 in");
  });
});

describe("pattern_path_too_short", () => {
  it("shows the way to the last place and the length of the path as lengths of the document", () => {
    const problem: Problem = { code: "pattern_path_too_short", message: "(test)", values: { needed: 120.5, length: 80 } };
    // The core text names no number; the values are formatted all the same, and a text that wants them gets them in the unit of the document.
    const t = (key: never, params?: Readonly<Record<string, string | number>>) => JSON.stringify([key, params]);
    const [, params] = JSON.parse(problemText(t as never, problem, undefined, { decimalComma: true })) as [string, Record<string, string>];
    expect(params["needed"]).toBe("120,5 mm");
    expect(params["length"]).toBe("80 mm");
    const inch: DocumentSettings = { lengthUnit: "in" };
    const [, inParams] = JSON.parse(problemText(t as never, { ...problem, values: { needed: 50.8, length: 25.4 } }, undefined, { settings: inch })) as [string, Record<string, string>];
    expect(inParams).toMatchObject({ needed: "2 in", length: "1 in" });
  });
});

describe("thread_size_mismatch, its two cases", () => {
  it("is about the pitch when the problem names the largest one, otherwise about the face, in both languages with no placeholder left", () => {
    const face: Problem = { code: "thread_size_mismatch", message: "(test)", values: { faceDiameter: 9.5, minorDiameter: 10.106, majorDiameter: 12 } };
    const pitch: Problem = { code: "thread_size_mismatch", message: "(test)", refs: ["f3"], values: { pitch: 11.5, majorDiameter: 12, allowed: 9.976 } };
    expect(problemKey(face)).toBe("model.problem.thread_size_mismatch");
    expect(problemKey(pitch)).toBe("model.problem.thread_size_mismatch_pitch");
    for (const language of ["de", "en"] as const) {
      const t = makeState(language).t;
      const texts = [face, pitch].map((p) => problemText(t, p, undefined, { decimalComma: language === "de" }));
      expect(new Set(texts).size).toBe(2);
      for (const text of texts) expect(text).not.toMatch(/[{}]/);
    }
  });
});

describe("sketch_unsolvable, its two cases", () => {
  it("says that the solver was stopped only when the problem names it, in both languages", () => {
    const problem = (values?: Record<string, number>): Problem => ({ code: "sketch_unsolvable", message: "(test)", ...(values ? { values } : {}) });
    expect(problemKey(problem())).toBe("model.problem.sketch_unsolvable");
    expect(problemKey(problem({ stopped: 1 }))).toBe("model.problem.sketch_unsolvable_stopped");
    expect(lookup(catalogues.de, "model.problem.sketch_unsolvable_stopped")).toContain("zu lange dauern");
    expect(lookup(catalogues.en, "model.problem.sketch_unsolvable_stopped")).toContain("take too long");
  });
});
