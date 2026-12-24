// The two fields that say what a new component is called and which component it lies in: the window "Neue Komponente" and the import of a project have them.
// A name that cannot be used says why on every keystroke, in a line that has its room from the start.
import { useId, useState, type Ref } from "react";
import { MAX_COMPONENT_DEPTH, componentDepth } from "../../document/components.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { useT } from "../../i18n/runtime.ts";
import { componentNameError } from "../../model/component-edit.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { ComponentListMenu } from "./ComponentMenus.tsx";
import { nameErrorText, type ComponentChoice } from "./component-model.ts";

/** Why nothing can be put into this component: it lies too deep. `levels`: how many levels what comes in has itself. Null: it can. */
export const tooDeepText = (t: Translate, doc: HalfCubeDocument, id: string, levels = 0): string | null =>
  componentDepth(doc, id) + 1 + levels > MAX_COMPONENT_DEPTH ? t("steps.component.dropDeep", { max: MAX_COMPONENT_DEPTH }) : null;

/** What is wrong with the two fields, in words; null: nothing. */
export const placeProblem = (t: Translate, doc: HalfCubeDocument, parent: string, name: string, levels = 0): string | null =>
  nameErrorText(t, componentNameError(doc, parent, name), name) ?? tooDeepText(t, doc, parent, levels);

export interface ComponentPlaceFieldsProps {
  doc: HalfCubeDocument;
  choices: readonly ComponentChoice[];
  name: string;
  parent: ComponentChoice;
  levels?: number;
  disabled?: boolean;
  /** The start of the test ids: "<testId>-name", "<testId>-message", "<testId>-parent". */
  testId: string;
  inputRef?: Ref<HTMLInputElement>;
  onName: (name: string) => void;
  onParent: (id: string) => void;
}

export function ComponentPlaceFields({ doc, choices, name, parent, levels = 0, disabled = false, testId, inputRef, onName, onParent }: ComponentPlaceFieldsProps) {
  const t = useT();
  const [list, setList] = useState<HTMLElement | null>(null);
  const nameId = useId();
  const parentId = useId();
  const messageId = useId();
  const problem = placeProblem(t, doc, parent.id, name, levels);
  return (
    <>
      <label htmlFor={nameId} className="mb-1 text-[12px] font-medium text-muted">
        {t("steps.component.nameLabel")}
      </label>
      <input
        ref={inputRef}
        id={nameId}
        type="text"
        value={name}
        disabled={disabled}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={problem !== null}
        aria-describedby={messageId}
        data-testid={`${testId}-name`}
        onChange={(e) => onName(e.currentTarget.value)}
        className={cx("h-7 rounded-ctl border bg-surface px-2 text-[13.5px] font-medium text-fg caret-primary", problem ? "border-destructive" : "border-line-strong")}
      />
      <div id={messageId} role="alert" data-testid={`${testId}-message`} className="min-h-[17px] pt-0.5 text-[12px] leading-[15px] font-medium text-destructive">
        {problem ?? ""}
      </div>
      <span id={parentId} className="mt-1 mb-1 text-[12px] font-medium text-muted">
        {t("steps.component.parentLabel")}
      </span>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={list !== null}
        aria-labelledby={`${parentId} ${parentId}-value`}
        data-testid={`${testId}-parent`}
        onClick={(e) => setList(list ? null : e.currentTarget)}
        className="flex min-h-7 cursor-pointer items-center gap-2 rounded-ctl border border-line-strong bg-surface px-2 py-0.5 text-left text-[13px] font-medium text-fg hover:bg-surface-2"
      >
        <span aria-hidden="true" className="flex text-[16px] text-muted">
          <Glyph name="component" />
        </span>
        <span id={`${parentId}-value`} className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          {parent.name}
        </span>
        <span aria-hidden="true" className="flex text-[14px] text-muted">
          <Glyph name="chevronDown" />
        </span>
      </button>
      {list ? (
        <ComponentListMenu
          anchor={{ el: list }}
          label={t("steps.component.parentLabel")}
          choices={choices}
          value={parent.id}
          blockedOf={(id) => tooDeepText(t, doc, id, levels)}
          width={248}
          onPick={onParent}
          onClose={(focusBack) => {
            setList(null);
            if (focusBack) list.focus();
          }}
        />
      ) : null}
    </>
  );
}
