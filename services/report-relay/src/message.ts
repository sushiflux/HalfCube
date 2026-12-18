// Turns a checked report into the post in the Discord forum. Everything in it was written by a stranger, so nothing of it may act: no mention, no link preview, no
// markdown. The text stands in a code block; what does not fit into a message goes along as a text file.
import { REPORT_NUMBER_ALPHABET, type ReportKind, type ReportPayload } from "../../../app/src/report/wire.ts";

const ZERO_WIDTH = "\u200B";
/** Discord takes 2000 characters per message and 100 in the title of a forum post. */
const CONTENT_MAX = 2000;
const TITLE_MAX = 100;
/** Message flag "suppress embeds": no previews of links. */
const SUPPRESS_EMBEDS = 4;
/** How many characters of a long report stand in the message itself. */
const EXCERPT = 1500;

export interface ForumMessage {
  thread_name: string;
  content: string;
  username: string;
  allowed_mentions: { parse: never[] };
  flags: number;
  applied_tags?: string[];
}

/** The day in UTC and five random characters; enough to find a post again, nothing that counts reports. */
export function reportNumber(now: Date, random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array): string {
  const id = [...random(new Uint8Array(5))].map((b) => REPORT_NUMBER_ALPHABET[b % REPORT_NUMBER_ALPHABET.length]).join("");
  return `R-${now.toISOString().slice(0, 10).replaceAll("-", "")}-${id}`;
}

/** Text that cannot leave a code block: a run of backticks is broken up. */
export const fenced = (text: string): string => `\`\`\`text\n${text.replace(/`{2,}/g, (run) => run.split("").join(ZERO_WIDTH))}\n\`\`\``;

function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "")}…`;
}

/** The title: the subject without anything Discord could read as a mention or a link, then the number. */
export function title(subject: string, number: string): string {
  const inert = subject.replace(/[@#]/g, (c) => `${c}${ZERO_WIDTH}`).replaceAll("://", `:${ZERO_WIDTH}//`).replaceAll("<", `<${ZERO_WIDTH}`);
  return `${cut(inert, TITLE_MAX - number.length - 3)} · ${number}`;
}

const HEADLINE: Record<ReportKind, string> = { general: "Report", error: "Report from an error message", crash: "Report from the crash page" };

export function forumMessage(report: ReportPayload, number: string, tag: string | undefined): { message: ForumMessage; file: { name: string; text: string } | undefined } {
  const head = `**${HEADLINE[report.kind]}** · ${number}\n`;
  const whole = `${head}${fenced(report.text)}`;
  const fits = whole.length <= CONTENT_MAX;
  // Breaking up backticks makes the excerpt longer, at worst to twice its length; then less of it is shown.
  let excerpt = cut(report.text, EXCERPT);
  while (!fits && fenced(excerpt).length > CONTENT_MAX - 200) excerpt = cut(report.text, Math.floor(excerpt.length / 2));
  return {
    message: {
      thread_name: title(report.subject, number),
      content: fits ? whole : `${head}${fenced(excerpt)}\nThe whole report is in the attached file.`,
      username: "Bug reports",
      allowed_mentions: { parse: [] },
      flags: SUPPRESS_EMBEDS,
      ...(tag === undefined ? {} : { applied_tags: [tag] }),
    },
    file: fits ? undefined : { name: `${number}.txt`, text: report.text },
  };
}
