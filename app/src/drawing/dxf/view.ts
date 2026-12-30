// A view of a finished sheet as a DXF file (write.ts): always in the true size of the part, whatever the scale of the sheet. Pure.
import type { SheetInput, SheetScene } from "../types.ts";
import { frameOf } from "../frames.ts";
import { omittedFrom, writeViewDxf, type DxfView, type DxfViewOptions, type DxfViewResult } from "./write.ts";

/** `doubtful`: the engine was not sure of every line; `leftOut`: bodies that are missing in the view. Both are to be said before the file is saved. */
export type SheetViewDxf = (DxfView & { readonly doubtful: boolean; readonly leftOut: readonly string[] }) | Exclude<DxfViewResult, DxfView> | { readonly ok: false; readonly reason: "notReady" | "bent" };

/**
 * A shortened view is written whole, because a machine would cut the shortened part; a detail only as far as its circle shows it. The lines the user removed from the view
 * are left out here too. `notReady`: the view has no lines yet, or is not on the sheet. `bent`: a section with a bend
 * shows two cuts beside each other, and no piece has that outline.
 */
export function dxfOfView(input: Pick<SheetInput, "sheet" | "answers">, scene: Pick<SheetScene, "views" | "scale">, id: string, options: Pick<DxfViewOptions, "hidden" | "tangent"> = {}): SheetViewDxf {
  const frame = frameOf(input, scene, id);
  if (frame?.view.cut?.bend) return { ok: false, reason: "bent" };
  const lines = frame?.view.kind === "detail" ? frame.lines : frame?.whole;
  if (!frame || !lines) return { ok: false, reason: "notReady" };
  const made = writeViewDxf(lines, { ...options, leaveOut: omittedFrom(frame.view, input.answers.bodies) });
  if (!made.ok) return made;
  return { ...made, doubtful: lines.trust !== "exact", leftOut: [...new Set(lines.leftOut.map((l) => input.answers.bodies[l.entry]?.name ?? ""))] };
}
