// The shared frame of the function dialogs, rendered to static markup (no browser in the unit tests): the fields as data become rows, the
// message has its two lines of room in every state, a row that comes and goes keeps its place, a selection field shows what is chosen
// (and the state "reference lost"), the operation field offers only what a kind switches on, and the keyboard rules are plain functions.
// The typing, the focus and the layout in a real window are in tests/e2e (extrude.spec.ts runs on this frame).
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { EXTRUDE_DEFAULT_LENGTH, EXTRUDE_START_LENGTH_MM } from "../../../app/src/steps/extrude/defaults.ts";
import type { NameScope } from "../../../app/src/document/expression-input.ts";
import { fieldNames, fieldProblem, valueKindOf } from "../../../app/src/ui/feature-dialog/number.ts";
import { FEATURE_START_LENGTH, FEATURE_START_LENGTH_MM } from "../../../app/src/ui/feature-dialog/defaults.ts";
import { confirmsOnKey, mayTakeKeyboard } from "../../../app/src/ui/feature-dialog/keys.ts";
import { offeredOperations, operationOptions, operationTestId } from "../../../app/src/ui/feature-dialog/operation.ts";
import { FEATURE_OPERATIONS, PICK_KINDS, type FeatureOperation, type FieldSpec, type NumberFieldSpec, type PickFieldSpec } from "../../../app/src/ui/feature-dialog/types.ts";
import { checkFields, primaryField } from "../../../app/src/ui/feature-dialog/validate.ts";
import { lostMessageOf, pickText } from "../../../app/src/ui/feature-dialog/pick.ts";

// The components are loaded through variable paths: the node project of the tests has no JSX setting, Vitest compiles the files itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { FeatureDialog, FeatureDialogPanel, PickHint } = await load<{
  FeatureDialog: ComponentType<Record<string, unknown>>;
  FeatureDialogPanel: ComponentType<Record<string, unknown>>;
  PickHint: ComponentType<Record<string, unknown>>;
}>("../../../app/src/ui/feature-dialog/FeatureDialog.tsx");

const noop = () => undefined;

const length: NumberFieldSpec = { type: "length", id: "distance", label: "Abstand", value: "10", onChange: noop, unit: "mm", ariaLabel: "Abstand (Einheit: Millimeter)", primary: true, testId: "t-distance", decimal: "comma" };
const pick: PickFieldSpec = { type: "pick", id: "input", label: "Profil", kind: "profile", chosen: [], emptyText: "Keine Fläche gewählt", testId: "t-pick" };

function dialog(fields: readonly FieldSpec[], props: Record<string, unknown> = {}): string {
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
      onConfirm: noop,
      onCancel: noop,
      ...props,
    }),
  );
}

