// The dialog behind "Open": the supplied examples, and the own file that only the program opens.
import { useSyncExternalStore } from "react";
import { useI18n } from "../i18n/runtime.ts";
import { cx } from "../ui/cx.ts";
import { Dialog } from "../ui/Dialog.tsx";
import { Glyph } from "../ui/Glyph.tsx";
import { EXAMPLE_IDS, type ExampleQuestion } from "./files.ts";
import { demoLanguageOf, demoText } from "./texts.ts";

const ROW = "flex w-full items-center gap-3 rounded-ctl border border-line px-3.5 py-2.5 text-left";

export function ExamplePicker({ question }: { question: ExampleQuestion }) {
  const language = demoLanguageOf(useI18n().language);
  const open = useSyncExternalStore(question.subscribe, question.isOpen);
  return (
    <Dialog open={open} onClose={() => question.answer(null)} title={demoText("pickerTitle", language)} showClose closeTestId="demo-examples-close">
      <div className="flex flex-col gap-2 pb-2" data-testid="demo-examples">
        {EXAMPLE_IDS.map((id) => (
          <button key={id} type="button" data-testid={`demo-example-${id}`} onClick={() => question.answer(id)} className={cx(ROW, "cursor-pointer hover:border-primary hover:bg-primary-soft")}>
            <span aria-hidden="true" className="text-[22px] text-primary">
              <Glyph name="component" />
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-semibold">{demoText(id, language)}</span>
              <span className="block text-[12.5px] leading-snug text-muted">{demoText(`${id}Text`, language)}</span>
            </span>
          </button>
        ))}
        <button type="button" disabled data-testid="demo-own-file" className={cx(ROW, "cursor-not-allowed text-muted")}>
          <span aria-hidden="true" className="text-[22px]">
            <Glyph name="folder" />
          </span>
          <span className="min-w-0">
            <span className="block text-[13.5px] font-semibold">{demoText("pickerOwn", language)}</span>
            <span className="block text-[12.5px] leading-snug">{demoText("onlyInProgram", language)}</span>
          </span>
        </button>
      </div>
    </Dialog>
  );
}
