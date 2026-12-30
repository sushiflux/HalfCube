// Limit deviations of the tolerance classes of ISO 286 ("H7", "g6") for nominal sizes above 0 and up to 500 mm. The values are kept as steps of sizes and worked out
// by the rules of the system, in thousandths of a millimetre. A class the system does not have at a size has no answer: nothing is guessed or taken from a neighbour.
// A capital letter is a hole (an inner size), a small letter a shaft (an outer size). Pure functions.

export const MAX_FIT_SIZE_MM = 500;

/** unknownClass: there is no such class at any size. tooLarge: above 500 mm there are no values. notForSize: the class exists, but not at this size. */
export type ClassRefusal = "unknownClass" | "tooLarge" | "notForSize";
/** In µm, from the nominal size. */
export type ClassLimits = { readonly state: "ok"; readonly upper: number; readonly lower: number } | { readonly state: ClassRefusal };

export interface ToleranceClass {
  /** In small letters whatever the class is: "h", "js", "zc". */
  readonly letters: string;
  /** The grade as a place in the rows of IT: 0 is IT01, 1 is IT0, then grade + 1. */
  readonly grade: number;
  readonly hole: boolean;
}

/** The upper ends of the steps of sizes of the grades: "over the one before, up to and including". */
const IT_STEPS = [3, 6, 10, 18, 30, 50, 80, 120, 180, 250, 315, 400, 500] as const;
/** IT01, IT0, IT1 to IT18, per step of IT_STEPS. */
const IT: readonly (readonly number[])[] = [
  [0.3, 0.5, 0.8, 1.2, 2, 3, 4, 6, 10, 14, 25, 40, 60, 100, 140, 250, 400, 600, 1000, 1400],
  [0.4, 0.6, 1, 1.5, 2.5, 4, 5, 8, 12, 18, 30, 48, 75, 120, 180, 300, 480, 750, 1200, 1800],
  [0.4, 0.6, 1, 1.5, 2.5, 4, 6, 9, 15, 22, 36, 58, 90, 150, 220, 360, 580, 900, 1500, 2200],
  [0.5, 0.8, 1.2, 2, 3, 5, 8, 11, 18, 27, 43, 70, 110, 180, 270, 430, 700, 1100, 1800, 2700],
  [0.6, 1, 1.5, 2.5, 4, 6, 9, 13, 21, 33, 52, 84, 130, 210, 330, 520, 840, 1300, 2100, 3300],
  [0.6, 1, 1.5, 2.5, 4, 7, 11, 16, 25, 39, 62, 100, 160, 250, 390, 620, 1000, 1600, 2500, 3900],
  [0.8, 1.2, 2, 3, 5, 8, 13, 19, 30, 46, 74, 120, 190, 300, 460, 740, 1200, 1900, 3000, 4600],
  [1, 1.5, 2.5, 4, 6, 10, 15, 22, 35, 54, 87, 140, 220, 350, 540, 870, 1400, 2200, 3500, 5400],
  [1.2, 2, 3.5, 5, 8, 12, 18, 25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300],
  [2, 3, 4.5, 7, 10, 14, 20, 29, 46, 72, 115, 185, 290, 460, 720, 1150, 1850, 2900, 4600, 7200],
  [2.5, 4, 6, 8, 12, 16, 23, 32, 52, 81, 130, 210, 320, 520, 810, 1300, 2100, 3200, 5200, 8100],
  [3, 5, 7, 9, 13, 18, 25, 36, 57, 89, 140, 230, 360, 570, 890, 1400, 2300, 3600, 5700, 8900],
  [4, 6, 8, 10, 15, 20, 27, 40, 63, 97, 155, 250, 400, 630, 970, 1550, 2500, 4000, 6300, 9700],
];

/** The finer steps of the fundamental deviations. */
const DEVIATION_STEPS = [3, 6, 10, 14, 18, 24, 30, 40, 50, 65, 80, 100, 120, 140, 160, 180, 200, 225, 250, 280, 315, 355, 400, 450, 500] as const;

