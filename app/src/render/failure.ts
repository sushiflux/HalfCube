// What can go wrong with a picture, each with its own code and words (steps.render.error.*). The document is never touched by any of it.
import type { Translate } from "../i18n/core.ts";
import type { Language, MessageKey } from "../i18n/types.ts";
import { branding } from "../branding.ts";
import type { ErrorBlock } from "../ui/errorText.ts";
import { limitValues } from "../files/problem.ts";
import { RENDER_CODES, type RenderFailureReason } from "./codes.ts";
import type { RenderSize } from "./generated/protocol.ts";
import type { PictureLimit } from "./pictures.ts";

export { RENDER_CODES, type RenderFailureReason };

export interface RenderFailure {
  reason: RenderFailureReason;
  /** The cause as it was reported, for the technical lines. */
  detail: string;
  /** The picture it was about. */
  size?: RenderSize;
  /** project_full: what is used up. */
  limit?: PictureLimit;
}

export interface RenderFailureText {
  code: string;
  headline: string;
  details: ErrorBlock[];
}

export function renderFailureText(t: Translate, language: Language, failure: RenderFailure): RenderFailureText {
  const code = RENDER_CODES[failure.reason];
  const key = `steps.render.error.e${code.slice(-3)}`;
  const params = { product: branding.name, ...(failure.limit ? limitValues(failure.limit, language) : { actual: "", allowed: "" }) };
  const details: ErrorBlock[] = [{ kind: "text", text: t(`${key}.${failure.limit?.what === "fileBytes" ? "textFiles" : "text"}` as MessageKey, params) }];
  if (failure.size) details.push({ kind: "code", text: `${t("steps.render.error.pictureLabel")}: ${failure.size.width} × ${failure.size.height}` });
  if (failure.detail !== "") details.push({ kind: "code", text: `${t("steps.render.error.systemLabel")}: ${failure.detail}` });
  return { code, headline: t(`${key}.headline` as MessageKey, params), details };
}
