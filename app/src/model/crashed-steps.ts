// The steps that ended the engine in this program run, as ModelSync keeps them for model.sync crashedSteps.
//
// A step can crash the geometry kernel at every rebuild, and a hardware fault cannot be caught: the engine ends, the crash note on stderr
// names the step (engine/crash-note.ts), and the application sends the same document again with that step listed, so the engine leaves
// it out (it fails with step_crashed) and the rest is built. The list is only a memory of what happened; the engine keeps none, and it is
// never stored in the document.
//
// A step is remembered by what the engine reads of it (its content without the name, the component and the formulas of its values), never by its
// id alone: as soon as the step changes it is no longer on the list, because the user may have repaired it, and when it crashes again it
// is put on the list again. Deleting or suppressing the step ends the memory as well (prune). Several contents may be remembered for one
// id while a dialog previews other values than the committed ones; the committed state decides which of them are kept (prune).
import type { HalfCubeDocument } from "../document/types.ts";
import { withoutFormulas } from "./engine-input.ts";

type Step = HalfCubeDocument["timeline"][number];

/** How many contents are kept for one step: a preview that crashes at every value must not make the memory grow without end. */
const MAX_CONTENTS_PER_STEP = 16;

/** JSON with the keys of every object in order, so the same content gives the same text whatever order its keys were written in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value !== "object" || value === null) return JSON.stringify(value) ?? "null";
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}

/** What the engine reads of a step for its build: all but the name and the component (a rename or a move to another component is no repair) and the formulas (it reads their numbers). */
function contentOf(step: Step): string {
  const { name: _name, component: _component, ...rest } = step;
  return canonical(withoutFormulas(rest));
}

const isSuppressed = (step: Step): boolean => (step as { suppressed?: unknown }).suppressed === true;

export class CrashedSteps {
  /** Step id -> the contents (contentOf) of that step that ended the engine, oldest first. */
  private readonly contents = new Map<string, Set<string>>();

  get size(): number {
    return this.contents.size;
  }

  /**
   * Remembers that the engine ended on step `id` of `document`. Nothing is remembered for an id the document does not have or for a
   * step that is suppressed (the engine does not build it, so it cannot have been the one). Returns whether it was remembered.
   */
  add(document: HalfCubeDocument, id: string): boolean {
    const step = document.timeline.find((f) => f.id === id);
    if (!step || isSuppressed(step)) return false;
    let set = this.contents.get(id);
    if (!set) this.contents.set(id, (set = new Set()));
    set.add(contentOf(step));
    if (set.size > MAX_CONTENTS_PER_STEP) set.delete(set.values().next().value as string);
    return true;
  }

  /** The ids of the steps of `document` that are on the list (in timeline order, so the same state always gives the same list). */
  listFor(document: HalfCubeDocument): string[] {
    if (this.contents.size === 0) return [];
    const out: string[] = [];
    for (const step of document.timeline) {
      const set = this.contents.get(step.id);
      if (set && !isSuppressed(step) && set.has(contentOf(step))) out.push(step.id);
    }
    return out;
  }

  /**
   * The committed document is the reference: a step it no longer has, has suppressed or has changed is taken off the list (what is
   * remembered of other contents of it goes too). Not called while a dialog previews: its own crash would be forgotten at once.
   */
  prune(committed: HalfCubeDocument): void {
    if (this.contents.size === 0) return;
    for (const [id, set] of this.contents) {
      const step = committed.timeline.find((f) => f.id === id);
      if (!step || isSuppressed(step)) {
        this.contents.delete(id);
        continue;
      }
      const now = contentOf(step);
      if (!set.has(now)) this.contents.delete(id);
      else if (set.size > 1) this.contents.set(id, new Set([now]));
    }
  }

  clear(): void {
    this.contents.clear();
  }
}
