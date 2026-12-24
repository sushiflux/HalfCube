// The eye at the right end of a tree row (shared by the rows of the browser tree and of the analysis entries).
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { TreeRow } from "./tree-model.ts";

/**
 * The eye at the right end of a row: shows or hides what the row stands for in the 3D view. It is a part of the tree row, not of the
 * origin: a row that can be hidden (bodies and sketches) gets `eye` in buildTree and nothing else. The button always takes
 * the same space and the glyph is the same size in both states, so switching it moves nothing. While something above hides the row
 * (the origin node, the component it lies in), its eye is off and cannot be switched.
 */
export function RowEyeButton({ row, onToggle }: { row: TreeRow; onToggle: () => void }) {
  const t = useT();
  const eye = row.eye!;
  const name = row.label;
  const label = eye.locked ? eye.locked : eye.byComponent ? t("steps.component.coveredBy", { name }) : eye.covered ? t("main.tree.eyeCovered", { name }) : eye.mixed ? t("steps.occurrence.eyeMixed", { count: eye.mixed.shown, total: eye.mixed.total }) : eye.shown ? t("main.tree.hide", { name }) : t("main.tree.show", { name });
  return (
    <Tip label={label} align="end">
      <button
        type="button"
        tabIndex={-1}
        aria-label={label}
        aria-disabled={eye.covered || eye.locked !== undefined || undefined}
        data-testid={`tree-eye-${row.id}`}
        data-shown={eye.mixed ? "mixed" : eye.shown ? "true" : "false"}
        onClick={(e) => {
          e.stopPropagation();
          if (!eye.covered && eye.locked === undefined) onToggle();
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        className={cx(
          "inline-grid size-[22px] flex-none place-items-center rounded-sm text-[15px] text-muted",
          eye.covered || eye.locked !== undefined ? "cursor-default opacity-55" : "cursor-pointer hover:bg-surface-2 hover:text-fg",
          !eye.shown && !eye.covered && "text-fg",
        )}
      >
        <Glyph name={eye.mixed ? "eyeDotted" : eye.shown ? "eye" : "eyeOff"} />
      </button>
    </Tip>
  );
}
