// The extrude dialog a floating window in the 3D view with the notched close button. Profile, direction
// ("one side" / "symmetric" and the opposite direction), the distance in the value field and the result (only "new body" in this
// slice). Every row has its room from the start, so nothing moves when a hint, a problem or a preview appears: the message under the
// distance has two lines reserved, problems of the engine come as a notice laid over the view under the window (never inside it).
// Enter confirms, Esc cancels (handled for the whole command in MainWindow); the field has the keyboard from the first moment.
import { useEffect, useRef, type ReactNode } from "react";
import { unitLabelOf } from "../../document/display.ts";
import type { DocumentSettings, HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { quantityErrorText } from "../../model/index.ts";
import { Button } from "../../ui/Button.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { NotchFrame, NOTCH_BUTTON } from "../../ui/NotchFrame.tsx";
import { Segmented } from "../../ui/Segmented.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { ValueField } from "../../ui/ValueField.tsx";
import type { ExtrudeCommand, ExtrudeState } from "./extrude-command.ts";
import { mayTakeKeyboard } from "./extrude-form.ts";
import { invalidText, joinTargets } from "./extrude-operation.ts";

export interface ExtrudeDialogProps {
  command: ExtrudeCommand;
  state: ExtrudeState;
  /** "Fläche 1 · Skizze1", or null while no area is chosen. */
  profileLabel: string | null;
  /** "Fläche · Körper1" for a face input, or null. */
  faceLabel?: string | null;
  /** The document settings: the unit drawn behind the distance. */
  settings: DocumentSettings;
  /** The document: the bodies a join may go into, and the words for why OK is off. */
  doc: Pick<HalfCubeDocument, "timeline" | "components">;
}

export function ExtrudeDialog({ command, state, profileLabel, faceLabel = null, settings, doc }: ExtrudeDialogProps) {
  const { t, language } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  // The field has the keyboard from the first moment, with its text selected (a new extrusion starts at 10 mm, so typing a number replaces
  // it at once), and again when another area or face is chosen (the click in the view took the keyboard away). It never takes the keyboard
  // from another text field outside the dialog.
  const inputKey = state.profile ? `p:${state.profile.sketchId}:${state.profile.regionId}` : state.face ? `f:${state.face.body}:${state.face.face}` : "";
  useEffect(() => {
    const field = input.current;
    if (!field) return;
    const active = document.activeElement;
    const inTextField = active instanceof HTMLElement && active.matches("input:not([type='checkbox']):not([type='radio']),textarea,select,[contenteditable='true']");
    if (!mayTakeKeyboard({ inTextField, insideDialog: active !== null && field.closest("[role='dialog']")?.contains(active) === true })) return;
    field.focus();
    field.select();
  }, [inputKey]);

  const { form, distance } = state;
  const symmetric = form.extent === "symmetric";
  // A length that is not valid shows red and says why, once the field was touched or OK was tried (a typed 0 included).
  const invalid = !distance.ok && state.distanceTouched;
  const targets = joinTargets(doc, state.mode === "edit" ? state.featureId : null);
  const why = invalidText(t, { operation: state.operation, target: state.target, invalid: state.invalid, featureId: state.featureId, mode: state.mode }, doc);
  const problem = invalid || why !== null;
  const message = invalid && !distance.ok ? (distance.error === "zero" ? t("main.extrude.distanceZero") : distance.error === "notPositive" ? t("main.extrude.distanceRule") : quantityErrorText(t, distance, "length", language === "de")) : why ?? (symmetric ? t("main.extrude.hintSymmetric") : t("main.extrude.hintOneSide"));
  const hasInput = state.profile !== null || state.face !== null;
  const canConfirm = hasInput && distance.ok && state.invalid === null && !state.confirming;
  const decimalComma = language === "de";

  return (
    <NotchFrame
      role="dialog"
      aria-label={t("main.extrude.dialogLabel")}
      data-testid="extrude-dialog"
      data-pending={state.pending || undefined}
      data-mode={state.mode}
      className="w-full"
      action={
        <button
          type="button"
          aria-label={t("main.extrude.close")}
          onClick={() => command.cancel()}
          data-testid="extrude-close"
          style={{ width: NOTCH_BUTTON, height: NOTCH_BUTTON }}
          className="inline-grid cursor-pointer place-items-center rounded-ctl bg-destructive text-[16px] text-on-destructive hover:brightness-95 dark:hover:brightness-110"
        >
          <Glyph name="close" />
        </button>
      }
      onKeyDown={(event) => {
        // Enter confirms from the field and from anywhere in the window except a plain button (it keeps its own Enter); a choice of
        // the direction or result bar is a radio button and has nothing to do with Enter, so Enter confirms there too.
        const button = (event.target as HTMLElement).closest("button");
        if (event.key !== "Enter" || event.nativeEvent.isComposing || (button && button.getAttribute("role") !== "radio")) return;
        event.preventDefault();
        void command.confirm();
      }}
    >
      <div className="px-3.5 pt-[11px] pb-3.5">
        <h2 className="mb-3 flex min-h-[22px] items-center gap-2 text-[14px] font-semibold">
          <span className="text-[18px]">
            <Glyph name="fnExtrude" />
          </span>
          {t("main.extrude.title")}
        </h2>

        <Row label={state.face ? t("main.extrude.faceTitle") : t("main.extrude.profile")}>
          {/* An existing step that starts from a sketch area keeps its sketch, so no hint about switching it then; a face step takes another face. */}
          <Tip label={state.face ? t("main.extrude.faceSwitch") : state.mode === "edit" ? "" : t("main.extrude.profileSwitch")} align="start">
            <span
              data-testid={state.face ? "extrude-face" : "extrude-profile"}
              data-chosen={hasInput || undefined}
              className={cx(
                "inline-flex h-7 items-center gap-1.5 rounded-ctl border px-2 text-[12px] font-semibold",
                hasInput ? "border-primary text-primary" : "border-line-strong text-muted",
              )}
            >
              <span className="text-[15px]">
                <Glyph name="rectangle" />
              </span>
              {state.face ? faceLabel : (profileLabel ?? t("main.extrude.profileNone"))}
            </span>
          </Tip>
        </Row>

        <Row label={t("main.extrude.direction")}>
          <div className="flex items-center gap-1.5">
            <Segmented
              size="sm"
              label={t("main.extrude.direction")}
              value={form.extent}
              onChange={(extent) => command.setExtent(extent)}
              options={[
                { value: "oneSide", label: t("main.extrude.oneSide"), testId: "extrude-one-side" },
                { value: "symmetric", label: t("main.extrude.symmetric"), testId: "extrude-symmetric" },
              ]}
            />
            <Tip label={symmetric ? t("main.extrude.flipSymmetric") : t("main.extrude.flipTip")} align="start">
              <button
                type="button"
                aria-label={t("main.extrude.flip")}
                aria-pressed={symmetric ? false : form.reversed}
                disabled={symmetric}
                onClick={(event) => {
                  command.flip();
                  // A mouse click hands the keyboard back to the field (a key press stays on the button, as keyboard users expect).
                  if (event.detail > 0) input.current?.focus();
                }}
                data-testid="extrude-flip"
                className={cx(
                  "relative inline-grid size-7 cursor-pointer place-items-center overflow-hidden rounded-ctl border border-line-strong bg-surface text-[15px]",
                  "disabled:cursor-not-allowed disabled:opacity-45",
                  !symmetric && form.reversed ? "bg-primary-soft text-fg" : "text-muted hover:bg-surface-2 hover:text-fg disabled:hover:bg-surface disabled:hover:text-muted",
                )}
              >
                <Glyph name="flip" />
                {!symmetric && form.reversed ? <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-[3px] bg-primary" /> : null}
              </button>
            </Tip>
          </div>
        </Row>

        <Row label={symmetric ? t("main.extrude.thickness") : t("main.extrude.distance")}>
          <ValueField
            value={form.text}
            onChange={(text) => command.setText(text)}
            unit={unitLabelOf(settings)}
            label={symmetric ? t("main.extrude.thicknessLabel") : t("main.extrude.distanceLabel")}
            look="dimension"
            active
            invalid={invalid}
            inputRef={input}
            data-testid="extrude-distance"
            data-decimal={decimalComma ? "comma" : "point"}
          />
        </Row>
        <p
          data-testid="extrude-hint"
          data-invalid={problem || undefined}
          aria-live="polite"
          className={cx("mb-2.5 -mt-1 min-h-[34px] text-[12px] leading-[1.35]", problem ? "text-error" : "text-muted")}
        >
          {message}
        </p>

        <Row label={t("main.extrude.result")}>
          <Segmented
            size="sm"
            label={t("main.extrude.result")}
            value={state.operation}
            onChange={(operation) => command.setOperation(operation)}
            options={[
              { value: "newBody", label: t("main.extrude.newBody"), testId: "extrude-new-body", hint: t("main.extrude.newBodyTip") },
              { value: "join", label: t("main.extrude.join"), testId: "extrude-join", hint: t("main.extrude.joinTip") },
            ]}
          />
        </Row>
        {/* The target is chosen only for a join; its row has the room from the start so nothing below it moves. */}
        <div className={cx(state.operation === "join" ? "" : "invisible")} aria-hidden={state.operation === "join" ? undefined : true}>
          <Row label={t("main.extrude.target")}>
            {targets.length > 0 ? (
              <Segmented
                size="sm"
                label={t("main.extrude.targetLabel")}
                value={state.target ?? ""}
                onChange={(id) => command.setTarget(id)}
                options={targets.map((b) => ({ value: b.id, label: b.name, testId: `extrude-target-${b.id}` }))}
              />
            ) : (
              <span data-testid="extrude-no-target" className="text-[12px] text-muted">
                {t("main.extrude.noBodyToJoin")}
              </span>
            )}
          </Row>
        </div>

        <div className="mt-3 flex justify-end gap-2">
          <Button onClick={() => command.cancel()} data-testid="extrude-cancel">
            {t("main.extrude.cancel")}
          </Button>
          <Button variant="primary" disabled={!canConfirm} loading={state.confirming} onClick={() => void command.confirm()} data-testid="extrude-ok">
            {t("main.extrude.confirm")}
          </Button>
        </div>
      </div>
    </NotchFrame>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-2.5 grid grid-cols-[78px_1fr] items-center gap-2">
      <span className="text-[12px] font-medium text-muted">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
