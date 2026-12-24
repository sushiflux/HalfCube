// One component at several places, in the real program with the real engine: the document is put into the program directly, because files with occurrences are not
// opened yet. The view shows the component at every place from one mesh, a click selects the place that was hit, the eyes work per place and per component, an
// isolated component shows its places, a step takes only what lies in its own space, and a place can be moved without a change of the document.
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import { openModify } from "../support/block5.ts";
import { boxOn, cylinderOn, documentWith, look, openScene, renderers, backendLabel, type V3 } from "../support/inspect.ts";
import { expect, test } from "../support/files.ts";

interface Ref { kind: string; bodyId?: string }
interface View {
  worldToClient(p: V3): { x: number; y: number } | null;
  pick(x: number, y: number): { ref: Ref; point: V3 } | null;
  getSelection(): Ref[];
  setSelection(refs: Ref[]): void;
  bodyIds(): string[];
  whenIdle(): Promise<void>;
}
interface Hooks {
  __halfcube: {
    viewport: View;
    documentView: View & { inDocument: Pick<View, "worldToClient">; showMoved(places: Map<string, { move: V3; turn: [number, number, number, number] }> | null): void };
    model: {
      document: { getSnapshot(): HalfCubeDocument; load(doc: HalfCubeDocument): void; changeCount: number };
      commands: { run(id: string, params: Record<string, unknown>): Promise<{ ok: boolean; result?: unknown; error?: { code: string } }> };
    };
  };
}

const FRONT: V3 = [0.4, -0.75, 0.6];
/** A bolt at two places (the second one turned by 90 degrees and moved), and a plate in the space of the document. */
function boltTwice(): HalfCubeDocument {
  const doc = documentWith(
    [{ ...boxOn("f1", "Shank", [8, 0], [30, 10, 10], { body: "b1" }), component: "h1" }, { ...cylinderOn("f2", "Head", [-12, 0], 20, 14, { operation: "join", body: "b1" }), component: "h1" }, boxOn("f3", "Plate", [0, 60], [60, 20, 10], { body: "b2" })],
    [{ id: "b2", name: "Plate", createdBy: "f3" }],
  );
  const half = Math.SQRT1_2;
  return withCurrentFormat({
    ...doc,
    components: [...doc.components, { id: "h1", name: "Bolt", bodies: [{ id: "b1", name: "Bolt", visible: true, createdBy: "f1" }] }],
    occurrences: [
      { id: "i1", component: "h1", in: "root", place: { move: { x: -40, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } } },
      { id: "i2", component: "h1", in: "root", place: { move: { x: 40, y: 0, z: 0 }, turn: { x: 0, y: 0, z: half, w: half } } },
    ],
  });
}
/** Points of the document on top of the shank at the two places and on top of the plate. */
const SHANK_1: V3 = [-27, 0, 10], SHANK_2: V3 = [40, 13, 10], PLATE: V3 = [0, 60, 10];

/** Where a point of the document is on the screen; the view itself works in the coordinates of the part that is worked on. */
const at = (page: Page, p: V3) =>
  page.evaluate(async (w) => {
    const { viewport, documentView } = (window as unknown as Hooks).__halfcube;
    await viewport.whenIdle();
    return documentView.inDocument.worldToClient(w)!;
  }, p);
const hitAt = async (page: Page, p: V3, named: "viewport" | "documentView" = "viewport") => {
  const c = await at(page, p);
  return page.evaluate(([x, y, n]) => (window as unknown as Hooks).__halfcube[n].pick(x, y), [c.x, c.y, named] as const);
};
const clickAt = async (page: Page, p: V3) => {
  const c = await at(page, p);
  await page.mouse.move(c.x, c.y);
  await page.mouse.click(c.x, c.y);
};
const selected = (page: Page, named: "viewport" | "documentView" = "viewport") => page.evaluate((n) => (window as unknown as Hooks).__halfcube[n].getSelection().map((r) => ("bodyId" in r ? r.bodyId : "componentId" in r ? r.componentId : undefined)), named);
const shown = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.bodyIds().map(String).sort());
const change = (page: Page, edit: "hidePlace" | "showPlace") =>
  page.evaluate((e) => {
    const { document } = (window as unknown as Hooks).__halfcube.model;
    const doc = document.getSnapshot();
    document.load({ ...doc, occurrences: doc.occurrences!.map((o) => (o.id === "i2" ? (e === "hidePlace" ? { ...o, hidden: true } : (({ hidden: _h, ...rest }) => rest)(o)) : o)) });
  }, edit);
const run = (page: Page, id: string, params: Record<string, unknown>) => page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);

