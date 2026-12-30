// The boundary around the sheet: a sheet that throws becomes the card, the log gets no text of the drawing, and another drawing or scene is tried again.
// There is no page in these tests, so the lifecycle is played on the class as React does it; the catch itself is shown in the program by drawing-edit.spec.ts.
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SheetErrorBoundary, type SheetErrorBoundaryProps } from "../../../app/src/screens/main/drawing/SheetErrorBoundary.tsx";

const SECRET = "Küchenplatte Familie Muster";
const Sheet = (): ReactNode => {
  throw new TypeError(`cannot draw "${SECRET}"`);
};

const scene = {};
const props: SheetErrorBoundaryProps = { drawing: "z1", scene, fallback: (error) => createElement("p", null, `card: ${error.name}`), children: createElement(Sheet) };

/** A boundary whose state changes at once, as after a commit. */
function mounted(): SheetErrorBoundary {
  const boundary = new SheetErrorBoundary(props);
  boundary.setState = (next) => void Object.assign(boundary, { state: { ...boundary.state, ...(next as object) } });
  return boundary;
}

/** What rendering the sheet throws, handed to the boundary the way React hands it over. */
function caught(boundary: SheetErrorBoundary): void {
  let thrown: unknown;
  try {
    renderToStaticMarkup(boundary.render() as never);
  } catch (error) {
    thrown = error;
  }
  Object.assign(boundary, { state: SheetErrorBoundary.getDerivedStateFromError(thrown) });
  boundary.componentDidCatch(thrown, { componentStack: "\n    at Sheet" });
}

describe("a sheet that throws", () => {
  afterEach(() => vi.restoreAllMocks());

  it("becomes the card, and the log says where without what is written on the sheet", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const boundary = mounted();
    caught(boundary);
    expect(renderToStaticMarkup(boundary.render() as never)).toBe("<p>card: TypeError</p>");
    const written = log.mock.calls.flat().join("\n");
    expect(written).toContain("HC-DRAWING-INTERNAL");
    expect(written).toContain("TypeError");
    expect(written).toContain("at Sheet");
    expect(written).not.toContain(SECRET);
  });

  it("is tried again when another drawing opens or the scene changes, not before", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const change of [{ drawing: "z2" }, { scene: {} }]) {
      const boundary = mounted();
      caught(boundary);
      const failed = boundary.state;
      // The pass that caught the error changes nothing back, even if the scene it came with is new.
      boundary.componentDidUpdate({ ...props, scene: {} }, { error: null });
      expect(boundary.state.error).not.toBeNull();
      boundary.componentDidUpdate(props, failed);
      expect(boundary.state.error).not.toBeNull();
      Object.assign(boundary, { props: { ...props, ...change } });
      boundary.componentDidUpdate(props, failed);
      expect(boundary.state.error).toBeNull();
    }
  });

  it("is tried again with the button of the card", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let again: () => void = () => undefined;
    const boundary = mounted();
    Object.assign(boundary, { props: { ...props, fallback: (_: Error, retry: () => void) => ((again = retry), null) } });
    caught(boundary);
    void boundary.render();
    again();
    expect(boundary.state.error).toBeNull();
  });
});
