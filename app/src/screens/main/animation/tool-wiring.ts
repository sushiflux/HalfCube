// What the toolbar calls when a tool of the animation tab is used.

export interface AnimationToolWiring {
  openClose: () => void;
  explode: () => void;
  assemble: () => void;
  turntable: () => void;
  /** Opens (or closes) the menu of the saved views under the button. */
  openViews: (anchor: DOMRect) => void;
  viewsOpen: boolean;
  text: () => void;
  fade: () => void;
}