/** a to g, per step of DEVIATION_STEPS: how far the limit nearer to the nominal size lies from it, below for a shaft and above for a hole. */
const BELOW_LETTERS = ["a", "b", "c", "d", "e", "f", "g"] as const;
const BELOW: readonly (readonly number[])[] = [
  [270, 140, 60, 20, 14, 6, 2],
  [270, 140, 70, 30, 20, 10, 4],
  [280, 150, 80, 40, 25, 13, 5],
  [290, 150, 95, 50, 32, 16, 6],
  [290, 150, 95, 50, 32, 16, 6],
  [300, 160, 110, 65, 40, 20, 7],
  [300, 160, 110, 65, 40, 20, 7],
  [310, 170, 120, 80, 50, 25, 9],
  [320, 180, 130, 80, 50, 25, 9],
  [340, 190, 140, 100, 60, 30, 10],
  [360, 200, 150, 100, 60, 30, 10],
  [380, 220, 170, 120, 72, 36, 12],
  [410, 240, 180, 120, 72, 36, 12],
  [460, 260, 200, 145, 85, 43, 14],
  [520, 280, 210, 145, 85, 43, 14],
  [580, 310, 230, 145, 85, 43, 14],
  [660, 340, 240, 170, 100, 50, 15],
  [740, 380, 260, 170, 100, 50, 15],
  [820, 420, 280, 170, 100, 50, 15],
  [920, 480, 300, 190, 110, 56, 17],
  [1050, 540, 330, 190, 110, 56, 17],
  [1200, 600, 360, 210, 125, 62, 18],
  [1350, 680, 400, 210, 125, 62, 18],
  [1500, 760, 440, 230, 135, 68, 20],
  [1650, 840, 480, 230, 135, 68, 20],
];

/** The positions between c and d, e and f, f and g exist up to 10 mm only. */
const BETWEEN: Readonly<Record<string, readonly number[]>> = { cd: [34, 46, 56], ef: [10, 14, 18], fg: [4, 6, 8] };

/** k to zc, per step of DEVIATION_STEPS, on the other side of the nominal size. null: not provided at this size. */
const ABOVE_LETTERS = ["k", "m", "n", "p", "r", "s", "t", "u", "v", "x", "y", "z", "za", "zb", "zc"] as const;
const no = null;
const ABOVE: readonly (readonly (number | null)[])[] = [
  [0, 2, 4, 6, 10, 14, no, 18, no, 20, no, 26, 32, 40, 60],
  [1, 4, 8, 12, 15, 19, no, 23, no, 28, no, 35, 42, 50, 80],
  [1, 6, 10, 15, 19, 23, no, 28, no, 34, no, 42, 52, 67, 97],
  [1, 7, 12, 18, 23, 28, no, 33, no, 40, no, 50, 64, 90, 130],
  [1, 7, 12, 18, 23, 28, no, 33, 39, 45, no, 60, 77, 108, 150],
  [2, 8, 15, 22, 28, 35, no, 41, 47, 54, 63, 73, 98, 136, 188],
  [2, 8, 15, 22, 28, 35, 41, 48, 55, 64, 75, 88, 118, 160, 218],
  [2, 9, 17, 26, 34, 43, 48, 60, 68, 80, 94, 112, 148, 200, 274],
  [2, 9, 17, 26, 34, 43, 54, 70, 81, 97, 114, 136, 180, 242, 325],
  [2, 11, 20, 32, 41, 53, 66, 87, 102, 122, 144, 172, 226, 300, 405],
  [2, 11, 20, 32, 43, 59, 75, 102, 120, 146, 174, 210, 274, 360, 480],
  [3, 13, 23, 37, 51, 71, 91, 124, 146, 178, 214, 258, 335, 445, 585],
  [3, 13, 23, 37, 54, 79, 104, 144, 172, 210, 254, 310, 400, 525, 690],
  [3, 15, 27, 43, 63, 92, 122, 170, 202, 248, 300, 365, 470, 620, 800],
  [3, 15, 27, 43, 65, 100, 134, 190, 228, 280, 340, 415, 535, 700, 900],
  [3, 15, 27, 43, 68, 108, 146, 210, 252, 310, 380, 465, 600, 780, 1000],
  [4, 17, 31, 50, 77, 122, 166, 236, 284, 350, 425, 520, 670, 880, 1150],
  [4, 17, 31, 50, 80, 130, 180, 258, 310, 385, 470, 575, 740, 960, 1250],
  [4, 17, 31, 50, 84, 140, 196, 284, 340, 425, 520, 640, 820, 1050, 1350],
  [4, 20, 34, 56, 94, 158, 218, 315, 385, 475, 580, 710, 920, 1200, 1550],
  [4, 20, 34, 56, 98, 170, 240, 350, 425, 525, 650, 790, 1000, 1300, 1700],
  [4, 21, 37, 62, 108, 190, 268, 390, 475, 590, 730, 900, 1150, 1500, 1900],
  [4, 21, 37, 62, 114, 208, 294, 435, 530, 660, 820, 1000, 1300, 1650, 2100],
  [5, 23, 40, 68, 126, 232, 330, 490, 595, 740, 920, 1100, 1450, 1850, 2400],
  [5, 23, 40, 68, 132, 252, 360, 540, 660, 820, 1000, 1250, 1600, 2100, 2600],
];

