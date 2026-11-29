# What HalfCube can do

[Deutsche Fassung](FUNKTIONEN.md)

The state of the current pre-release: what HalfCube can really do today. This file is generated from `funktionen.json` and is not edited by hand.

## Sketch

Draw, dimension, fix with constraints

- Create a sketch – Click “Sketch” and pick a plane: Top (XY), Front (XZ) or Right (YZ), in the view or in the browser. Esc cancels the choice. The view turns to the plane.
  - Finish the sketch – With “Finish sketch” in the sketch palette or at the right end of the toolbar.
  - Reopen a sketch later – Double-click the sketch in the browser or in the timeline.
- Draw – A tool stays on until you press Esc or click its button again. Click-click and press-drag both work. While you draw you can type values; Enter accepts, Tab changes the field, Esc discards.
  - Line – A chain of segments: each click ends one and starts the next, Esc ends the chain. Length and angle can be typed. (<kbd>L</kbd>)
  - Rectangle – Set two opposite corners or type width and height. A corner placed on the origin is bound to it. (<kbd>R</kbd>)
  - Circle – Set the centre, then drag the size or type the diameter. (<kbd>C</kbd>)
  - Snapping – New points snap to existing points, to the origin and to lines and circles; a line snaps to horizontal and vertical. Nothing snaps to the grid.
  - Pointer while drawing – A small square with a fine cross and the tool's symbol replaces the mouse pointer.
  - Right-click cancels – Like Esc: cancels what is not confirmed yet (a line in progress, an open entry field, a dimension value); the tool stays.
- Select, move, delete – Without a tool a click selects a point, a line, a circle or a dimension; Shift adds or removes. Dragging moves a point, a line or a circle (one step on release, Esc restores the old state). Delete removes the selection. (<kbd>Del</kbd>)
- Dimension – What you click decides the dimension. A click into empty space places it, then you type the value. (<kbd>D</kbd>)
  - Length of a line
  - Diameter of a circle
  - Distance of two points – Depending on where the dimension is held: the distance, the horizontal or the vertical distance. The origin counts as a point.
  - Distance between point, line and circle – The shortest distance, perpendicular to a line. Two parallel lines: their distance.
  - Angle between two lines
  - Reference dimension – If the sketch already fixes a dimension, it shows the measured value in brackets and determines nothing. A typed value that contradicts the sketch is not applied; you can choose “Add as reference dimension” or “Cancel”.
- Constraints – Eight constraints in the toolbar group “Constraints”.
  - Coincident – Two points coincide (the origin counts too).
  - Point on curve – A point lies on a line or a circle.
  - Horizontal – A line lies horizontally.
  - Vertical – A line lies vertically.
  - Parallel – Two lines (or a line and an axis) run parallel.
  - Perpendicular – Two lines (or a line and an axis) meet at a right angle.
  - Equal – Two lines of equal length or two circles of equal size.
  - Fix – A point, a line or a circle stays where it is.
- State of the sketch
  - Sketch palette – Shows the state (empty, under-constrained with degrees of freedom, fully constrained, over-constrained, not solvable) with an explanation. The checkboxes “Constraints” and “Dimensions” show and hide their symbols (default: both on).
  - What is still missing – A collapsible list names what is still free to move in the sketch and how to fix it.
  - Highlight closed areas – A fully constrained closed area is coloured (inner band or full area, green or blue; chosen in the settings under “Sketch”, default: inner band, green).
  - Contradictions – A change that contradicts the sketch is not applied; a message names the reason and the dimensions and constraints involved.

## Bodies

Extrude, timeline, transparency

- Extrude – Pulls a closed sketch area or a flat body face into height. The length starts at 10 mm and the preview appears at once. From an open sketch, E finishes the sketch and turns the view to 3D. A typed length of 0 mm creates no step. (<kbd>E</kbd>)
  - Choose the area – Select first (one area starts at once) or click it in the command; clicking another area switches the profile. Curved faces are refused.
  - Direction: One side or Symmetric – Symmetric: the value is the total thickness, half on each side.
  - Flip direction
  - Distance – Starts at 10 mm and is selected: typing a number replaces it. Or drag the arrow in the view.
  - Result: New body or Join – Join merges the part into a body you choose.
  - OK and Cancel
  - Change an extrusion later – Double-click the step in the timeline or the body in the browser.
  - Replace a lost face – If an earlier change dissolved the face of a face extrusion, the step fails. In the opened step, click another flat face; OK is one undo step.
- Timeline – Remembers every step, everything stays editable. When a sketch changes, the body recalculates.
  - Steps as an icon row – A plus on a sketch shows the steps inside it (lines, rectangles, circles). Chosen in the settings under “Display”: icons only or icons with names (default: icons only).
  - Failed steps – Are marked, with the reason.
