// A small assembly for the tests of parts that are put in several times, and the way it gets into the real program.
import type { Page } from "@playwright/test";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { AppUnderTest } from "./fixtures.ts";
import { boxOn, documentWith, openScene, type OpenInspect } from "./inspect.ts";

/** A bracket at three places, and a plate with a pin that is joined to it. */
export function parts(): HalfCubeDocument {
  const doc = documentWith(
    [
      { ...boxOn("f1", "Winkel", [0, 0], [30, 20, 10], { body: "b1" }), component: "h1" },
      { ...boxOn("f2", "Platte", [0, 80], [120, 40, 6], { body: "b2" }), component: "h2" },
      { ...boxOn("f3", "Zapfen", [0, 80], [10, 10, 20], { operation: "join", body: "b2" }), component: "h3" },
    ],
    [],
  );
  const at = (id: string, x: number) => ({ id, component: "h1", in: "root", place: { move: { x, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } } });
  return withCurrentFormat({
    ...doc,
    components: [
      { ...doc.components[0]!, name: "Regal" },
      { id: "h1", name: "Halter", color: 0, bodies: [{ id: "b1", name: "Winkel", visible: true, createdBy: "f1" }] },
      { id: "h2", name: "Hakenleiste", color: 1, bodies: [{ id: "b2", name: "Platte", visible: true, createdBy: "f2" }] },
      { id: "h3", name: "Stift", color: 2, bodies: [] },
    ],
    occurrences: [at("i1", -50), at("i2", 0), at("i3", 50)],
  });
}

/** Opens it (or `doc`) in the real program. */
export async function openParts(app: AppUnderTest, o: OpenInspect = {}, doc: HalfCubeDocument = parts()): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), doc, doc.components.flatMap((c) => c.bodies).length, { lang: "de", scale: 1, ...o });
  return page;
}
