// Types of the message catalogues. The German files (translations/de/) define the shape: "npm run texts" writes it to messages.generated.ts, and the
// type check first runs the same script, which stops at a text that exists in only one of German and English. Every other language is laid over the
// English texts (core.ts), so it may lack some.
import type { Messages } from "./messages.generated.ts";

export type { Language } from "./registry.ts";
export type { Messages } from "./messages.generated.ts";

type Paths<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Paths<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

/** Every dotted key of the catalogue, e.g. "common.copy". */
export type MessageKey = Paths<Messages>;

export type MessageParams = Readonly<Record<string, string | number>>;
