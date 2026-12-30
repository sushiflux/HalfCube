// The status bar with long names (rendered to static markup, there is no layout in the unit tests): the name of the open sketch (up to 64 characters)
// and the selection may be cut with an ellipsis, with the whole text as the tooltip; nothing else on the bar can be cut by that rule. The widths
// themselves (no horizontal scroll bar of the page) are a case of the end-to-end tests.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { i18n } from "../../../app/src/i18n/runtime.ts";

// The component is loaded through a variable path: the node project of the tests has no JSX setting, Vitest compiles the file itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { StatusBar } = await load<{ StatusBar: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/StatusBar.tsx");

i18n.setLanguage("de");

const props = { view: null, selection: null, selectNote: null, editing: null, message: null, problemCount: 0, onProblems: () => undefined, unit: "mm" };
const render = (extra: Record<string, unknown>) => renderToStaticMarkup(createElement(StatusBar, { ...props, ...extra }));
const tag = (html: string, id: string): string => new RegExp(`<[a-z]+ [^>]*data-testid="${id}"[^>]*>`).exec(html)![0];

describe("the status bar with long names", () => {
  const name = "Halterung".padEnd(64, "x");
  it("the sketch name is cut by the layout only, never in the text: the whole text is in the page and in the tooltip", () => {
    expect(name).toHaveLength(64);
    const html = render({ editing: `${name} wird bearbeitet` });
    const span = tag(html, "status-editing");
    expect(span).toContain("truncate");
    expect(span).toContain("min-w-0");
    expect(span).toContain(`title="${name} wird bearbeitet"`);
    expect(html).toContain(`>${name} wird bearbeitet<`);
  });

  it("says Bereit without a tooltip when no sketch is open", () => {
    const html = render({});
    expect(tag(html, "status-editing")).not.toContain("title=");
    expect(html).toContain(">Bereit<");
  });

  it("the selection is cut the same way, with its whole text as our own tooltip around it", () => {
    const html = render({ selection: name });
    expect(tag(html, "status-selection")).toContain("truncate");
    expect(tag(html, "status-selection")).not.toContain("title=");
    expect(html).toMatch(new RegExp(`data-tip="Auswahl: ${name}"[^>]*><span data-testid="status-selection"`));
  });

  it("the right group keeps its size and is not cut; the names are the only parts that shrink", () => {
    const html = render({ message: { text: "Gespeichert", tone: "info" } });
    expect(tag(html, "status-unit")).not.toContain("truncate");
    expect(tag(html, "version")).not.toContain("truncate");
    expect(tag(html, "status-left")).toContain("min-w-0");
  });

  it("the message is laid over the left side: it takes no room, wraps instead of being cut and is selectable", () => {
    const html = render({ message: { text: "Das passt nicht zu „Von“: „Nach“ muss von derselben Art sein (Fläche, Achse oder Punkt).", tone: "warning" } });
    expect(tag(html, "status-notice")).toContain("absolute");
    expect(tag(html, "status-notice")).toContain("whitespace-normal");
    expect(tag(html, "status-notice")).not.toContain("opacity-0");
    const line = tag(html, "status-message");
    expect(line).toContain("selectable");
    expect(line).not.toContain("truncate");
    expect(line).not.toContain("line-clamp");
    expect(html).toContain("Achse oder Punkt).");
  });

  it("a warning carries Copy, a confirmation does not, and no message is see-through with nothing in it", () => {
    expect(render({ message: { text: "Gespeichert", tone: "info" } })).not.toContain("status-message-copy");
    const warning = render({ message: { text: "Nicht möglich", tone: "warning" } });
    expect(warning).toContain("status-message-copy");
    // The three labels of the button stand in one cell, so the confirmation moves nothing.
    expect(warning).toContain("Kopieren");
    expect(warning).toContain("Kopiert");
    const none = render({});
    expect(tag(none, "status-notice")).toContain("opacity-0");
    expect(tag(none, "status-notice")).toContain("pointer-events-none");
    expect(none).not.toContain("status-message-copy");
  });
});
