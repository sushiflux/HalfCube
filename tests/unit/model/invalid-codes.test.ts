// Every refusal of the sketch editor that a user can run into is worded in the user's language: it carries an InvalidCode with a German and an
// English text (model/sketch-shape.ts, translations/{de,en}/sketch.json) and the dialog shows it under the title of what the user was making.
// A refusal without a code shows the editor's English message; that is allowed only where only a command or a script can reach it, and each
// such place is listed here with the reason. The test reads the source: a new `new Invalid(...)` without a code, or a refusal outcome built by
// hand without one, fails until it gets a code (or an entry below, with a reason). A listed place that no longer exists fails too.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { catalogues, makeState } from "../../../app/src/i18n/core.ts";
import type { Messages } from "../../../app/src/i18n/types.ts";
import { INVALID_CODES, type InvalidCode } from "../../../app/src/model/sketch-shape.ts";
import { rejectText } from "../../../app/src/screens/sketch/reject-model.ts";
import type { Rejection } from "../../../app/src/screens/sketch/session.ts";
import { FakeEditor } from "../sketch/fakes.ts";
import { mirrorLineSketch, mm, openWith, type Opened } from "./copy-fixture.ts";

const open = (): Promise<Opened> => openWith(mirrorLineSketch());

const root = join(import.meta.dirname, "..", "..", "..", "app", "src");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "generated" ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

/** The index of the closing quote of the string literal that opens at `start`. */
function skipString(text: string, start: number): number {
  let i = start + 1;
  while (text[i] !== text[start]) i += text[i] === "\\" ? 2 : 1;
  return i;
}

/** The index of the closing backtick of the template literal that opens at `start` (expressions in ${ } may hold strings, braces and templates). */
function skipTemplate(text: string, start: number): number {
  let i = start + 1;
  while (i < text.length) {
    const c = text[i]!;
    if (c === "\\") i += 2;
    else if (c === "`") return i;
    else if (c === "$" && text[i + 1] === "{") {
      let depth = 1;
      i += 2;
      while (depth > 0) {
        const d = text[i]!;
        if (d === '"' || d === "'") i = skipString(text, i);
        else if (d === "`") i = skipTemplate(text, i);
        else if (d === "{") depth += 1;
        else if (d === "}") depth -= 1;
        i += 1;
      }
    } else i += 1;
  }
  throw new Error("unterminated template");
}

