import { knownDevices } from "../../../render/known-devices.ts";

/** Whether there is anything to choose between: the picture program named more than one device. Until it has started once, nothing is known and nothing is offered. */
export const hasDeviceChoice = (): boolean => knownDevices.get().length > 1;
