// The formulas of a file mean the same in a document with another length unit. A number without a unit gets the one of the file, and a length is rounded in that unit
// and not in the one of the document it comes into ("round(59.7 mm)" is 60 mm in the file, and 2 in for an inch document that reads the same text).
import { describe, expect, it } from "vitest";
import { parseExpression } from "../../../app/src/document/expressions.ts";
import { settleExpressions, withUnitsWritten } from "../../../app/src/document/expression-bindings.ts";
import { changeDocumentSettings } from "../../../app/src/document/settings.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument, LengthUnit, Parameter } from "../../../app/src/document/types.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { planInsertProject } from "../../../app/src/files/insert-project.ts";
import { planLink } from "../../../app/src/files/link-project.ts";
import { hostDocument } from "../../fixtures/links/linked-document.ts";
import { planOptions, sourceOf } from "../../fixtures/links/source.ts";

const UNITS: readonly LengthUnit[] = ["mm", "cm", "m", "in", "ft"];
type Kind = "length" | "angle" | "scalar";
const UNIT_OF = { length: "mm", angle: "deg", scalar: "number" } as const;

const settled = (doc: HalfCubeDocument): HalfCubeDocument => {
  const r = settleExpressions(doc);
  if (!r.ok) throw new Error(JSON.stringify(r.problems));
  return r.doc;
};
const inUnit = (doc: HalfCubeDocument, lengthUnit: LengthUnit): HalfCubeDocument => ({ ...doc, settings: { ...doc.settings, lengthUnit } });
/** A file in this unit with one parameter for each formula, calculated as the program does it. */
const fileOf = (unit: LengthUnit, formulas: readonly (readonly [string, Kind])[]): HalfCubeDocument =>
  settled({
    ...inUnit(createEmptyDocument({ rootName: "Teil", documentId: "doc-teil" }), unit),
    nextId: 1000,
    parameters: formulas.map(([expression, kind], i): Parameter => ({ id: `q${i + 1}`, name: `Wert_${i + 1}`, value: { value: 0, unit: UNIT_OF[kind] } as Parameter["value"], expression })),
  });
const values = (doc: HalfCubeDocument): number[] => doc.parameters.filter((p) => p.name.startsWith("Wert_")).map((p) => p.value.value);
const close = (got: readonly number[], want: readonly number[], what: string): void => {
  expect(got).toHaveLength(want.length);
  got.forEach((v, i) => expect(Math.abs(v - want[i]!), `${what}: value ${i + 1} is ${v}, not ${want[i]}`).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(want[i]!))));
};
const linked = (host: HalfCubeDocument, file: HalfCubeDocument): HalfCubeDocument => {
  const plan = planLink(host, sourceOf(file), { ...planOptions(new DocumentStore(host)), name: "Teil", parent: "root" });
  if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
  return plan.doc;
};
const copied = (host: HalfCubeDocument, file: HalfCubeDocument): HalfCubeDocument => {
  const plan = planInsertProject(host, file, { name: "Teil", parent: "root" });
  if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
  return plan.doc;
};
const texts = (doc: HalfCubeDocument): (string | undefined)[] => withUnitsWritten(doc).parameters.map((p) => p.expression);

