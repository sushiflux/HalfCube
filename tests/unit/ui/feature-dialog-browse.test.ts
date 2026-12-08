// The browse bar ("3 von 10") and the warning card of the shared dialog frame, rendered to static markup (the keys and the focus are a real window's
// business: tests/e2e and the dev scene). What counts here: one fixed bar for every text, a name and a spoken sentence, buttons that are off when they
// cannot page, red when invalid, and the warning card with its own tone and without the alert role of an error.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { BrowseFieldSpec } from "../../../app/src/ui/feature-dialog/types.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { BrowseField } = await load<{ BrowseField: ComponentType<{ spec: BrowseFieldSpec }> }>("../../../app/src/ui/feature-dialog/fields.tsx");
const { FeatureDialogPanel } = await load<{ FeatureDialogPanel: ComponentType<Record<string, unknown>> }>("../../../app/src/ui/feature-dialog/FeatureDialog.tsx");

const noop = () => undefined;
const spec = (over: Partial<BrowseFieldSpec> = {}): BrowseFieldSpec => ({
  type: "browse",
  id: "which",
  label: "Schnittpunkt",
  ariaLabel: "Schnittpunkt wählen",
  text: "3 von 10",
  announce: "Schnittpunkt 3 von 10",
  reserve: ["9999 von 9999", "Kein Schnittpunkt"],
  prev: { label: "Vorheriger Schnittpunkt", onPress: noop },
  next: { label: "Nächster Schnittpunkt", onPress: noop },
  testId: "t-which",
  ...over,
});
const html = (s: BrowseFieldSpec) => renderToStaticMarkup(createElement(BrowseField, { spec: s }));

describe("the browse bar", () => {
  beforeAll(() => i18n.setLanguage("de"));

  it("is a named group with the position as a polite status and a spoken sentence, and two named buttons", () => {
    const out = html(spec());
    expect(out).toContain('role="group"');
    expect(out).toContain('aria-label="Schnittpunkt wählen"');
    expect(out).toContain('role="status"');
    expect(out).toContain("Schnittpunkt 3 von 10");
    expect(out).toContain('aria-label="Vorheriger Schnittpunkt"');
    expect(out).toContain('aria-label="Nächster Schnittpunkt"');
  });

  it("keeps the room of the longest text it can show, so the bar never changes its width", () => {
    const out = html(spec());
    expect(out).toContain('data-reserve="9999 von 9999"');
    expect(out).toContain('data-reserve="Kein Schnittpunkt"');
    expect(out).toContain('data-reserve="3 von 10"');
  });

  it("switches both buttons off when it cannot page, and turns red when the choice is not acceptable", () => {
    const idle = html(spec({ text: "1 von 1", prev: { label: "Vorheriger Schnittpunkt" }, next: { label: "Nächster Schnittpunkt" } }));
    expect(idle.match(/disabled=""/g)?.length).toBe(2);
    expect(html(spec())).not.toContain('disabled=""');
    const bad = html(spec({ invalid: true }));
    expect(bad).toContain("border-error");
    expect(bad).toContain('data-invalid="true"');
    expect(html(spec())).not.toContain("border-error");
  });
});

describe("the warning card under a dialog", () => {
  beforeAll(() => i18n.setLanguage("de"));
  const panel = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(FeatureDialogPanel, { id: "c", ...props }, createElement("div", null, "Fenster")));

  it("shows a remark in the warning tone, not as an alert, with the code and its own test id", () => {
    const out = panel({ warning: { headline: "Ebene mit Hinweis gebaut: Der Punkt liegt daneben.", code: "HC-CONSTRUCT-X", details: [], testId: "construction-warning" } });
    expect(out).toContain('data-testid="construction-warning"');
    expect(out).toContain('data-tone="warning"');
    expect(out).not.toContain('role="alert"');
    expect(out).toContain("HC-CONSTRUCT-X");
  });

  it("lets a failure win over a remark, and shows nothing without either", () => {
    const out = panel({ failure: { headline: "Nicht angelegt", code: "HC-F", details: [] }, warning: { headline: "Hinweis", code: "HC-W", details: [] } });
    expect(out).toContain('data-testid="c-failure"');
    expect(out).not.toContain('data-tone="warning"');
    const none = panel({});
    expect(none).not.toContain("data-tone");
  });
});
