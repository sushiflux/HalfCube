// The quick key E of the Extrude command, wired to the window: the same start as the toolbar button, with what is selected. Outside a
// sketch it starts the command; inside a sketch it ends the sketch and starts the command with it (the window decides, see
// MainWindow). Not while a field has the focus, a dialog covers the window or a menu is open (extrude-key.ts).
import { useEffect } from "react";
import { keysBelongToTarget } from "../../ui/typing-target.ts";
import { isExtrudeKey, menuIsOpen } from "./extrude-key.ts";

export function useExtrudeKey(onKey: () => void): void {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const ours = isExtrudeKey(event, {
        keysBelongToTarget: keysBelongToTarget(event.target),
        inert: document.getElementById("root")?.hasAttribute("inert") ?? false,
        menuOpen: menuIsOpen(document),
      });
      if (!ours) return;
      event.preventDefault();
      onKey();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onKey]);
}
