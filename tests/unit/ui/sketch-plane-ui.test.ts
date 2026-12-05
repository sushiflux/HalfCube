// What the choice of a sketch plane and its problems put on the screen, rendered to static markup (no browser in the unit tests): the context
// badge of a sketch on a face, and the marks of failed and warned steps in the browser tree and the timeline with their reasons in words. The
// clicks, the menu and the pick mode of the 3D view are in tests/e2e (they need a window); their decisions are tested as pure functions in
// tests/unit/screens/sketch-plane-pick.test.ts and tree-model.test.ts.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { Problem, StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { failureWords, markerReason, warningReason } from "../../../app/src/screens/main/step-failure-text.ts";
import { stepFailure } from "../../../app/src/model/step-failures.ts";

// The components are loaded through variable paths: the node project of the tests has no JSX setting, Vitest compiles the files itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { BrowserTree } = await load<{ BrowserTree: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/BrowserTree.tsx");
const { Timeline } = await load<{ Timeline: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/Timeline.tsx");
const { ContextBar } = await load<{ ContextBar: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/ContextBar.tsx");

i18n.setLanguage("de");
const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const noop = () => undefined;
const nameOf = (id: string) => ({ f3: "Skizze1", f2: "Extrusion1", k4: "Parallel: Rechteck 1, Linie 3" })[id] ?? id;

describe("the context badge", () => {
  const render = (sketch: { name: string; contextPlane: string } | null) => renderToStaticMarkup(createElement(ContextBar, { componentName: "Teil", sketch }));

  it("a sketch on a face says on which body's face, as its own text and not as a plane", () => {
    const html = render({ name: "Skizze1", contextPlane: german("main.context.onFace", { body: "Körper1" }) });
    expect(html).toMatch(/data-testid="context-plane"[^>]*>.*auf Fläche von Körper1/);
    expect(html).not.toContain("Ebene Fläche");
    expect(html).toContain("Skizze1");
  });

  it("a sketch on an origin plane still says the plane", () => {
    const html = render({ name: "Skizze1", contextPlane: german("main.context.onPlane", { plane: "Oben (XY)" }) });
    expect(html).toContain("Ebene Oben (XY)");
  });

  it("without a sketch it is the active component", () => {
    const html = render(null);
    expect(html).toContain("Aktive Komponente");
    expect(html).toContain("Einzelteil, keine weiteren Komponenten");
  });
});

describe("the marks of a failed sketch and of a sketch with a warning", () => {
  const problem = (code: string, refs?: string[]): Problem => ({ code, message: `engine: ${code}`, ...(refs ? { refs } : {}) }) as Problem;
  const lost = stepFailure([{ featureId: "f3", state: "error", problem: problem("face_not_found") } as StepStatus], "f3")!;
  const lostWords = markerReason(failureWords(german, lost, nameOf));
  const turned = warningReason(german, problem("sketch_plane_turned", ["b1", "f2:end"]), nameOf);
  const projectedLost = warningReason(german, problem("projected_lost", ["k4"]), nameOf);
  const sketchRow = (state: "error" | "warning", reason?: string) => ({
    id: "sketch:f3",
    kind: "sketch",
    label: "Skizze1",
    depth: 2,
    hasChildren: false,
    expanded: false,
    featureId: "f3",
    state,
    ...(reason ? { reason } : {}),
  });
  const renderTree = (row: Record<string, unknown>) =>
    renderToStaticMarkup(createElement(BrowserTree, { rows: [row], selectedId: null, pickingPlane: false, editingFeatureId: null, onToggle: noop, onSelect: noop, onPickPlane: noop, onOpenSketch: noop, onOpenBody: noop, onHoverPlane: noop }));
  const step = (state: "error" | "warning", reason?: string) => ({ featureId: "f3", kind: "sketch", glyph: "pencil", label: "Skizze1", state, subSteps: [], ...(reason ? { reason } : {}) });
  const renderTimeline = (s: Record<string, unknown>) =>
    renderToStaticMarkup(
      createElement(Timeline, { steps: [s], labels: "icons", componentName: "Teil", expanded: new Set(), selectedStepId: null, selectedSubId: null, editingId: null, onToggle: noop, onSelectStep: noop, onSelectSub: noop, onOpenSketch: noop, onOpenExtrude: noop, onSketchMenu: noop }),
    );

  it("the words for the two new warnings name what happened, in full, and never an internal id", () => {
    expect(turned).toContain("Achsen neu ausgerichtet");
    expect(projectedLost).toContain("Kanten der Fläche");
    expect(`${turned} ${projectedLost} ${lostWords}`).not.toMatch(/\b[fkb]\d+\b/);
  });

  it("a sketch that lost its face shows the cause in the tree and in the timeline", () => {
    expect(lostWords).toContain("Skizzenebene neu wählen");
    const tree = renderTree(sketchRow("error", lostWords));
    expect(tree).toContain('data-state="error"');
    expect(tree).toContain(`aria-label="Fehlgeschlagen. ${lostWords}"`);
    const line = renderTimeline(step("error", lostWords));
    expect(line).toContain(`${"Skizze1"}: fehlgeschlagen. `);
    expect(line).toContain("Skizzenebene neu wählen");
    expect(line).toContain('data-state="error"');
  });

  it("a warning shows its text, not 'fehlgeschlagen', in the tree and in the timeline", () => {
    const tree = renderTree(sketchRow("warning", turned));
    expect(tree).toContain('data-state="warning"');
    expect(tree).toContain(`aria-label="Warnung. ${turned}"`);
    expect(tree).toContain(`data-tip="Warnung. ${turned}"`);
    expect(tree).not.toContain("fehlgeschlagen");
    const line = renderTimeline(step("warning", projectedLost));
    expect(line).toContain(`aria-label="Skizze1: Warnung. ${projectedLost}"`);
    expect(line).not.toContain("fehlgeschlagen");
  });

  it("a warning without a known reason still says it is a warning", () => {
    expect(renderTree(sketchRow("warning"))).toContain('aria-label="Dieser Schritt hat eine Warnung"');
    expect(renderTimeline(step("warning"))).toContain('aria-label="Skizze1: Schritt mit Warnung"');
  });
});
