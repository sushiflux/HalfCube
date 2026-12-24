// What can go wrong with a picture, each with its own code and words (steps.render.error.*). The document is never touched by any of it.
import type { Translate } from "../i18n/core.ts";
import type { Language, MessageKey } from "../i18n/types.ts";
import { branding } from "../branding.ts";
import type { ErrorBlock } from "../ui/errorText.ts";
import { limitValues } from "../files/problem.ts";
import type { RenderSize } from "./generated/protocol.ts";
import type { PictureLimit } from "./pictures.ts";

/** missing: there is no picture program, or it did not start. not_here: this page has none (the browser demo). */
export const RENDER_CODES = {
  missing: "HC-RENDER-001",
  crashed: "HC-RENDER-002",
  memory: "HC-RENDER-003",
  hang: "HC-RENDER-004",
  scene_too_large: "HC-RENDER-005",
  picture_too_large: "HC-RENDER-006",
  nothing_visible: "HC-RENDER-007",
  mesh_failed: "HC-RENDER-008",
  device_failed: "HC-RENDER-009",
  internal: "HC-RENDER-010",
  project_full: "HC-RENDER-011",
  not_here: "HC-RENDER-012",
} as const;

export type RenderFailureReason = keyof typeof RENDER_CODES;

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
  const details: ErrorBlock[] = [{ kind: "text", text: t(`${key}.text` as MessageKey, params) }];
  if (failure.size) details.push({ kind: "code", text: `${t("steps.render.error.pictureLabel")}: ${failure.size.width} × ${failure.size.height}` });
  if (failure.detail !== "") details.push({ kind: "code", text: `${t("steps.render.error.systemLabel")}: ${failure.detail}` });
  return { code, headline: t(`${key}.headline` as MessageKey, params), details };
}
