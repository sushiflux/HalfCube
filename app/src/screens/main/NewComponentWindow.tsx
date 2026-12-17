// The small window "Neue Komponente": a name and the component it belongs to. It floats at the top left of the 3D view, under the line that says what is active,
// and holds nothing up: the view can still be turned. Enter makes the component, Esc closes the window. A name that cannot be used says why on every
// keystroke, in a line that has its room from the start.
import { useEffect, useId, useRef, useState } from "react";
import { MAX_COMPONENT_DEPTH, componentDepth } from "../../document/components.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useT } from "../../i18n/runtime.ts";
import { componentNameError } from "../../model/component-edit.ts";
import { Button } from "../../ui/Button.tsx";
import { CornerTabFrame, CornerTabHeader } from "../../ui/CornerTabFrame.tsx";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { ComponentListMenu } from "./ComponentMenus.tsx";
import { nameErrorText, type ComponentChoice } from "./component-model.ts";

export interface NewComponentStart {
  /** The name the field starts with, selected. */
  name: string;
  parent: string;
  /** The bodies it is made of; empty: an empty component. */
  bodies: readonly string[];
}

export interface NewComponentWindowProps {
  doc: HalfCubeDocument;
  start: NewComponentStart;
  choices: readonly ComponentChoice[];
  /** Makes it; false: it was refused or failed and the window stays open. */
  onCreate: (name: string, parent: string, bodies: readonly string[]) => Promise<boolean>;
  onClose: () => void;
}

export function NewComponentWindow({ doc, start, choices, onCreate, onClose }: NewComponentWindowProps) {
  const t = useT();
  const [name, setName] = useState(start.name);
  const [chosenParent, setParent] = useState(start.parent);
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState<HTMLElement | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const nameId = useId();
  const parentId = useId();
  const messageId = useId();
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  // A component that goes while the window is open (an undo) gives way to the top one.
  const parent = choices.find((c) => c.id === chosenParent) ?? choices[0]!;
  const tooDeep = (id: string): string | null => (componentDepth(doc, id) + 1 > MAX_COMPONENT_DEPTH ? t("steps.component.dropDeep", { max: MAX_COMPONENT_DEPTH }) : null);
  const problem = nameErrorText(t, componentNameError(doc, parent.id, name), name) ?? tooDeep(parent.id);
  const title = t(start.bodies.length > 0 ? "steps.component.fromBodyTitle" : "steps.component.newLabel");

  const create = async (): Promise<void> => {
    if (problem !== null || busy) return;
    setBusy(true);
    const made = await onCreate(name, parent.id, start.bodies);
    if (!made) {
      setBusy(false);
      input.current?.focus();
    }
  };

  return (
    <div className="absolute top-[calc(var(--view-top,0px)+var(--badge-clear,2.5rem))] left-3.5 z-[5] w-[276px]">
      <CornerTabFrame
        role="dialog"
        aria-label={title}
        data-overlay=""
        data-testid="new-component-window"
        onKeyDown={(e) => {
          // Typing in the window never reaches the shortcuts of the program behind it.
          e.stopPropagation();
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          } else if (e.key === "Enter" && !(e.target as HTMLElement).closest("button")) {
            e.preventDefault();
            void create();
          }
        }}
      >
        <CornerTabHeader action={{ kind: "close", label: t("steps.component.closeWindow", { name: title }), onClick: onClose, testId: "new-component-close" }} line contentClassName="gap-2 px-3.5">
          <span aria-hidden="true" className="flex text-[18px]">
            <Glyph name="newComponent" />
          </span>
          <h2 className="text-[14px] font-semibold">{title}</h2>
        </CornerTabHeader>
        <div className="flex flex-col px-3.5 pt-3 pb-3.5">
          <label htmlFor={nameId} className="mb-1 text-[12px] font-medium text-muted">
            {t("steps.component.nameLabel")}
          </label>
          <input
            ref={input}
            id={nameId}
            type="text"
            value={name}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={problem !== null}
            aria-describedby={messageId}
            data-testid="new-component-name"
            onChange={(e) => setName(e.currentTarget.value)}
            className={cx("h-7 rounded-ctl border bg-surface px-2 text-[13.5px] font-medium text-fg caret-primary", problem ? "border-destructive" : "border-line-strong")}
          />
          <div id={messageId} role="alert" data-testid="new-component-message" className="min-h-[17px] pt-0.5 text-[12px] leading-[15px] font-medium text-destructive">
            {problem ?? ""}
          </div>
          <span id={parentId} className="mt-1 mb-1 text-[12px] font-medium text-muted">
            {t("steps.component.parentLabel")}
          </span>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={list !== null}
            aria-labelledby={`${parentId} ${parentId}-value`}
            data-testid="new-component-parent"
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
          <div className="mt-3.5 flex justify-end gap-2">
            <Button onClick={onClose} data-testid="new-component-cancel">
              {t("common.cancel")}
            </Button>
            <Button variant="primary" disabled={problem !== null} loading={busy} onClick={() => void create()} data-testid="new-component-create">
              {t("steps.component.create")}
            </Button>
          </div>
        </div>
        {list ? (
          <ComponentListMenu
            anchor={{ el: list }}
            label={t("steps.component.parentLabel")}
            choices={choices}
            value={parent.id}
            blockedOf={tooDeep}
            width={248}
            onPick={setParent}
            onClose={(focusBack) => {
              setList(null);
              if (focusBack) list.focus();
            }}
          />
        ) : null}
      </CornerTabFrame>
    </div>
  );
}
