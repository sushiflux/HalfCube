// The small window "Neue Komponente": a name and the component it belongs to. It floats at the top left of the 3D view, under the line that says what is active,
// and holds nothing up: the view can still be turned. Enter makes the component, Esc closes the window.
import { useEffect, useRef, useState } from "react";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useT } from "../../i18n/runtime.ts";
import { Button } from "../../ui/Button.tsx";
import { CornerTabFrame, CornerTabHeader } from "../../ui/CornerTabFrame.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { ComponentPlaceFields, placeProblem } from "./ComponentPlaceFields.tsx";
import type { ComponentChoice } from "./component-model.ts";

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
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  // A component that goes while the window is open (an undo) gives way to the top one.
  const parent = choices.find((c) => c.id === chosenParent) ?? choices[0]!;
  const problem = placeProblem(t, doc, parent.id, name);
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
        <CornerTabHeader action={{ kind: "close", label: t("steps.component.closeWindow", { name: title }), onClick: onClose, testId: "new-component-close" }} contentClassName="gap-2 px-3.5">
          <span aria-hidden="true" className="flex text-[18px]">
            <Glyph name="newComponent" />
          </span>
          <h2 className="text-[14px] font-semibold">{title}</h2>
        </CornerTabHeader>
        <div className="flex flex-col px-3.5 pt-3 pb-3.5">
          <ComponentPlaceFields doc={doc} choices={choices} name={name} parent={parent} testId="new-component" inputRef={input} onName={setName} onParent={setParent} />
          <div className="mt-3.5 flex justify-end gap-2">
            <Button onClick={onClose} data-testid="new-component-cancel">
              {t("common.cancel")}
            </Button>
            <Button variant="primary" disabled={problem !== null} loading={busy} onClick={() => void create()} data-testid="new-component-create">
              {t("steps.component.create")}
            </Button>
          </div>
        </div>
      </CornerTabFrame>
    </div>
  );
}
