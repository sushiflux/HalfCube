// The words of a video file that could not be written: the headline with the file's name, what it means, and the technical lines under the details.
import type { Translate } from "../i18n/core.ts";
import type { Language, MessageKey } from "../i18n/types.ts";
import type { ErrorBlock } from "../ui/errorText.ts";
import type { VideoError } from "./video-types.ts";
import { formatBytes } from "./when.ts";

export interface VideoFailureText {
  code: string;
  headline: string;
  details: ErrorBlock[];
}

export function videoFailureText(t: Translate, language: Language, error: VideoError): VideoFailureText {
  const key = `steps.videoFile.error.e${error.code.slice(-3)}`;
  const params = { name: error.name === "" ? t("steps.videoFile.error.unnamed") : error.name, max: error.maxSize === undefined ? "" : formatBytes(error.maxSize, language) };
  const details: ErrorBlock[] = [{ kind: "text", text: t(`${key}.text` as MessageKey, params) }];
  if (error.name !== "") details.push({ kind: "code", text: `${t("steps.videoFile.error.fileLabel")}: ${error.name}` });
  if (error.systemText !== "") details.push({ kind: "code", text: `${t("steps.videoFile.error.systemLabel")}: ${error.systemCode ? `${error.systemCode} – ` : ""}${error.systemText}` });
  return { code: error.code, headline: t(`${key}.headline` as MessageKey, params), details };
}
