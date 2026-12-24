// Why something cannot be done with a part or one of its places, in words: what is in the way and what the user can do about it. Every reason has its sentence (the compiler asks for a new one). Pure, tested in Node.
import { componentOf, MAX_COMPONENT_DEPTH } from "../../document/components.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import type { PlaceRefusal } from "../../model/occurrence-edit.ts";
import { listOf, nameErrorText, quoted } from "./component-model.ts";

/** How many steps or components a sentence names; the rest is left out, the first ones are enough to start with. */
const NAMED = 3;

/** `component`: the one it was about, for the reasons that do not name it themselves. */
export function occurrenceRefusalText(t: Translate, doc: HalfCubeDocument, refusal: PlaceRefusal, component: string): string {
  const nameOf = (id: string): string => componentOf(doc, id)?.name ?? id;
  const some = (names: readonly string[]): string => (names.length > NAMED ? `${names.slice(0, NAMED).map((n) => quoted(t, n)).join(", ")} …` : listOf(t, names.map((n) => quoted(t, n))));
  const name = nameOf(component);
  switch (refusal.reason) {
    case "not_found":
      return t(refusal.kind === "component" ? "steps.occurrence.goneComponent" : "steps.occurrence.goneOccurrence");
    case "root":
      return t("steps.occurrence.root");
    case "not_closed": {
      const { holding, together } = refusal.closedness;
      const steps = some(holding.map((h) => doc.timeline.find((f) => f.id === h.step)?.name ?? h.step));
      return together !== null && together.length > 1 ? t("steps.occurrence.notClosedTogether", { name, steps, list: listOf(t, together.map((id) => quoted(t, nameOf(id)))) }) : t("steps.occurrence.notClosed", { name, steps });
    }
    case "placed":
      return t("steps.occurrence.placed", { name: nameOf(refusal.id) });
    case "not_back":
      return refusal.occurrences === 0 ? t("steps.occurrence.notBackNone", { name }) : refusal.occurrences === 1 ? t("steps.occurrence.notBackMoved", { name }) : t("steps.occurrence.notBackMany", { name, count: refusal.occurrences });
    case "last":
      return t("steps.occurrence.last", { name: nameOf(refusal.component) });
    case "circle":
      return t("steps.occurrence.circle", { name: nameOf(refusal.component) });
    case "too_deep":
      return t("steps.occurrence.tooDeep", { max: MAX_COMPONENT_DEPTH });
    case "too_many":
      return t("steps.occurrence.tooMany", { max: refusal.allowed });
    case "place":
      return t("steps.occurrence.place");
    case "name":
      return nameErrorText(t, refusal.error, refusal.name) ?? "";
    case "only_place":
      return t("steps.occurrence.onlyPlace", { name: nameOf(refusal.component) });
    case "invalid":
      return t("steps.occurrence.invalid");
  }
}
