// The pitches of ISO metric threads besides the coarse one, for every dialog that offers a metric thread (the thread step and the hole for a
// thread), and the designation the standard writes for a thread. Pure data and functions, no React.
//
// The fine pitches are the ones ISO 261 gives for the size. Two that its table marks as exceptions are left out (3 mm for M30 and M33, in brackets
// there; 1.25 mm for M14, for spark plugs only); they can still be entered as a pitch of one's own. The numbers are facts of the standard taken from
// public tables; the text of the standard is not used.

const FINE: Readonly<Record<string, readonly number[]>> = {
  "M1.6": [0.2],
  "M1.8": [0.2],
  M2: [0.25],
  "M2.5": [0.35],
  M3: [0.35],
  "M3.5": [0.35],
  M4: [0.5],
  M5: [0.5],
  M6: [0.75],
  M7: [0.75],
  M8: [1, 0.75],
  M10: [1.25, 1, 0.75],
  M12: [1.5, 1.25, 1],
  M14: [1.5, 1],
  M16: [1.5, 1],
  M18: [2, 1.5, 1],
  M20: [2, 1.5, 1],
  M22: [2, 1.5, 1],
  M24: [2, 1.5, 1],
  M27: [2, 1.5, 1],
  M30: [2, 1.5, 1],
  M33: [2, 1.5],
  M36: [3, 2, 1.5],
};

/** The fine pitches (mm) of a size by its stored name ("M12", "M1.6"), coarsest first; none for a size of no table. */
export function finePitches(name: string): readonly number[] {
  return Object.hasOwn(FINE, name) ? FINE[name]! : [];
}

/** Whether two pitches are the same one (numbers that were calculated may differ in the last digit). */
export const samePitch = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;

/** A number in mm as a designation or a list of pitches writes it: up to four decimals, the language's decimal sign, always mm whatever the document's unit is. */
export function pitchNumber(mm: number, decimalComma: boolean): string {
  const text = String(Number(mm.toFixed(4)));
  return decimalComma ? text.replace(".", ",") : text;
}

/**
 * The designation of a thread as the standard writes it: the size alone for the coarse pitch ("M12"), the size and the pitch for any other
 * ("M12 × 1,25"). `coarse` is the coarse pitch of the size; unknown (a size of no table), the pitch is always written. A stored name that has its
 * pitch already stays as it is.
 */
export function threadDesignation(name: string, pitch: number, coarse: number | undefined, decimalComma: boolean): string {
  const size = decimalComma ? name.replace(/\./g, ",") : name;
  if (/\d\s*[x×]\s*\d/i.test(name) || (coarse !== undefined && samePitch(pitch, coarse))) return size;
  return `${size} × ${pitchNumber(pitch, decimalComma)}`;
}

/** The part of the nominal diameter that has to be left as the core of a thread: with less the groove meets itself at the axis. */
const MIN_CORE = 0.1;

/** The largest pitch (mm) a thread of this nominal diameter can have: its basic profile is 5/8 H deep on each side and leaves a tenth of the diameter as core. */
export function maxPitch(diameter: number): number {
  return ((1 - MIN_CORE) * diameter) / ((5 * Math.sqrt(3)) / 8);
}
