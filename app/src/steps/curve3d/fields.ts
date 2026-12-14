// The fields of the 3D curve dialog as data for the shared frame (ui/feature-dialog): the kind as a bar (Schnitt, Projektion, Kanten, Punkte) and
// the three rows of each kind, which keep their room so the dialog never changes its height when the kind changes:
//
//   Schnitt      Erste Fläche · Zweite Fläche · (empty)
//   Projektion   Kurve · Auf Fläche · Richtung (Wie die Skizze | Senkrecht zur Fläche)
//   Kanten       Kanten · (empty) · (empty)
//   Punkte       Punkte · Geschlossen · (empty)
//
// Pure, run in Node.
import type { Curve3dSurfaceRef, GeomRef, HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { chosenTexts, geomPickField, geomRefText, type FieldSpec, type GeomWords } from "../../ui/feature-dialog/index.ts";
import { stepGeomWords } from "../common/geom-words.ts";
import type { Curve3dCommand, Curve3dState } from "./command.ts";
import { CURVE3D_KINDS, targetOf, type Curve3dKind, type RefField } from "./draft.ts";
import { lostReference } from "./messages.ts";

/** What the dialog changes. */
export type FieldActions = Pick<Curve3dCommand, "setKind" | "clear" | "setDirection" | "setClosed" | "activate">;

const KIND_KEY = { intersection: "kindIntersection", projection: "kindProjection", edges: "kindEdges", points: "kindPoints" } as const satisfies Readonly<Record<Curve3dKind, string>>;

/** The text of a surface in its field: a whole body by its name, a face or a plane as every reference field names it. */
function surfaceText(surface: Curve3dSurfaceRef, words: GeomWords): string {
  return surface.kind === "body" ? words.bodyName(surface.body) : geomRefText(surface, words);
}

/** A row that keeps its room and shows nothing, so the rows of every kind take the same height. */
const ghost = (id: string): FieldSpec => ({ type: "check", id, label: "", text: "", checked: false, onChange: () => undefined, hidden: true });

export function dialogFields(t: Translate, state: Curve3dState, doc: HalfCubeDocument, actions: FieldActions): FieldSpec[] {
  const { draft } = state;
  const words = stepGeomWords(t, doc);
  const target = targetOf(draft, state.aimed);

  const kind: FieldSpec = {
    type: "choice",
    id: "kind",
    label: t("steps.curve3d.kind"),
    ariaLabel: t("steps.curve3d.kind"),
    value: draft.kind,
    dense: true,
    onChange: (value) => actions.setKind((CURVE3D_KINDS as readonly string[]).includes(value) ? (value as Curve3dKind) : "intersection"),
    options: CURVE3D_KINDS.map((k) => ({ value: k, label: t(`steps.curve3d.${KIND_KEY[k]}`), tip: t(`steps.curve3d.${KIND_KEY[k]}Tip`), testId: `curve3d-kind-${k}` })),
  };

  /** A selection field of the dialog: aimable by its button, with the cross that empties it and the marking of a lost source. */
  const pick = (field: RefField, spec: { want: "plane" | "curve" | "face" | "edge" | "point"; label: string; chosen: readonly string[]; emptyText: string; tip: string; multiple?: boolean; accepts?: Parameters<typeof geomPickField>[0]["accepts"] }): FieldSpec => {
    const lost = lostReference(t, state, field, doc);
    const clear = () => actions.clear(field);
    return {
      ...geomPickField({
        id: field,
        label: spec.label,
        want: spec.want,
        ...(spec.multiple ? { multiple: true } : {}),
        ...(spec.accepts ? { accepts: spec.accepts } : {}),
        chosen: spec.chosen,
        emptyText: spec.emptyText,
        tip: spec.tip,
        testId: `curve3d-${field}`,
        ...(spec.chosen.length > 0 ? { onClear: clear } : {}),
        ...(lost ? { lost: { ...lost, onRepick: clear } } : {}),
      }),
      active: target === field,
      onActivate: () => actions.activate(field),
    };
  };
  const listTexts = (refs: readonly GeomRef[]): string[] => chosenTexts(refs, words);

  switch (draft.kind) {
    case "intersection": {
      const surface = (field: "first" | "second", emptyText: string): FieldSpec => {
        const chosen = draft[field];
        return pick(field, { want: "plane", accepts: ["face", "plane"], label: t(`steps.curve3d.${field}`), chosen: chosen ? [surfaceText(chosen, words)] : [], emptyText, tip: t("steps.curve3d.surfaceTip") });
      };
      // While nothing is chosen the second face says "Noch keine": it comes after the first.
      return [kind, surface("first", t("steps.curve3d.noSurface")), surface("second", t(draft.first ? "steps.curve3d.noSurface" : "steps.curve3d.noSecond")), ghost("row3")];
    }
    case "projection":
      return [
        kind,
        pick("curves", { want: "curve", accepts: ["curve"], label: t("steps.curve3d.curves"), multiple: true, chosen: listTexts(draft.curves), emptyText: t("steps.curve3d.noCurve"), tip: t("steps.curve3d.curvesTip") }),
        pick("faces", { want: "face", label: t("steps.curve3d.faces"), multiple: true, chosen: listTexts(draft.faces), emptyText: t("steps.curve3d.noFace"), tip: t("steps.curve3d.facesTip") }),
        {
          type: "choice",
          id: "direction",
          label: t("steps.curve3d.direction"),
          ariaLabel: t("steps.curve3d.direction"),
          value: draft.direction,
          dense: true,
          onChange: (value) => actions.setDirection(value === "normal" ? "normal" : "sketch"),
          options: [
            { value: "sketch", label: t("steps.curve3d.directionSketch"), tip: t("steps.curve3d.directionSketchTip"), testId: "curve3d-direction-sketch" },
            { value: "normal", label: t("steps.curve3d.directionNormal"), tip: t("steps.curve3d.directionNormalTip"), testId: "curve3d-direction-normal" },
          ],
        },
      ];
    case "edges":
      return [
        kind,
        pick("edges", { want: "curve", accepts: ["edge", "curve"], label: t("steps.curve3d.edges"), multiple: true, chosen: listTexts(draft.edges), emptyText: t("steps.curve3d.noEdge"), tip: t("steps.curve3d.edgesTip") }),
        ghost("row2"),
        ghost("row3"),
      ];
    case "points":
      return [
        kind,
        pick("points", { want: "point", label: t("steps.curve3d.points"), multiple: true, chosen: listTexts(draft.points), emptyText: t("steps.curve3d.noPoint"), tip: t("steps.curve3d.pointsTip") }),
        { type: "check", id: "closed", label: "", text: t("steps.curve3d.closed"), checked: draft.closed, onChange: (on) => actions.setClosed(on), tip: t("steps.curve3d.closedTip"), testId: "curve3d-closed" },
        ghost("row3"),
      ];
  }
}