- Body transparency – Right-click a body (browser or view), “Transparency”: a slider and quick steps 0, 25, 50, 75 %, up to 90 % in steps of 5. Default: 0 % (opaque). Esc restores the old value.

## View & navigation

Move the view, named views, selecting, analyses

- Move the view
  - Mouse – Dragging with the middle button pans, Shift added orbits, the wheel zooms. Applies to the input device “Mouse”; input device and zoom direction are set in the settings under “Navigation”.
  - Touchpad – A two-finger swipe orbits, with Shift it pans, pinching zooms. Applies to the input device “Touchpad” (Settings › Navigation).
  - View bar at the bottom – Buttons: Orbit (with an arrow for the kind of orbit), Pan, Zoom, Show all, Zoom to selection, plus the “Display” menu, the grid button, the selection buttons and the layout of the views. Orbit, Pan and Zoom stay on until you press Esc or click again; you drag with the left mouse button.
  - Kind of orbiting – Chosen at the arrow beside “Orbit”: Free orbit (any direction, also upside down) or Orbit with a fixed up axis (Z stays vertical, the horizon level). Orbiting can turn around the point under the pointer. Start values in the settings under “Navigation”: fixed up axis, orbit around the pointer on.
- Axis navigator – A click on an axis end aligns the view (Top, Bottom, Front, Back, Right, Left), a second click shows the opposite side, dragging orbits. Arrows turn by 90° or tilt.
- Home view – Shows everything isometrically; through its menu (right-click the button or use the arrow) the current view can be set as the document's home view and reset to isometric. Default: isometric.
- Display – The “Display” menu and the grid button in the view bar. They switch only the open window; the start values for new windows are in the settings under “3D view”.
  - Display styles – Choices: Shaded · Shaded with hidden edges · Shaded with visible edges · Wireframe · Wireframe with hidden edges · Wireframe, visible edges only · Start: Shaded with visible edges.
  - Grid – Choices: On, Off (button in the view bar, one click switches) · Start: On.
  - Perspective or Orthographic – Chosen in the “Display” menu · Start: Perspective.
- Multiple views – Splits the view into up to four windows, each with its own camera: one, two side by side, two stacked, three or four. Each window has a header with its name as a menu (Perspective, Top, Front, Right, Left, Back, Bottom, Orthographic). A double-click on the name shows one view alone. Top, Front and Right can be coupled: they pan and zoom together. While a sketch is open the layout stays as it is. Default: one view, Top, Front and Right coupled.
- Named views – In the browser under “Views”: the plus saves the current camera on the next free key (1 to 9, then 0). The key shows as a small key cap beside the name. The digit key jumps to the view, Ctrl + digit saves the current camera there. A row is highlighted when the camera stands on its view. When all ten keys are taken the view is saved without a key (up to 100 per document). (<kbd>1–0</kbd>)
  - Rename (<kbd>F2</kbd>)
  - Update with the current camera
  - Assign or remove the key
  - Delete (Ctrl + Z brings it back) (<kbd>Del</kbd>)
- Selecting in the view
  - Selection type – Window (left to right: only what is enclosed, right to left: also what is touched), Freehand (clockwise or counter-clockwise, the same) and Paint (everything the brush touches; size with [ and ]: radius 4 to 40 pixels, default 10). W switches the type. Default: Window. Chosen in the menu of the selection button in the view bar. (<kbd>W</kbd>)
  - Selection filter – Sets what can be selected. Five filters: component, body, face, edge, sketch and construction. Default: all on; “Switch on all filters” restores that. The menu is at the filter button in the view bar. (<kbd>Shift+F</kbd>)
  - Select through – Also selects parts behind others. Button in the view bar. Default: off. (<kbd>Shift+X</kbd>)
  - Cycle through hidden hits – Alt + wheel or the arrows at the counter switch between the hits under the pointer.
