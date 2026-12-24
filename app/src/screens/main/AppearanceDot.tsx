// The dot before the name of a body row of the browser tree: a small lit ball in the colour, metalness and roughness the body is drawn with (its own
// appearance or its material's), the same picture the dialog shows. A body without an appearance keeps the room empty so the names stay in line. The tip of
// the dot names the physical material, the appearance and the see-through value. The dot never says anything alone: the name of the appearance is in its
// tip and in its accessible name. A surface of glass is a ball of glass where the 3D view shows it so; any
// other ball stays plain whatever the row's state or see-through value is (the drop and the warning sign are their own marks), and is only dimmed together with the name when the row is covered or ended.
import type { I18nState } from "../../i18n/core.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { ballOf } from "../../materials/appearance.ts";
import { AppearanceSphere } from "../../ui/appearance-preview/index.ts";
import { Tip } from "../../ui/Tip.tsx";
import { cx } from "../../ui/cx.ts";
import { densityText } from "./material-model.ts";
import type { RowAppearance, TreeRow } from "./tree-model.ts";

/** The size of the dot in CSS px. */
export const DOT_SIZE = 12;

/** The words of the tip, one text: material and density, appearance, see-through value. Pure, so a test can check them. */
export function dotTipParts(
  t: I18nState["t"],
  row: Pick<TreeRow, "label" | "transparency">,
  appearance: RowAppearance,
  decimalComma: boolean,
): string[] {
  const parts: string[] = [row.label];
  if (appearance.material) {
    parts.push(t("steps.appearance.dot.material", { name: appearance.material.name }));
    parts.push(t("steps.appearance.dot.density", { value: densityText(appearance.material.density, decimalComma) }));
  }
  if (appearance.look !== null) {
    const name = appearance.name ?? t("steps.appearance.dot.unnamed");
    parts.push(appearance.fromMaterial ? `${t("steps.appearance.dot.label", { name })}, ${t("steps.appearance.dot.fromMaterial")}` : t("steps.appearance.dot.label", { name }));
  } else if (appearance.faces === 0) {
    parts.push(t("steps.appearance.dot.theme"));
  }
  if (appearance.faces > 0) parts.push(appearance.faces === 1 ? t("steps.appearance.dot.facesOne") : t("steps.appearance.dot.facesMany", { count: appearance.faces }));
  if (row.transparency !== undefined) parts.push(t("steps.appearance.dot.transparency", { value: row.transparency }));
  return parts;
}

export function AppearanceDot({ row }: { row: TreeRow }) {
  const { t, language } = useI18n();
  const appearance = row.appearance;
  const dim = row.endedBy !== undefined || row.eye?.covered === true;
  const empty = <span data-testid={`tree-dot-${row.id}`} data-empty="" style={{ width: DOT_SIZE }} className="inline-block flex-none" aria-hidden="true" />;
  // Beside folders and the origin the name of a lone body lines up with theirs; among other bodies the room stays, so their names line up.
  if (!appearance) return row.alone ? null : empty;
  const label = dotTipParts(t, row, appearance, usesDecimalComma(language)).join(" · ");
  // A material without an appearance and no face of its own: nothing to draw, but the row's tip still names the material.
  if (appearance.look === null && appearance.faces === 0) {
    return (
      <Tip label={label} align="start" fixed>
        {empty}
      </Tip>
    );
  }
  return (
    <Tip label={label} align="start" fixed>
      <span
        role="img"
        aria-label={label}
        data-testid={`tree-dot-${row.id}`}
        data-color={appearance.look?.color}
        data-faces={appearance.faces > 0 ? appearance.faces : undefined}
        style={{ width: DOT_SIZE, height: DOT_SIZE }}
        className={cx("inline-flex flex-none overflow-hidden rounded-full", dim && "opacity-55")}
      >
        {/* Only single faces have an appearance: the ring says "partly", the number is in the tip. */}
        {appearance.look ? <AppearanceSphere look={ballOf(appearance.look, row.transparency ? appearance.look.glass : undefined)} size={DOT_SIZE} /> : <AppearanceSphere look={null} size={DOT_SIZE + 8} />}
      </span>
    </Tip>
  );
}
