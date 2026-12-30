// The words for a file that is not taken as the light of a picture (files.lightPicture.*).
import type { Translate } from "../i18n/core.ts";
import { localeOf } from "../i18n/registry.ts";
import type { Language, MessageKey } from "../i18n/types.ts";
import { branding } from "../branding.ts";
import { problemFromBridge, problemText } from "../files/problem.ts";
import { formatBytes } from "../files/when.ts";
import type { ErrorBlock } from "../ui/errorText.ts";
import type { OwnLightFailure } from "./own-light.ts";
import type { LightPictureProblem } from "./problem.ts";

export interface OwnLightFailureText {
  code: string;
  headline: string;
  details: ErrorBlock[];
}

export function ownLightFailureText(t: Translate, language: Language, failure: OwnLightFailure): OwnLightFailureText {
  if (failure.kind === "file") {
    const { headline, details } = problemText(t, language, problemFromBridge(failure.error, failure.name));
    return { code: failure.error.code, headline, details };
  }
  return pictureText(t, language, failure.name, failure.problem);
}

function pictureText(t: Translate, language: Language, name: string, problem: LightPictureProblem): OwnLightFailureText {
  const { code } = problem;
  const number = (n: number): string => new Intl.NumberFormat(localeOf(language)).format(n);
  const say = (headline: MessageKey, text: MessageKey, params: Record<string, string> = {}, system = ""): OwnLightFailureText => ({
    code,
    headline: t(headline, { name }),
    details: [{ kind: "text", text: t(text, { name, ...params }) }, ...(system === "" ? [] : [{ kind: "code" as const, text: system }])],
  });
  switch (code) {
    case "HC-LIGHT-001":
      return say("files.lightPicture.e001.headline", "files.lightPicture.e001.text");
    case "HC-LIGHT-002":
      return say("files.lightPicture.e002.headline", "files.lightPicture.e002.text", { reason: t(`files.lightPicture.why.${problem.what}`, { product: branding.name }) });
    case "HC-LIGHT-003": {
      const { what, actual, allowed } = problem;
      const bytes = { actual: formatBytes(actual, language), allowed: formatBytes(allowed, language) };
      const pixels = { actual: number(actual), allowed: number(allowed) };
      if (what === "project") return say("files.surfacePicture.projectFull.headline", "files.surfacePicture.projectFull.text", bytes);
      if (what === "small") return say("files.lightPicture.e003.headlineSmall", "files.lightPicture.e003.textSmall", pixels);
      return what === "bytes" ? say("files.lightPicture.e003.headline", "files.lightPicture.e003.textBytes", bytes) : say("files.lightPicture.e003.headline", "files.lightPicture.e003.textPixels", pixels);
    }
    case "HC-LIGHT-004":
      return say("files.lightPicture.e004.headline", "files.lightPicture.e004.text", { width: number(problem.width), height: number(problem.height) });
    case "HC-LIGHT-005":
      return say("files.lightPicture.e005.headline", "files.lightPicture.e005.text", {}, problem.detail);
    case "HC-LIGHT-006":
      return say("files.lightPicture.e006.headline", "files.lightPicture.e006.text", {}, problem.detail);
  }
}