- Show and hide the origin – Origin point, three origin planes and three axes; an eye in the browser hides the origin, each plane and each axis separately. When creating a sketch the plane can also be clicked in the view. Default: everything visible.
- Analyses – Menu “Analysis” in the group “Inspect”. Each analysis is an entry in the browser under “Analyses” (eye, rename, delete), its settings below, a colour bar at the lower left of the view. A document holds up to 200 analyses, a name up to 80 characters. Only one analysis colours a body at a time; a new one hides the other.
  - Zebra – Stripes show how smoothly faces blend. Target: the component, All or chosen faces (default: the component). Direction: Horizontal, Vertical, Diagonal (default: Horizontal). Spacing: 6°, 10°, 14°, 20°, 28° (default: 14°). Fixed to: Environment, View (default: Environment). Accuracy: Fine, Very fine (default: Fine). Show edges: On, Off (default: On).
  - Curvature map – Colours faces by their curvature. Target as for the zebra. Kind: Gaussian, Mean, Maximum (default: Mean). Range: Automatic or Fixed with your own limits from and to (default: Automatic; Fixed starts at −0.1 to 0.1, for Gaussian at −0.01 to 0.01). Accuracy: Fine, Very fine (default: Fine). Show edges: On, Off (default: On).
  - Curvature comb – Teeth on edges and sketch curves show the course of the curvature. Show on: edge, curve or a whole sketch. Teeth: 30, 60, 100, 160, 260 (default: 100). Length: ×10, ×20, ×40, ×80, ×160 (default: ×20). Show envelope: On, Off (default: On). Side: Outside, Inside (default: Outside).

## Interface & settings

Browser, toolbar, settings, About HalfCube

- Welcome screen – Three pages at start: a short introduction, what this pre-release can do (six areas to click) and the choice “New project” or “Open project”; “Do not show again at the next start” (checkbox, default: off).
- What can HalfCube do? – This overview inside the program: the six areas on the left with their number of entries, the entries with key shortcuts on the right. The search field shows the hits per area. Reachable from page two of the welcome screen and through “What can HalfCube do?” in “About HalfCube”. Esc closes.
- Browser – Tree on the left with origin, sketches, bodies, analyses, views and document settings (units). Arrow keys move, Right and Left expand and collapse, Enter opens, V toggles the eye.
- Toolbar with tabs – Tabs “Body” (Create, Inspect) and “Sketch” (Draw, Dimension, Constraints).
- Undo and redo – Buttons in the title bar and keys; Ctrl+Shift+Z also redoes. (<kbd>Ctrl+Z</kbd>, <kbd>Ctrl+Y</kbd>)
- Settings – All settings live only in the settings window (button “Settings” in the title bar), never in the work area. Six pages: Display, 3D view, Graphics, Navigation, Sketch, Updates. A choice applies at once and is stored; there is no save button. Each setting lists its choices and its default; “start value” means it applies to new windows, the view bar switches only the open window.
  - Display: Colour theme – Choices: Precision, Sketch → Body, Graphite, Blueprint, High contrast, Colour-safe, Dusk (the list shows three colour chips each) · Default: Precision. Every theme comes in light and dark.
  - Display: Light or dark – Choices: Light, Dark · Default: on first start the choice made in the setup, otherwise the system setting.
  - Display: Language – Choices: Deutsch, English · Default: on first start the language chosen in the setup, otherwise the system language (German if it is German, otherwise English).
  - Display: Timeline – Choices: Icons only, With names · Default: Icons only.
  - Display: Axis labels – Choices: View initials (T, Bk, R; German O, H, R), X, Y, Z · Default: View initials. Applies to the axis navigator and the origin axes.
  - 3D view: Body display – Choices: Shaded, Shaded with hidden edges, Shaded with visible edges, Wireframe, Wireframe with hidden edges, Wireframe visible edges only · Default: Shaded with visible edges. Start value for new windows and the next start; the view bar's menu switches only the open window.
  - 3D view: Projection – Choices: Perspective, Orthographic · Default: Perspective. Start value as above.
  - 3D view: Grid – Choices: On, Off · Default: On. Start value as above.
  - Navigation: Input device – Choices: Mouse (middle button pans, Shift added orbits, wheel zooms), Touchpad (two fingers orbit, with Shift pan, pinching zooms) · Default: Mouse. Applies at once.
  - Navigation: Orbit around the point under the pointer – Choices: On (orbiting turns around the spot on the body you point at when you start), Off (around the centre of the view) · Default: On. Applies at once.
  - Navigation: Kind of orbit – Choices: Free orbit, Orbit with a fixed up axis · Default: Orbit with a fixed up axis. Start value for new windows; the view bar switches only the open window.
  - Navigation: Mouse wheel zoom direction – Choices: Wheel down: zoom out, Wheel down: zoom in · Default: Wheel down: zoom out.
  - Sketch: Highlight of closed areas – Choices: Inner band, Full area · Default: Inner band. Applies to sketching as soon as a sketch is open.
  - Sketch: Colour for fully constrained – Choices: Green, Blue · Default: Green.
  - Sketch: Input fields – Choices: Dimension line (the value sits on a dimension line), Label (a field with a thin leader line) · Default: Dimension line. Applies to values you type while drawing or dimensioning.
  - Graphics: Quality level – Choices: Standard, High, Maximum, Custom · Default: High. Standard: tone curve and ground shadow, no environment light. High: adds environment light, a sharper shadow and ambient occlusion. Maximum: adds double render resolution and the sharpest shadow. Changing a single option switches the choice to “Custom”; “Reset to level” goes back to the starting level. Takes effect at once on the open 3D view.
  - Graphics: Highlight tone curve – Choices: On, Off · Default: On (levels Standard / High / Maximum: On / On / On).
  - Graphics: Environment light – Choices: On, Off · Default: On (levels Standard / High / Maximum: Off / On / On).
  - Graphics: Ground shadow – Choices: On, Off · Default: On (levels Standard / High / Maximum: On / On / On).
  - Graphics: Shadow sharpness – Choices: 1024 px, 2048 px, 4096 px · Default: 2048 px (levels Standard / High / Maximum: 1024 px / 2048 px / 4096 px). Only with the ground shadow switched on.
  - Graphics: Render resolution – Choices: Normal (×1), Double (×2) · Default: Normal (×1) (levels Standard / High / Maximum: Normal (×1) / Normal (×1) / Double (×2)).
  - Graphics: Rest-image smoothing – Choices: Off, 16 samples, 32 samples, 64 samples · Default: 32 samples (levels Standard / High / Maximum: 16 samples / 32 samples / 32 samples). Takes effect when the view stands still.
  - Graphics: Ambient occlusion – Choices: On, Off · Default: On (levels Standard / High / Maximum: Off / On / On). Takes effect when the view stands still.
  - Graphics: Reflections – Choices: On, Off · Default: Off (levels Standard / High / Maximum: Off / Off / Off). Takes effect when the view stands still.
  - Graphics: Display accuracy – Choices: Normal, Fine, Very fine · Default: Normal. Sets how finely curved faces and edges are cut into triangles. The model itself, its checks and its volume stay the same. A change recalculates the model at once; the quality levels do not change the accuracy.
  - Updates: Check for updates – Choices: At every start, Once a day, Once a week, By hand only · Default: At every start. “Check for updates now” always works.
  - Updates: Channel and version – Shows the channel (set at installation, not changeable), the installed version, the button “Check for updates now” with the time of the last check and “What’s new”. A program that does not run from an installation (development build, portable copy) does not look for updates and says so.
