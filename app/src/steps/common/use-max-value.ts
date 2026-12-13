// The largest value of a step's number while its dialog is open (roadmap 3.4): asks the model's MaxValueService for it once the preview of the
// step has been answered, with the document that preview was built for, so the engine takes the steps before from its cache. The answer is kept
// per choice (the value itself is no part of the key), so typing or dragging the value asks nothing new; another choice (other edges, another
// side) asks again and shows "Maximum wird berechnet …" until it is known.
import { useEffect, useMemo, useState } from "react";
import type { ModelView } from "../../model/index.ts";
import { valueAtPath, type MaxRequest, type MaxResult, type MaxValueService } from "../../model/max-value.ts";

/** What one search looks for: the path of the number in the step, and of the list whose single entries are tried for the limiting place. */
export interface MaxSearch {
  field: string;
  isolate?: string;
  direction: "up" | "down";
  /** mm or degrees: how close the search gets (a quarter of the last shown digit). */
  tolerance: number;
  /**
   * The unit of a number the step may leave out at 0 (the taper of an extrusion): absent from the step, it is put in at 0 for the search. Only
   * the searched step is changed; the steps before stay as the preview built them, so the engine still takes them from its cache.
   */
  absentUnit?: "mm" | "deg";
}


/**
 * The request of a search, or null while there is nothing to search: no step yet, the shown answer is not the preview of this step (another
 * state is shown or is being computed), or the step crashed the engine in that preview (a search would only build it again).
 */
export function maxRequestOf(service: Pick<MaxValueService, "shown">, view: Pick<ModelView, "purpose" | "steps">, featureId: string | null, search: MaxSearch | null): MaxRequest | null {
  if (featureId === null || search === null || view.purpose !== "preview") return null;
  const status = view.steps.find((s) => s.featureId === featureId);
  if (!status || status.state === "skipped" || status.state === "suppressed" || status.state === "rolledBack") return null;
  if (status.problem?.code === "step_crashed") return null;
  const shown = service.shown.document();
  const found = shown?.timeline.find((s) => s.id === featureId);
  if (!shown || !found) return null;
  let document = shown;
  let step: unknown = found;
  if (valueAtPath(step, search.field) === undefined && search.absentUnit !== undefined && !search.field.includes(".") && !search.field.includes("[")) {
    step = { ...found, [search.field]: { value: 0, unit: search.absentUnit } };
    document = { ...shown, timeline: shown.timeline.map((s) => (s === found ? (step as typeof found) : s)) };
  }
  const quantity = valueAtPath(step, search.field) as { value?: unknown } | undefined;
  if (!quantity || typeof quantity.value !== "number") return null;
  // The value the preview built is a magnitude known to work: the search starts above it.
  const magnitude = search.direction === "up" ? quantity.value : -quantity.value;
  const builds = status.state === "ok" || status.state === "warning";
  return {
    document,
    accuracy: service.shown.accuracy(),
    step: featureId,
    field: search.field,
    ...(search.isolate !== undefined ? { isolate: search.isolate } : {}),
    direction: search.direction,
    tolerance: search.tolerance,
    ...(builds && magnitude > 0 ? { knownValid: magnitude } : {}),
  };
}

/**
 * The answers of the searches (in their order) for the open dialog of step `featureId`; null for a search that has not started (see
 * maxRequestOf). Between two answers of the preview the last answer stays, unless the choice changed.
 */
export function useMaxValues(service: MaxValueService | undefined, view: ModelView, featureId: string | null, searches: readonly (MaxSearch | null)[]): (MaxResult | null)[] {
  const searchKey = JSON.stringify(searches);
  // The requests follow the shown answer; while a newer state is computed the shown one stays (the search never waits for it).
  const requests = useMemo(
    () => searches.map((s) => (service ? maxRequestOf(service, view, featureId, s) : null)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the searches are compared by their content (searchKey)
    [service, view.purpose, view.steps, featureId, searchKey],
  );
  // The keys sum up the whole document: worked out once per shown answer, not at every render of the dialog.
  const joined = useMemo(() => requests.map((r) => (r && service ? service.keyOf(r) : "")).join("\u0000"), [service, requests]);
  const [results, setResults] = useState<{ key: string; values: (MaxResult | null)[] }>({ key: "", values: [] });

  useEffect(() => {
    // Until a watch answers, the render shows "calc" for every request (see the return below); watch answers at once with what it knows.
    const values: (MaxResult | null)[] = requests.map((r) => (r ? { state: "calc" } : null));
    const offs = requests.map((request, i) =>
      request && service
        ? service.watch(request, (result) => {
            values[i] = result;
            setResults({ key: joined, values: [...values] });
          })
        : () => {},
    );
    return () => {
      for (const off of offs) off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new watch only for another key; the request of the same key is the same search
  }, [service, joined]);

  return results.key === joined ? results.values : requests.map((r) => (r ? { state: "calc" } : null));
}
