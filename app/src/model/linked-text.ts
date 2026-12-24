// Why something cannot be done with a part that comes from a file, in the language of the window. The one place that words it, for the off entries of the menus, the
// status line and the answers of the commands.
import type { LinkedRefusal } from "../document/link-lock.ts";
import type { Translate } from "../i18n/core.ts";

export const linkedText = (t: Translate, refusal: LinkedRefusal): string => t(`main.linked.${refusal.what}`, { part: refusal.name, used: refusal.used ?? "" });
