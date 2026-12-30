// What the toolbar calls when a tool of the render tab is used.

/** The menus under the tools of the tab. */
export type RenderMenu = "views" | "format" | "lens";

export interface RenderToolWiring {
  /** The menu that is open. */
  menu: RenderMenu | null;
  /** Opens the menu under its button, or closes it. */
  toggle: (menu: RenderMenu) => void;
  /** The document has a saved view. */
  hasViews: boolean;
  /** A film is chosen: it has its own shape, so the format of the pictures cannot be chosen. */
  filmChosen: boolean;
  /** Shows the tab beside the model that changes how the selected bodies look. */
  appearance: () => void;
  appearanceOpen: boolean;
}
