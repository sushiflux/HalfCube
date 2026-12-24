// Which parts of the assembly are chosen, for the arrows, the keys and the menu: a click in the view chooses the whole part that lies directly in the active component, and
// its row in the tree; a row of the tree chooses the part it stands for. A second click on a part that is chosen already goes on to the thing under the pointer (its face,
// an edge), which the tools need. The selection itself stays the one of the view (use-selection.ts); this only says what it means (part-pick.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { HalfCubeDocument } from "../../document/types.ts";
import { placeNames } from "../../model/occurrence-edit.ts";
import type { DocumentView } from "../../viewport/document-view.ts";
import type { ScenePlaces } from "../../viewport/placed-content.ts";
import { sceneRefOf, type SceneRef } from "../../viewport/scene-id.ts";
import type { CombineMode } from "../../viewport/select-model.ts";
import { refKey, type EntityRef } from "../../viewport/types.ts";
import { occurrenceOfPart, partNow, partOfRef, partsOfRefs, partUnder, refsOfPart, samePart, type PartPlaceRef } from "./part-pick.ts";
import { partRowId } from "./tree-model.ts";

export interface PartChoiceOptions {
  /** This version offers parts, and the document has more than one component. */
  offered: boolean;
  doc: HalfCubeDocument;
  view: DocumentView | null;
  places: ScenePlaces;
  /** Changes when the view gets other bodies. */
  content: unknown;
  /** The active component and the place it is worked on at. */
  active: string;
  place: string;
  /** Clicks in the view select. */
  enabled: boolean;
  selection: readonly SceneRef[];
  select: (refs: readonly SceneRef[]) => void;
  /** A click in the view was about the thing of this row; null: about none of the tree. */
  onRow: (rowId: string | null) => void;
}

export interface PartChoice {
  parts: readonly PartPlaceRef[];
  /** Makes these the chosen parts, at once or as soon as the view has them. */
  choose: (parts: readonly PartPlaceRef[]) => void;
  /** Makes these the chosen parts if the view shows them, else none. */
  show: (parts: readonly PartPlaceRef[]) => void;
  widen: (hit: SceneRef, before: readonly SceneRef[], mode: CombineMode) => readonly SceneRef[];
  /** The part a click of the view (or its last pick) is about, for the menu. */
  partOfView: (ref: EntityRef) => { component: string; rowId: string; name: string; choose: () => void } | null;
  /** Chooses them and opens the value to move them by; counts up in `typing`. */
  askMove: (parts: readonly PartPlaceRef[]) => void;
  typing: number;
}

const keyOf = (refs: readonly SceneRef[]): string => refs.map(refKey).join("|");

export function usePartChoice(options: PartChoiceOptions): PartChoice {
  const { offered, doc, view, places, content, active, place, enabled, selection } = options;
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  /** Parts that were chosen by name: with it a part deeper down keeps being the one that is meant. */
  const [named, setNamed] = useState<{ key: string; parts: readonly PartPlaceRef[] } | null>(null);
  /** Parts that are to be chosen as soon as the view has them; `asked` counts up so the effect below looks again. */
  const wanted = useRef<readonly PartPlaceRef[] | null>(null);
  const [asked, setAsked] = useState(0);
  const [typing, setTyping] = useState(0);

  const parts = useMemo<readonly PartPlaceRef[]>(() => {
    if (!offered || !enabled || selection.length === 0) return [];
    const at = { component: active, path: place };
    if (named?.key === keyOf(selection)) {
      const still = named.parts.filter((p) => partUnder(doc, p, at)?.kind === "part" && samePart(partNow(doc, p) ?? at, p));
      if (still.length > 0) return still;
    }
    return partsOfRefs(doc, selection, at);
  }, [offered, enabled, selection, named, doc, active, place]);

  /** Puts them into the view's selection; false while the view does not have them yet. */
  const put = useCallback((asked: readonly PartPlaceRef[]): boolean => {
    const { doc: now, view: shown, select: into } = latest.current;
    const refs = asked.flatMap((p) => refsOfPart(now, p));
    if (!shown || refs.length === 0) return false;
    into(refs);
    const got = shown.scene.getSelection();
    if (got.length === 0) return false;
    setNamed({ key: keyOf(got), parts: asked });
    return true;
  }, []);
  const choose = useCallback((next: readonly PartPlaceRef[]) => {
    wanted.current = next;
    setAsked((n) => n + 1);
  }, []);
  // Chosen after the view got its places and bodies, so this stands behind the effects that give them.
  useEffect(() => {
    const next = wanted.current;
    if (next && enabled && (next.length === 0 || put(next))) wanted.current = null;
  }, [asked, enabled, places, content, put]);
  const show = useCallback(
    (next: readonly PartPlaceRef[]) => {
      wanted.current = null;
      if (!put(next)) latest.current.select([]);
    },
    [put],
  );
  const chooseNow = useCallback(
    (asked: readonly PartPlaceRef[]) => {
      if (!put(asked)) choose(asked);
    },
    [put, choose],
  );

  const widen = useCallback((hit: SceneRef, before: readonly SceneRef[], mode: CombineMode): readonly SceneRef[] => {
    const now = latest.current;
    if (!now.offered) return [hit];
    const found = partOfRef(now.doc, hit, { component: now.active, path: now.place });
    if (found?.kind !== "part") return [hit];
    const whole = refsOfPart(now.doc, found.part);
    const have = new Set(before.map(refKey));
    return mode === "replace" && whole.every((r) => have.has(refKey(r))) ? [hit] : whole;
  }, []);

  // The tree follows a click in the view.
  useEffect(() => {
    if (!view || !enabled || !offered) return;
    return view.scene.on("pick", (pick) => {
      wanted.current = null;
      const now = latest.current;
      const found = pick && partOfRef(now.doc, pick.ref, { component: now.active, path: now.place });
      now.onRow(found ? partRowId(now.doc, found.part.component, found.part.path) : null);
    });
  }, [view, enabled, offered]);

  const partsRef = useRef(parts);
  useEffect(() => {
    partsRef.current = parts;
  }, [parts]);
  const partOfView = useCallback<PartChoice["partOfView"]>(
    (ref) => {
      const now = latest.current;
      if (!now.offered || !now.view) return null;
      const found = partOfRef(now.doc, sceneRefOf(ref, now.view.placeOf(ref)), { component: now.active, path: now.place });
      if (found?.kind !== "part") return null;
      const { part } = found;
      const rowId = partRowId(now.doc, part.component, part.path);
      const own = occurrenceOfPart(now.doc, part);
      return {
        component: part.component,
        rowId,
        name: (own ? placeNames(now.doc).get(own.id) : undefined) ?? now.doc.components.find((c) => c.id === part.component)?.name ?? part.component,
        choose: () => {
          if (partsRef.current.some((p) => samePart(p, part))) return;
          chooseNow([part]);
          now.onRow(rowId);
        },
      };
    },
    [chooseNow],
  );

  const askMove = useCallback(
    (asked: readonly PartPlaceRef[]) => {
      const same = asked.length === partsRef.current.length && asked.every((p, i) => samePart(p, partsRef.current[i]!));
      if (!same) chooseNow(asked);
      setTyping((n) => n + 1);
    },
    [chooseNow],
  );

  return useMemo(() => ({ parts, choose, show, widen, partOfView, askMove, typing }), [parts, choose, show, widen, partOfView, askMove, typing]);
}
