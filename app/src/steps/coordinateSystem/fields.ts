// The fields of the coordinate system dialog as data for the shared frame (ui/feature-dialog): the way it is made, one selection field per
// reference, and with two axes which axis the second one gives and whether an axis is turned round. Pure, run in Node.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { chosenTexts, geomPickField, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import { stepGeomWords } from "../common/geom-words.ts";
import type { CoordinateSystemCommand, CoordinateSystemState } from "./command.ts";
import { COORDINATE_SYSTEM_WAYS, fieldsOf, targetOf, wantOf, type RefField } from "./draft.ts";
import { lostReference } from "./messages.ts";

/** What the dialog changes. */
export type FieldActions = Pick<CoordinateSystemCommand, "setWay" | "setRef" | "setSecond" | "setFlipX" | "setFlipSecond" | "activate">;

const WAY_KEY = { axes: "wayAxes", threePoints: "wayPoints" } as const;
const WAY_TIP = { axes: "wayAxesTip", threePoints: "wayPointsTip" } as const;
const FIELD_TIP = { origin: "originTip", xAxis: "axisTip", secondAxis: "axisTip", xPoint: "xPointTip", planePoint: "planePointTip" } as const satisfies Readonly<Record<RefField, string>>;

export function dialogFields(t: Translate, state: CoordinateSystemState, doc: HalfCubeDocument, actions: FieldActions): FieldSpec[] {
  const { draft } = state;
  const words = stepGeomWords(t, doc);
  const target = targetOf(draft, state.aimed);
  const labelOf = (field: RefField): string => t(`steps.coordinateSystem.${field === "secondAxis" ? (draft.second === "y" ? "yAxis" : "zAxis") : field}`);

  const refs = fieldsOf(draft.way).map((field): FieldSpec => {
    const want = wantOf(field);
    const ref = draft.refs[field];
    const lost = lostReference(t, state, field, doc);
    const clear = () => actions.setRef(field, null);
    return {
      ...geomPickField({
        id: field,
        label: labelOf(field),
        want,
        chosen: chosenTexts([ref], words),
        emptyText: t(want === "axis" ? "steps.coordinateSystem.noAxis" : "steps.coordinateSystem.noPoint"),
        tip: t(`steps.coordinateSystem.${FIELD_TIP[field]}`),
        testId: `coordinate-system-${field}`,
        ...(ref ? { onClear: clear } : {}),
        ...(lost ? { lost: { ...lost, onRepick: clear } } : {}),
      }),
      active: target === field,
      onActivate: () => actions.activate(field),
    };
  });

  const way: FieldSpec = {
    type: "choice",
    id: "way",
    label: t("steps.coordinateSystem.way"),
    ariaLabel: t("steps.coordinateSystem.way"),
    value: draft.way,
    onChange: (value) => actions.setWay(value === "threePoints" ? "threePoints" : "axes"),
    options: COORDINATE_SYSTEM_WAYS.map((w) => ({ value: w, label: t(`steps.coordinateSystem.${WAY_KEY[w]}`), tip: t(`steps.coordinateSystem.${WAY_TIP[w]}`), testId: `coordinate-system-way-${w}` })),
  };
  if (draft.way === "threePoints") return [way, ...refs];

  const [origin, xAxis, secondAxis] = refs;
  const check = (id: "flipX" | "flipSecond", axis: string, checked: boolean, onChange: (checked: boolean) => void): FieldSpec => ({
    type: "check",
    id,
    label: t("steps.coordinateSystem.direction"),
    text: t("steps.coordinateSystem.flip", { axis }),
    checked,
    onChange,
    tip: t("steps.coordinateSystem.flipTip", { axis }),
    testId: `coordinate-system-${id}`,
  });
  return [
    way,
    origin!,
    xAxis!,
    check("flipX", "X", draft.flipX, (on) => actions.setFlipX(on)),
    {
      type: "choice",
      id: "second",
      label: t("steps.coordinateSystem.second"),
      ariaLabel: t("steps.coordinateSystem.second"),
      value: draft.second,
      onChange: (value) => actions.setSecond(value === "z" ? "z" : "y"),
      options: (["y", "z"] as const).map((s) => ({ value: s, label: s.toUpperCase(), tip: t("steps.coordinateSystem.secondTip"), testId: `coordinate-system-second-${s}` })),
    },
    secondAxis!,
    check("flipSecond", draft.second.toUpperCase(), draft.flipSecond, (on) => actions.setFlipSecond(on)),
  ];
}
