// The bodies a view selection stands for, for "Löschen" and "Entfernen". Pure functions, tested in Node.
import { bodyIdsOfComponent } from "../../document/body-transparency.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { EntityRef } from "../../viewport/types.ts";

/**
 * The bodies "Entfernen" opens with: the body of every selected body, face, edge or corner, and every body of a selected component, in the order
 * of the selection, each once. The dialog shows the choice and the user can change it, so a face standing for its body is no harm here.
 */
export function bodiesOfSelection(selection: readonly EntityRef[], doc: Pick<HalfCubeDocument, "components">): string[] {
  const out: string[] = [];
  const add = (id: string) => {
    if (!out.includes(id)) out.push(id);
  };
  for (const e of selection) {
    switch (e.kind) {
      case "body":
      case "face":
      case "edge":
      case "vertex":
        add(e.bodyId);
        break;
      case "component":
        for (const id of bodyIdsOfComponent(doc, e.componentId)) add(id);
        break;
      case "plane":
      case "construction":
      case "sketch":
      case "sketchPoint":
      case "profile":
        break;
    }
  }
  return out;
}

/**
 * The bodies "Löschen" works on: only whole bodies that are selected. A selected face, edge or corner is no body: deleting the body it belongs to
 * would be a surprise (a face is not "a body"), so those are left out and the tool says a whole body has to be chosen.
 */
export function wholeBodiesOfSelection(selection: readonly EntityRef[]): string[] {
  const out: string[] = [];
  for (const e of selection) if (e.kind === "body" && !out.includes(e.bodyId)) out.push(e.bodyId);
  return out;
}
