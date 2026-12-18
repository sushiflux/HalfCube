// Types of the message catalogues. German defines the shape; English is typed against it, so a key that exists in
// only one language does not compile. Every other language is a data file (registry.ts, translations/) laid over the English texts.
//
// The catalogue has two parts. The core texts are de.ts and en.ts. The texts of a step kind are one file per language and kind,
// de/<kind>.ts and en/<kind>.ts, found by core.ts and put at steps.<kind>.*; the German file adds its shape to StepMessages (below), so
// the keys of every module are checked like the core ones, and the English file is typed against that shape.
import type { de } from "./de.ts";

export type { Language } from "./registry.ts";

type Widen<T> = T extends string ? string : { [K in keyof T]: Widen<T[K]> };
/** The core catalogue: what de.ts holds. en.ts is typed against it. */
export type CoreMessages = Widen<typeof de>;

/**
 * The texts of the step kinds by kind. Every de/<kind>.ts adds its own entry here by declaration merging, so a new kind needs no change to
 * this file: `declare module "../types.ts" { interface StepMessages { <kind>: typeof texts } }`.
 */
export interface StepMessages {}

/**
 * The pieces of the sketch texts the files of de/sketch bring, by file name: `declare module "../../types.ts" { interface SketchMessages { "draw-arcs":
 * typeof texts } }`. Each piece is put into sketch.* of the catalogue (core.ts), so the keys of every file are checked like the core ones.
 */
export interface SketchMessages {}

/**
 * The same for the main window: the pieces the files of de/main bring, put into main.* of the catalogue (`declare module "../../types.ts" {
 * interface MainMessages { parameters: typeof texts } }`), and for the titles of commands: de/commands, put into commands.* (CommandMessages).
 */
export interface MainMessages {}
export interface CommandMessages {}

/**
 * The problem texts a step kind brings: the files of de/problem, put into model.problem.* of the catalogue (`declare module "../../types.ts" {
 * interface ProblemMessages { thread: typeof texts } }`). A file holds `{ <problem_code>: "text" }`; a case of one code that the words tell apart by
 * the problem's values gets its own key `<problem_code>_<case>` (model/problem-variants.ts).
 */
export interface ProblemMessages {}
/** The English problem texts of one file of de/problem, typed against the German file of the same name. */
export type ProblemTexts<K extends keyof ProblemMessages> = Widen<ProblemMessages[K]>;

/** The English texts of one file of de/main, typed against the German file of the same name. */
export type MainTexts<K extends keyof MainMessages> = Widen<MainMessages[K]>;
/** The English texts of one file of de/commands, typed against the German file of the same name. */
export type CommandTexts<K extends keyof CommandMessages> = Widen<CommandMessages[K]>;

/** The English texts of one file of de/sketch, typed against the German file of the same name. */
export type SketchTexts<K extends keyof SketchMessages> = Widen<SketchMessages[K]>;

type UnionToIntersection<U> = (U extends unknown ? (piece: U) => void : never) extends (piece: infer I) => void ? I : never;

/** The English texts of one step kind, typed against the German file of the same name. */
export type StepTexts<K extends keyof StepMessages> = Widen<StepMessages[K]>;

/** The whole catalogue of one language: the core texts and, under steps, those of the step kinds. */
export type Messages = CoreMessages & {
  model: { problem: Widen<UnionToIntersection<ProblemMessages[keyof ProblemMessages]>> };
  steps: Widen<StepMessages>;
  sketch: Widen<UnionToIntersection<SketchMessages[keyof SketchMessages]>>;
  main: Widen<UnionToIntersection<MainMessages[keyof MainMessages]>>;
  commands: Widen<UnionToIntersection<CommandMessages[keyof CommandMessages]>>;
};

type Paths<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Paths<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

/** Every dotted key of the catalogue, e.g. "common.copy". */
export type MessageKey = Paths<Messages>;

export type MessageParams = Readonly<Record<string, string | number>>;
