// What each command may name of a linked part (document/links.ts), asked before the command starts: the commands, the menus and the keys get the same answer from here
// (CommandRegistry.linkedRefusal). It is a courtesy: the user hears the reason before a dialog opens or an engine runs. The guarantee is the lock of the document store
// (document/link-lock.ts), which holds for a command this file knows nothing of and for everything that is no command.
//
// Like the lock of the workspaces (screens/main/workspace-lock.ts) it works from what is allowed: a command that is not listed here, also one added later, is refused as
// soon as one of its parameters names a linked part or something in it.
import { idNumber } from "../document/id-number.ts";
import { lockedPart, type LinkedRefusal } from "../document/link-lock.ts";
import { linkedParts } from "../document/links.ts";
import type { HalfCubeDocument } from "../document/types.ts";

/**
 * - "any": the command may name anything. It changes nothing of a part (it looks, measures, exports, shows, hides, joins, animates), or whether it does depends on more
 *   than its parameters, and then the store says it.
 * - a list: these parameters may name a linked part as a whole, its component or one of its places; nothing in it.
 */
const ALLOWED: Readonly<Record<string, "any" | readonly string[]>> = {
  // Looking, showing and hiding.
  "view.isolate": "any",
  "body.setVisible": "any",
  "body.setTransparency": "any",
  "sketch.setVisible": "any",
  "construction.setVisible": "any",
  "component.setVisible": "any",
  "occurrence.setVisible": "any",
  "joint.setVisible": "any",
  "explode.setOffsets": "any",
  // Measuring, checking, copying out, printing.
  "analysis.add": "any",
  "analysis.setTarget": "any",
  "clipboard.copy": "any",
  "export.open": "any",
  "export.run": "any",
  "print.run": "any",
  // Things of the document that point at the part. A set that came in with the part belongs to it: the store tells the two apart.
  "selectionSet.create": "any",
  "selectionSet.replace": "any",
  "selectionSet.select": "any",
  // A lamp of the project may stand on a part and shine at it, and a light group may hold it.
  "lamp.create": "any",
  "lamp.setTarget": "any",
  "lamp.setSeat": "any",
  "lightGroup.create": "any",
  "lightGroup.add": "any",
  "lightGroup.remove": "any",
  "joint.create": "any",
  "animation.create": "any",
  "animation.addMoves": "any",
  "animation.editMoves": "any",
  "animation.retargetMove": "any",
  // The time line: a part is moved, grouped and passed by the marker as a whole, which its steps say.
  "timeline.move": "any",
  "timeline.group": "any",
  "timeline.rollTo": "any",
  // A drawing points at the part and changes nothing of it.
  "drawing.create": "any",
  "drawing.view.set": "any",
  "drawing.setSight": "any",
  "drawing.dimension.add": "any",
  "drawing.dimension.reattach": "any",
  "drawing.dimension.angle": "any",
  "drawing.dimension.thickness": "any",
  "drawing.view.section": "any",
  "drawing.view.editSection": "any",
  "drawing.view.detail": "any",
  "drawing.view.editDetail": "any",
  "drawing.whole": "any",
  "drawing.sheet.add": "any",
  "drawing.callout.add": "any",
  "drawing.callout.edit": "any",
  "drawing.symbol.add": "any",
  "drawing.symbol.set": "any",
  "drawing.symbol.confirm": "any",
  "drawing.symbol.delete": "any",
  "drawing.dimension.addChain": "any",
  "drawing.dimension.addBaseline": "any",
  "drawing.dimension.addChamfer": "any",
  "drawing.dimension.addOrdinate": "any",
  "drawing.holeTable.add": "any",
  "drawing.holeTable.move": "any",
  "drawing.holeTable.confirm": "any",
  "drawing.holeTable.removeRow": "any",
  "drawing.holeTable.delete": "any",
  "drawing.revisionMark.add": "any",
  "drawing.revisionMark.set": "any",
  "drawing.revisionMark.delete": "any",
  "drawing.view.addAuxiliary": "any",
  "drawing.view.setHalf": "any",
  "drawing.view.addBrokenOut": "any",
  "drawing.view.editBrokenOut": "any",
  "drawing.view.setExplode": "any",
  "drawing.centre.add": "any",
  // These also take words of the user, and a class such as h7 looks like the id of a component.
  "drawing.dimension.set": "any",
  "drawing.dimension.setTolerance": "any",
  "drawing.dimension.copyTolerance": "any",
  "drawing.view.removeBrokenOut": "any",
  "drawing.view.addExploded": "any",
  "drawing.view.setBreaks": "any",
  "drawing.sheet.addExploded": "any",
  "drawing.setTitle": "any",
  "drawing.revision.add": "any",
  "drawing.revision.set": "any",
  "drawing.revision.delete": "any",
  "drawing.centre.delete": "any",
  "drawing.shape.add": "any",
  "drawing.shape.set": "any",
  "drawing.shape.delete": "any",
  "drawing.sketch.create": "any",
  "drawing.sketch.edit": "any",
  "drawing.sketch.set": "any",
  "drawing.sketch.delete": "any",
  "drawing.picture.add": "any",
  "drawing.picture.set": "any",
  "drawing.picture.delete": "any",
  // The part as a whole: what it is called, its colour, where it is.
  "component.rename": ["component"],
  "component.setColor": ["component"],
  "component.setParent": ["component"],
  "component.delete": ["component"],
  "occurrence.insert": ["component", "from"],
  "occurrence.copy": ["component", "from"],
  "occurrence.makeIndependent": ["occurrence"],
  "occurrence.move": ["occurrence"],
  "occurrence.place": ["parts"],
  "occurrence.rename": ["occurrence"],
  "occurrence.setFixed": ["occurrence"],
  "occurrence.delete": ["occurrence"],
  // The two that change a linked part on purpose: a newer state of its file, and letting go of it.
  "linkedPart.takeOver": ["component"],
  "linkedPart.detach": ["component"],
  // Opens the file in the place of the document; the part stays as it is.
  "linkedPart.openFile": ["component"],
};

