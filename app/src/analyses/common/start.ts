// What a new analysis entry points at when nothing more special is selected.
import { ROOT_COMPONENT } from "../../document/components.ts";
import type { ComponentSurfaceTarget } from "../../engine/generated/protocol.ts";
import type { StartContext } from "../descriptor.ts";

/** The component the user works in; the entry then keeps it when another one is activated. */
export const activeComponent = (ctx: Pick<StartContext, "activeComponent">): ComponentSurfaceTarget => ({ kind: "component", component: ctx.activeComponent ?? ROOT_COMPONENT });