describe("language", () => {
  beforeAll(() => i18n.setLanguage("de"));

  describe("the frame", () => {
    it("has the window, the head, the buttons and the test ids of its id", () => {
      const html = dialog([length]);
      expect(html).toContain('role="dialog"');
      expect(html).toContain('aria-label="Testfunktion"');
      for (const part of ["dialog", "close", "cancel", "ok", "hint"]) expect(html).toContain(`data-testid="t-${part}"`);
      expect(html).toContain("Testfunktion");
      // The frame's own words for the buttons.
      expect(html).toMatch(/data-testid="t-cancel"[^>]*>.*Abbrechen/);
      expect(html).toMatch(/data-testid="t-ok"[^>]*>.*OK/);
    });

    it("takes the words of a kind for the buttons where it has its own", () => {
      const html = dialog([length], { cancelLabel: "Verwerfen", confirmLabel: "Übernehmen" });
      expect(html).toMatch(/data-testid="t-cancel"[^>]*>.*Verwerfen/);
      expect(html).toMatch(/data-testid="t-ok"[^>]*>.*Übernehmen/);
    });

    it("switches OK off while the values cannot become a step, and shows the spinner over the label while it confirms", () => {
      const ok = (html: string) => /<button[^>]*data-testid="t-ok"[^>]*>/.exec(html)?.[0] ?? "";
      expect(ok(dialog([length], { canConfirm: false }))).toContain('disabled=""');
      expect(ok(dialog([length], { canConfirm: true }))).not.toContain('disabled=""');
      const confirming = dialog([length], { canConfirm: true, confirming: true });
      expect(ok(confirming)).toContain('aria-busy="true"');
      // The label stays in place (invisible) under the spinner, so the button never changes its size.
      expect(confirming).toMatch(/class="[^"]*invisible[^"]*"[^>]*>OK/);
    });

    it("marks a pending preview and the mode on the window", () => {
      const html = dialog([length], { pending: true, mode: "edit" });
      expect(html).toContain('data-pending="true"');
      expect(html).toContain('data-mode="edit"');
      expect(dialog([length])).not.toContain("data-pending");
    });

    it("keeps two lines of room for the message in every state, so nothing moves when it changes", () => {
      const calm = dialog([length], { message: { text: "Hinweis", problem: false } });
      const problem = dialog([length], { message: { text: "Der Abstand ist 0.", problem: true } });
      const room = (html: string) => /<p[^>]*data-testid="t-hint"[^>]*class="([^"]*)"/.exec(html)?.[1] ?? /<p[^>]*class="([^"]*)"[^>]*data-testid="t-hint"/.exec(html)?.[1];
      // The same size classes in both states; only the colour changes.
      const size = (html: string) => room(html)!.split(" ").filter((c) => !c.startsWith("text-error") && !c.startsWith("text-muted"));
      expect(size(calm)).toEqual(size(problem));
      expect(room(calm)).toContain("min-h-[34px]");
      // Two lines of 12 px text at the line height 1.35 fit in the reserved 34 px.
      expect(2 * 12 * 1.35).toBeLessThanOrEqual(34);
      expect(problem).toContain('data-invalid="true"');
      expect(calm).not.toContain("data-invalid");
      expect(problem).toContain('aria-live="polite"');
    });

    it("puts the message under the field it is named for, and under the last one by default", () => {
      const rows: FieldSpec[] = [pick, length, { type: "check", id: "keep", label: "", text: "Original behalten", checked: false, onChange: noop, testId: "t-keep" }];
      const under = dialog(rows, { messageAfter: "distance" });
      expect(under.indexOf("t-distance")).toBeLessThan(under.indexOf("t-hint"));
      expect(under.indexOf("t-hint")).toBeLessThan(under.indexOf("t-keep"));
      const last = dialog(rows);
      expect(last.indexOf("t-keep")).toBeLessThan(last.indexOf("t-hint"));
    });

    it("keeps a row that comes and goes in its place: invisible and out of the reading order, never removed", () => {
      const row = (hidden: boolean | undefined): FieldSpec => ({ type: "choice", id: "target", label: "Zielkörper", ariaLabel: "Ziel", value: "a", onChange: noop, options: [{ value: "a", label: "Körper1", testId: "t-target-a" }], ...(hidden === undefined ? {} : { hidden }) });
      const hidden = dialog([length, row(true)]);
      // A choice (a bar of words) is a `wrap` row: a line that breaks under its name when the bar does not fit beside it.
      expect(hidden).toMatch(/<div class="invisible" aria-hidden="true"><div class="mb-2.5 flex min-h-7 flex-wrap/);
      expect(hidden).toContain("t-target-a");
      const shown = dialog([length, row(false)]);
      expect(shown).not.toContain("invisible");
      expect(shown).not.toContain('<div class="" aria-hidden');
      expect(shown).toContain('<div class="">');
      // A row that never hides has no wrapper at all.
      expect(dialog([length, row(undefined)])).not.toContain('<div class="">');
    });
  });

  describe("number fields", () => {
    it("draw the value with the unit behind it, the accessible name and the test id", () => {
      const html = dialog([length]);
      expect(html).toContain('value="10"');
      expect(html).toContain('aria-label="Abstand (Einheit: Millimeter)"');
      expect(html).toContain('data-testid="t-distance"');
      expect(html).toContain('data-decimal="comma"');
      expect(html).toContain('data-kind="length"');
      expect(html).toMatch(/>mm<\/span>/);
      expect(html).toContain(">Abstand<");
    });

    it("show a wrong value red with aria-invalid and not otherwise", () => {
      expect(dialog([{ ...length, invalid: true }])).toContain('aria-invalid="true"');
      expect(dialog([length])).not.toContain("aria-invalid");
    });

    it("an angle and a plain number are the same field with their own unit", () => {
      const html = dialog([{ ...length, type: "angle", id: "a", unit: "°", primary: false, testId: "t-angle" }, { ...length, type: "number", id: "n", unit: "", primary: false, testId: "t-count" }]);
      expect(html).toContain('data-kind="angle"');
      expect(html).toContain('data-kind="number"');
      expect(html).toContain("°");
    });

    it("pass what the frame does not decide on to the value field", () => {
      expect(dialog([{ ...length, extras: { "data-namespace": "feature" } }])).toContain('data-namespace="feature"');
    });
  });

  describe("selection fields", () => {
    it("say what is missing while nothing is chosen, with the kind's own symbol", () => {
      const html = dialog([pick]);
      expect(html).toContain("Keine Fläche gewählt");
      expect(html).not.toContain("data-chosen");
      expect(html).toContain('data-kind="profile"');
      expect(html).toContain("border-line-strong");
    });

    it("show the name of the one thing chosen, in the colour of a chosen field", () => {
      const html = dialog([{ ...pick, chosen: ["Fläche 1 · Skizze1"] }]);
      expect(html).toContain("Fläche 1 · Skizze1");
      expect(html).toContain('data-chosen="true"');
      expect(html).toContain("border-primary");
      // Without a clear button nothing is offered to clear.
      expect(html).not.toContain("t-pick-clear");
    });

    it("show the count for several and offer to clear them", () => {
      const html = dialog([{ type: "pick", id: "edges", label: "Kanten", kind: "edge", multiple: true, chosen: ["a", "b", "c"], emptyText: "Keine Kante gewählt", onClear: noop, testId: "t-edges" }]);
      expect(html).toContain("3 gewählt");
      expect(html).toContain('data-testid="t-edges-clear"');
      expect(html).toContain(">Leeren<");
      // Cleared: the empty text, no button.
      const empty = dialog([{ type: "pick", id: "edges", label: "Kanten", kind: "edge", multiple: true, chosen: [], emptyText: "Keine Kante gewählt", onClear: noop, testId: "t-edges" }]);
      expect(empty).toContain("Keine Kante gewählt");
      expect(empty).not.toContain("t-edges-clear");
    });

    it("tell the view what they accept: their own kind, or the filter they name", () => {
      expect(dialog([pick])).toContain('data-accepts="profile"');
      expect(dialog([{ type: "pick", id: "edges", label: "Kanten", kind: "edge", accepts: ["edge", "face"], chosen: [], emptyText: "–", testId: "t-e" }])).toContain('data-accepts="edge face"');
    });

    it("keep a place for the state 'reference lost': red, with the broken link and a button to choose again", () => {
      let clicked = 0;
      const html = dialog([{ ...pick, chosen: ["Fläche 3"], lost: { onRepick: () => (clicked += 1) } }]);
      expect(html).toContain("Bezug verloren");
      expect(html).toContain('data-lost="true"');
      expect(html).toContain("border-error");
      expect(html).toContain('data-testid="t-pick-repick"');
      expect(html).toContain(">Neu wählen<");
      // The lost state shows the broken link (its own glyph), not the name that is gone.
      expect(html).not.toContain("Fläche 3");
      expect(html).toContain("M3 3l18 18");
      expect(clicked).toBe(0);
    });

    it("let a kind put its own words into the lost state: the words in the field, the tooltip and the kind for the reader of the DOM", () => {
      const html = dialog([{ ...pick, chosen: ["x"], lost: { onRepick: noop, label: "Mehrdeutig: 3 Stücke", tip: "Ein Schritt hat sie zerlegt.", kind: "ambiguous" } }]);
      expect(html).toContain("Mehrdeutig: 3 Stücke");
      expect(html).not.toContain("Bezug verloren");
      expect(html).toContain('data-lost-kind="ambiguous"');
      expect(html).toContain("Ein Schritt hat sie zerlegt.");
      // Without words of its own the frame's are used, and the kind is "lost".
      const plain = dialog([{ ...pick, chosen: ["x"], lost: { onRepick: noop } }]);
      expect(plain).toContain("Bezug verloren");
      expect(plain).toContain('data-lost-kind="lost"');
      // An ambiguous reference has its own short words.
      expect(dialog([{ ...pick, chosen: ["x"], lost: { onRepick: noop, kind: "ambiguous" } }])).toContain("Mehrdeutig");
    });

    describe("the sentence of a lost field", () => {
      const sentence = "Die gewählte Achse gibt es im Modell nicht mehr. Wähle die Achse neu.";
      const other = "Ein früherer Schritt hat eine gewählte Fläche in Stücke zerlegt. Wähle die Flächen neu.";
      const lostPick = (id: string, text: string | undefined, extra: Partial<PickFieldSpec> = {}): PickFieldSpec => ({ ...pick, id, testId: `t-${id}`, chosen: ["x"], lost: { onRepick: noop, ...(text !== undefined ? { text } : {}) }, ...extra });
      /** The message line of the markup: its opening tag and its text. */
      const line = (markup: string): { tag: string; text: string } => {
        const m = /<p ([^>]*data-testid="t-hint"[^>]*)>([^<]*)<\/p>/.exec(markup);
        return { tag: m?.[1] ?? "", text: m?.[2] ?? "" };
      };

      it("stands once in the message line, in full, before the usual message, and the field points at the line", () => {
        const html = dialog([lostPick("a", sentence)], { message: { text: "Hinweis", problem: false } });
        expect(line(html).text).toBe(sentence);
        expect(line(html).tag).toContain('data-invalid="true"');
        expect(line(html).tag).toContain('data-source="lost"');
        expect(html.match(new RegExp(sentence, "g"))?.length).toBe(1);
        expect(html).not.toContain(">Hinweis<");
        expect(html).toContain('aria-describedby="t-hint"');
        // The field itself keeps its one-line pill: the short words, never the sentence.
        const pill = html.slice(html.indexOf('data-testid="t-a"'), html.indexOf(">Neu wählen<"));
        expect(pill).toContain("Bezug verloren");
        expect(pill).not.toContain("Achse");
        // A message is never cut: no ellipsis, no clamp, no single-line slot.
        expect(line(html).tag).not.toMatch(/truncate|line-clamp|text-ellipsis|whitespace-nowrap|overflow-hidden/);
      });

      it("goes before a refused number too: with the reference gone nothing can be computed", () => {
        const html = dialog([lostPick("a", sentence)], { message: { text: "Die Länge muss größer als 0 sein.", problem: true } });
        expect(line(html).text).toBe(sentence);
        expect(html).not.toContain("Die Länge muss größer als 0 sein.");
      });

      it("says the first lost field in the order of the fields, and the next one after it is chosen again", () => {
        const both = dialog([lostPick("a", sentence), lostPick("b", other)]);
        expect(line(both).text).toBe(sentence);
        const second = dialog([{ ...pick, id: "a", testId: "t-a", chosen: ["y"] }, lostPick("b", other)]);
        expect(line(second).text).toBe(other);
        // Nothing lost any more: the usual message is back.
        const none = dialog([{ ...pick, id: "a", testId: "t-a", chosen: ["y"] }, { ...pick, id: "b", testId: "t-b", chosen: ["z"] }]);
        expect(line(none).text).toBe("Hinweis");
        expect(line(none).tag).not.toContain("data-source");
        expect(none).not.toContain("aria-describedby");
      });

      it("keeps the room of the line: the same cell and the same invisible candidates with and without the state", () => {
        const reserve = [sentence, other, "Hinweis"];
        const resting = dialog([{ ...pick, chosen: ["x"] }], { messageReserve: reserve });
        const lost = dialog([lostPick("input", sentence)], { messageReserve: reserve });
        const reserved = (html: string): string[] => [...html.matchAll(/data-reserve="([^"]*)"/g)].map((m) => m[1]!);
        expect(reserved(lost)).toEqual(reserved(resting));
        expect(reserved(lost)).toContain(sentence);
        const cls = (html: string): string => /<p [^>]*class="([^"]*)"[^>]*data-testid="t-hint"|<p [^>]*data-testid="t-hint"[^>]*class="([^"]*)"/.exec(html)?.slice(1).join("") ?? "";
        expect(cls(lost).replace(/text-error|text-muted/, "")).toBe(cls(resting).replace(/text-error|text-muted/, ""));
      });

      it("lostMessageOf: only a field that is there and has a sentence counts", () => {
        expect(lostMessageOf([pick])).toBeNull();
        expect(lostMessageOf([lostPick("a", undefined)])).toBeNull();
        expect(lostMessageOf([lostPick("a", "", {})])).toBeNull();
        expect(lostMessageOf([lostPick("a", sentence, { hidden: true })])).toBeNull();
        expect(lostMessageOf([lostPick("a", sentence, { hidden: true, collapse: true })])).toBeNull();
        expect(lostMessageOf([lostPick("a", undefined), lostPick("b", other)])).toEqual({ text: other, problem: true });
      });
    });

    it("pickText: the one name, the count for several, the empty text for none", () => {
      const count = (n: number) => `${n} gewählt`;
      expect(pickText({ chosen: [], emptyText: "leer" }, count)).toBe("leer");
      expect(pickText({ chosen: ["A"], emptyText: "leer" }, count)).toBe("A");
      expect(pickText({ chosen: ["A", "B"], multiple: true, emptyText: "leer" }, count)).toBe("2 gewählt");
      // Without multiple, a second name never reads as a count.
      expect(pickText({ chosen: ["A", "B"], emptyText: "leer" }, count)).toBe("A");
    });

    it("know every kind of thing a function works on", () => {
      expect([...PICK_KINDS]).toEqual(["profile", "face", "edge", "body", "axis", "plane", "point", "vertex", "curve"]);
      for (const kind of PICK_KINDS) expect(dialog([{ ...pick, kind }])).toContain(`data-kind="${kind}"`);
    });
  });

  describe("choice and check fields", () => {
    it("draw a segmented bar with the options and a button next to it", () => {
      const html = dialog([
        {
          type: "choice",
          id: "direction",
          label: "Richtung",
          ariaLabel: "Richtung",
          value: "oneSide",
          onChange: noop,
          options: [
            { value: "oneSide", label: "Eine Seite", testId: "t-one" },
            { value: "symmetric", label: "Symmetrisch", testId: "t-sym" },
          ],
          trailing: ({ focusPrimary }: { focusPrimary: () => void }) => createElement("button", { type: "button", "data-testid": "t-flip", onClick: focusPrimary }, "Umkehren"),
        },
      ]);
      expect(html).toContain('role="radiogroup"');
      expect(html).toMatch(/data-testid="t-one"[^>]*>.*Eine Seite/);
      expect(html).toContain('aria-checked="true"');
      expect(html).toContain('data-testid="t-flip"');
    });

    it("say so instead of an empty bar while there is nothing to choose from", () => {
      const html = dialog([{ type: "choice", id: "t", label: "Ziel", ariaLabel: "Ziel", value: "", onChange: noop, options: [], empty: { text: "Es gibt keinen Körper.", testId: "t-none" } }]);
      expect(html).toContain("Es gibt keinen Körper.");
      expect(html).toContain('data-testid="t-none"');
      expect(html).not.toContain("radiogroup");
    });

    it("a check field is the shared checkbox with its text", () => {
      const html = dialog([{ type: "check", id: "keep", label: "Option", text: "Original behalten", checked: true, onChange: noop, testId: "t-keep" }]);
      expect(html).toContain('type="checkbox"');
      expect(html).toContain('data-testid="t-keep"');
      expect(html).toContain("Original behalten");
      expect(html).toMatch(/checked=""/);
    });
  });

  describe("the operation field", () => {
    const operation = (available: readonly FeatureOperation[], extra: Record<string, unknown> = {}): FieldSpec => ({ type: "operation", id: "op", value: "newBody", onChange: noop, available, testIdPrefix: "t", ...extra });

    it("offers new body and join, with the frame's words, the name of the row and the test ids of the prefix", () => {
      const html = dialog([operation(["newBody", "join"])]);
      expect(html).toContain(">Ergebnis<");
      expect(html).toMatch(/data-testid="t-new-body"[^>]*>.*Neuer Körper/);
      expect(html).toMatch(/data-testid="t-join"[^>]*>.*Verbinden/);
      expect(html).not.toContain("t-cut");
      expect(html).not.toContain("t-intersect");
    });

    it("offers cut and intersect once a kind switches them on, always in the frame's order", () => {
      const html = dialog([operation(["intersect", "cut", "join", "newBody"])]);
      const at = ["t-new-body", "t-join", "t-cut", "t-intersect"].map((id) => html.indexOf(`data-testid="${id}"`));
      expect(at.every((i) => i > 0)).toBe(true);
      expect([...at].sort((a, b) => a - b)).toEqual(at);
      expect(html).toContain("Abziehen");
      expect(html).toContain("Schneiden");
    });

    it("uses the words of a kind where it says it differently", () => {
      const html = dialog([operation(["newBody", "join"], { labels: { join: "Verbinden" }, label: "Wirkung" })]);
      expect(html).toContain("Verbinden");
      expect(html).toContain(">Wirkung<");
    });

    it("operationOptions and offeredOperations are pure", () => {
      expect(offeredOperations(["join", "newBody"])).toEqual(["newBody", "join"]);
      expect(offeredOperations([])).toEqual([]);
      expect([...FEATURE_OPERATIONS]).toEqual(["newBody", "join", "cut", "intersect"]);
      expect(operationTestId("extrude", "newBody")).toBe("extrude-new-body");
      const words = { newBody: "N", join: "J", cut: "C", intersect: "I" };
      const options = operationOptions({ available: ["join", "cut"], testIdPrefix: "x", tips: { join: "tip" }, labels: { cut: "Abzug" } }, words);
      expect(options.map((o) => [o.value, o.label, o.testId])).toEqual([
        ["join", "J", "x-join"],
        ["cut", "Abzug", "x-cut"],
      ]);
      expect(options[0]!.hint).toBe("tip");
      expect(options[1]!.hint).toBeUndefined();
    });
  });

  describe("the panel and the hint bar", () => {
    it("lays a failure under the dialog as a notice (absolute), with its code", () => {
      const html = renderToStaticMarkup(
        createElement(
          FeatureDialogPanel,
          { id: "t", failure: { headline: "Vorschau nicht möglich", reason: "kein Körper", code: "HC-T-1", details: [{ kind: "text", text: "Mit diesen Werten gibt es keinen Körper." }] } },
          createElement("div", null, "Dialog"),
        ),
      );
      expect(html).toContain('data-testid="t-panel"');
      expect(html).toContain('data-testid="t-failure"');
      expect(html).toContain('data-code="HC-T-1"');
      // The headline is only what failed; the reason waits behind the arrow.
      expect(html).toContain("Vorschau nicht möglich");
      expect(html).not.toContain("kein Körper");
      expect(html).toMatch(/<div class="absolute [^"]*"[^>]*data-testid="t-failure"/);
    });

    it("lays a note under the dialog where there is no failure, and shows nothing otherwise", () => {
      const note = renderToStaticMarkup(createElement(FeatureDialogPanel, { id: "t", note: { testId: "t-gone", text: "Die Fläche gibt es nicht mehr." } }, createElement("div", null, "Dialog")));
      expect(note).toContain('data-testid="t-gone"');
      expect(note).toContain("Die Fläche gibt es nicht mehr.");
      const none = renderToStaticMarkup(createElement(FeatureDialogPanel, { id: "t" }, createElement("div", null, "Dialog")));
      expect(none).not.toContain("t-failure");
      expect(none).not.toContain("role=\"status\"");
    });

    it("the hint bar names the key that ends it", () => {
      const html = renderToStaticMarkup(createElement(PickHint, { testId: "t-hint-bar", glyph: "fnExtrude", text: "Wähle eine Fläche", keyLabel: "Esc" }));
      expect(html).toContain('data-testid="t-hint-bar"');
      expect(html).toContain("Wähle eine Fläche");
      expect(html).toContain("<kbd");
      expect(html).toContain("Esc");
    });

    it("every tooltip inside a dialog is placed against the window: a hidden tooltip adds nothing to the height the fields scroll", () => {
      // An absolutely placed tooltip, even invisible, extends the scrollable overflow of the field area (Prägen: 35 px of nothing to scroll).
      const html = dialog([
        { ...pick, chosen: ["x"], tip: "Ein Hinweis zum Feld.", lost: { onRepick: noop, text: "Satz", tip: "Warum es fehlt." }, onClear: noop },
        { ...pick, id: "b", testId: "t-b", chosen: [], tip: "Noch ein Hinweis." },
        { type: "choice", id: "c", label: "Art", ariaLabel: "Art", value: "a", onChange: noop, options: [{ value: "a", label: "A", tip: "Erste Art." }, { value: "b", label: "B", disabled: true, hint: "Geht hier nicht." }] },
      ]);
      const tips = [...html.matchAll(/<span class="hc-tip[^"]*"([^>]*)>/g)].map((m) => m[1]!);
      expect(tips.length).toBeGreaterThanOrEqual(5);
      for (const attributes of tips) expect(attributes).toContain("data-fixed");
    });

    it("the hint bar starts centred in the view and is placed beside the dialog only after it measured one", () => {
      const html = renderToStaticMarkup(createElement(PickHint, { testId: "t-hint-bar", glyph: "fnExtrude", text: "Wähle eine Fläche", keyLabel: "Esc" }));
      expect(html).toContain('data-hint-place="centred"');
      expect(html).toContain("left-1/2");
    });
  });
});

describe("language: English", () => {
  beforeAll(() => i18n.setLanguage("en"));
  it("has the frame's words in English too", () => {
    const html = dialog([{ type: "operation", id: "op", value: "newBody", onChange: noop, available: ["newBody", "join", "cut", "intersect"], testIdPrefix: "t" }, { ...pick, chosen: ["a", "b"], multiple: true, onClear: noop, lost: undefined }]);
    expect(html).toMatch(/data-testid="t-ok"[^>]*>.*OK/);
    expect(html).toContain("Cancel");
    for (const word of ["Result", "New body", "Join", "Cut", "Intersect", "2 selected", "Clear"]) expect(html).toContain(word);
  });
});

describe("the rules of a list of fields", () => {
  it("refuses a field id used twice, a second primary field and a message under a field that is not there", () => {
    expect(() => checkFields("t", [length, length])).toThrow(/field "distance" twice/);
    expect(() => checkFields("t", [length, { ...length, id: "other" }])).toThrow(/more than one primary/);
    expect(() => checkFields("t", [length], "nowhere")).toThrow(/under the field "nowhere"/);
    expect(() => checkFields("t", [pick, length], "distance")).not.toThrow();
    expect(() => dialog([length, length])).toThrow(/twice/);
  });

  it("finds the one primary number field", () => {
    expect(primaryField([pick, length])?.id).toBe("distance");
    expect(primaryField([pick])).toBeUndefined();
    expect(primaryField([{ ...length, primary: false }])).toBeUndefined();
  });
});

describe("the keyboard", () => {
  const press = (key: string, button: { role: string | null } | null = null, composing = false) => confirmsOnKey({ key, composing, button });

  it("Enter confirms from the field and from anywhere except a plain button, which keeps its own Enter", () => {
    expect(press("Enter")).toBe(true);
    expect(press("Enter", { role: null })).toBe(false);
    expect(press("Enter", { role: "tab" })).toBe(false);
  });

  it("Enter on a choice of a segmented bar (a radio button) confirms too", () => {
    expect(press("Enter", { role: "radio" })).toBe(true);
  });

  it("other keys and an input method that is composing never confirm", () => {
    expect(press("Escape")).toBe(false);
    expect(press(" ")).toBe(false);
    expect(press("Enter", null, true)).toBe(false);
  });

  it("the number field takes the keyboard unless a text field outside the dialog has it", () => {
    expect(mayTakeKeyboard({ inTextField: false, insideDialog: false })).toBe(true);
    expect(mayTakeKeyboard({ inTextField: true, insideDialog: true })).toBe(true);
    expect(mayTakeKeyboard({ inTextField: true, insideDialog: false })).toBe(false);
  });
});

describe("the start values", () => {
  it("a length starts at 10 mm, for the frame and for the extrusion alike", () => {
    expect(FEATURE_START_LENGTH_MM).toBe(10);
    expect(FEATURE_START_LENGTH).toEqual({ value: 10, unit: "mm" });
    expect(EXTRUDE_START_LENGTH_MM).toBe(FEATURE_START_LENGTH_MM);
    expect(EXTRUDE_DEFAULT_LENGTH).toEqual(FEATURE_START_LENGTH);
  });
});

describe("number fields with the names of the document", () => {
  const scope: NameScope = { resolve: (key) => (key === "d0" ? { value: 40, kind: "length" } : undefined) };
  const formula = (value: string, over: Partial<NumberFieldSpec> = {}): NumberFieldSpec => ({ ...length, value, names: { sign: "nonZero", scope, decimalComma: true }, ...over });

  it("the kind of the value comes from the type of the field, the rest from the step", () => {
    expect(valueKindOf("length")).toBe("length");
    expect(valueKindOf("angle")).toBe("angle");
    expect(valueKindOf("number")).toBe("scalar");
    expect(fieldNames(formula("1"))).toMatchObject({ kind: "length", sign: "nonZero", decimalComma: true });
    expect(fieldNames({ ...formula("1"), type: "number" })?.kind).toBe("scalar");
    expect(fieldNames(length)).toBeUndefined();
  });

  it("a valid formula shows its value in the place of the unit, a wrong one shows red", () => {
    beforeLanguage();
    const ok = dialog([formula("d0 / 2")]);
    expect(ok).toContain("= 20");
    expect(ok).not.toContain("aria-invalid");
    expect(dialog([formula("d0 +")])).toContain('aria-invalid="true"');
    expect(dialog([formula("zzz * 2")])).toContain('aria-invalid="true"');
  });

  it("a field without names stays a plain number field: a formula is no error there, the frame's own verdict decides", () => {
    expect(dialog([{ ...length, value: "d0 / 2" }])).not.toContain("aria-invalid");
  });

  it("fieldProblem hands the error of a wrong text to the words of the caller, and says nothing for a good or an empty one", () => {
    const describe = (error: { error: string }) => `Problem: ${error.error}`;
    expect(fieldProblem(formula("d0 / 2"), describe)).toBeNull();
    expect(fieldProblem(formula(""), describe)).toBeNull();
    expect(fieldProblem(formula("d0 +"), describe)).toBe("Problem: expression");
    expect(fieldProblem({ ...length, value: "d0 +" }, describe)).toBeNull();
  });
});

function beforeLanguage(): void {
  i18n.setLanguage("de");
}
