// A stand-in for the few things of the DOM the sketch layer of a sheet uses, so it can be tested without a page: elements with
// attributes and children. Every written attribute is counted.
export class FakeElement {
  readonly tag: string;
  readonly ownerDocument: FakeDocument;
  readonly attrs = new Map<string, string>();
  children: FakeElement[] = [];
  parent: FakeElement | null = null;

  constructor(tag: string, ownerDocument: FakeDocument) {
    this.tag = tag;
    this.ownerDocument = ownerDocument;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
    this.ownerDocument.writes.push({ element: this, name });
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  appendChild(child: FakeElement): FakeElement {
    child.parent = this;
    this.children.push(child);
    return child;
  }

  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }

  /** The group of the drawing with this name. */
  part(name: string): FakeElement {
    const found = this.find((e) => e.attrs.get("data-part") === name);
    if (!found) throw new Error(`There is no part "${name}".`);
    return found;
  }

  private find(wanted: (e: FakeElement) => boolean): FakeElement | null {
    if (wanted(this)) return this;
    for (const child of this.children) {
      const found = child.find(wanted);
      if (found) return found;
    }
    return null;
  }

  /** Every element below this one, this one included. */
  all(): FakeElement[] {
    return [this, ...this.children.flatMap((c) => c.all())];
  }
}

export class FakeDocument {
  writes: { element: FakeElement; name: string }[] = [];

  createElementNS(_namespace: string, tag: string): FakeElement {
    return new FakeElement(tag, this);
  }
}
