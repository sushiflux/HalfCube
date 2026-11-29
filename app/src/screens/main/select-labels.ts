// The words for what is selected: the name of one thing under the pointer ("Fläche · Halter:1") and the summary of a selection for the
// status bar ("2 Flächen, 1 Kante"). Pure functions; the texts come from the message catalogue through `t`.
import type { Translate } from "../../i18n/core.ts";
import type { MessageKey } from "../../i18n/types.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { countSelection } from "../../viewport/select-model.ts";

/** The names of the things a ref points at: the bodies and components of the document and its sketches. */
export interface SelectNames {
  body(id: string): string;
  component(id: string): string;
  sketch(id: string): string;
}

export function selectNamesOf(doc: Pick<HalfCubeDocument, "components" | "timeline">): SelectNames {
  const bodies = new Map<string, string>();
  const components = new Map<string, string>();
  for (const c of doc.components) {
    components.set(c.id, c.name);
    for (const b of c.bodies) bodies.set(b.id, b.name);
  }
  const sketches = new Map(doc.timeline.filter((f) => f.type === "sketch").map((f) => [f.id, f.name] as const));
  return {
    body: (id) => bodies.get(id) ?? id,
    component: (id) => components.get(id) ?? id,
    sketch: (id) => sketches.get(id) ?? id,
  };
}

/** The name of one selectable thing, with its kind: "Fläche · Körper 1". Other refs (a plane, a profile) have no name of their own here. */
export function describeRef(ref: EntityRef, names: SelectNames, t: Translate): string {
  switch (ref.kind) {
    case "face": return t("main.select.refFace", { name: names.body(ref.bodyId) });
    case "body": return t("main.select.refBody", { name: names.body(ref.bodyId) });
    case "component": return t("main.select.refComponent", { name: names.component(ref.componentId) });
    case "edge": return t("main.select.refEdge", { name: names.body(ref.bodyId) });
    case "sketch": return t("main.select.refSketch", { name: names.sketch(ref.sketchId) });
    case "plane":
    case "profile":
      return "";
  }
}

/** What is selected, for the status bar: the one thing by name, several things by number and kind. Null for an empty selection. */
export function summarizeSelection(refs: readonly EntityRef[], names: SelectNames, t: Translate): string | null {
  const c = countSelection(refs.filter((r) => r.kind !== "plane" && r.kind !== "profile"));
  if (c.total === 0) return null;
  if (c.total === 1) return describeRef(refs.find((r) => r.kind !== "plane" && r.kind !== "profile")!, names, t);
  const part = (n: number, one: MessageKey, many: MessageKey): string[] => (n === 0 ? [] : [t(n === 1 ? one : many, { count: n })]);
  return [
    ...part(c.component, "main.select.countComponentOne", "main.select.countComponentMany"),
    ...part(c.body, "main.select.countBodyOne", "main.select.countBodyMany"),
    ...part(c.face, "main.select.countFaceOne", "main.select.countFaceMany"),
    ...part(c.edge, "main.select.countEdgeOne", "main.select.countEdgeMany"),
    ...part(c.sketch, "main.select.countSketchOne", "main.select.countSketchMany"),
  ].join(", ");
}