/** Parameters whose material or appearance is copied when it belongs to a part (materials/own-look.ts); the bodies they are for are not theirs to choose. */
const COPIED: Readonly<Record<string, readonly string[]>> = {
  "body.setMaterial": ["material"],
  "body.setAppearance": ["appearance"],
  "body.setSurface": ["appearance"],
};

/** Parameters that hold words of the user, whatever they look like. */
const WORDS: ReadonlySet<string> = new Set(["name", "comment", "text", "value", "csv", "fileName", "documentName", "language", "library", "checksum"]);

/** Every id in the parameters of a command, with the parameter it is in. A place names the way to it ("i7/i3"), a value of a step the step before the dot. */
function* idsIn(node: unknown, parameter: string): Generator<{ parameter: string; id: string }> {
  if (typeof node === "string") {
    for (const id of node.split(/[/.:]/)) if (idNumber(id) !== null) yield { parameter, id };
  } else if (node !== null && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) if (Array.isArray(node) || !WORDS.has(key)) yield* idsIn(value, parameter === "" ? key : parameter);
  }
}

/** Whether the document has something with this id: a word of the user can look like one. */
const has = (doc: HalfCubeDocument, id: string): boolean =>
  [doc.components, doc.timeline, doc.occurrences, doc.joints, doc.parameters, doc.materials, doc.appearances, doc.stepGroups, doc.selectionSets, doc.lamps, doc.lightGroups].some((list) => list?.some((x) => x.id === id)) ||
  doc.components.some((c) => c.bodies.some((b) => b.id === id)) ||
  doc.timeline.some((f) => f.type === "sketch" && f.sketch.constraints.some((c) => c.id === id));

/** Why a command must not run with these parameters because of a linked part, or null. Null too when only the store can tell. */
export function linkedPolicy(doc: HalfCubeDocument, command: string, params: unknown): LinkedRefusal | null {
  if (doc.links === undefined) return null;
  const allowed = ALLOWED[command] ?? [];
  if (allowed === "any") return null;
  const parts = linkedParts(doc);
  for (const { parameter, id } of idsIn(params, "")) {
    if (COPIED[command]?.includes(parameter)) continue;
    const refusal = lockedPart(doc, id);
    if (refusal === null || !has(doc, id)) continue;
    // The component of the part itself, and nothing in it: that has the mark.
    if (parts.outer(id) === null && allowed.includes(parameter)) continue;
    return refusal;
  }
  return null;
}
