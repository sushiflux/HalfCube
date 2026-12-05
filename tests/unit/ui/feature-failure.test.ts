// How a function dialog shows a failure: the structured FeatureFailure (headline, reason, code, details) instead of a string that the panel
// had to take apart (every kind, the pattern too, hands it over this way), the room reserved for the folded notice, and the time of
// the notice's copied text, which belongs to the failure it shows. Rendered to static markup (no browser in the unit tests); the layout in a
// real window is checked in the gallery (app/src/dev/block4-dialogs).
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { makeState } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { failureReserve, type FailureKind } from "../../../app/src/steps/common/message-reserve.ts";
import { datumFailureReserve } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { noticeSignature } from "../../../app/src/ui/error-notice-model.ts";
import { buildErrorText } from "../../../app/src/ui/errorText.ts";
import { failureBlocks, failureReserveOf, type FeatureFailure } from "../../../app/src/ui/feature-dialog/failure.ts";

// The components are loaded through variable paths: the node project of the tests has no JSX setting, Vitest compiles the files itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { FeatureDialogPanel } = await load<{ FeatureDialogPanel: ComponentType<Record<string, unknown>> }>("../../../app/src/ui/feature-dialog/FeatureDialog.tsx");
const { ErrorNotice } = await load<{ ErrorNotice: ComponentType<Record<string, unknown>> }>("../../../app/src/ui/ErrorNotice.tsx");

const failure: FeatureFailure = {
  headline: "Vorschau nicht möglich",
  reason: "Die Skizze ist nicht geschlossen",
  code: "HC-EXTRUDE-PROFILE_OPEN",
  details: [
    { kind: "text", text: "Mit diesen Werten gibt es keinen Körper." },
    { kind: "code", text: "Engine: profile p1 is open.", copyOnly: true },
  ],
};

const panel = (failureProp: unknown, props: Record<string, unknown> = {}): string =>
  renderToStaticMarkup(createElement(FeatureDialogPanel, { id: "t", failure: failureProp, ...props }, createElement("div", null, "Dialog")));

const failureNotice = (html: string): string => html.slice(html.indexOf('data-testid="t-failure"'));

describe("the structured failure of a function dialog", () => {
  beforeAll(() => i18n.setLanguage("de"));

  it("shows the headline and the code, and keeps the reason behind the arrow while folded", () => {
    const notice = failureNotice(panel(failure));
    expect(notice).toContain("Vorschau nicht möglich");
    expect(notice).toContain("(HC-EXTRUDE-PROFILE_OPEN)");
    expect(notice).toContain('data-code="HC-EXTRUDE-PROFILE_OPEN"');
    expect(notice).toContain('aria-expanded="false"');
    // Folded: the reason and the lead are not in the page, only behind the arrow.
    expect(notice).not.toContain("Die Skizze ist nicht geschlossen");
    expect(notice).not.toContain("Mit diesen Werten");
  });

  it("puts the reason first behind the arrow, then the details, and never shows the engine's copy-only line", () => {
    expect(failureBlocks(failure)).toEqual([{ kind: "text", text: "Die Skizze ist nicht geschlossen" }, ...failure.details]);
    const open = renderToStaticMarkup(createElement(ErrorNotice, { headline: failure.headline, code: failure.code, details: failureBlocks(failure), defaultOpen: true }));
    expect(open.indexOf("Die Skizze ist nicht geschlossen")).toBeGreaterThan(-1);
    expect(open.indexOf("Die Skizze ist nicht geschlossen")).toBeLessThan(open.indexOf("Mit diesen Werten"));
    expect(open).not.toContain("profile p1 is open");
  });

  it("copies everything while folded: headline, reason, details with the engine line, code, version and time", () => {
    const copy = buildErrorText({ headline: failure.headline, code: failure.code, blocks: failureBlocks(failure), version: "v1.2.3", environment: "Desktop win32", time: "04.12.2026 08:00:00" });
    const lines = copy.split("\n");
    expect(lines[0]).toBe("Vorschau nicht möglich (HC-EXTRUDE-PROFILE_OPEN)");
    for (const part of ["Die Skizze ist nicht geschlossen", "Mit diesen Werten gibt es keinen Körper.", "Engine: profile p1 is open.", "v1.2.3", "04.12.2026 08:00:00"]) expect(copy).toContain(part);
    expect(copy.indexOf("Die Skizze ist nicht geschlossen")).toBeLessThan(copy.indexOf("Mit diesen Werten"));
    expect(lines.at(-1)).toBe("HC-EXTRUDE-PROFILE_OPEN · v1.2.3 · Desktop win32 · 04.12.2026 08:00:00");
  });

  it("a failure without a reason (an engine that did not answer) shows its headline whole and has only its details behind the arrow", () => {
    const engine: FeatureFailure = { headline: "Die Engine hat die Vorschau nicht berechnet", code: "HC-EXTRUDE-ENGINE", details: [{ kind: "text", text: "Deine Eingaben bleiben erhalten." }] };
    expect(failureBlocks(engine)).toEqual(engine.details);
    expect(failureNotice(panel(engine))).toContain("Die Engine hat die Vorschau nicht berechnet");
    expect(failureBlocks({ ...engine, reason: "" })).toEqual(engine.details);
  });

  it("does not take a headline or a reason apart at a colon, however long the headline is", () => {
    const colon: FeatureFailure = { headline: "Gewinde: Außen nicht übernommen", reason: "Größe: M10 passt nicht", code: "HC-THREAD-THREAD_SIZE_MISMATCH", details: [] };
    const notice = failureNotice(panel(colon));
    // The whole headline stays the headline; the reason with its own colon stays behind the arrow, in one piece.
    expect(notice).toContain("Gewinde: Außen nicht übernommen");
    expect(notice).not.toContain("Größe: M10 passt nicht");
    const open = renderToStaticMarkup(createElement(ErrorNotice, { headline: colon.headline, code: colon.code, details: failureBlocks(colon), defaultOpen: true }));
    expect(open).toContain("Größe: M10 passt nicht");
    // A headline longer than the old 48 characters is no longer left whole with its reason glued to it.
    const long: FeatureFailure = { headline: "Die Verbindung der beiden Gewinde konnte nicht übernommen werden", reason: "Der Kern ist zu dünn", code: "HC-THREAD-X", details: [] };
    const longNotice = failureNotice(panel(long));
    expect(longNotice).toContain("Die Verbindung der beiden Gewinde konnte nicht übernommen werden");
    expect(longNotice).not.toContain("Der Kern ist zu dünn");
  });

  it("counts the headline shown in the reserved room, so a longer headline than the kind's own moves nothing", () => {
    const html = panel({ ...failure, headline: "Eine ganz besonders lange Überschrift für diesen einen Fehler" });
    expect(html).toContain('aria-hidden="true"');
    expect(html.split("Eine ganz besonders lange Überschrift für diesen einen Fehler").length - 1).toBe(2);
  });
});

