// The line over the program: that this is the demo, the examples, the licences with the source code, and, where the demo lies below a website, the way back
// to it and to the download.
import { useEffect, useState } from "react";
import { getFileServices } from "../files/host.ts";
import { useI18n } from "../i18n/runtime.ts";
import { getMainModel } from "../screens/main/main-model.ts";
import { getEngineSession } from "../ui/loading/useEngineSession.ts";
import { demoLanguageOf, demoText } from "./texts.ts";

const LINK = "cursor-pointer font-medium whitespace-nowrap text-primary hover:underline";

function openExamples(): void {
  const session = getEngineSession();
  void getFileServices(getMainModel(session), session)?.run("document.open");
}

/**
 * Whether the folder above this page holds the website of the program (the folders de/ and en/ with its start page): then the demo offers the way back.
 * The demo alone, at the top of an address, has nothing above it, and a demo below another folder is asked once so that no link leads nowhere.
 */
function useWebsiteAbove(language: string): boolean {
  const [found, setFound] = useState(false);
  useEffect(() => {
    if (new URL("..", location.href).pathname === location.pathname) return undefined;
    const abort = new AbortController();
    fetch(new URL(`../${language}/index.html`, location.href), { method: "HEAD", signal: abort.signal })
      .then((answer) => setFound(answer.ok))
      .catch(() => setFound(false));
    return () => abort.abort();
  }, [language]);
  return found;
}

export function DemoBar() {
  const language = demoLanguageOf(useI18n().language);
  const website = useWebsiteAbove(language);
  return (
    <div className="flex h-8 flex-none items-center gap-4 max-[1040px]:gap-2 border-b border-line bg-surface-2 px-3.5 text-[12.5px] text-fg" data-testid="demo-bar">
      {website ? (
        <a href={`../${language}/index.html`} className={LINK} data-testid="demo-bar-website">
          <span aria-hidden="true">← </span>
          {demoText("barWebsite", language)}
        </a>
      ) : null}
      <strong className="font-semibold whitespace-nowrap">{demoText("barName", language)}</strong>
      {/* The second sentence goes where the line is too short for it, so no sentence is ever cut off in the middle. */}
      <span className="min-w-0 flex-1 truncate text-muted" data-testid="demo-bar-text">
        {demoText("barText", language)}
        <span className="max-[1199px]:hidden"> {demoText("barTextMore", language)}</span>
      </span>
      <button type="button" onClick={openExamples} className={LINK} data-testid="demo-bar-examples">
        {demoText("barExamples", language)}
      </button>
      <a href={`notices-${language}.html`} target="_blank" rel="noopener" className={LINK} data-testid="demo-bar-notices">
        {demoText("barNotices", language)}
      </a>
      {website ? (
        <a href={`../${language}/download.html`} className={LINK} data-testid="demo-bar-download">
          {demoText("barDownload", language)}
        </a>
      ) : null}
    </div>
  );
}