describe("a rounded length", () => {
  it("is 60 mm in a file in mm and stays it in an inch document, linked and copied, and when its unit is changed", () => {
    const file = fileOf("mm", [["round(59.7 mm)", "length"], ["floor(60.4 mm + 0.5)", "length"], ["60 mm / ceil(2.2 mm)", "scalar"]]);
    expect(values(file)).toEqual([60, 60, 20]);
    const inch = inUnit(hostDocument(), "in");
    close(values(linked(inch, file)), [60, 60, 20], "linked");
    close(values(copied(inch, file)), [60, 60, 20], "copied");
    const store = new DocumentStore(hostDocument());
    store.commit(linked(hostDocument(), file));
    expect(changeDocumentSettings(store, { lengthUnit: "in" }).ok).toBe(true);
    close(values(store.getSnapshot()), [60, 60, 20], "after the change of the unit");
  });

  it("is written so that it reads well, and only once", () => {
    const file = fileOf("mm", [
      ["round(59.7 mm)", "length"],
      ["2 * round(Wert_1 + 3)", "length"],
      ["ceil(floor(Wert_1 * 2) - 1 cm)", "length"],
      ["round(12.4)", "length"],
      ["round(12.4)", "scalar"],
      ["round(12.4°)", "angle"],
      ["round(Wert_1 / 7 mm)", "scalar"],
      ["if(round(Wert_1) > 5; 1; 2)", "length"],
    ]);
    const once = texts(file);
    expect(once).toEqual([
      "round(59.7 mm / 1 mm) * 1 mm",
      "2 * (round((Wert_1 + 3 mm) / 1 mm) * 1 mm)",
      "ceil(((floor(Wert_1 * 2 / 1 mm) * 1 mm) - 1 cm) / 1 mm) * 1 mm",
      "(round(12.4)) * 1 mm",
      "round(12.4)",
      "round(12.4°)",
      "round(Wert_1 / 7 mm)",
      "if((round(Wert_1 / 1 mm) * 1 mm) > 5 mm; 1 mm; 2 mm)",
    ]);
    const again = withUnitsWritten(file);
    expect(withUnitsWritten(again)).toBe(again);
  });

  it("brackets at the end of what is rounded, or of a number without a unit, stay whole", () => {
    const file = fileOf("mm", [
      ["40 mm", "length"],
      ["round(Wert_1 + (6 mm - 2 mm))", "length"],
      ["round(2 * (Wert_1 + 3))", "length"],
      ["floor(Wert_1 / (1 + 2))", "length"],
      ["ceil(Wert_1 - (3 mm))", "length"],
      ["round(-(Wert_1))", "length"],
      ["round((Wert_1 + 3 mm))", "length"],
      ["round(Wert_1 * 2 ^ (1 + 1))", "length"],
      ["Wert_1 + 2 * (3 + 4)", "length"],
      ["Wert_1 - -(3)", "length"],
      ["(1 + 2) * (3 + 4)", "length"],
    ]);
    expect(texts(file)).toEqual([
      "40 mm",
      "round((Wert_1 + (6 mm - 2 mm)) / 1 mm) * 1 mm",
      "round(2 * (Wert_1 + 3 mm) / 1 mm) * 1 mm",
      "floor(Wert_1 / (1 + 2) / 1 mm) * 1 mm",
      "ceil((Wert_1 - (3 mm)) / 1 mm) * 1 mm",
      "round(-(Wert_1) / 1 mm) * 1 mm",
      "round(((Wert_1 + 3 mm) / 1 mm)) * 1 mm",
      "round(Wert_1 * 2 ^ (1 + 1) / 1 mm) * 1 mm",
      "Wert_1 + (2 * (3 + 4)) * 1 mm",
      "Wert_1 - (-(3)) * 1 mm",
      "((1 + 2) * (3 + 4)) * 1 mm",
    ]);
    const inch = inUnit(hostDocument(), "in");
    close(values(linked(inch, file)), values(file), "linked");
    close(values(copied(inch, file)), values(file), "copied");
  });

  it("a formula that gets too long for it refuses the file, and says which one", () => {
    const long = Array.from({ length: 75 }, () => "round(1 mm)").join("+");
    expect(long.length).toBeLessThan(1000);
    const file = fileOf("mm", [[long, "length"]]);
    const plan = planLink(hostDocument(), sourceOf(file), { ...planOptions(new DocumentStore(hostDocument())), name: "Teil", parent: "root" });
    expect(plan.ok ? null : plan.refusal).toMatchObject({ reason: "invalid", problems: [expect.stringContaining("Wert_1") as string] });
  });
});