for (const renderer of renderers) {
  test.describe(backendLabel(renderer), () => {
    test.beforeEach(async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), boltTwice(), 2, { renderer, scale: 1 });
      await look(page, [0, 25, 5], FRONT, 320);
    });

    test("is drawn at both places; a click chooses the part at the place that was hit, the points on it are those of the part, and the document knows one body", async ({ app }) => {
      const { page } = app;
      expect(await shown(page)).toEqual(["b1@i1", "b1@i2", "b2"]);
      const second = (await hitAt(page, SHANK_2))!, inPart = (await hitAt(page, SHANK_2, "documentView"))!;
      expect(second.ref.bodyId).toBe("b1@i2");
      second.point.forEach((v, i) => expect(v).toBeCloseTo(SHANK_2[i]!, 0));
      expect(inPart.ref.bodyId).toBe("b1");
      inPart.point.forEach((v, i) => expect(v).toBeCloseTo([13, 0, 10][i]!, 0));
      // A click chooses the part at the place that was hit: the view names the place, the document the part.
      await clickAt(page, SHANK_2);
      await expect.poll(() => selected(page)).toEqual(["h1@i2"]);
      expect(await selected(page, "documentView")).toEqual(["h1"]);
      await expect(page.getByTestId("tree-chosen-number")).toHaveText(/2/);
      await clickAt(page, SHANK_1);
      await expect.poll(() => selected(page)).toEqual(["h1@i1"]);
      await clickAt(page, PLATE);
      await expect.poll(() => selected(page)).toEqual(["b2"]);
      expect(app.errors, "no console errors").toEqual([]);
    });

    test("a mark goes to every place; the eyes work per place and per component; an isolated component shows its places", async ({ app }) => {
      const { page } = app;
      // What marks a body of the document (a step, an analysis) marks it wherever it is.
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.documentView.setSelection([{ kind: "body", bodyId: "b1" }]));
      await expect.poll(async () => (await selected(page)).map(String).sort()).toEqual(["b1@i1", "b1@i2"]);
      await change(page, "hidePlace");
      await expect.poll(() => shown(page)).toEqual(["b1@i1", "b2"]);
      expect((await hitAt(page, SHANK_2))?.ref.bodyId ?? null).not.toBe("b1@i2");
      await change(page, "showPlace");
      await expect.poll(() => shown(page)).toEqual(["b1@i1", "b1@i2", "b2"]);
      await page.getByTestId("tree-eye-places:h1").click();
      await expect.poll(async () => (await hitAt(page, SHANK_1))?.ref.bodyId ?? null).toBeNull();
      expect((await hitAt(page, SHANK_2))?.ref.bodyId ?? null).toBeNull();
      await page.getByTestId("tree-eye-places:h1").click();
      await expect.poll(async () => (await hitAt(page, SHANK_2))?.ref.bodyId ?? null).toBe("b1@i2");
      await page.getByTestId("tree-row-places:h1").hover();
      await page.getByTestId("tree-isolate-places:h1").click();
      await expect.poll(async () => (await hitAt(page, PLATE))?.ref.bodyId ?? null).toBeNull();
      expect((await hitAt(page, SHANK_1))?.ref.bodyId).toBe("b1@i1");
    });

    test("a step takes only what lies in its own space: the plane of a sketch and the faces of a dialog", async ({ app }) => {
      const { page } = app;
      const steps = () => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().timeline.length);
      await page.getByTestId("tool-sketch").click();
      expect(await hitAt(page, SHANK_1), "the bolt is in another space than the new sketch").toBeNull();
      await clickAt(page, SHANK_1);
      expect(await steps()).toBe(3);
      expect((await hitAt(page, PLATE))?.ref.bodyId).toBe("b2");
      await page.keyboard.press("Escape");
      await expect.poll(async () => (await hitAt(page, SHANK_1))?.ref.bodyId ?? null).toBe("b1@i1");

      expect((await run(page, "component.activate", { component: "h1" })).ok).toBe(true);
      await openModify(page, "shell");
      await expect.poll(async () => (await hitAt(page, PLATE))?.ref.bodyId ?? null).toBeNull();
      // The part is worked on at its first place; at its second it is pale like any other part and offers nothing.
      expect((await hitAt(page, SHANK_1))?.ref.bodyId).toBe("b1@i1");
      expect(await hitAt(page, SHANK_2)).toBeNull();
      await page.keyboard.press("Escape");
      // The commands hold to the same rule.
      const refused = await run(page, "combine.create", { target: "b1", tools: ["b2"], operation: "join" });
      expect(refused.ok).toBe(false);
    });

    test("a place is moved for the moment without a change of the document, and goes back", async ({ app }) => {
      const { page } = app;
      const move = (to: V3 | null) =>
        page.evaluate(async (t) => {
          const { documentView } = (window as unknown as Hooks).__halfcube;
          documentView.showMoved(t && new Map([["i1", { move: t, turn: [0, 0, 0, 1] as [number, number, number, number] }]]));
          await documentView.whenIdle();
        }, to);
      const before = await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.changeCount);
      await move([-40, -50, 0]);
      expect((await hitAt(page, [SHANK_1[0], -50, 10]))?.ref.bodyId).toBe("b1@i1");
      expect((await hitAt(page, SHANK_1))?.ref.bodyId ?? null).not.toBe("b1@i1");
      await move(null);
      expect((await hitAt(page, SHANK_1))?.ref.bodyId).toBe("b1@i1");
      expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.changeCount)).toBe(before);
    });
  });
}