/** Per step of IT_STEPS: the correction of the holes K to ZC for the grades 3 to 8. */
const DELTA: readonly (readonly number[])[] = [
  [0, 0, 0, 0, 0, 0],
  [1, 1.5, 1, 3, 4, 6],
  [1, 1.5, 2, 3, 6, 7],
  [1, 2, 3, 3, 7, 9],
  [1.5, 2, 3, 4, 8, 12],
  [1.5, 3, 4, 5, 9, 14],
  [2, 3, 5, 6, 11, 16],
  [2, 4, 5, 7, 13, 19],
  [3, 4, 6, 7, 15, 23],
  [3, 4, 6, 9, 17, 26],
  [4, 4, 7, 9, 20, 29],
  [4, 5, 7, 11, 21, 32],
  [5, 5, 7, 13, 23, 34],
];

/** Per step of IT_STEPS: the lower deviation of the shaft j for the grades 5 and 6, and 7; the upper one of the hole J for the grades 6, 7 and 8. */
const J: readonly (readonly [number, number, number, number, number])[] = [
  [-2, -4, 2, 4, 6],
  [-2, -4, 5, 6, 10],
  [-2, -5, 5, 8, 12],
  [-3, -6, 6, 10, 15],
  [-4, -8, 8, 12, 20],
  [-5, -10, 10, 14, 24],
  [-7, -12, 13, 18, 28],
  [-9, -15, 16, 22, 34],
  [-11, -18, 18, 26, 41],
  [-13, -21, 22, 30, 47],
  [-16, -26, 25, 36, 55],
  [-18, -28, 29, 39, 60],
  [-20, -32, 33, 43, 66],
];
/** The shaft j8 exists up to 3 mm only. */
const J8_SMALL = -6;

/** Every position in the order of the alphabet of the system; i, l, o, q and w are not used. */
const POSITIONS: ReadonlySet<string> = new Set([...BELOW_LETTERS, ...Object.keys(BETWEEN), "h", "js", "j", ...ABOVE_LETTERS]);

/** A class as it is written, such as "H7", "js6" or "IT01" behind its letters ("h01"); null when there is no such class at any size. */
export function parseClass(code: string): ToleranceClass | null {
  const found = /^([A-Z]{1,2}|[a-z]{1,2})(01|0|[1-9]|1[0-8])$/.exec(code);
  if (!found) return null;
  const [, written, digits] = found;
  const letters = written!.toLowerCase(), hole = written !== letters;
  if (!POSITIONS.has(letters)) return null;
  const number = Number(digits);
  if (letters === "j" && !(number >= (hole ? 6 : 5) && number <= 8)) return null;
  return { letters, grade: digits === "01" ? 0 : number + 1, hole };
}

