// A mesh body has no exact faces, edges or corners, so no function that works on a body can use it. While such a function (or the choice of a sketch
// plane) waits for a click, a click on a mesh body is not passed on to it: the status line says why, and the function keeps waiting. Measuring and the
// analyses are not functions of this kind and reach mesh bodies as before.
import { useEffect, useMemo, type RefObject } from "react";
import { meshBodyIds } from "../../document/analysis-resolve.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import type { EntityRef, PickResult } from "../../viewport/types.ts";
import { withinSpaceOf } from "../../screens/main/scene-places.ts";
import type { StatusMessage } from "../../screens/main/use-status-line.ts";

/** The mesh body a reference of the view lies on, or null. */
export function meshBodyOf(doc: HalfCubeDocument, ref: EntityRef): { id: string; name: string } | null {
  if (!("bodyId" in ref) || !meshBodyIds(doc).has(ref.bodyId)) return null;
  const body = doc.components.flatMap((c) => c.bodies).find((b) => b.id === ref.bodyId);
  return { id: ref.bodyId, name: body?.name ?? ref.bodyId };
}

/** A selection without what lies on mesh bodies: what a function may start from. */
export function withoutMeshBodies(doc: HalfCubeDocument, refs: readonly EntityRef[]): readonly EntityRef[] {
  const meshes = meshBodyIds(doc);
  return meshes.size === 0 ? refs : refs.filter((r) => !("bodyId" in r) || !meshes.has(r.bodyId));
}

/** The functions that work with whole mesh bodies, or pick nothing in the view. */
const TAKE_MESHES: ReadonlySet<string> = new Set(["meshImport", "measure"]);

/** Whether the running function (null: none) has to be kept from mesh bodies. */
export const refusesMeshBodies = (running: string | null): boolean => running !== null && !TAKE_MESHES.has(running);

interface GuardedView {
  setPickGuard(guard: ((pick: PickResult) => boolean) | null): void;
}

/** Keeps clicks on mesh bodies from the running function while `active`, with the reason in the status line. */
export function useMeshPickGuard(o: { viewport: GuardedView | null; store: { getSnapshot(): HalfCubeDocument }; active: boolean; t: Translate; showStatus: (message: StatusMessage) => void }): void {
  const { viewport, store, active, t, showStatus } = o;
  useEffect(() => {
    if (!viewport || !active) return;
    viewport.setPickGuard((pick) => {
      const mesh = meshBodyOf(store.getSnapshot(), pick.ref);
      if (!mesh) return true;
      showStatus({ text: t("steps.meshImport.bodyRefused", { name: mesh.name }), tone: "warning" });
      return false;
    });
    return () => viewport.setPickGuard(null);
  }, [viewport, store, active, t, showStatus]);
}

/** The selection of the view as a function may start from it, read at the moment it starts: without mesh bodies, and only what lies in the space the new step goes to. */
export function useSelectionForSteps(selection: RefObject<readonly EntityRef[]>, store: { getSnapshot(): HalfCubeDocument; readonly activeComponent: string }): RefObject<readonly EntityRef[]> {
  return useMemo(
    () => ({
      get current() {
        const doc = store.getSnapshot();
        return withinSpaceOf(doc, store.activeComponent, withoutMeshBodies(doc, selection.current));
      },
    }),
    [selection, store],
  ) as RefObject<readonly EntityRef[]>;
}
