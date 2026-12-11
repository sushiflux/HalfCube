// What a new analysis entry points at when nothing more special is selected.
import type { ComponentSurfaceTarget } from "../../engine/generated/protocol.ts";
import type { StartContext } from "../descriptor.ts";

/** The component the user works in; the entry then keeps it when another one is activated. */
export const activeComponent = ({ doc }: Pick<StartContext, "doc">): ComponentSurfaceTarget => ({ kind: "component", component: doc.components[0]?.id ?? "root" });
