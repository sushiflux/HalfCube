// "Eigenschaften…" of a component: what is in it, the file it comes from when it is a part of one, and its colour. The colour is only the line in the browser tree and under its steps in the timeline; bodies and
// prints never take it. One of twelve colours, or the automatic one (the first that no other component has). The choice is taken with "Übernehmen" as one undo
// step.
import { useState } from "react";
import { COMPONENT_COLOR_COUNT, componentColors, componentOf, ROOT_COMPONENT } from "../../document/components.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { PartFile } from "../../files/link-watch.ts";
import { useT } from "../../i18n/runtime.ts";
import { componentLine } from "../../theme/component-colours.ts";
import { useTheme } from "../../theme/runtime.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Dialog } from "../../ui/Dialog.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { contentText } from "./component-model.ts";
import { LinkedFileLine } from "./LinkedFileLine.tsx";

export interface ComponentPropertiesDialogProps {
  doc: HalfCubeDocument;
  id: string;
  /** Takes the colour (null: the automatic one); false: it failed and the dialog stays open. */
  onColor: (id: string, color: number | null) => Promise<boolean>;
  onClose: () => void;
  /** For a part that comes from a file: its file and what can be done with it. The dialog closes before either starts. */
  linked?: LinkedSection | undefined;
}

export interface LinkedSection {
  file: string;
  /** What is known about the file; null for a part inside another one and where the program cannot look. */
  watch: PartFile | null;
  looking: boolean;
  /** For a part that came in inside another one: why it cannot be changed on its own. */
  innerReason?: string | undefined;
  /** Why the new state cannot be fetched here or now, or undefined. */
  takeOverBlocked?: string | undefined;
  detachBlocked?: string | undefined;
  /** Why the files cannot be looked at here or now, or undefined. */
  lookBlocked?: string | undefined;
  onLook: () => void;
  onTakeOver: () => void;
  /** Takes the new state from a file the user chooses. */
  onOtherFile: () => void;
  /** Set when several parts have a new state. */
  onTakeOverAll?: (() => void) | undefined;
  /** Opens the file of the part instead of this project. */
  onOpenFile: () => void;
  openFileBlocked?: string | undefined;
  onDetach: () => void;
}