describe("random formulas", () => {
  let seed = 1;
  const random = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
  const pick = <T>(list: readonly T[]): T => list[random(list.length)]!;
  // Halves and thirds of the units are where rounding turns over.
  const number = (): string => pick([String(random(200)), `${random(60)}.5`, `${random(9)}.${random(999)}`, "0.5", "25.4", "12.7", "304.8"]);
  const any = (depth: number): Kind => (depth > 0 ? pick(["length", "length", "angle", "scalar"] as const) : "length");

  const ROUNDINGS = ["round", "floor", "ceil"] as const;
  /** A part in brackets, now and then in two pairs of them. */
  const inBrackets = (text: string): string => (random(6) === 0 ? `((${text}))` : `(${text})`);

  /**
   * A formula of this kind; a length can also be a number without a unit where `bare` allows it. Any part may stand in brackets, needed or not, and anything may be the
   * last part of anything: a bracket, a call, an "if". What does not fit together that way is no formula of a file and is left out by the test.
   */
  const formula = (kind: Kind, depth: number, bare: boolean): string => {
    const inner = (k: Kind = kind, b = false): string => {
      // A calculation without a unit is a length as well where a number without one is.
      const text = b && k === "length" && random(4) === 0 ? formula("scalar", depth - 1, false) : formula(k, depth - 1, b);
      return random(3) === 0 ? inBrackets(text) : text;
    };
    const factor = (): string => (random(2) === 0 ? number() : inBrackets(formula("scalar", Math.min(depth - 1, 1), false)));
    if (depth <= 0) {
      if (kind === "scalar") return number();
      if (kind === "angle") return `${number()}${pick(["°", " deg"])}`;
      return bare && random(3) === 0 ? number() : `${number()} ${pick(["mm", "cm", "in", "ft"])}`;
    }
    const condition = (d: number): string => {
      const k = any(depth);
      const one = `${inner(k)} ${pick(["<", ">=", "<>"])} ${inner(k, true)}`;
      if (d <= 0 || random(4) !== 0) return random(4) === 0 ? inBrackets(one) : one;
      return random(3) === 0 ? `not ${inBrackets(condition(d - 1))}` : `${one} ${pick(["and", "or"])} ${condition(d - 1)}`;
    };
    switch (random(kind === "scalar" ? 13 : 11)) {
      case 0:
      case 1:
      case 2:
        return `${pick(ROUNDINGS)}(${inner(kind, bare)})`;
      case 3:
      case 4:
        return `${inner()} ${pick(["+", "-"])} ${inner(kind, true)}`;
      case 5:
        return `${inBrackets(`${inner()} ${pick(["+", "-"])} ${inner(kind, true)}`)} ${pick(["*", "/"])} ${factor()}`;
      case 6:
        return `${factor()} * ${inner()}`;
      case 7:
        return `${pick(["max", "min"])}(${inner()}; ${inner(kind, true)})`;
      case 8:
        return `if(${condition(1)}; ${inner()}; ${inner(kind, true)})`;
      case 9:
        return `${pick(["-", "+"])}${inner(kind, bare)}`;
      case 10:
        return `${pick(["round", "abs"])}(${inner(kind, bare)}) ${pick(["+", "-"])} ${pick(ROUNDINGS)}(${inner(kind, bare)})`;
      case 11:
        return `${inner()} ^ ${pick(["2", "(1 + 1)", "-(1)"])}`;
      default: {
        const k = pick(["length", "angle"] as const);
        const by = k === "length" ? "7 mm" : "7 deg";
        return `${pick(ROUNDINGS)}(${inner(k)}) / ${random(2) === 0 ? by : inBrackets(by)}`;
      }
    }
  };

  /** Too large, a wrong angle: no formula of a file. */
  const isFormula = (unit: LengthUnit, one: readonly [string, Kind]): boolean => {
    try {
      fileOf(unit, [one]);
      return true;
    } catch {
      return false;
    }
  };
  /** With its units written it is too long or too deep to be read, for which the file is refused (the test above). Any other fault in it is one to find. */
  const growsTooFar = (unit: LengthUnit, one: readonly [string, Kind]): boolean => {
    const written = texts(fileOf(unit, [one]))[0]!;
    const parsed = parseExpression(written);
    return !parsed.ok && (parsed.error.code === "tooLong" || parsed.error.code === "tooDeep");
  };
  const ROUNDS = 60;

  it("give the same values in the file, linked or copied into a document with any unit, and after each change of the unit", () => {
    let rounded = 0;
    for (let round = 0; round < ROUNDS; round++) {
      seed = round * 7919 + 1;
      const unit = pick(UNITS);
      const list: (readonly [string, Kind])[] = [];
      while (list.length < 12) {
        const kind = pick(["length", "length", "angle", "scalar"] as const);
        const one = [formula(kind, 1 + random(4), true), kind] as const;
        if (isFormula(unit, one) && !growsTooFar(unit, one)) list.push(one);
      }
      const file = fileOf(unit, list);
      const want = values(file);
      close(values(settled(withUnitsWritten(file))), want, `round ${round} written, ${unit}`);
      rounded += texts(file).filter((t, i) => t !== list[i]![0] && /round|floor|ceil/.test(t!)).length;
      const host = inUnit(hostDocument(), pick(UNITS));
      const doc = linked(host, file);
      close(values(doc), want, `round ${round} linked`);
      close(values(copied(host, file)), want, `round ${round} copied`);
      const store = new DocumentStore(host);
      store.commit(doc);
      for (const next of UNITS) {
        const change = changeDocumentSettings(store, { lengthUnit: next });
        expect(change.ok, `round ${round} to ${next}: ${JSON.stringify(change)}`).toBe(true);
        close(values(store.getSnapshot()), want, `round ${round} in ${next}`);
      }
    }
    expect(rounded).toBeGreaterThan(100);
  }, 60_000);
});
