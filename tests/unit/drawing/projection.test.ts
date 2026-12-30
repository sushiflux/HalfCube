// The automatic dimensions are planned with the projection method of the document: paper and scale are chosen for the sheet as it will be laid out.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Drawing } from "../../../app/src/document/types.ts";
import { arrangeViews } from "../../../app/src/drawing/layout.ts";
import type * as Layout from "../../../app/src/drawing/layout.ts";
import { okResult } from "../commands/helpers.ts";
import { drawingModel } from "./fake-drawing-engine.ts";

vi.mock("../../../app/src/drawing/layout.ts", async (original) => {
  const real = await original<typeof Layout>();
  return { ...real, arrangeViews: vi.fn<typeof Layout.arrangeViews>(real.arrangeViews) };
});

const planned = () => [...new Set(vi.mocked(arrangeViews).mock.calls.map((call) => call[3]))].sort();

describe("planning with the projection method", () => {
  beforeEach(() => {
    vi.mocked(arrangeViews).mockClear();
  });

  it("uses it for a new drawing, and both for the change from one to the other", async () => {
    const s = drawingModel("bracket");
    okResult(await s.commands.run("drawing.setProjection", { projection: "third" }));
    const { drawing } = okResult<{ drawing: Drawing }>(await s.commands.run("drawing.create", {}));
    expect(planned()).toEqual(["third"]);
    vi.mocked(arrangeViews).mockClear();
    okResult(await s.commands.run("drawing.setPaper", { id: drawing.id, paper: "A2" }));
    expect(planned()).toEqual(["third"]);
    vi.mocked(arrangeViews).mockClear();
    okResult(await s.commands.run("drawing.setProjection", { projection: "first" }));
    expect(planned()).toEqual(["first", "third"]);
  });
});
