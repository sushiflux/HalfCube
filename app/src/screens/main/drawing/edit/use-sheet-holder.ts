// Numbers and rows of the list, notes with a line, tolerance and surface signs, and what is drawn by hand each keep their own choice. Only one of them holds it at a time: the one that took it
// last. A thing of the sheet itself (a view, a dimension, a text) or a tool of it goes before all of them (use-drawing-edit.ts).
import { useMemo, useState } from "react";

export interface SheetHold {
  /** Nobody else has taken the choice since. */
  readonly held: boolean;
  /** Takes the choice; the others let go of theirs. */
  readonly take: () => void;
}

type Holder = "parts" | "small" | "hand" | "symbols";

export function useSheetHolder(): Readonly<Record<Holder, SheetHold>> {
  const [holder, setHolder] = useState<Holder | null>(null);
  return useMemo(() => {
    const of = (who: Holder): SheetHold => ({ held: holder === who, take: () => setHolder(who) });
    return { parts: of("parts"), small: of("small"), hand: of("hand"), symbols: of("symbols") };
  }, [holder]);
}