- About HalfCube – Version with channel, early-stage notice, licence with its text, link to the source, all bundled components with licences and search, copy version, links “Show what’s new” and “What can HalfCube do?”.

## Installation & updates

Installation, updates, What’s new

- Setup program – Own window with the steps Welcome, Licence, Location, Installing, Done. Installs for the signed-in user, without administrator rights. German and English, light and dark switchable. The same program uninstalls HalfCube again.
- Check for updates – In “About HalfCube” and in the settings under “Updates”: by hand or automatically at every start (default), once a day, once a week or by hand only. A dot on the info icon in the title bar shows an update.
- Download and install an update – A found update downloads in the background and its checksum is verified. It is installed only after “Restart now” or on exit (“Install on exit”). With unsaved work the program warns first. Errors show a message with a code and “Try again”.
- What’s new – Opens by itself after an update and shows only the news of the new version, grouped by area. “Show all changes” lists all versions of the channel.

## General

Files, units, robust engine, clear error messages

- Files – The File menu offers New, Open…, Save and Save as…; a dot on the tab shows unsaved changes. Projects are saved in a project file (.hcube) with the whole timeline, so everything stays editable. (<kbd>Ctrl+N</kbd>, <kbd>Ctrl+O</kbd>, <kbd>Ctrl+S</kbd>, <kbd>Ctrl+Shift+S</kbd>)
  - Question on closing – With unsaved changes: Save, Don’t save or Cancel.
  - Automatic backup and recovery – If the program did not end properly, it offers recovery at the next start.
  - Protection against opening twice – If a file is already open in another session, the program shows who and since when, and lets you decide.
  - Safe opening – Damaged, oversized, foreign or newer-version files are refused with a clear explanation, changing nothing.
- Units – Per document in the browser under “Document settings”, row “Units” (when collapsed the node shows the unit as a short form). Choices: Millimetre (mm), Centimetre (cm), Metre (m), Inch (in), Foot (ft) · Default: Millimetre. This is the only document setting; it decides what a length without a unit means and how lengths are shown. The change is one undo step; everything stays stored in millimetres. When typing, a unit after the number also works: mm, cm, m, in or ", ft or ', for angles ° or deg (default: degrees) or rad. Lengths and coordinates go up to 500 m; a larger value is refused with a hint.
- Resilient engine – The calculation runs in its own process. If it crashes or stops answering, it restarts by itself and your input is kept.
- Understandable error messages – Every message names the reason, what stayed unchanged and what you can do; the technical details can be shown and copied.
