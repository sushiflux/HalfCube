// The right side of the timeline's header while a bar is chosen: its name (or its warning), when it starts and how long it takes (typed, Enter or leaving the field
// writes it, Esc puts it back), whether it starts gently, and delete; for a movement of the camera also the text button that takes the view as it is now as the
// beginning. A movement whose part is gone shows that instead, with the choice of a new target. All of it stands in the same 26 px row as the "Repeat" box, so
// choosing a bar moves nothing.
import { useState, type ReactNode } from "react";
import type { Translate } from "../../../i18n/core.ts";
import { Checkbox } from "../../../ui/Checkbox.tsx";
import { cx } from "../../../ui/cx.ts";
import { FloatingMenu, MenuItem } from "../../../ui/FloatingMenu.tsx";
import { Glyph } from "../../../ui/Glyph.tsx";
import type { GlyphName } from "../../../ui/glyph-data.ts";
import { Tip } from "../../../ui/Tip.tsx";
import { ValueField } from "../../../ui/ValueField.tsx";
import { readSeconds, secondsText } from "./timeline-model.ts";

export const ICON_BUTTON =
  "inline-grid size-7 flex-none cursor-pointer place-items-center rounded-ctl text-[17px] text-muted select-none hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

function SecondsField({ t, label, value, decimalComma, testId, onCommit, onProblem }: {
  t: Translate;
  label: string;
  value: number;
  decimalComma: boolean;
  testId: string;
  onCommit: (ms: number) => void;
  onProblem: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const shown = draft ?? secondsText(value, decimalComma, true);
  const wrong = draft !== null && readSeconds(draft) === null;
  const take = () => {
    if (draft === null) return;
    const ms = readSeconds(draft);
    setDraft(null);
    if (ms === null) onProblem();
    else if (ms !== value) onCommit(ms);
  };
  return (
    <ValueField
      narrow
      value={shown}
      unit={t("main.animationTimeline.unitSeconds")}
      label={label}
      active={focused}
      invalid={wrong}
      data-testid={testId}
      onChange={setDraft}
      onFocus={(e) => {
        setFocused(true);
        e.currentTarget.select();
      }}
      onBlur={() => {
        setFocused(false);
        take();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          take();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setDraft(null);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function DeleteButton({ t, onDelete }: { t: Translate; onDelete: () => void }) {
  return (
    <Tip label={t("main.animationTimeline.remove")} side="top" align="end" fixed>
      <button type="button" data-testid="animation-delete" aria-label={t("main.animationTimeline.remove")} onClick={onDelete} className={cx(ICON_BUTTON, "hover:text-destructive")}>
        <Glyph name="trash" />
      </button>
    </Tip>
  );
}

const TEXT_BUTTON =
  "h-7 flex-none cursor-pointer rounded-ctl px-2 font-semibold whitespace-nowrap text-primary hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

export interface TargetChoice {
  readonly id: string;
  readonly index?: number;
  readonly label: string;
  /** Why it cannot take the move. */
  readonly refused?: string;
}

export interface LostMoveProps {
  t: Translate;
  text: string;
  buttonLabel: string;
  choices: () => readonly TargetChoice[];
  onChoose: (choice: TargetChoice) => void;
  onNone: () => void;
  onDelete: () => void;
}

/** A movement whose part, joint or view is gone: the sentence, the choice of another one, delete. */
export function LostMove({ t, text, buttonLabel, choices, onChoose, onNone, onDelete }: LostMoveProps) {
  const [menu, setMenu] = useState<{ choices: readonly TargetChoice[]; button: HTMLButtonElement } | null>(null);
  return (
    <div className="flex min-w-0 items-center gap-3" data-testid="animation-move-fields">
      <Tip label={text} side="top" align="end" fixed className="min-w-0">
        <span role="status" data-testid="animation-warning" className="flex min-w-0 items-center gap-1.5 font-medium text-error">
          <span aria-hidden="true" className="flex flex-none text-[17px]">
            <Glyph name="warning" />
          </span>
          <span className="truncate">{text}</span>
        </span>
      </Tip>
      <button
        type="button"
        data-testid="animation-retarget"
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        onClick={(event) => {
          if (menu) return setMenu(null);
          const found = choices();
          if (found.length === 0) onNone();
          else setMenu({ choices: found, button: event.currentTarget });
        }}
        className={TEXT_BUTTON}
      >
        {buttonLabel}
      </button>
      <DeleteButton t={t} onDelete={onDelete} />
      {menu ? (
        <FloatingMenu
          anchor={{ el: menu.button }}
          label={t("main.animationTimeline.chooseMenu")}
          width={280}
          testId="animation-retarget-menu"
          onClose={(focusBack) => {
            setMenu(null);
            if (focusBack) menu.button.focus();
          }}
        >
          {menu.choices.map((choice) => (
            <MenuItem
              key={`${choice.id}:${choice.index ?? ""}`}
              label={choice.label}
              hint={choice.refused}
              disabled={choice.refused !== undefined}
              onSelect={() => {
                setMenu(null);
                menu.button.focus();
                onChoose(choice);
              }}
            />
          ))}
        </FloatingMenu>
      ) : null}
    </div>
  );
}

export interface MoveFieldsProps {
  t: Translate;
  decimalComma: boolean;
  name: string;
  glyph: GlyphName;
  /** The sentence of its warning; it stands in the place of the name when there is one. */
  warning: string | null;
  start: number;
  duration: number;
  /** What only this kind of movement has (the words of a text, a view, fading out or in). */
  extra?: ReactNode;
  /** A text has no gentle start. */
  gentle: boolean | null;
  /** A movement of the camera: takes the view as it is now as the beginning of the animation. */
  onStartView?: () => void;
  onStart: (ms: number) => void;
  onDuration: (ms: number) => void;
  onGentle: (gentle: boolean) => void;
  onProblem: () => void;
  onDelete: () => void;
}

export function MoveFields({ t, decimalComma, name, glyph, warning, start, duration, extra, gentle, onStartView, onStart, onDuration, onGentle, onProblem, onDelete }: MoveFieldsProps) {
  return (
    <div className={cx("flex min-w-0 items-center gap-3", onStartView ? "max-[1100px]:gap-1.5" : "max-[1100px]:gap-2")} data-testid="animation-move-fields">
      {/* The name is in the bar's row anyway: in a narrow window a warning takes its place, and beside "Anfang neu setzen" only the sign stays. */}
      <Tip label={warning ?? name} side="top" align="end" fixed className="min-w-0">
        <span className="flex max-w-[240px] min-w-0 items-center gap-1.5 font-semibold">
          {warning ? (
            <span role="status" data-testid="animation-warning" className="flex min-w-0 items-center gap-1.5 font-medium text-warning">
              <span aria-hidden="true" className="flex flex-none text-[17px]">
                <Glyph name="warning" />
              </span>
              <span className="truncate">{warning}</span>
            </span>
          ) : (
            <>
              <span aria-hidden="true" className="flex flex-none text-[17px]">
                <Glyph name={glyph} />
              </span>
              <span className={cx("truncate", onStartView && "max-[1100px]:hidden")}>{name}</span>
            </>
          )}
        </span>
      </Tip>
      {extra}
      <span className="flex flex-none items-center gap-1.5 font-medium text-muted">
        <span aria-hidden="true">{t("main.animationTimeline.start")}</span>
        <SecondsField t={t} label={t("main.animationTimeline.startLabel")} value={start} decimalComma={decimalComma} testId="animation-start" onCommit={onStart} onProblem={onProblem} />
      </span>
      <span className="flex flex-none items-center gap-1.5 font-medium text-muted">
        <span aria-hidden="true">{t("main.animationTimeline.duration")}</span>
        <SecondsField t={t} label={t("main.animationTimeline.durationLabel")} value={duration} decimalComma={decimalComma} testId="animation-duration" onCommit={onDuration} onProblem={onProblem} />
      </span>
      {gentle !== null ? <Checkbox checked={gentle} onChange={onGentle} label={t("main.animationTimeline.gentle")} tone="text" className="flex-none whitespace-nowrap" data-testid="animation-gentle" /> : null}
      {onStartView ? (
        <Tip label={t("main.animationTimeline.startViewTip")} side="top" align="end" fixed className="flex-none">
          <button type="button" data-testid="animation-set-start-view" onClick={onStartView} className={TEXT_BUTTON}>
            {t("main.animationTimeline.setStartView")}
          </button>
        </Tip>
      ) : null}
      <DeleteButton t={t} onDelete={onDelete} />
    </div>
  );
}
