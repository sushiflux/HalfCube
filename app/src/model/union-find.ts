// Union-find over string ids: the one small structure behind every "these belong together" rule of the sketch model (points that coincident
// constraints join, curves that are copies of each other, directions of lines). An id that was never joined is a group of its own.

export class UnionFind {
  private readonly parent = new Map<string, string>();

  /** The id that stands for the group of `id` (the same for every member). Path compression: everything on the way points at it afterwards. */
  find(id: string): string {
    let root = id;
    for (let next = this.parent.get(root); next !== undefined; next = this.parent.get(root)) root = next;
    for (let at = id; at !== root; ) {
      const next = this.parent.get(at)!;
      this.parent.set(at, root);
      at = next;
    }
    return root;
  }

  /** The same id, or two ids of one group. */
  same(a: string, b: string): boolean {
    return a === b || this.find(a) === this.find(b);
  }

  /** Joins the groups of the two ids; false when they were one group already. */
  union(a: string, b: string): boolean {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return false;
    this.parent.set(rb, ra);
    return true;
  }
}
