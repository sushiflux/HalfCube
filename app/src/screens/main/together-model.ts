// The question before a part is moved that is built together with others: what moves, and in plain words which steps hold it together. From the answer of the
// closedness check (document/occurrences.ts, through moveNeeds); the dialog only draws this. Pure, tested in Node.
import { componentOf, componentOfBody } from "../../document/components.ts";
import { bodiesWorkedOn } from "../../document/component-steps.ts";
import { closednessOf } from "../../document/occurrences.ts";
import type { Feature, HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import type { MoveNeeds } from "../../model/occurrence-edit.ts";
import { listOf, quoted } from "./component-model.ts";

/** How many steps the dialog lists; a part that hangs on more says how many more there are. */
export const LISTED_STEPS = 6;

export interface TogetherQuestion {
  /** "Hakenleiste und Holzknöpfe sind zusammen gebaut ..." */
  text: string;
  /** The parts, for the line after they were put together. */
  parts: string;
  steps: { id: string; name: string; reason: string }[];
  /** Steps that are left out of the list. */
  more: number;
}

type Holds = "steps.occurrence.holdsJoin" | "steps.occurrence.holdsCut" | "steps.occurrence.holdsIntersect" | "steps.occurrence.holdsOn" | "steps.occurrence.holdsUses";

/** What a step does with the parts it ties: what it does to their bodies, or that it stands on them. */
function wayOf(doc: HalfCubeDocument, step: Feature, others: ReadonlySet<string>): Holds {
  const worksOnThem = [...bodiesWorkedOn(doc, step)].some((b) => others.has(componentOfBody(doc, b)?.id ?? ""));
  const operation = "operation" in step ? step.operation : undefined;
  if (worksOnThem && operation === "join") return "steps.occurrence.holdsJoin";
  if (worksOnThem && operation === "cut") return "steps.occurrence.holdsCut";
  if (worksOnThem && operation === "intersect") return "steps.occurrence.holdsIntersect";
  const plane = step.type === "sketch" ? step.plane : null;
  return plane !== null && plane.kind !== "originPlane" ? "steps.occurrence.holdsOn" : "steps.occurrence.holdsUses";
}

export function togetherQuestion(t: Translate, doc: HalfCubeDocument, needs: Extract<MoveNeeds, { kind: "together" }>): TogetherQuestion {
  const nameOf = (id: string): string => componentOf(doc, id)?.name ?? id;
  const parts = listOf(t, needs.parts.map((id) => quoted(t, nameOf(id))));
  // What holds the whole together: the steps that tie any of the parts to another one, not only those of the part that was touched.
  const holding = new Map<string, Set<string>>();
  for (const part of new Set([needs.component, ...needs.parts])) {
    for (const h of closednessOf(doc, part)?.holding ?? []) {
      const others = holding.get(h.step) ?? holding.set(h.step, new Set()).get(h.step)!;
      for (const c of h.components) others.add(c);
    }
  }
  const steps = doc.timeline.flatMap((f) => {
    const tied = holding.get(f.id);
    if (!tied) return [];
    // Seen from the step: what it ties its own component to.
    const others = [...tied].filter((c) => c !== f.component);
    if (others.length === 0) return [];
    return [{ id: f.id, name: f.name, reason: t(wayOf(doc, f, new Set(others)), { list: listOf(t, others.map((id) => quoted(t, nameOf(id)))) }) }];
  });
  return { text: t("steps.occurrence.togetherText", { list: parts }), parts, steps: steps.slice(0, LISTED_STEPS), more: Math.max(0, steps.length - LISTED_STEPS) };
}