export function ComponentPropertiesDialog({ doc, id, onColor, onClose, linked }: ComponentPropertiesDialogProps) {
  const t = useT();
  const { theme, mode } = useTheme();
  const component = componentOf(doc, id);
  const stored = component?.color ?? null;
  const [choice, setChoice] = useState<number | null>(stored);
  const [busy, setBusy] = useState(false);
  if (!component) return null;
  const root = id === ROOT_COMPONENT;
  // What "Automatisch" gives: the colour the component has in a document that stores none for it.
  const automatic = componentColors({ components: doc.components.map((c) => (c.id === id ? { ...c, color: undefined } : c)) }).get(id) ?? null;
  const content = contentText(t, doc, id);
  const apply = async (): Promise<void> => {
    if (choice === stored) {
      onClose();
      return;
    }
    setBusy(true);
    if (await onColor(id, choice)) onClose();
    else setBusy(false);
  };
  const choices: (number | null)[] = [null, ...Array.from({ length: COMPONENT_COLOR_COUNT }, (_, i) => i)];
  // The dialog is gone before the next step begins: it shows in the view.
  const leaveFor = (next: () => void): void => {
    onClose();
    next();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("steps.component.propertiesTitle", { name: component.name })}
      size="sm"
      showClose
      closeTestId="component-properties-close"
      footer={
        root ? undefined : (
          <>
            <Button onClick={onClose} data-testid="component-properties-cancel">
              {t("common.cancel")}
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void apply()} data-testid="component-properties-apply">
              {t("steps.component.apply")}
            </Button>
          </>
        )
      }
    >
      <div data-testid="component-properties" className="flex flex-col gap-3 py-1">
        <p data-testid="component-content">{content === "" ? t("steps.component.deleteEmpty") : t("steps.component.contains", { list: content })}</p>
        {linked ? (
          <section aria-labelledby="component-file-heading" data-testid="component-file" className="flex flex-col gap-2">
            <h3 id="component-file-heading" className="text-[13px] font-semibold">
              {t("main.linkedPart.heading")}
            </h3>
            <LinkedFileLine file={linked.file} watch={linked.watch} looking={linked.looking} testId="component-file" />
            <p className="m-0 text-[12.5px] leading-[1.4] text-muted">{linked.innerReason ?? t("main.linkedPart.fileHint")}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={linked.lookBlocked !== undefined} onClick={linked.onLook} data-testid="component-look">
                {t("main.linkedPart.look")}
              </Button>
              <Button size="sm" disabled={linked.takeOverBlocked !== undefined} onClick={() => leaveFor(linked.onTakeOver)} data-testid="component-take-over">
                {t("main.linkedPart.takeOver")}
              </Button>
              <Button size="sm" disabled={linked.takeOverBlocked !== undefined} onClick={() => leaveFor(linked.onOtherFile)} data-testid="component-other-file">
                {t("main.linkedPart.otherFile")}
              </Button>
              {linked.onTakeOverAll ? (
                <Button size="sm" disabled={linked.takeOverBlocked !== undefined} onClick={() => leaveFor(linked.onTakeOverAll!)} data-testid="component-take-over-all">
                  {t("main.linkedPart.takeOverAll")}
                </Button>
              ) : null}
              <Button size="sm" disabled={linked.openFileBlocked !== undefined} onClick={() => leaveFor(linked.onOpenFile)} data-testid="component-open-file">
                {t("main.linkedPart.openFile")}
              </Button>
              <Button size="sm" disabled={linked.detachBlocked !== undefined} onClick={() => leaveFor(linked.onDetach)} data-testid="component-detach">
                {t("main.linkedPart.detach")}
              </Button>
            </div>
            {/* Why a button is off, in words; the inner part says it above already. */}
            {linked.innerReason === undefined && (linked.takeOverBlocked ?? linked.detachBlocked) !== undefined ? (
              <p className="text-[12.5px] leading-[1.4] text-muted">{linked.takeOverBlocked ?? linked.detachBlocked}</p>
            ) : null}
          </section>
        ) : null}
        {root ? (
          <p className="text-muted">{t("steps.component.rootColor")}</p>
        ) : (
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold">{t("steps.component.colorLabel")}</span>
            <div role="radiogroup" aria-label={t("steps.component.colorLabel")} className="flex flex-wrap gap-1.5">
              {choices.map((color) => {
                const on = color === choice;
                const label = color === null ? t("steps.component.colorAuto") : t("steps.component.colorNumber", { number: color + 1 });
                return (
                  <button
                    key={color ?? "auto"}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={label}
                    data-testid={`component-color-${color ?? "auto"}`}
                    onClick={() => setChoice(color)}
                    className={cx(
                      "inline-flex cursor-pointer items-center gap-2 rounded-ctl border text-[13px] font-medium hover:bg-surface-2",
                      color === null ? "min-h-11 w-full px-2.5 py-1.5" : "h-9 w-11 justify-center",
                      on ? "border-primary bg-primary-soft shadow-[inset_0_0_0_1px_var(--c-primary)]" : "border-line-strong bg-surface",
                    )}
                  >
                    <span aria-hidden="true" className="h-5 w-[7px]" style={{ background: componentLine(theme, mode, color ?? automatic) }} />
                    {color === null ? (
                      <span className="flex-1 text-left leading-[1.3]">
                        {label}
                        <small className="block text-[12px] font-normal text-muted">{t("steps.component.colorAutoHint")}</small>
                      </span>
                    ) : null}
                    <span aria-hidden="true" className={cx("flex text-[14px] text-primary", !on && "invisible")}>
                      <Glyph name="check" />
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-[12.5px] leading-[1.4] text-muted">{t("steps.component.colorHint")}</p>
          </div>
        )}
      </div>
    </Dialog>
  );
}
