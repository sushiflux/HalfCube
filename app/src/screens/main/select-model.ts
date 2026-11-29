// Keyboard movement inside the list of a select field: the arrow keys, Home and End, with the first and last entry as the ends
// (a list of five does not wrap). Pure; the component only draws.
export type ListKey = "ArrowDown" | "ArrowUp" | "Home" | "End";

export function moveIndex(index: number, key: ListKey, count: number): number {
  if (count <= 0) return -1;
  switch (key) {
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "ArrowDown":
      return Math.min(count - 1, index < 0 ? 0 : index + 1);
    case "ArrowUp":
      return Math.max(0, index < 0 ? count - 1 : index - 1);
  }
}

/** The entry whose label starts with the typed letter, searching from the one after the current (so a repeated letter cycles); -1 for none. */
export function typeAhead(labels: readonly string[], current: number, letter: string): number {
  const wanted = letter.toLocaleLowerCase();
  const n = labels.length;
  for (let step = 1; step <= n; step++) {
    const i = (Math.max(current, -1) + step) % n;
    if (labels[i]?.toLocaleLowerCase().startsWith(wanted)) return i;
  }
  return -1;
}
