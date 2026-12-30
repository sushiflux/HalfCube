// Texts of a document are made of whole characters: the engine reads no JSON with half of one, so such a document could be neither computed nor saved.
import { describe, expect, it } from "vitest";
import { documentProblems, serializeDocument } from "../../../app/src/document/index.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { halfTexts, isWhole, jsonText, shortened, wholeText, withoutHalves, withWholeTexts } from "../../../app/src/document/text.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { docWith } from "../render/helpers.ts";

const HIGH = "\ud83d", LOW = "\ude00", SMILE = HIGH + LOW, FAMILY = "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}";
const named = (name: string): HalfCubeDocument => ({ ...docWith([{ id: "b1" }]), views: [{ id: "v1", name, camera: { target: [0, 0, 0], distance: 1, azimuth: 0, elevation: 0 } }] }) as unknown as HalfCubeDocument;

describe("shortening a text", () => {
  it("never leaves half of a character, at every length", () => {
    const text = `a${SMILE}e\u0301${FAMILY}z`;
    for (let max = 0; max <= text.length + 1; max++) {
      const cut = shortened(text, max);
      expect(cut.length).toBeLessThanOrEqual(max);
      expect(isWhole(cut)).toBe(true);
      expect(text.startsWith(cut)).toBe(true);
    }
    expect(shortened(text, 2)).toBe("a");
    expect(shortened(text, 3)).toBe(`a${SMILE}`);
    // An accent stays with its letter, a family together.
    expect(shortened(text, 4)).toBe(`a${SMILE}`);
    expect(shortened(text, 5 + FAMILY.length - 1)).toBe(`a${SMILE}e\u0301`);
    expect(shortened(text, text.length)).toBe(text);
  });

  it("counts as it is told, and keeps a text that fits as it is", () => {
    const points = (t: string): number => Array.from(t).length;
    expect(shortened(SMILE.repeat(5), 3, points)).toBe(SMILE.repeat(3));
    expect(shortened("abc", 3)).toBe("abc");
  });
});

describe("half characters", () => {
  it("are found, replaced and taken out; a pair stays", () => {
    for (const half of [HIGH, LOW, LOW + HIGH, `a${HIGH}b`]) {
      expect(isWhole(half)).toBe(false);
      expect(isWhole(wholeText(half))).toBe(true);
      expect(wholeText(half)).toContain("\ufffd");
      expect(isWhole(withoutHalves(half))).toBe(true);
    }
    expect([isWhole(SMILE), wholeText(SMILE), withoutHalves(SMILE)]).toEqual([true, SMILE, SMILE]);
    expect(withoutHalves(`a${HIGH}b`)).toBe("ab");
  });

  it("never reach the text of a JSON message, and what only looks like one stays", () => {
    for (const value of [HIGH, LOW, `a${HIGH}`, `\\${HIGH}`, `\\\\${LOW}x`, { [`k${HIGH}`]: [HIGH, SMILE] }]) {
      const text = jsonText(value);
      expect(text).not.toMatch(/(?<!\\)(?:\\\\)*\\ud[89a-f]/i);
      expect(JSON.parse(text)).toEqual(withWholeTexts(JSON.parse(JSON.stringify(value).replaceAll("\\ud83d", "\\ufffd").replaceAll("\\ude00", "\\ufffd"))));
    }
    // The six characters of an escape, typed as such.
    for (const typed of ["\\ud83d", "\\\\ud83d", "C:\\ude00", SMILE, "plain"]) expect(JSON.parse(jsonText(typed))).toBe(typed);
  });

  it("are replaced in a whole value; the same object comes back when there are none, and what is known is not looked at", () => {
    const fine = { a: ["x", { b: SMILE }], n: 1, z: null };
    expect(withWholeTexts(fine)).toBe(fine);
    expect(withWholeTexts({ a: ["x", { b: HIGH }], n: 1 })).toEqual({ a: ["x", { b: "\ufffd" }], n: 1 });
    const part = { b: HIGH }, before = { part };
    const same = { part, more: 1 };
    expect(withWholeTexts(same, before)).toBe(same);
    expect(halfTexts({ a: ["x", HIGH], b: { c: LOW } }, "doc", 5)).toEqual(["doc.a[1]", "doc.b.c"]);
    expect(halfTexts({ a: [HIGH, HIGH, HIGH] }, "doc", 2)).toHaveLength(2);
  });
});

describe("a document with one", () => {
  it("is refused with the place it stands at", () => {
    const doc = docWith([{ id: "b1", name: `Teil ${HIGH}` }]);
    expect(documentProblems(docWith([{ id: "b1", name: `Teil ${SMILE}` }]))).toEqual([]);
    const [problem] = documentProblems(doc);
    expect(problem).toMatch(/bodies\[0\]\.name/);
    expect(problem).toContain("half of a character");
  });

  it("cannot come out of a change, whatever made the text, and is written whole", () => {
    const store = new DocumentStore(docWith([{ id: "b1" }]));
    store.commit((d) => ({ ...d, components: d.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => ({ ...b, name: `Teil ${HIGH}` })) })) }));
    expect(store.getSnapshot().components[0]!.bodies[0]!.name).toBe("Teil \ufffd");
    expect(JSON.parse(serializeDocument(named(`Ansicht ${HIGH}`))).views[0].name).toBe("Ansicht \ufffd");
  });
});