describe("the time of a failure notice's copied text", () => {
  // The notice is keyed by what it says (ErrorNotice), so another failure in the same place starts a new moment and the same one keeps its own.
  it("tells failures apart by every word: headline, code, each block and whether a block is copy-only", () => {
    const base = noticeSignature("A", "C", [{ kind: "text", text: "x" }]);
    expect(noticeSignature("B", "C", [{ kind: "text", text: "x" }])).not.toBe(base);
    expect(noticeSignature("A", "D", [{ kind: "text", text: "x" }])).not.toBe(base);
    expect(noticeSignature("A", "C", [{ kind: "text", text: "y" }])).not.toBe(base);
    expect(noticeSignature("A", "C", [{ kind: "code", text: "x" }])).not.toBe(base);
    expect(noticeSignature("A", "C", [{ kind: "text", text: "x", copyOnly: true }])).not.toBe(base);
    expect(noticeSignature("A", "C", [{ kind: "text", text: "x" }])).toBe(base);
  });

  it("a structured failure with another reason is another failure, the same failure built again is the same one", () => {
    const sign = (f: FeatureFailure) => noticeSignature(f.headline, f.code, failureBlocks(f));
    expect(sign({ ...failure, reason: "Eine andere Ursache" })).not.toBe(sign(failure));
    expect(sign({ ...failure })).toBe(sign(failure));
    // The notice of the panel gets exactly these blocks, so the key follows the reason too: without a reason it is another failure.
    expect(sign({ headline: failure.headline, code: failure.code, details: failure.details })).not.toBe(sign(failure));
  });
});

const KINDS: readonly FailureKind[] = ["coil", "emboss", "extrude", "hole", "loft", "mirror", "pattern", "pipe", "primitive", "revolve", "sweep", "thicken", "thread", "wall"];

describe("the room reserved for the folded notice", () => {
  it("pairs every headline of a kind with the code that goes with it: the longest engine code for a refused step, the short ones for the rest", () => {
    const reserve = failureReserveOf("HC-X", { problem: ["Vorschau nicht möglich", "Bohrung nicht übernommen"], engine: "Engine", invalid: "Ungültig" });
    expect(reserve).toEqual([
      { headline: "Vorschau nicht möglich", code: "HC-X-PATTERN_DIRECTIONS_PARALLEL" },
      { headline: "Bohrung nicht übernommen", code: "HC-X-PATTERN_DIRECTIONS_PARALLEL" },
      { headline: "Engine", code: "HC-X-ENGINE" },
      { headline: "Ungültig", code: "HC-X-INVALID" },
    ]);
  });

  for (const language of ["de", "en"] as const) {
    it(`covers every headline of every kind in ${language === "de" ? "German" : "English"}`, () => {
      const { t } = makeState(language);
      for (const kind of KINDS) {
        const reserve = failureReserve(t, kind);
        const prefix = `HC-${kind.toUpperCase()}`;
        expect(reserve.map((r) => r.headline)).toEqual([t(`steps.${kind}.previewFailedTitle`), t(`steps.${kind}.commitFailedTitle`), t(`steps.${kind}.engineTitle`), t(`steps.${kind}.invalidTitle`)]);
        expect(reserve.map((r) => r.code)).toEqual([`${prefix}-PATTERN_DIRECTIONS_PARALLEL`, `${prefix}-PATTERN_DIRECTIONS_PARALLEL`, `${prefix}-ENGINE`, `${prefix}-INVALID`]);
      }
      for (const method of ["offset", "angle", "midplane", "faceAxis", "edge", "threePoints", "twoPoints", "vertex"] as const) {
        const reserve = datumFailureReserve(t, method);
        expect(reserve).toHaveLength(2);
        expect(reserve.every((r) => r.code === "HC-CONSTRUCT-PATTERN_DIRECTIONS_PARALLEL" && r.headline !== "")).toBe(true);
      }
    });
  }

  it("is laid under the dialog invisible and out of the reading order, with every candidate in one cell", () => {
    i18n.setLanguage("de");
    const html = panel(null, { failureReserve: failureReserve(makeState("de").t, "hole") });
    expect(html).toContain("[visibility:hidden]");
    expect(html).toContain("Die Engine hat die Vorschau nicht berechnet");
    expect(html).toContain("(HC-HOLE-ENGINE)");
    expect(html).toContain("(HC-HOLE-PATTERN_DIRECTIONS_PARALLEL)");
    expect(html).not.toContain('data-testid="t-failure"');
  });
});
