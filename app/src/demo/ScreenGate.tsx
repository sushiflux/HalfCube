// The demo needs a mouse and the width the program's window has at least. A phone or a narrow window gets a plain note, and nothing is downloaded for it. A
// window that becomes narrow later keeps everything behind the note, so nothing is lost.
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { useI18n } from "../i18n/runtime.ts";
import { Logo, Wordmark } from "../ui/Brand.tsx";
import { demoLanguageOf, demoText } from "./texts.ts";

/** The smallest width of the program's window (desktop/src/main.ts). */
export const MIN_WIDTH = 960;

const wide = window.matchMedia(`(min-width: ${MIN_WIDTH}px)`);
const onWide = (listener: () => void) => {
  wide.addEventListener("change", listener);
  return () => wide.removeEventListener("change", listener);
};
/** No device of this computer points precisely: a phone or a tablet. */
const touchOnly = !window.matchMedia("(any-pointer: fine)").matches;

export function ScreenGate({ children }: { children: ReactNode }) {
  const language = demoLanguageOf(useI18n().language);
  const fits = useSyncExternalStore(onWide, () => wide.matches) && !touchOnly;
  const [started, setStarted] = useState(fits);
  if (fits && !started) setStarted(true);
  const kind = touchOnly ? "needsComputer" : "needsWidth";
  return (
    <>
      {started ? children : null}
      {fits ? null : (
        <div role="alert" data-testid="demo-gate" data-kind={kind} className="fixed inset-0 z-[2000] flex flex-col items-center justify-center gap-4 bg-bg p-6 text-center text-fg">
          <Logo size={72} source="medium" />
          <Wordmark size={30} />
          <h1 className="mt-2 text-[18px] font-semibold">{demoText(`${kind}Title`, language)}</h1>
          <p className="max-w-[420px] text-[14px] leading-relaxed text-muted">{demoText(`${kind}Text`, language).replace("{width}", String(MIN_WIDTH))}</p>
        </div>
      )}
    </>
  );
}