const stepOf = (steps: readonly number[], size: number): number => steps.findIndex((end) => size <= end + 1e-9);

/** Thousandths without the noise of sums of fractions. */
const tidy = (um: number): number => Math.round(um * 1000) / 1000 + 0;

/**
 * Both deviations in µm: the one that lies nearer to the nominal size from the tables, the other one the width `it` of the grade away from it. null: not provided.
 */
function basic(c: ToleranceClass, size: number, it: number): { upper: number; lower: number } | null {
  const step = stepOf(IT_STEPS, size), fine = stepOf(DEVIATION_STEPS, size);
  const { letters, hole } = c;
  const grade = c.grade - 1; // The number of the grade; IT01 is -1.
  const fromUpper = (upper: number) => ({ upper, lower: upper - it });
  const fromLower = (lower: number) => ({ upper: lower + it, lower });

  if (letters === "js") return { upper: it / 2, lower: -it / 2 };
  if (letters === "h") return hole ? fromLower(0) : fromUpper(0);
  if (letters === "j") {
    const row = J[step]!;
    if (hole) return fromUpper(row[2 + grade - 6]!);
    if (grade === 8) return size <= 3 + 1e-9 ? fromLower(J8_SMALL) : null;
    return fromLower(grade === 7 ? row[1] : row[0]);
  }
  const low = (BELOW_LETTERS as readonly string[]).indexOf(letters);
  if (low >= 0 || letters in BETWEEN) {
    if ((letters === "a" || letters === "b") && size <= 1 + 1e-9) return null;
    const w = low >= 0 ? BELOW[fine]![low]! : BETWEEN[letters]![fine];
    if (w === undefined) return null;
    return hole ? fromLower(w) : fromUpper(-w);
  }
  const w = ABOVE[fine]![(ABOVE_LETTERS as readonly string[]).indexOf(letters)]!;
  if (w === null) return null;
  if (!hole) return fromLower(letters === "k" && !(grade >= 4 && grade <= 7) ? 0 : w);
  // Holes: up to grade 8 for K, M and N, up to grade 7 from P on, the value is corrected by the difference of two grades.
  const corrected = letters === "k" || letters === "m" || letters === "n" ? grade <= 8 : grade <= 7;
  if (corrected) {
    if (size <= 3 + 1e-9) return fromUpper(-w);
    const delta = DELTA[step]![grade - 3];
    if (delta === undefined) return null;
    // The one value that does not follow the rule: M6 over 250 up to 315 mm.
    if (letters === "m" && grade === 6 && size > 250 + 1e-9 && size <= 315 + 1e-9) return fromUpper(-9);
    return fromUpper(delta - w);
  }
  if (letters === "k") return size <= 3 + 1e-9 ? fromUpper(0) : null;
  if (letters === "n") return size <= 1 + 1e-9 ? null : fromUpper(size <= 3 + 1e-9 ? -w : 0);
  return fromUpper(-w);
}

/** The two limit deviations of a class at a nominal size in mm, in µm. */
export function limitsOf(code: string, size: number): ClassLimits {
  const c = parseClass(code);
  if (!c) return { state: "unknownClass" };
  if (!(size <= MAX_FIT_SIZE_MM + 1e-9)) return { state: "tooLarge" };
  // IT14 to IT18 are not used up to 1 mm.
  if (!(size > 0) || (c.grade >= 15 && size <= 1 + 1e-9)) return { state: "notForSize" };
  const it = IT[stepOf(IT_STEPS, size)]![c.grade]!;
  const pair = basic(c, size, it);
  return pair ? { state: "ok", upper: tidy(pair.upper), lower: tidy(pair.lower) } : { state: "notForSize" };
}
