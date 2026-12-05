// The names a stored reference to a face (or edge) of a body uses. The engine names every part persistently (BodyFace.name); a part that is
// the only piece left of a shorter name also carries that name (BodyFace.refName), which is what a new reference stores: it keeps working
// when the piece numbers change. Pure functions on the two fields, shared by everything that stores or finds a reference.

/** The two names of a part of a body as the engine answers them; refName is absent when it equals name. */
export interface PartNames {
  name: string;
  refName?: string | undefined;
}

/** The name a new reference to the part stores: its reference name, else its own name. */
export const referenceName = (part: PartNames): string => part.refName ?? part.name;

/**
 * Whether a stored name stands for the part: the stored name is its own name or its reference name. The engine never gives the same
 * reference name to two parts and never to a part next to one that carries it as its name, so at most one part matches.
 */
export const isNamedBy = (part: PartNames, stored: string): boolean => part.name === stored || part.refName === stored;