/** The top-level arguments of the call whose opening parenthesis is at `open`. */
function argumentsAt(text: string, open: number): string[] {
  const args: string[] = [];
  let depth = 0;
  let from = open + 1;
  for (let i = open; i < text.length; i += 1) {
    const c = text[i]!;
    if (c === '"' || c === "'") i = skipString(text, i);
    else if (c === "`") i = skipTemplate(text, i);
    else if (c === "(" || c === "[" || c === "{") depth += 1;
    else if (c === ")" || c === "]" || c === "}") {
      depth -= 1;
      if (depth === 0) {
        args.push(text.slice(from, i).trim());
        return args.filter((x) => x !== "");
      }
    } else if (c === "," && depth === 1) {
      args.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  throw new Error("unbalanced parentheses");
}

interface Site {
  file: string;
  /** The start of the first argument (the English message), enough to tell the places of a file apart. */
  message: string;
  coded: boolean;
}

const files = sources(root).filter((f) => !/[\\/]i18n[\\/]/.test(f));
const sites: Site[] = files.flatMap((path) => {
  const text = readFileSync(path, "utf8");
  const out: Site[] = [];
  // The drag that cannot start answers through refuse(message, code?) in the editor: the same rule.
  // A MalformedInput (model/sketch-modify.ts) is an Invalid without a code that a command answers as invalid parameters: the same rule.
  const calls = [...text.matchAll(/new (?:Invalid|MalformedInput)\(/g), ...(path.endsWith("sketch-editor.ts") ? text.matchAll(/\brefuse\((?=["`])/g) : [])];
  for (const m of calls) {
    const args = argumentsAt(text, m.index + m[0].length - 1);
    // A message that is no literal (a variable that passes on another refusal's text) is read by its name.
    out.push({ file: relative(root, path).replaceAll("\\", "/"), message: args[0]!.replace(/^[`"']/, "").slice(0, 60), coded: args.length >= 2 });
  }
  return out;
});

const UNIT =
  "The unit, sign or finiteness of a typed value: the fields of the tools parse every value (mm or degrees, greater than 0 where a size is meant) before they ask the editor, so only a command can send another.";
const ID = "An element id: the tools take every id from the view they draw on and pass only the kinds the shape takes, so only a command can name another.";
const COUNT = "How many references, targets or clicked points are passed: each tool passes the fixed number its shape needs, so only a command can pass another.";
const INPUT = "A value the tools never produce (the degree of a spline, a shape id that does not exist, the formula of a text height): only a command can send it.";

const NEEDED =
  "A value or a corner the tool always passes (it commits only with its corners chosen and its fields filled, and only the fields of its kind): only a command can leave it out or add another.";

/** The places that stay English: file, the start of the English message, and why only a command or a script reaches them. One entry per place. */
const COMMAND_ONLY: readonly (readonly [file: string, message: string, reason: string])[] = [
  ["model/line-measures.ts", "A line length must be a positive length in mm.", UNIT],
  ["model/line-measures.ts", "A line angle must be an angle in deg.", UNIT],
  ["model/sketch-editor.ts", "The sketch has no shape ", INPUT],
  ["model/sketch-editor.ts", "The sketch has no modification ", INPUT],
  ["model/sketch-modify/spline-close.ts", '"${input.id}" is no spline of the open sketch.', ID],
  ["model/sketch-editor.ts", "An offset dimension always drives; it cannot be a reference dimension.", "The tool of the offset (2v) never makes a reference dimension of it: only a command can ask for one."],
  ["model/sketch-editor.ts", "The sketch has no element ", ID],
  ["model/sketch-editor.ts", "A point needs finite coordinates.", UNIT],
  ["model/sketch-editor.ts", "A point on two curves needs two different curves.", "The imagined corner of a rounded corner always names the two different neighbours: only a command can name one curve twice."],
  ["model/sketch-editor.ts", 'The sketch has no projected point "', ID],
  ["model/sketch-editor.ts", 'The sketch has no point "${input.snap}"', ID],
  ["model/sketch-editor.ts", 'The sketch has no curve "', ID],
  ["model/sketch-editor.ts", 'The sketch has no point "${id}"', ID],
  ["model/sketch-editor.ts", "A circle radius must be a positive length in mm.", UNIT],
  ["model/sketch-editor.ts", "A drag needs at least one point.", COUNT],
  ["model/sketch-editor.ts", "A point can only be dragged once.", COUNT],
  ["model/sketch-editor.ts", "A ${kind} constraint takes one to three references", COUNT],
  ["model/sketch-editor.ts", "The sketch has no projected point or curve ", ID],
  ["model/sketch-editor.ts", "The sketch has no point or curve ", ID],
  ["model/sketch-editor.ts", "A ${kind} dimension needs a value in ", UNIT],
  ["model/sketch-editor.ts", "A ${kind} dimension needs a finite value.", UNIT],
  ["model/corner-build.ts", 'The sketch has no curve "${id}" that can be rounded or chamfered.', ID],
  ["model/corner-build.ts", 'The sketch has no point "${id}".', ID],
  ["model/fillet-math.ts", 'The sketch has no curve "${!ga ? c.a : c.b}".', ID],
  ["model/offset-math.ts", 'The sketch has no point "${id}".', ID],
  ["model/offset-math.ts", 'The sketch has no curve "${id}" that can be offset.', ID],
  ["model/sketch-modify.ts", 'The sketch has no step "${stepId}".', ID],
  ["model/sketch-modify.ts", 'The sketch has no element "${m}" to add to the step "${stepId}".', ID],
  ["model/sketch-modify/chamfer.ts", 'A chamfer of the kind "${input.mode}" needs ${what}.', NEEDED],
  ["model/sketch-modify/chamfer.ts", 'A chamfer of the kind "distAngle" needs an angle.', NEEDED],
  ["model/sketch-modify/chamfer.ts", "A chamfer needs at least one corner.", COUNT],
  ["model/sketch-modify/fillet.ts", "A fillet needs at least one corner.", COUNT],
  ["model/sketch-modify/pattern-edit.ts", '${name} must be ${unit === "mm" ? "a length in mm" : "an angle in degrees"}', UNIT],
  ["model/sketch-modify/pattern-edit.ts", "${name} must be a whole number of at least 1", UNIT],
  ["model/sketch-modify/pattern-edit.ts", 'The sketch has no pattern "${input.pattern}".', ID],
  ["model/sketch-modify/pattern-edit.ts", "A ${old.kind} pattern has no ", NEEDED],
  ["model/sketch-modify/pattern-edit.ts", "The pattern has no place [${k}] to switch off or on.", ID],
  [
    "model/sketch-modify/pattern-edit.ts",
    'The pattern "${p.id}" has no ${field}',
    "A pattern stored without a number it needs, whose copies do not show it either: no tool makes one (the engine refuses such a document), so only a damaged document and a command reach it.",
  ],
  ["model/curve-rewrite.ts", "The sketch has no curve \"${root}\".", ID],
  ["model/curve-rewrite.ts", "A cut curve needs at least one piece that stays.", COUNT],
  ["model/curve-rewrite.ts", "There is no piece ${keepIndex} to keep.", INPUT],
  ["model/curve-rewrite.ts", "The curve \"${root.id}\" has no ${e.at}.", INPUT],
  ["model/curve-rewrite.ts", "A cut needs a finite parameter.", UNIT],
  ["model/curve-rewrite.ts", "The pieces of a closed curve overlap.", INPUT],
  ["model/curve-rewrite.ts", "The pieces of a curve must follow each other along it.", INPUT],
  ["model/cut-input.ts", "${where}: a cut needs its parameter t.", INPUT],
  ["model/sketch-linetype.ts", "Name at least one element to change the line type of.", COUNT],
  ["model/sketch-linetype.ts", '"${id}" is no line or curve of the open sketch', ID],
  ["model/sketch-relations.ts", '"${id}" is no point or curve of the sketch', ID],
  ["model/sketch-shapes/arc.ts", "An arc radius must be a positive length in mm.", UNIT],
  ["model/sketch-shapes/arc.ts", "The sketch has no line or arc ", ID],
  ["model/sketch-shapes/circle-tan.ts", "A tangent circle touches two or three curves, got ", COUNT],
  ["model/sketch-shapes/circle-tan.ts", "A tangent circle needs different curves.", COUNT],
  ["model/sketch-shapes/circle-tan.ts", "A tangent circle needs one clicked point on each of its curves.", COUNT],
  ["model/sketch-shapes/circle-tan.ts", "A circle that touches two curves needs a radius.", COUNT],
  ["model/sketch-shapes/circle-tan.ts", "A circle that touches three curves has no radius to choose.", COUNT],
  ["model/sketch-shapes/circle-tan.ts", "A circle radius must be a positive length in mm.", UNIT],
  ["model/sketch-shapes/circle-tan.ts", '"${id}" is no line, circle or arc of the sketch a circle can touch.', ID],
  ["model/sketch-shapes/circle.ts", "A circle diameter must be a positive length in mm.", UNIT],
  ["model/sketch-shapes/circle2p.ts", "A circle diameter must be a positive length in mm.", UNIT],
  ["model/sketch-shapes/ellipse.ts", "The minor radius of an ellipse must be a positive length in mm.", UNIT],
  ["model/sketch-shapes/line.ts", "A line length must be a positive length in mm.", UNIT],
  ["model/sketch-shapes/line.ts", "A line angle must be an angle in deg.", UNIT],
  ["model/sketch-shapes/mirror.ts", '"${axis}" is no line of the sketch', ID],
  ["model/sketch-shapes/pattern.ts", "${name} must be a whole number of at least 1", UNIT],
  ["model/sketch-shapes/pattern.ts", "${name} must be a length in mm.", UNIT],
  ["model/sketch-shapes/pattern.ts", "${name} must be greater than 0.", UNIT],
  ["model/sketch-shapes/pattern.ts", "${name} must be an angle in degrees.", UNIT],
  ["model/sketch-shapes/polygon.ts", "${what} must be a positive length in mm.", UNIT],
  ["model/sketch-shapes/rectangle-center.ts", "A rectangle width must be a positive length in mm.", UNIT],
  ["model/sketch-shapes/rectangle-center.ts", "A rectangle height must be a positive length in mm.", UNIT],
  ["model/sketch-shapes/rectangle3p.ts", "A rectangle length must be a positive length in mm.", UNIT],
  ["model/sketch-shapes/rectangle3p.ts", "A rectangle width must be a positive length in mm.", UNIT],
  ["model/sketch-shapes/slot.ts", "The width of a slot must be a positive length in mm.", UNIT],
  ["model/sketch-shapes/spline.ts", "The degree of a spline is a whole number from ", INPUT],
  ["model/sketch-shapes/text.ts", "The height of a text must be a length in mm.", UNIT],
  ["model/sketch-shapes/text.ts", "The height of a text is a plain length: a formula would not resize the stored letters.", INPUT],
  ["model/sketch-shapes/text.ts", "The direction of a text must be a finite angle in degrees.", UNIT],
];

const placeOf = (site: Site) => COMMAND_ONLY.filter(([file, message]) => file === site.file && site.message.startsWith(message.slice(0, 60)));

describe("the refusals of the sketch editor", () => {
  it("are found in the source (the scan itself works)", () => {
    expect(sites.length).toBeGreaterThan(100);
    expect(sites.filter((s) => s.coded).length).toBeGreaterThan(60);
    expect(sites.some((s) => s.message.startsWith('The sketch has no point "${input.snap}"'))).toBe(true);
  });

  it("carry a code, except the places only a command or a script reaches", () => {
    const uncoded = sites.filter((s) => !s.coded);
    expect(uncoded.filter((s) => placeOf(s).length === 0).map((s) => `${s.file}: ${s.message}`)).toEqual([]);
  });

  it("are listed once each, and only while the place still throws without a code", () => {
    const uncoded = sites.filter((s) => !s.coded);
    for (const site of uncoded) expect(placeOf(site), `${site.file}: ${site.message}`).toHaveLength(1);
    const used = new Set(uncoded.flatMap((s) => placeOf(s)));
    expect(COMMAND_ONLY.filter((entry) => !used.has(entry)).map(([file, message]) => `${file}: ${message}`)).toEqual([]);
  });

  it("are built by hand with a code too (the outcomes of the editor that name no Invalid)", () => {
    // The files that answer the edits of the open sketch (the plane of a sketch is changed through the model, with its own words).
    const answering = ["sketch-editor.ts", "drag-session.ts"].map((name) => join(root, "model", name));
    const byHand = answering.flatMap((path) => readFileSync(path, "utf8").split("\n").filter((line) => line.includes('reason: "invalid"')));
    expect(byHand.length).toBeGreaterThan(5);
    // Exempt: the ones that pass on what an Invalid carries (invalidParts), and a formula's refusal (binding, worded by bindingRefusalText).
    expect(byHand.filter((line) => !/code|invalidParts|binding/.test(line)).map((line) => line.trim())).toEqual([]);
  });

  // Fails to compile when a code has no text, or when a text belongs to no code.
  type WordedCode = keyof Messages["sketch"]["reject"]["invalidCode"];
  true satisfies [InvalidCode, WordedCode] extends [WordedCode, InvalidCode] ? true : never;

  it("have a German and an English text for every code, with the numbers the code lists and no other", () => {
    const placeholders = (text: string): string[] => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!))].sort();
    for (const language of ["de", "en"] as const) {
      const texts = (catalogues[language].sketch.reject as unknown as { invalidCode: Record<string, string> }).invalidCode;
      expect([language, Object.keys(texts).sort()]).toEqual([language, Object.keys(INVALID_CODES).sort()]);
      for (const code of Object.keys(INVALID_CODES) as InvalidCode[]) {
        expect([language, code, texts[code]!.trim() === ""]).toEqual([language, code, false]);
        expect([language, code, placeholders(texts[code]!)]).toEqual([language, code, [...INVALID_CODES[code]].sort()]);
      }
    }
  });

  it("use every code somewhere", () => {
    const code = files
      .map((f) => readFileSync(f, "utf8"))
      .join("\n")
      .replace(/export const INVALID_CODES = \{[\s\S]*?\n\} as const/, "");
    const unused = (Object.keys(INVALID_CODES) as InvalidCode[]).filter((c) => !new RegExp(`["']${c}["']`).test(code));
    expect(unused).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The dialog the user sees

describe("the dialog of a refusal", () => {
  type Scenario = [name: string, action: Rejection["action"]["kind"], run: (s: Opened) => Promise<unknown>, de: { title: string; text: string }, en: { title: string; text: string }];

  const line = async (s: Opened, a: [number, number], b: [number, number]): Promise<string> => {
    await s.editor.addShape("line", { a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] } });
    return s.now().lines.at(-1)!.id;
  };

  const scenarios: Scenario[] = [
    [
      "ellipse with equal radii",
      "ellipse",
      (s) => s.editor.addShape("ellipse", { center: { x: 50, y: 0 }, majorEnd: { x: 65, y: 0 }, minor: { radius: mm(15) } }),
      { title: "Ellipse nicht übernommen", text: "Hauptradius und Nebenradius dürfen nicht gleich sein: Gleiche Radien ergeben einen Kreis, den du mit dem Kreis-Werkzeug zeichnest." },
      { title: "Ellipse not applied", text: "The major and the minor radius must differ: equal radii make a circle, which you draw with the circle tool." },
    ],
    [
      "everything chosen is its own mirror image",
      "mirror",
      async (s) => s.editor.addShape("mirror", { sources: [await line(s, [-10, 5], [10, 5])], axis: "l9" }),
      { title: "Spiegeln nicht möglich", text: "Alles Gewählte liegt auf der Spiegellinie oder ist sein eigenes Spiegelbild. Es gibt nichts, was sich auf die andere Seite kopieren ließe." },
      { title: "Cannot mirror", text: "Everything chosen lies on the mirror line or is its own mirror image. There is nothing to copy to the other side." },
    ],
    [
      "a circle through three points on one line",
      "circle3p",
      (s) => s.editor.addShape("circle3p", { p1: { x: 0, y: 0 }, p2: { x: 10, y: 0 }, p3: { x: 20, y: 0 } }),
      { title: "Kreis nicht übernommen", text: "Die drei Punkte liegen auf einer Geraden, durch sie geht kein Kreis." },
      { title: "Circle not applied", text: "The three points lie on one line, so no circle passes through them." },
    ],
    [
      "a copy of a pattern is patterned again",
      "patternRect",
      async (s) => {
        const source = await line(s, [10, 0], [20, 5]);
        await s.editor.addShape("pattern", { kind: "rectangular", sources: [source], count1: 2, spacing1: mm(30) });
        const copy = s.now().patterns![0]!.instances[0]!.copies[0]!;
        return s.editor.addShape("pattern", { kind: "rectangular", sources: [copy], count1: 2, spacing1: mm(30) });
      },
      { title: "Anordnung nicht übernommen", text: "Kopien einer Anordnung lassen sich nicht erneut anordnen. Ordne stattdessen die Quellen an." },
      { title: "Pattern not applied", text: "Copies of a pattern cannot be patterned again. Make a pattern of the sources instead." },
    ],
    [
      "more places than a pattern may have",
      "patternCirc",
      async (s) => s.editor.addShape("pattern", { kind: "circular", sources: [await line(s, [10, 0], [20, 5])], count1: 501, center: { x: 0, y: 0 } }),
      { title: "Anordnung nicht übernommen", text: "Eine Anordnung hat höchstens 500 Plätze, du hast 501." },
      { title: "Pattern not applied", text: "A pattern has at most 500 places, you have 501." },
    ],
    // "No room is left in the sketch for another pattern" (patternNoRoom) is not reached through the editor any more: with
    // maxPatternCopiedValues at 25000 the most places of a pattern and the count of constraints and pattern equations
    // (maxSketchConstraints) refuse first. The room it is based on is checked in tests/unit/model/pattern-values.test.ts.
    [
      "a start point on the centre of an arc",
      "arcCenter",
      (s) => s.editor.addShape("arc", { center: { x: 5, y: 5 }, start: { x: 5, y: 5 }, end: { x: 9, y: 5 } }),
      { title: "Bogen nicht übernommen", text: "Dieser Punkt darf nicht im Mittelpunkt liegen." },
      { title: "Arc not applied", text: "This point must not lie on the centre." },
    ],
    [
      "a polygon with two sides",
      "polygonInner",
      (s) => s.editor.addShape("polygon", { mode: "inner", sides: 2, center: { x: 0, y: 0 }, diameter: mm(10), dimension: false, angle: 0 }),
      { title: "Polygon nicht übernommen", text: "Ein Polygon hat 3 bis 100 Seiten, nicht 2." },
      { title: "Polygon not applied", text: "A polygon has 3 to 100 sides, not 2." },
    ],
  ];

  it.each(scenarios)("%s is worded under the title of what the user made, in both languages, without the English sentence", async (_name, kind, run, de, en) => {
    const s = await open();
    const outcome = (await run(s)) as Rejection["outcome"];
    expect(outcome).toMatchObject({ ok: false, reason: "invalid", code: expect.any(String) });
    const rejection: Rejection = { action: { kind } as Rejection["action"], outcome, view: new FakeEditor().getView() };
    for (const [language, expected] of [["de", de], ["en", en]] as const) {
      const shown = rejectText(makeState(language).t, rejection, language === "de");
      expect([language, shown.title]).toEqual([language, expected.title]);
      expect(shown.code).toBe("HC-SKETCH-INVALID");
      const text = shown.blocks.map((b) => b.text).join("\n");
      expect([language, text.includes(expected.text)]).toEqual([language, true]);
      // The English words of the editor may equal the English text; the German dialog never carries them.
      expect([language, language === "de" && text.includes((outcome as { message: string }).message)]).toEqual([language, false]);
    }
  });

  it("a dimension keeps the general title (its own title says the maths contradicts the sketch, which is not the case)", async () => {
    const s = await open();
    const [a, b] = [await line(s, [10, 0], [30, 0]), await line(s, [10, 10], [30, 10])];
    const outcome = (await s.editor.addDimension("angle", [a, b], null, { x: 20, y: 5 })) as Rejection["outcome"];
    expect(outcome).toMatchObject({ ok: false, reason: "invalid", code: "dimensionParallel" });
    const rejection: Rejection = { action: { kind: "dimension", dimension: { dimKind: "angle", refs: [a, b], label: { x: 20, y: 5 } } } as Rejection["action"], outcome, view: new FakeEditor().getView() };
    const shown = rejectText(makeState("de").t, rejection, true);
    expect(shown.title).toBe("Diese Änderung ist nicht möglich");
    expect(shown.blocks.map((x) => x.text).join("\n")).toContain("Die beiden Linien sind parallel, zwischen ihnen gibt es keinen Winkel zu bemaßen.");
  });
});
