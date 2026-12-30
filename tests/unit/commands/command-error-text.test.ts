// A command that fails with a refusal the interface words itself (an Invalid with a code) hands the code and its numbers on in the error's
// details, and commandErrorText says it in the language of the interface; the error's own message stays English for scripts and logs.
import { describe, expect, it } from "vitest";
import { commandErrorText, commandErrorWords } from "../../../app/src/commands/common.ts";
import type { CommandError } from "../../../app/src/commands/registry.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import { MAX_ANIMATIONS } from "../../../app/src/document/animations.ts";
import { loadCatalogue, makeState } from "../../../app/src/i18n/core.ts";
import { linkedText } from "../../../app/src/model/linked-text.ts";
import { setup } from "./helpers.ts";

async function withSketch() {
  const s = setup();
  expect(await s.commands.run("sketch.create", { plane: "xy" })).toMatchObject({ ok: true });
  return s;
}

const errorOf = (answer: Awaited<ReturnType<Awaited<ReturnType<typeof withSketch>>["commands"]["run"]>>): CommandError => {
  if (answer.ok) throw new Error("the command should have failed");
  return answer.error;
};

describe("the words of a failed command", () => {
  it("a refusal with a code carries it, and the text is in the language asked for", async () => {
    const s = await withSketch();
    const error = errorOf(await s.commands.run("sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 40, y: 0 } }));
    expect(error).toMatchObject({ code: "invalid", message: "sketch.rectangle.add: The two corners of a rectangle must differ in both directions.", details: { invalidCode: "rectangleFlat" } });
    expect(commandErrorText(makeState("de").t, error)).toBe("Die beiden Ecken müssen sich waagerecht und senkrecht unterscheiden, sonst hat das Rechteck keine Fläche.");
    expect(commandErrorText(makeState("en").t, error)).toBe("The two corners must differ horizontally and vertically, or the rectangle has no area.");
  });

  it("the numbers of the refusal are in the text", () => {
    const error: CommandError = { code: "invalid", message: "English", details: { invalidCode: "patternTooMany", invalidParams: { max: 500, got: 600 } } };
    expect(commandErrorText(makeState("de").t, error)).toBe("Eine Anordnung hat höchstens 500 Plätze, du hast 600.");
  });

  it("a part that comes from a file is named with the reason, in the language asked for", () => {
    const error: CommandError = { code: "refused", message: "English", details: { reason: "linked", linked: { what: "formula", component: "h40", name: "Bein", id: "q5", used: "Hoehe" } } };
    expect(commandErrorText(makeState("de").t, error)).toBe("„Hoehe“ gehört zu „Bein“ aus einer Datei. Nimm einen eigenen Parameter.");
  });

  it.each(["de", "en", "es", "fr", "it", "ru"] as const)("every reason a part from a file gives has a sentence of its own with the name of the part (%s)", (language) => {
    const words = (["content", "into", "order", "marker", "formula", "look", "link"] as const).map((what) => linkedText(makeState(language).t, { what, component: "h40", name: "Bein", id: "q5", used: "Hoehe" }));
    expect(new Set(words).size).toBe(7);
    expect(words.filter((text) => /[{}]|main\.linked/.test(text) || !text.includes("Bein"))).toEqual([]);
  });

  // Reading the texts of the other languages for the first time takes a while.
  it("what the registry says no to by itself, and too many animations, are said in every language", { timeout: 60_000 }, async () => {
    const s = setup();
    const said = async (id: string, params: object): Promise<CommandError> => errorOf(await s.commands.run(id, params));
    const errors: CommandError[] = [];
    const release = s.commands.workspace.claimDialog("extrude")!;
    errors.push(await said("lamp.delete", { lamps: ["z1"] }), await said("animation.create", { name: "A" }));
    release();
    const group = s.store.beginGroup();
    errors.push(await said("lamp.delete", { lamps: ["z1"] }));
    group.close();
    s.commands.workspace.setMode("animation");
    errors.push(await said("lamp.delete", { lamps: ["z1"] }));
    s.commands.workspace.setMode("design");
    s.store.commit((d) => withCurrentFormat({ ...d, animations: Array.from({ length: MAX_ANIMATIONS }, (_, i) => ({ id: `z${i + 1000}`, name: `A${i}`, moves: [] })) }));
    errors.push(await said("animation.create", { name: "Neu" }));
    expect(errors.map((e) => commandErrorWords(makeState("de").t, e))).toEqual([
      "Ein Dialog ist offen. Bestätige oder schließe ihn zuerst.",
      "Ein Dialog ist offen. Bestätige oder schließe ihn zuerst.",
      "Eine Änderung läuft gerade. Versuche es gleich noch einmal.",
      "Geht in der Konstruktion",
      `Mehr als ${MAX_ANIMATIONS} Animationen gehen nicht. Lösch zuerst eine.`,
    ]);
    const words = new Set(errors.map((e) => commandErrorWords(makeState("de").t, e)));
    for (const language of ["en", "es", "fr", "it", "ru"] as const) {
      await loadCatalogue(language);
      for (const e of errors) words.add(commandErrorWords(makeState(language).t, e));
    }
    // Four sentences, the first of them twice, in six languages; none is the message of the error.
    expect([words.size, errors.some((e) => words.has(e.message)), words.has(null)]).toEqual([24, false, false]);
    expect(commandErrorWords(makeState("de").t, await said("lamp.delete", { lamps: ["z1"] }))).toBeNull();
  });

  it("a failure without a code, and any other kind of failure, keeps its own message", () => {
    expect(commandErrorText(makeState("de").t, { code: "invalid", message: "The sketch has no point \"p9\"." })).toBe('The sketch has no point "p9".');
    expect(commandErrorText(makeState("de").t, { code: "engine", message: "x", details: { invalidCode: "pointsSame" } })).toBe("x");
    expect(commandErrorText(makeState("de").t, { code: "invalid", message: "y", details: { invalidCode: "nonsense" } })).toBe("y");
  });
});
